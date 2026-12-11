import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  ExternalLink,
  FileCode2,
  Folder,
  FolderTree,
  GitCommitHorizontal,
  Github,
  Search,
  Sparkles,
  Square,
  Users,
  Video,
  X,
} from 'lucide-react';
import { NodeSearchPalette } from './components/NodeSearchPalette';
import { RepoLoaderModal } from './components/RepoLoaderModal';
import { TimelineBar } from './components/TimelineBar';
import { MOCK_REPO_DATASET } from './data/mockDemo';
import { GourceEngine, type EngineSnapshot } from './engine/GourceEngine';
import {
  CanvasWebmRecorder,
  buildWebmFilename,
  downloadWebmBlob,
  formatBytes,
  isWebmRecordingSupported,
} from './recorder/webmRecorder';
import { fetchGitHubRepoDataset, type RateLimitInfo } from './services/github';
import { fetchOfflineDemoManifest, loadOfflineDemoDataset } from './services/offlineDemos';
import type { RepoDataset } from './types/repo';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GourceEngine | null>(null);
  const recorderRef = useRef<CanvasWebmRecorder | null>(null);
  const autoStopTimerRef = useRef<number | null>(null);

  const [dataset, setDataset] = useState<RepoDataset>(MOCK_REPO_DATASET);
  const [isMockMode, setIsMockMode] = useState(true);
  const [sourceBadge, setSourceBadge] = useState<'DEMO' | 'OFFLINE' | 'LIVE' | 'CACHE'>('DEMO');
  const [rateLimit, setRateLimit] = useState<RateLimitInfo | null>(null);
  const [loaderOpen, setLoaderOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordNotice, setRecordNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [snapshot, setSnapshot] = useState<EngineSnapshot>({
    isPlaying: true,
    speed: 1,
    commitIndex: -1,
    totalCommits: MOCK_REPO_DATASET.commits.length,
    currentCommit: null,
    activeMilestone: null,
    selectedNode: null,
    topExtensions: [],
    fileCount: 0,
    dirCount: 0,
    authorCount: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new GourceEngine(canvas, {
      onSnapshot: (next) => setSnapshot(next),
      baseCommitsPerSecond: 1.5,
    });
    engineRef.current = engine;
    engine.loadDataset(MOCK_REPO_DATASET, true);

    const handleResize = () => {
      engine.resize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    // 支持 URL 参数直达：?demo=zustand 或 ?repo=owner/repo
    const params = new URLSearchParams(window.location.search);
    const demoSlug = params.get('demo')?.trim().toLowerCase();
    const repoParam = params.get('repo')?.trim();
    const controller = new AbortController();

    if (demoSlug) {
      void (async () => {
        try {
          const demos = await fetchOfflineDemoManifest();
          const matched = demos.find((d) => d.slug.toLowerCase() === demoSlug);
          if (!matched || controller.signal.aborted) return;
          const nextDataset = await loadOfflineDemoDataset(matched);
          if (controller.signal.aborted) return;
          setDataset(nextDataset);
          setIsMockMode(false);
          setSourceBadge('OFFLINE');
          engine.loadDataset(nextDataset, true);
        } catch {
          // 回退到默认内置演示
        }
      })();
    } else if (repoParam) {
      void (async () => {
        try {
          const result = await fetchGitHubRepoDataset(repoParam, {
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          setDataset(result.dataset);
          setIsMockMode(false);
          setSourceBadge(result.fromCache ? 'CACHE' : 'LIVE');
          if (result.rateLimit.remaining !== null) {
            setRateLimit(result.rateLimit);
          }
          engine.loadDataset(result.dataset, true);
        } catch {
          // 拉取失败时保持默认内置演示，不阻塞首屏
        }
      })();
    }

    return () => {
      controller.abort();
      window.removeEventListener('resize', handleResize);
      if (autoStopTimerRef.current !== null) {
        window.clearTimeout(autoStopTimerRef.current);
      }
      recorderRef.current?.cancel();
      recorderRef.current = null;
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  const showRecordNotice = useCallback((type: 'success' | 'error', text: string) => {
    setRecordNotice({ type, text });
    window.setTimeout(() => {
      setRecordNotice((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  const stopRecordingAndDownload = useCallback(async () => {
    if (autoStopTimerRef.current !== null) {
      window.clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }

    const recorder = recorderRef.current;
    if (!recorder || !recorder.isRecording) return;

    engineRef.current?.setRecordingOverlay(false);
    setIsRecording(false);

    try {
      const blob = await recorder.stop();
      const filename = buildWebmFilename(dataset.repo.fullName);
      downloadWebmBlob(blob, filename);
      showRecordNotice('success', `已导出 ${filename}（${formatBytes(blob.size)}）`);
    } catch (err) {
      showRecordNotice('error', err instanceof Error ? err.message : '导出视频失败，请重试。');
    }
  }, [dataset.repo.fullName, showRecordNotice]);

  const startWebmRecording = useCallback(() => {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return;

    if (!isWebmRecordingSupported()) {
      showRecordNotice('error', '当前浏览器不支持 Canvas 录制，请使用新版 Chrome / Edge / Firefox。');
      return;
    }

    if (!recorderRef.current) {
      recorderRef.current = new CanvasWebmRecorder();
    }

    try {
      // 如果已播完则从头重播；如果暂停则自动开始播放，保证录到完整动态画面
      if (snapshot.totalCommits > 0 && snapshot.commitIndex >= snapshot.totalCommits - 1) {
        engine.restart();
      } else if (!snapshot.isPlaying) {
        engine.play();
      }

      engine.setRecordingOverlay(true);
      recorderRef.current.start(canvas, {
        fps: 60,
        videoBitsPerSecond: 6_000_000,
        onError: (err) => {
          engine.setRecordingOverlay(false);
          setIsRecording(false);
          showRecordNotice('error', err.message);
        },
      });
      setRecordingSeconds(0);
      setIsRecording(true);
    } catch (err) {
      engine.setRecordingOverlay(false);
      setIsRecording(false);
      showRecordNotice('error', err instanceof Error ? err.message : '无法启动录制。');
    }
  }, [showRecordNotice, snapshot.commitIndex, snapshot.isPlaying, snapshot.totalCommits]);

  // 录制计时器
  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  // 录制期间如果自然播放到最后一条 Commit，保留 1.2 秒余韵后自动停止并导出
  useEffect(() => {
    if (!isRecording) return;
    const reachedEnd =
      snapshot.totalCommits > 0 &&
      snapshot.commitIndex >= snapshot.totalCommits - 1 &&
      !snapshot.isPlaying;

    if (reachedEnd && autoStopTimerRef.current === null) {
      autoStopTimerRef.current = window.setTimeout(() => {
        autoStopTimerRef.current = null;
        void stopRecordingAndDownload();
      }, 1200);
    }
  }, [
    isRecording,
    snapshot.commitIndex,
    snapshot.isPlaying,
    snapshot.totalCommits,
    stopRecordingAndDownload,
  ]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setLoaderOpen(false);
        setSearchOpen((prev) => !prev);
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTextInput =
        (target instanceof HTMLInputElement && target.type !== 'range') ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable;

      if (e.key === '/' && !isTextInput && !loaderOpen && !searchOpen) {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }

      if (!isTextInput && !loaderOpen && !searchOpen) {
        if (e.code === 'Space' || e.key === ' ') {
          e.preventDefault();
          engineRef.current?.togglePlay();
          return;
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          engineRef.current?.stepCommit(-1);
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          engineRef.current?.stepCommit(1);
          return;
        }
      }

      if (e.key === 'Escape') {
        if (searchOpen) {
          setSearchOpen(false);
        } else if (loaderOpen) {
          setLoaderOpen(false);
        } else {
          engineRef.current?.clearSelection();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [loaderOpen, searchOpen]);

  const handleSearchNodes = useCallback((query: string) => {
    return engineRef.current?.searchNodes(query, 24) ?? [];
  }, []);

  const cancelRecordingIfActive = useCallback(() => {
    if (autoStopTimerRef.current !== null) {
      window.clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }
    if (recorderRef.current?.isRecording) {
      recorderRef.current.cancel();
      engineRef.current?.setRecordingOverlay(false);
      setIsRecording(false);
    }
  }, []);

  const handleLoadedDataset = (
    nextDataset: RepoDataset,
    meta: { fromCache: boolean; rateLimit: RateLimitInfo }
  ) => {
    cancelRecordingIfActive();
    setDataset(nextDataset);
    setIsMockMode(false);
    setSourceBadge(meta.fromCache ? 'CACHE' : 'LIVE');
    if (meta.rateLimit.remaining !== null) {
      setRateLimit(meta.rateLimit);
    }
    engineRef.current?.loadDataset(nextDataset, true);
  };

  const handleSelectMock = () => {
    cancelRecordingIfActive();
    setDataset(MOCK_REPO_DATASET);
    setIsMockMode(true);
    setSourceBadge('DEMO');
    engineRef.current?.loadDataset(MOCK_REPO_DATASET, true);
  };

  const handleSelectOfflineDemo = (nextDataset: RepoDataset) => {
    cancelRecordingIfActive();
    setDataset(nextDataset);
    setIsMockMode(false);
    setSourceBadge('OFFLINE');
    engineRef.current?.loadDataset(nextDataset, true);
  };

  const handleCopyPath = async (path: string) => {
    try {
      await navigator.clipboard.writeText(path);
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 1600);
    } catch {
      // 忽略剪贴板权限异常
    }
  };

  const selectedNode = snapshot.selectedNode;
  const selectedFullPath = selectedNode
    ? selectedNode.kind === 'root'
      ? `${selectedNode.name}/`
      : selectedNode.id
    : '';
  const selectedGithubUrl =
    selectedNode && !isMockMode
      ? selectedNode.kind === 'root'
        ? dataset.repo.url
        : `${dataset.repo.url}/${selectedNode.kind === 'dir' ? 'tree' : 'blob'}/${dataset.repo.defaultBranch ?? 'main'}/${selectedNode.id}`
      : null;

  const currentAuthor = snapshot.currentCommit
    ? dataset.authors[snapshot.currentCommit.authorId]
    : null;

  const displayDate = snapshot.currentCommit
    ? snapshot.currentCommit.date.slice(0, 10)
    : '----/--/--';

  const formatDuration = (sec: number) => {
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#050811] text-slate-100 select-none">
      {/* 核心 Canvas 演化画布 */}
      <canvas ref={canvasRef} className="block h-full w-full cursor-grab active:cursor-grabbing" />

      {/* 左上角：仓库元信息与实时统计（录制时由 Canvas 内嵌字幕层绘制，避免画面重影） */}
      {!isRecording && (
        <div className="pointer-events-none absolute top-5 left-5 flex flex-col gap-2">
          <div className="flex items-center gap-2.5">
            <span className="rounded-md border border-cyan-400/30 bg-cyan-400/10 px-2 py-0.5 text-[11px] font-semibold tracking-wider text-cyan-300">
              GOURCE WEB
            </span>
            <span className="font-mono text-sm font-medium text-slate-200">
              {dataset.repo.fullName}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                sourceBadge === 'LIVE'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : sourceBadge === 'OFFLINE'
                    ? 'bg-cyan-500/15 text-cyan-300'
                    : sourceBadge === 'CACHE'
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'bg-slate-800 text-slate-400'
              }`}
            >
              {sourceBadge}
            </span>
          </div>

          <div className="flex items-center gap-4 font-mono text-xs text-slate-400">
            <span className="text-base font-semibold tracking-wider text-white">{displayDate}</span>
            <span className="flex items-center gap-1">
              <GitCommitHorizontal className="h-3.5 w-3.5 text-cyan-400" />
              {Math.max(0, snapshot.commitIndex + 1)} / {snapshot.totalCommits}
            </span>
            <span className="flex items-center gap-1">
              <FolderTree className="h-3.5 w-3.5 text-emerald-400" />
              {snapshot.fileCount} files
            </span>
            <span className="flex items-center gap-1">
              <Users className="h-3.5 w-3.5 text-purple-400" />
              {snapshot.authorCount}
            </span>
            {rateLimit?.remaining !== null && rateLimit && (
              <span className="text-[11px] text-slate-500">
                API {rateLimit.remaining}/{rateLimit.limit ?? '?'}
              </span>
            )}
          </div>
        </div>
      )}

      {/* 右上角：文件定位搜索 + 导出 .webm 视频 + 切换 GitHub 仓库 + 镜头回正按钮 */}
      <div className="absolute top-5 right-5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="flex items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/70 px-3 py-1.5 text-xs text-slate-200 backdrop-blur-md transition hover:border-cyan-400/50 hover:text-white"
          title="模糊搜索节点并飞往定位 (Ctrl+K 或 /)"
        >
          <Search className="h-3.5 w-3.5 text-cyan-400" />
          <span>定位文件</span>
          <kbd className="hidden rounded border border-slate-700 bg-slate-950/80 px-1 py-0.5 font-mono text-[10px] leading-none text-slate-400 sm:inline">
            Ctrl K
          </kbd>
        </button>
        <button
          type="button"
          onClick={() => {
            if (isRecording) {
              void stopRecordingAndDownload();
            } else {
              startWebmRecording();
            }
          }}
          className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium backdrop-blur-md transition ${
            isRecording
              ? 'border-rose-400/70 bg-rose-500/25 text-rose-100 hover:bg-rose-500/35'
              : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:border-emerald-400 hover:bg-emerald-500/25'
          }`}
          title={
            isRecording
              ? '点击立即停止并下载 .webm 视频（播完也会自动导出）'
              : '使用浏览器本地录制高清 .webm 纪录片片花'
          }
        >
          {isRecording ? (
            <>
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
              <Square className="h-3 w-3 fill-current" />
              <span className="font-mono">停止导出 {formatDuration(recordingSeconds)}</span>
            </>
          ) : (
            <>
              <Video className="h-3.5 w-3.5" />
              <span>导出 .webm 视频</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={() => setLoaderOpen(true)}
          className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 backdrop-blur-md transition hover:border-cyan-400 hover:bg-cyan-500/25"
        >
          <Github className="h-3.5 w-3.5" />
          切换仓库
        </button>
        <button
          type="button"
          onClick={() => engineRef.current?.resetCamera()}
          className="flex items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/70 px-3 py-1.5 text-xs text-slate-300 backdrop-blur-md transition hover:border-cyan-400/50 hover:text-white"
          title="恢复自动镜头追踪"
        >
          <Crosshair className="h-3.5 w-3.5" />
          自动镜头
        </button>
      </div>

      {/* 录制状态或导出结果提示 */}
      {(isRecording || recordNotice) && (
        <div className="pointer-events-none absolute top-24 left-5 z-20">
          {isRecording ? (
            <div className="flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-950/70 px-3 py-1.5 text-xs text-rose-200 backdrop-blur-md">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
              <span>正在本地录制 60fps .webm · 播完自动下载，或点击右上角随时停止</span>
            </div>
          ) : recordNotice ? (
            <div
              className={`rounded-lg border px-3 py-1.5 text-xs backdrop-blur-md ${
                recordNotice.type === 'success'
                  ? 'border-emerald-500/40 bg-emerald-950/75 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-950/75 text-rose-200'
              }`}
            >
              {recordNotice.text}
            </div>
          ) : null}
        </div>
      )}

      {/* 右上角下方：点击节点后的定位与路径详情卡片 */}
      {selectedNode && (
        <div className="absolute top-16 right-5 z-20 w-80 max-w-[calc(100vw-2.5rem)] rounded-2xl border border-slate-700/80 bg-slate-950/85 p-3.5 shadow-2xl backdrop-blur-md">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {selectedNode.kind === 'file' ? (
                <FileCode2
                  className="h-4 w-4 shrink-0"
                  style={{ color: selectedNode.color }}
                />
              ) : (
                <Folder className="h-4 w-4 shrink-0 text-cyan-400" />
              )}
              <span className="truncate font-mono text-xs font-semibold text-white">
                {selectedNode.name}
              </span>
              <span
                className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium"
                style={{
                  backgroundColor:
                    selectedNode.kind === 'file'
                      ? `${selectedNode.color}22`
                      : 'rgba(56, 189, 248, 0.16)',
                  color: selectedNode.kind === 'file' ? selectedNode.color : '#38bdf8',
                }}
              >
                {selectedNode.kind === 'root'
                  ? 'ROOT'
                  : selectedNode.kind === 'dir'
                    ? 'DIR'
                    : selectedNode.ext
                      ? `.${selectedNode.ext}`
                      : 'FILE'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => engineRef.current?.clearSelection()}
              className="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
              title="取消选中 (Esc)"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* 完整路径 */}
          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1.5">
            <span className="truncate font-mono text-[11px] text-slate-200" title={selectedFullPath}>
              {selectedFullPath}
            </span>
            <button
              type="button"
              onClick={() => void handleCopyPath(selectedFullPath)}
              className="shrink-0 rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-cyan-300"
              title="复制完整路径"
            >
              {copiedPath ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* 节点统计或最近提交上下文 */}
          <div className="mt-2.5 flex flex-col gap-1 text-[11px] text-slate-400">
            {selectedNode.kind === 'file' ? (
              <>
                <div className="flex items-center justify-between font-mono">
                  <span>改动次数</span>
                  <span className="text-slate-200">{selectedNode.touchCount} 次</span>
                </div>
                {selectedNode.lastCommitSha && (
                  <div className="mt-1 rounded-lg bg-slate-900/60 p-2">
                    <div className="flex items-center justify-between font-mono text-[10px] text-cyan-300">
                      <span>{selectedNode.lastAuthorName}</span>
                      <span>
                        {selectedNode.lastCommitDate?.slice(0, 10)} · {selectedNode.lastCommitSha}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 font-mono text-[11px] text-slate-300">
                      {selectedNode.lastCommitMessage}
                    </p>
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-center justify-between font-mono">
                <span>直属子节点</span>
                <span className="text-slate-200">{selectedNode.childCount ?? 0} 项</span>
              </div>
            )}
          </div>

          {/* 操作按钮 */}
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => engineRef.current?.focusNode(selectedNode.id)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-cyan-500/20 px-2.5 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/30"
            >
              <Crosshair className="h-3.5 w-3.5" />
              重新居中
            </button>
            {selectedGithubUrl && (
              <a
                href={selectedGithubUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-slate-500 hover:text-white"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                GitHub
              </a>
            )}
          </div>
        </div>
      )}

      {/* 顶部居中：里程碑高光字幕 */}
      {!isRecording && snapshot.activeMilestone && (
        <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2">
          <div className="flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-500/15 px-4 py-1.5 text-xs text-amber-200 shadow-lg shadow-amber-500/10 backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
            <span className="font-semibold">{snapshot.activeMilestone.title}</span>
            {snapshot.activeMilestone.description && (
              <span className="text-amber-100/80">— {snapshot.activeMilestone.description}</span>
            )}
          </div>
        </div>
      )}

      {/* 左下角：当前仓库活跃文件类型配色图例 */}
      {!isRecording && snapshot.topExtensions.length > 0 && (
        <div className="pointer-events-none absolute bottom-6 left-5 hidden flex-col gap-1.5 rounded-xl border border-slate-800/70 bg-slate-950/65 px-3 py-2.5 backdrop-blur-md lg:flex">
          <span className="font-mono text-[10px] tracking-wider text-slate-500 uppercase">
            File Types
          </span>
          <div className="flex flex-col gap-1">
            {snapshot.topExtensions.map((item) => (
              <div
                key={item.ext}
                className="flex items-center justify-between gap-4 font-mono text-[11px]"
              >
                <span className="flex items-center gap-1.5 text-slate-300">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: item.color,
                      boxShadow: `0 0 6px ${item.color}`,
                    }}
                  />
                  {item.ext === 'other' ? 'other' : `.${item.ext}`}
                </span>
                <span className="text-slate-500">{item.count}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 底部：实时提交字幕 + 极简播放控制条 */}
      <div className="absolute right-6 bottom-6 left-6 mx-auto flex max-w-3xl flex-col gap-3">
        {/* 当前 Commit 字幕 */}
        <div className="pointer-events-none flex min-h-6 items-center justify-center gap-2 text-center text-xs">
          {!isRecording && snapshot.currentCommit && (
            <>
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: currentAuthor?.color ?? '#38bdf8' }}
              />
              <span className="font-medium text-slate-200">
                {currentAuthor?.name ?? snapshot.currentCommit.authorId}
              </span>
              <span className="truncate font-mono text-slate-400">
                {snapshot.currentCommit.message}
              </span>
            </>
          )}
        </div>

        {/* 播放控制台（含里程碑高光标记点与单步控制） */}
        <TimelineBar
          isPlaying={snapshot.isPlaying}
          speed={snapshot.speed}
          commitIndex={snapshot.commitIndex}
          commits={dataset.commits}
          milestones={dataset.milestones}
          onTogglePlay={() => engineRef.current?.togglePlay()}
          onRestart={() => engineRef.current?.restart()}
          onStepCommit={(delta) => engineRef.current?.stepCommit(delta)}
          onSeekToCommit={(index) => engineRef.current?.seekToCommit(index)}
          onSetSpeed={(s) => engineRef.current?.setSpeed(s)}
        />
      </div>

      {/* 节点模糊搜索快捷面板 */}
      <NodeSearchPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        searchNodes={handleSearchNodes}
        onSelectNode={(nodeId) => engineRef.current?.focusNode(nodeId)}
        nodeCountSignature={snapshot.fileCount + snapshot.dirCount}
      />

      {/* GitHub 仓库加载弹窗 */}
      <RepoLoaderModal
        open={loaderOpen}
        currentRepoFullName={dataset.repo.fullName}
        isMockMode={isMockMode}
        onClose={() => setLoaderOpen(false)}
        onSelectMock={handleSelectMock}
        onSelectOfflineDemo={handleSelectOfflineDemo}
        onLoadedDataset={handleLoadedDataset}
      />
    </div>
  );
}


