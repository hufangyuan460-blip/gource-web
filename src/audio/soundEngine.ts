/**
 * Web Audio API 五声音阶程序化音乐引擎
 * 将 Git 提交历史实时映射为宇宙氛围电子乐，并支持将音轨同步混入 .webm 录制流。
 */

export interface CommitSoundEvent {
  addedCount: number;
  modifiedCount: number;
  deletedCount: number;
  maxDepth: number;
  isBurst: boolean;
  isMilestone: boolean;
}

// D 小调五声音阶（D4 ~ D6），自带深空科幻与史诗感，任意组合都不跑调
const PENTATONIC_HZ = [
  293.66, // D4
  349.23, // F4
  392.0,  // G4
  440.0,  // A4
  523.25, // C5
  587.33, // D5
  698.46, // F5
  783.99, // G5
  880.0,  // A5
  1046.5, // C6
  1174.66, // D6
];

// 史诗里程碑和弦（Dm9 氛围铺底）
const MILESTONE_CHORD_HZ = [146.83, 220.0, 293.66, 349.23, 440.0, 587.33];

export class GourceSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBytes: Uint8Array<ArrayBuffer> | null = null;
  private dryBus: GainNode | null = null;
  private delaySend: GainNode | null = null;
  private mediaDest: MediaStreamAudioDestinationNode | null = null;

  private muted = false;
  private lastTriggerMs = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(nextMuted: boolean): void {
    this.muted = nextMuted;
    if (!nextMuted) {
      this.unlock();
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(nextMuted ? 0 : 0.72, now, 0.03);
    }
  }

  public toggleMuted(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /** 在用户首次交互时解锁浏览器 AudioContext */
  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // 忽略未手势触发的自动播放限制
      });
    }
  }

  /** 获取可供 MediaRecorder 混入 .webm 的实时音频流 */
  public getRecordingStream(): MediaStream | null {
    const ctx = this.ensureContext();
    if (!ctx || !this.mediaDest) return null;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return this.mediaDest.stream;
  }

  /** 读取当前实时频谱能量（归一化到 0..1），供 Canvas 音频可视化星环使用 */
  public getSpectrum(out: Float32Array): boolean {
    if (this.muted || !this.ctx || !this.analyser || !this.freqBytes || this.ctx.state !== 'running') {
      out.fill(0);
      return false;
    }

    this.analyser.getByteFrequencyData(this.freqBytes);
    const usableBins = Math.min(this.freqBytes.length, 48);
    let hasSignal = false;
    for (let i = 0; i < out.length; i += 1) {
      const srcIdx = Math.min(usableBins - 1, Math.floor((i / out.length) * usableBins));
      const v = this.freqBytes[srcIdx] / 255;
      out[i] = v;
      if (v > 0.015) hasSignal = true;
    }
    return hasSignal;
  }

  public playCommitSound(event: CommitSoundEvent): void {
    if (this.muted) return;
    const nowPerf = performance.now();
    // 防止 5x 倍速播放时音符过度堆叠
    if (!event.isMilestone && !event.isBurst && nowPerf - this.lastTriggerMs < 65) {
      return;
    }
    this.lastTriggerMs = nowPerf;

    const ctx = this.ensureContext();
    if (!ctx || !this.dryBus || !this.delaySend || ctx.state !== 'running') {
      return;
    }

    const baseTime = ctx.currentTime + 0.008;

    // 1. 新增文件：清脆空灵高音五声琴音（按目录深度映射音高）
    if (event.addedCount > 0) {
      const noteCount = Math.min(3, event.addedCount);
      for (let i = 0; i < noteCount; i += 1) {
        const idx = Math.min(
          PENTATONIC_HZ.length - 1,
          Math.max(2, (event.maxDepth + i * 2) % PENTATONIC_HZ.length)
        );
        this.triggerChime(ctx, PENTATONIC_HZ[idx], baseTime + i * 0.048, 0.095, 0.52);
      }
    }

    // 2. 修改文件：柔和电子拨弦
    if (event.modifiedCount > 0) {
      const idx = Math.min(6, Math.max(0, (event.maxDepth + event.modifiedCount) % 7));
      this.triggerPluck(ctx, PENTATONIC_HZ[idx] * 0.5, baseTime + 0.015, 0.085, 0.34);
    }

    // 3. 删除文件：低沉滤波衰减音
    if (event.deletedCount > 0) {
      this.triggerDeleteSweep(ctx, baseTime + 0.02, 0.09);
    }

    // 4. 大提交爆发或里程碑：深潜 Sub-bass + 宇宙和弦共鸣
    if (event.isMilestone) {
      this.triggerMilestoneChord(ctx, baseTime);
    } else if (event.isBurst) {
      this.triggerBurstSub(ctx, baseTime);
    }
  }

  public destroy(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.analyser = null;
    this.freqBytes = null;
    this.dryBus = null;
    this.delaySend = null;
    this.mediaDest = null;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.18;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : 0.72;

    const dryBus = ctx.createGain();
    dryBus.gain.value = 0.85;

    // 柔和太空回声反馈链（让零散音符融合成环境氛围）
    const delaySend = ctx.createGain();
    delaySend.gain.value = 0.38;

    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.28;

    const feedback = ctx.createGain();
    feedback.gain.value = 0.32;

    const wetFilter = ctx.createBiquadFilter();
    wetFilter.type = 'lowpass';
    wetFilter.frequency.value = 2400;

    dryBus.connect(compressor);
    delaySend.connect(delay);
    delay.connect(wetFilter);
    wetFilter.connect(feedback);
    feedback.connect(delay);
    wetFilter.connect(compressor);

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.82;

    compressor.connect(masterGain);
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);

    // 同步分流一路给 MediaStreamAudioDestinationNode 用于 .webm 录制
    if (typeof ctx.createMediaStreamDestination === 'function') {
      const mediaDest = ctx.createMediaStreamDestination();
      masterGain.connect(mediaDest);
      this.mediaDest = mediaDest;
    }

    this.ctx = ctx;
    this.masterGain = masterGain;
    this.analyser = analyser;
    this.freqBytes = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.dryBus = dryBus;
    this.delaySend = delaySend;
    return ctx;
  }

  private triggerChime(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    volume: number,
    duration: number
  ) {
    if (!this.dryBus || !this.delaySend) return;

    const osc = ctx.createOscillator();
    const harmonic = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(freq * 2, startTime);

    const harmonicGain = ctx.createGain();
    harmonicGain.gain.value = 0.14;

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(volume, startTime + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(env);
    harmonic.connect(harmonicGain);
    harmonicGain.connect(env);

    env.connect(this.dryBus);
    env.connect(this.delaySend);

    osc.start(startTime);
    harmonic.start(startTime);
    osc.stop(startTime + duration + 0.03);
    harmonic.stop(startTime + duration + 0.03);
  }

  private triggerPluck(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    volume: number,
    duration: number
  ) {
    if (!this.dryBus || !this.delaySend) return;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 4.5, startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(180, freq * 1.1), startTime + duration);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(volume, startTime + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.dryBus);
    env.connect(this.delaySend);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  }

  private triggerDeleteSweep(ctx: AudioContext, startTime: number, volume: number) {
    if (!this.dryBus) return;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(195, startTime);
    osc.frequency.exponentialRampToValueAtTime(72, startTime + 0.28);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, startTime);
    filter.frequency.exponentialRampToValueAtTime(110, startTime + 0.28);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(volume, startTime + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.3);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.dryBus);

    osc.start(startTime);
    osc.stop(startTime + 0.32);
  }

  private triggerBurstSub(ctx: AudioContext, startTime: number) {
    if (!this.dryBus || !this.delaySend) return;

    // 低频冲击 Sub-bass
    const sub = ctx.createOscillator();
    const subEnv = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(98, startTime);
    sub.frequency.exponentialRampToValueAtTime(55, startTime + 0.55);

    subEnv.gain.setValueAtTime(0.0001, startTime);
    subEnv.gain.linearRampToValueAtTime(0.22, startTime + 0.025);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.65);

    sub.connect(subEnv);
    subEnv.connect(this.dryBus);
    sub.start(startTime);
    sub.stop(startTime + 0.68);

    // 双音闪烁共鸣
    this.triggerChime(ctx, 587.33, startTime + 0.02, 0.08, 0.7);
    this.triggerChime(ctx, 880.0, startTime + 0.07, 0.07, 0.75);
  }

  private triggerMilestoneChord(ctx: AudioContext, startTime: number) {
    if (!this.dryBus || !this.delaySend) return;

    this.triggerBurstSub(ctx, startTime);

    MILESTONE_CHORD_HZ.forEach((hz, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();
      const t0 = startTime + idx * 0.055;

      osc.type = idx < 2 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(hz, t0);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1600, t0);

      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(0.055, t0 + 0.14);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.55);

      osc.connect(filter);
      filter.connect(env);
      env.connect(this.dryBus!);
      env.connect(this.delaySend!);

      osc.start(t0);
      osc.stop(t0 + 1.6);
    });
  }
}
