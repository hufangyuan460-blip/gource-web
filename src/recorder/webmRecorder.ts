/**
 * 基于 Canvas captureStream + MediaRecorder 的纯本地 .webm 视频录制器
 */

const PREFERRED_VIDEO_ONLY_MIME_TYPES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

const PREFERRED_AV_MIME_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

export function isWebmRecordingSupported(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof MediaRecorder === 'undefined') return false;
  return typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype;
}

export function pickSupportedWebmMimeType(hasAudio = false): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = hasAudio ? PREFERRED_AV_MIME_TYPES : PREFERRED_VIDEO_ONLY_MIME_TYPES;
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export interface WebmRecorderOptions {
  fps?: number;
  videoBitsPerSecond?: number;
  /** 可选音频流（如 Web Audio MediaStreamAudioDestinationNode.stream），混入 .webm 音轨 */
  audioStream?: MediaStream | null;
  onError?: (error: Error) => void;
}

export class CanvasWebmRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private ownedVideoStream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private mimeType = 'video/webm';
  private stopPromiseResolver: ((blob: Blob) => void) | null = null;
  private stopPromiseRejecter: ((err: Error) => void) | null = null;

  public get isRecording(): boolean {
    return this.mediaRecorder !== null && this.mediaRecorder.state === 'recording';
  }

  public start(canvas: HTMLCanvasElement, options: WebmRecorderOptions = {}): void {
    if (!isWebmRecordingSupported()) {
      throw new Error('Canvas video recording is not supported in this browser. Please use the latest Chrome, Edge, or Firefox.');
    }
    if (this.isRecording) {
      throw new Error('Recording is already in progress.');
    }

    const fps = options.fps ?? 60;
    const videoBitsPerSecond = options.videoBitsPerSecond ?? 6_000_000;

    const videoStream = canvas.captureStream(fps);
    this.ownedVideoStream = videoStream;

    const audioTracks = options.audioStream?.getAudioTracks().filter((t) => t.readyState === 'live') ?? [];
    const hasAudio = audioTracks.length > 0;
    const combinedStream = hasAudio
      ? new MediaStream([...videoStream.getVideoTracks(), ...audioTracks])
      : videoStream;

    const mimeType = pickSupportedWebmMimeType(hasAudio);

    this.chunks = [];
    this.mimeType = mimeType || 'video/webm';

    const recorderOptions: MediaRecorderOptions = { videoBitsPerSecond };
    if (mimeType) {
      recorderOptions.mimeType = mimeType;
    }

    const recorder = new MediaRecorder(combinedStream, recorderOptions);
    this.mediaRecorder = recorder;

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    recorder.onerror = () => {
      const err = new Error('An encoding error occurred during video recording.');
      this.cleanupStream();
      this.stopPromiseRejecter?.(err);
      this.stopPromiseResolver = null;
      this.stopPromiseRejecter = null;
      options.onError?.(err);
    };

    recorder.onstop = () => {
      const blob = new Blob(this.chunks, { type: this.mimeType });
      this.chunks = [];
      this.cleanupStream();
      this.mediaRecorder = null;
      this.stopPromiseResolver?.(blob);
      this.stopPromiseResolver = null;
      this.stopPromiseRejecter = null;
    };

    // 每 250ms 切片一次，减少内存峰值并保证停止时数据完整
    recorder.start(250);
  }

  public stop(): Promise<Blob> {
    if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
      return Promise.reject(new Error('No active recording to stop.'));
    }

    return new Promise<Blob>((resolve, reject) => {
      this.stopPromiseResolver = resolve;
      this.stopPromiseRejecter = reject;
      this.mediaRecorder?.stop();
    });
  }

  public cancel(): void {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.onstop = null;
      this.mediaRecorder.onerror = null;
      try {
        this.mediaRecorder.stop();
      } catch {
        // 忽略停止异常
      }
    }
    this.mediaRecorder = null;
    this.chunks = [];
    this.stopPromiseResolver = null;
    this.stopPromiseRejecter = null;
    this.cleanupStream();
  }

  private cleanupStream(): void {
    if (this.ownedVideoStream) {
      for (const track of this.ownedVideoStream.getTracks()) {
        track.stop();
      }
      this.ownedVideoStream = null;
    }
  }
}

export function buildWebmFilename(repoFullName: string): string {
  const safeName = repoFullName.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '-',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
  return `${safeName || 'gource-web'}-${stamp}.webm`;
}

export function downloadWebmBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
