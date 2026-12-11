/**
 * 基于 Canvas captureStream + MediaRecorder 的纯本地 .webm 视频录制器
 */

const PREFERRED_MIME_TYPES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

export function isWebmRecordingSupported(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof MediaRecorder === 'undefined') return false;
  return typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype;
}

export function pickSupportedWebmMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const mime of PREFERRED_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export interface WebmRecorderOptions {
  fps?: number;
  videoBitsPerSecond?: number;
  onError?: (error: Error) => void;
}

export class CanvasWebmRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private mimeType = 'video/webm';
  private stopPromiseResolver: ((blob: Blob) => void) | null = null;
  private stopPromiseRejecter: ((err: Error) => void) | null = null;

  public get isRecording(): boolean {
    return this.mediaRecorder !== null && this.mediaRecorder.state === 'recording';
  }

  public start(canvas: HTMLCanvasElement, options: WebmRecorderOptions = {}): void {
    if (!isWebmRecordingSupported()) {
      throw new Error('当前浏览器不支持 Canvas 视频录制（请使用最新版 Chrome / Edge / Firefox）。');
    }
    if (this.isRecording) {
      throw new Error('已在录制中。');
    }

    const fps = options.fps ?? 60;
    const videoBitsPerSecond = options.videoBitsPerSecond ?? 6_000_000;
    const mimeType = pickSupportedWebmMimeType();

    this.chunks = [];
    this.mimeType = mimeType || 'video/webm';
    this.stream = canvas.captureStream(fps);

    const recorderOptions: MediaRecorderOptions = { videoBitsPerSecond };
    if (mimeType) {
      recorderOptions.mimeType = mimeType;
    }

    const recorder = new MediaRecorder(this.stream, recorderOptions);
    this.mediaRecorder = recorder;

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    recorder.onerror = () => {
      const err = new Error('视频录制过程中发生编码错误。');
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
      return Promise.reject(new Error('当前未在录制状态。'));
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
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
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
