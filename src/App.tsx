import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Camera,
  Check,
  Clapperboard,
  Copy,
  Crosshair,
  ExternalLink,
  FileCode2,
  Film,
  Flame,
  Folder,
  FolderTree,
  GitCommitHorizontal,
  Github,
  Search,
  Sparkles,
  Square,
  Tag,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GourceSoundEngine } from './audio/soundEngine';
import { InsightsDrawer } from './components/InsightsDrawer';
import { NodeSearchPalette } from './components/NodeSearchPalette';
import { RepoLoaderModal } from './components/RepoLoaderModal';
import { TimelineBar } from './components/TimelineBar';
import { MOCK_REPO_DATASET } from './data/mockDemo';
import { GourceEngine, type AnalysisMode, type EngineSnapshot } from './engine/GourceEngine';
import { resolveDatasetMilestones } from './engine/milestones';
import { THEME_LIST, isValidThemeId, type VisualThemeId } from './engine/themes';
import {
  CanvasWebmRecorder,
  buildWebmFilename,
  downloadWebmBlob,
  formatBytes,
  isWebmRecordingSupported,
} from './recorder/webmRecorder';
import { parseLocalRepoText } from './services/gitLogParser';
import {
  fetchGitHubRepoDataset,
  getCachedRepoDataset,
  getSavedGitHubToken,
  parseRepoInput,
  type RateLimitInfo,
} from './services/github';
import {
  fetchOfflineDemoManifest,
  loadOfflineDemoByFile,
  loadOfflineDemoDataset,
} from './services/offlineDemos';
import type { RepoDataset } from './types/repo';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GourceEngine | null>(null);
  const soundEngineRef = useRef<GourceSoundEngine | null>(null);
  const recorderRef = useRef<CanvasWebmRecorder | null>(null);
  const autoStopTimerRef = useRef<number | null>(null);
  const clipStopTimerRef = useRef<number | null>(null);
  const recordingTargetSecRef = useRef<number | null>(null);
  const stopRecordingRef = useRef<() => Promise<void>>(async () => {});

  const [dataset, setDataset] = useState<RepoDataset>(MOCK_REPO_DATASET);
  const [isMockMode, setIsMockMode] = useState(true);
  const [sourceBadge, setSourceBadge] = useState<'DEMO' | 'OFFLINE' | 'LOCAL' | 'LIVE' | 'CACHE'>('DEMO');
  const [rateLimit, setRateLimit] = useState<RateLimitInfo | null>(null);
  const [loaderOpen, setLoaderOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [isDragOverFile, setIsDragOverFile] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingRestarted, setRecordingRestarted] = useState(false);
  const [recordingTargetSec, setRecordingTargetSec] = useState<number | null>(null);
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
    topAuthors: [],
    topHotspots: [],
    theme: 'nebula',
    analysisMode: 'language',
    highlightedAuthorId: null,
    directorMode: true,
    directorActive: false,
    fileCount: 0,
    dirCount: 0,
    authorCount: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const soundEngine = new GourceSoundEngine();
    soundEngineRef.current = soundEngine;

    const unlockAudio = () => {
      soundEngine.unlock();
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });

    const engine = new GourceEngine(canvas, {
      onSnapshot: (next) => setSnapshot(next),
      onCommitVisualized: (event) => soundEngine.playCommitSound(event),
      getAudioSpectrum: (out) => soundEngine.getSpectrum(out),
      baseCommitsPerSecond: 1.4,
    });
    engineRef.current = engine;

    const handleResize = () => {
      engine.resize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    // 支持 URL 参数直达：?demo=zustand、?repo=owner/repo、?theme=matrix|solar
    // 无参数时默认自动加载并播放 public/demos/zustand.json，失败时回退内置演示剧本
    const params = new URLSearchParams(window.location.search);
    const demoSlug = params.get('demo')?.trim().toLowerCase();
    const repoParam = params.get('repo')?.trim();
    const themeParam = params.get('theme')?.trim().toLowerCase();
    if (isValidThemeId(themeParam)) {
      engine.setTheme(themeParam);
    }
    const controller = new AbortController();

    const fallbackToMock = () => {
      if (controller.signal.aborted) return;
      setDataset(MOCK_REPO_DATASET);
      setIsMockMode(true);
      setSourceBadge('DEMO');
      engine.loadDataset(MOCK_REPO_DATASET, true);
    };

    const loadDefaultOfflineZustand = async () => {
      try {
        const nextDataset = await loadOfflineDemoByFile('zustand.json');
        if (controller.signal.aborted) return;
        setDataset(nextDataset);
        setIsMockMode(false);
        setSourceBadge('OFFLINE');
        engine.loadDataset(nextDataset, true);
      } catch {
        fallbackToMock();
      }
    };

    if (demoSlug) {
      void (async () => {
        try {
          const demos = await fetchOfflineDemoManifest();
          const matched = demos.find((d) => d.slug.toLowerCase() === demoSlug);
          if (!matched) {
            await loadDefaultOfflineZustand();
            return;
          }
          const nextDataset = await loadOfflineDemoDataset(matched);
          if (controller.signal.aborted) return;
          setDataset(nextDataset);
          setIsMockMode(false);
          setSourceBadge('OFFLINE');
          engine.loadDataset(nextDataset, true);
        } catch {
          await loadDefaultOfflineZustand();
        }
      })();
    } else if (repoParam) {
      const parsed = parseRepoInput(repoParam);
      const savedToken = getSavedGitHubToken();
      const rawLimit = Number(params.get('limit'));
      const resolvedLimit =
        Number.isFinite(rawLimit) && rawLimit > 0
          ? Math.max(5, Math.min(100, Math.round(rawLimit)))
          : savedToken
            ? 50
            : 25;

      // 优先同步命中 localStorage 缓存：刷新页面零网络请求、秒开恢复
      const cachedDataset = parsed
        ? getCachedRepoDataset(parsed.owner, parsed.repo, resolvedLimit)
        : null;

      if (cachedDataset) {
        setDataset(cachedDataset);
        setIsMockMode(false);
        setSourceBadge('CACHE');
        engine.loadDataset(cachedDataset, true);
      } else {
        // 未命中缓存时先播离线默认数据避免黑屏等待，拉取完成后无缝切换
        void loadDefaultOfflineZustand();
        void (async () => {
          try {
            const result = await fetchGitHubRepoDataset(repoParam, {
              token: savedToken,
              limit: resolvedLimit,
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
            // 拉取失败时保持已播出的默认离线演示，不阻塞首屏
          }
        })();
      }
    } else {
      void loadDefaultOfflineZustand();
    }

    return () => {
      controller.abort();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      if (autoStopTimerRef.current !== null) {
        window.clearTimeout(autoStopTimerRef.current);
      }
      if (clipStopTimerRef.current !== null) {
        window.clearTimeout(clipStopTimerRef.current);
      }
      recorderRef.current?.cancel();
      recorderRef.current = null;
      soundEngine.destroy();
      soundEngineRef.current = null;
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  const handleToggleSound = useCallback(() => {
    const sound = soundEngineRef.current;
    if (!sound) return;
    const nextMuted = sound.toggleMuted();
    setSoundMuted(nextMuted);
  }, []);

  const handleSelectTheme = useCallback((themeId: VisualThemeId) => {
    engineRef.current?.setTheme(themeId);
  }, []);

  const handleCycleTheme = useCallback(() => {
    const idx = THEME_LIST.findIndex((t) => t.id === snapshot.theme);
    const next = THEME_LIST[(idx + 1) % THEME_LIST.length];
    engineRef.current?.setTheme(next.id);
  }, [snapshot.theme]);

  const handleToggleDirector = useCallback(() => {
    engineRef.current?.toggleDirectorMode();
  }, []);

  const showRecordNotice = useCallback((type: 'success' | 'error', text: string) => {
    setRecordNotice({ type, text });
    window.setTimeout(() => {
      setRecordNotice((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  const syncUrlParams = useCallback((next: { repo?: string; limit?: number; demo?: string }) => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('repo');
      url.searchParams.delete('limit');
      url.searchParams.delete('demo');
      if (next.repo) {
        url.searchParams.set('repo', next.repo);
        if (next.limit) {
          url.searchParams.set('limit', String(next.limit));
        }
      } else if (next.demo) {
        url.searchParams.set('demo', next.demo);
      }
      window.history.replaceState(null, '', url.toString());
    } catch {
      // 忽略异常环境下的 history 操作
    }
  }, []);

  const stopRecordingAndDownload = useCallback(async () => {
    if (autoStopTimerRef.current !== null) {
      window.clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }
    if (clipStopTimerRef.current !== null) {
      window.clearTimeout(clipStopTimerRef.current);
      clipStopTimerRef.current = null;
    }

    const recorder = recorderRef.current;
    if (!recorder || !recorder.isRecording) return;

    const targetSec = recordingTargetSecRef.current;
    recordingTargetSecRef.current = null;
    engineRef.current?.setRecordingOverlay(false);
    setIsRecording(false);
    setRecordingRestarted(false);
    setRecordingTargetSec(null);

    try {
      const blob = await recorder.stop();
      const baseName = buildWebmFilename(dataset.repo.fullName);
      const filename =
        targetSec !== null ? baseName.replace(/\.webm$/i, `-${targetSec}s-clip.webm`) : baseName;
      downloadWebmBlob(blob, filename);
      showRecordNotice('success', `Exported ${filename} (${formatBytes(blob.size)})`);
    } catch (err) {
      showRecordNotice('error', err instanceof Error ? err.message : 'Failed to export video. Please try again.');
    }
  }, [dataset.repo.fullName, showRecordNotice]);

  useEffect(() => {
    stopRecordingRef.current = stopRecordingAndDownload;
  }, [stopRecordingAndDownload]);

  const startWebmRecording = useCallback(
    (durationSec?: number) => {
      const canvas = canvasRef.current;
      const engine = engineRef.current;
      if (!canvas || !engine) return;

      if (!isWebmRecordingSupported()) {
        showRecordNotice(
          'error',
          'Canvas recording is not supported in this browser. Please use the latest Chrome, Edge, or Firefox.'
        );
        return;
      }

      if (!recorderRef.current) {
        recorderRef.current = new CanvasWebmRecorder();
      }

      try {
        if (clipStopTimerRef.current !== null) {
          window.clearTimeout(clipStopTimerRef.current);
          clipStopTimerRef.current = null;
        }

        // 如果已播完则从头重播；如果暂停则自动开始播放，保证录到完整动态画面
        const willRestart =
          snapshot.totalCommits > 0 && snapshot.commitIndex >= snapshot.totalCommits - 1;
        if (willRestart) {
          engine.restart();
        } else if (!snapshot.isPlaying) {
          engine.play();
        }

        engine.setRecordingOverlay(true);
        const audioStream = soundMuted ? null : soundEngineRef.current?.getRecordingStream() ?? null;
        recorderRef.current.start(canvas, {
          fps: 60,
          videoBitsPerSecond: 6_000_000,
          audioStream,
          onError: (err) => {
            if (clipStopTimerRef.current !== null) {
              window.clearTimeout(clipStopTimerRef.current);
              clipStopTimerRef.current = null;
            }
            recordingTargetSecRef.current = null;
            engine.setRecordingOverlay(false);
            setIsRecording(false);
            setRecordingRestarted(false);
            setRecordingTargetSec(null);
            showRecordNotice('error', err.message);
          },
        });

        const targetSec = durationSec ?? null;
        recordingTargetSecRef.current = targetSec;
        setRecordingTargetSec(targetSec);
        setRecordingRestarted(willRestart);
        setRecordingSeconds(0);
        setIsRecording(true);

        if (targetSec !== null) {
          clipStopTimerRef.current = window.setTimeout(() => {
            clipStopTimerRef.current = null;
            void stopRecordingRef.current();
          }, targetSec * 1000);
        }
      } catch (err) {
        recordingTargetSecRef.current = null;
        engine.setRecordingOverlay(false);
        setIsRecording(false);
        setRecordingRestarted(false);
        setRecordingTargetSec(null);
        showRecordNotice('error', err instanceof Error ? err.message : 'Unable to start recording.');
      }
    },
    [showRecordNotice, snapshot.commitIndex, snapshot.isPlaying, snapshot.totalCommits, soundMuted]
  );

  // 录制计时器
  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  // 录制期间如果自然播放到最后一条 Commit，保留 3.4 秒以完整收录片尾致谢与 Top 贡献者榜单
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
      }, 3400);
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
        if (e.key.toLowerCase() === 'm') {
          e.preventDefault();
          handleToggleSound();
          return;
        }
        if (e.key.toLowerCase() === 't') {
          e.preventDefault();
          handleCycleTheme();
          return;
        }
        if (e.key.toLowerCase() === 'd') {
          e.preventDefault();
          handleToggleDirector();
          return;
        }
        if (e.key.toLowerCase() === 'r') {
          e.preventDefault();
          engineRef.current?.restart();
          return;
        }
        if (e.key.toLowerCase() === 'i') {
          e.preventDefault();
          setInsightsOpen((prev) => !prev);
          return;
        }
        if (e.key.toLowerCase() === 'v') {
          e.preventDefault();
          engineRef.current?.cycleAnalysisMode();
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
  }, [handleCycleTheme, handleToggleDirector, handleToggleSound, loaderOpen, searchOpen]);

  const handleSearchNodes = useCallback((query: string) => {
    return engineRef.current?.searchNodes(query, 24) ?? [];
  }, []);

  const cancelRecordingIfActive = useCallback(() => {
    if (autoStopTimerRef.current !== null) {
      window.clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }
    if (clipStopTimerRef.current !== null) {
      window.clearTimeout(clipStopTimerRef.current);
      clipStopTimerRef.current = null;
    }
    recordingTargetSecRef.current = null;
    setRecordingTargetSec(null);
    if (recorderRef.current?.isRecording) {
      recorderRef.current.cancel();
      engineRef.current?.setRecordingOverlay(false);
      setIsRecording(false);
      setRecordingRestarted(false);
    }
  }, []);

  const handleLoadedDataset = (
    nextDataset: RepoDataset,
    meta: { fromCache: boolean; rateLimit: RateLimitInfo; limit: number }
  ) => {
    cancelRecordingIfActive();
    setDataset(nextDataset);
    setIsMockMode(false);
    setSourceBadge(meta.fromCache ? 'CACHE' : 'LIVE');
    if (meta.rateLimit.remaining !== null) {
      setRateLimit(meta.rateLimit);
    }
    syncUrlParams({ repo: nextDataset.repo.fullName, limit: meta.limit });
    engineRef.current?.loadDataset(nextDataset, true);
  };

  const handleSelectMock = () => {
    cancelRecordingIfActive();
    setDataset(MOCK_REPO_DATASET);
    setIsMockMode(true);
    setSourceBadge('DEMO');
    syncUrlParams({});
    engineRef.current?.loadDataset(MOCK_REPO_DATASET, true);
  };

  const handleSelectOfflineDemo = (nextDataset: RepoDataset, slug?: string) => {
    cancelRecordingIfActive();
    setDataset(nextDataset);
    setIsMockMode(false);
    setSourceBadge('OFFLINE');
    syncUrlParams(slug ? { demo: slug } : {});
    engineRef.current?.loadDataset(nextDataset, true);
  };

  const handleSelectLocalDataset = (nextDataset: RepoDataset) => {
    cancelRecordingIfActive();
    setDataset(nextDataset);
    setIsMockMode(true);
    setSourceBadge('LOCAL');
    syncUrlParams({});
    engineRef.current?.loadDataset(nextDataset, true);
    showRecordNotice(
      'success',
      `Parsed ${nextDataset.repo.fullName} locally (${nextDataset.commits.length} commits, zero upload)`
    );
  };

  const handleCapturePng = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    try {
      const blob = await engine.captureSnapshotPng();
      const filename = buildWebmFilename(dataset.repo.fullName).replace(/\.webm$/i, '.png');
      downloadWebmBlob(blob, filename);
      showRecordNotice('success', `Saved HD snapshot ${filename} (${formatBytes(blob.size)})`);
    } catch (err) {
      showRecordNotice('error', err instanceof Error ? err.message : 'Failed to save PNG snapshot.');
    }
  }, [dataset.repo.fullName, showRecordNotice]);

  const handleChangeAnalysisMode = useCallback((mode: AnalysisMode) => {
    engineRef.current?.setAnalysisMode(mode);
  }, []);

  const handleCanvasDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOverFile(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseLocalRepoText(text, file.name);
      handleSelectLocalDataset(parsed);
    } catch (err) {
      showRecordNotice(
        'error',
        err instanceof Error ? err.message : 'Failed to parse dropped file. Please drop a git log or RepoDataset .json.'
      );
    }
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

  const resolvedMilestones = useMemo(() => resolveDatasetMilestones(dataset), [dataset]);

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
    <div
      className="relative h-screen w-screen overflow-hidden bg-[#050811] text-slate-100 select-none"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDragOverFile) setIsDragOverFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragOverFile(false);
      }}
      onDrop={(e) => void handleCanvasDrop(e)}
    >
      {/* 拖入本地 .log / .json 文件时的悬浮引导层 */}
      {isDragOverFile && (
        <div className="pointer-events-none fixed inset-4 z-50 flex flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-emerald-400/80 bg-slate-950/80 backdrop-blur-sm">
          <span className="font-mono text-base font-semibold text-emerald-300">
            Drop to parse Git log / JSON snapshot locally
          </span>
          <span className="text-xs text-slate-400">
            100% offline in-browser · Zero data upload · Private repos supported
          </span>
        </div>
      )}

      {/* 核心 Canvas 演化画布 */}
      <canvas ref={canvasRef} className="block h-full w-full cursor-grab active:cursor-grabbing" />

      {/* 顶部统一响应式栏：左侧仓库元信息/状态提示 + 右侧工具栏（避免窄屏重叠） */}
      <div className="pointer-events-none absolute inset-x-4 top-4 z-10 flex flex-col gap-2.5 sm:inset-x-5 sm:top-5 lg:flex-row lg:items-start lg:justify-between lg:gap-4">
        {/* 左侧：仓库元信息、Demo 引导与实时统计（录制时由 Canvas 内嵌字幕层绘制，避免画面重影） */}
        <div className="flex min-w-0 flex-col gap-2">
          {!isRecording && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="shrink-0 rounded-md border border-cyan-400/30 bg-cyan-400/10 px-2 py-0.5 text-[11px] font-semibold tracking-wider text-cyan-300">
                  GOURCE WEB
                </span>
                <span className="truncate font-mono text-sm font-medium text-slate-200">
                  {sourceBadge === 'OFFLINE' || sourceBadge === 'DEMO'
                    ? `Demo: ${dataset.repo.fullName}`
                    : dataset.repo.fullName}
                </span>
                <button
                  type="button"
                  onClick={() => setLoaderOpen(true)}
                  title={
                    sourceBadge === 'OFFLINE'
                      ? 'Viewing pre-loaded demo snapshot (0 GitHub API usage) — click to paste your own GitHub repo or drop a local git log'
                      : sourceBadge === 'DEMO'
                        ? 'Viewing built-in sample repo (0 API usage) — click to paste your own GitHub repo'
                        : sourceBadge === 'LOCAL'
                          ? 'Parsed locally in your browser (zero upload) — click to load another repo'
                          : sourceBadge === 'LIVE'
                            ? 'Fetched live from GitHub API — click to switch repo'
                            : 'Loaded from 6h browser cache — click to switch or refresh repo'
                  }
                  className={`pointer-events-auto shrink-0 cursor-pointer rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition ${
                    sourceBadge === 'LIVE' || sourceBadge === 'LOCAL'
                      ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                      : sourceBadge === 'OFFLINE' || sourceBadge === 'DEMO'
                        ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200 hover:border-cyan-300 hover:bg-cyan-500/25'
                        : 'border-amber-500/30 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                  }`}
                >
                  {sourceBadge === 'OFFLINE' || sourceBadge === 'DEMO'
                    ? 'Try your repo →'
                    : sourceBadge === 'LOCAL'
                      ? 'LOCAL GIT LOG'
                      : sourceBadge === 'LIVE'
                        ? 'LIVE GITHUB'
                        : 'CACHED GITHUB'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 font-mono text-xs text-slate-400">
                <span className="text-sm font-semibold tracking-wider text-white sm:text-base">
                  {displayDate}
                </span>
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
                  <span className="hidden text-[11px] text-slate-500 sm:inline">
                    API {rateLimit.remaining}/{rateLimit.limit ?? '?'}
                  </span>
                )}
              </div>
            </>
          )}

          {/* 录制状态或导出结果提示（跟随文档流，不与顶栏重叠） */}
          {(isRecording || recordNotice) && (
            <div className="max-w-xl">
              {isRecording ? (
                <div className="inline-flex items-center gap-2.5 rounded-xl border border-rose-400/50 bg-rose-950/85 px-3.5 py-2 text-xs text-rose-100 shadow-lg shadow-rose-950/50 backdrop-blur-md">
                  <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-rose-400" />
                  <span>
                    <strong className="font-mono font-semibold text-rose-200">REC</strong>
                    {' · '}
                    {recordingTargetSec !== null
                      ? `Recording ${recordingTargetSec}s highlight clip — auto-downloads in ${Math.max(0, recordingTargetSec - recordingSeconds)}s, or click Stop anytime`
                      : recordingRestarted
                        ? 'Recording from Commit #1 — .webm auto-downloads when playback ends, or click Stop anytime'
                        : 'Recording 60fps .webm — file auto-downloads when playback ends, or click Stop anytime'}
                  </span>
                </div>
              ) : recordNotice ? (
                <div
                  className={`inline-block rounded-lg border px-3 py-1.5 text-xs backdrop-blur-md ${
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
        </div>

        {/* 右侧：窄屏精简工具栏，大屏完整展开 */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 sm:gap-2 lg:shrink-0 lg:justify-end">
          {/* 3 套视觉风格一键切换（超宽屏直接展示，窄屏可用快捷键 T） */}
          <div
            className="hidden items-center gap-0.5 rounded-lg border border-slate-700/70 bg-slate-900/75 p-0.5 backdrop-blur-md xl:flex"
            title="Switch visual theme (T)"
          >
            {THEME_LIST.map((item) => {
              const active = snapshot.theme === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTheme(item.id)}
                  className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'bg-slate-800 text-white shadow-xs'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title={`${item.label} (${item.shortLabel})`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: item.swatch,
                      boxShadow: active ? `0 0 8px ${item.swatch}` : 'none',
                    }}
                  />
                  <span>{item.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* 自动导演运镜开关 */}
          <button
            type="button"
            onClick={handleToggleDirector}
            className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs backdrop-blur-md transition md:flex ${
              snapshot.directorMode
                ? 'border-amber-400/45 bg-amber-500/15 text-amber-200 hover:border-amber-400 hover:bg-amber-500/25'
                : 'border-slate-700/70 bg-slate-900/70 text-slate-400 hover:border-slate-500 hover:text-slate-200'
            }`}
            title="Cinematic Auto-Director Camera (D): smoothly zooms in on milestones and major commits, then pulls back"
          >
            {snapshot.directorActive && (
              <span className="h-1.5 w-1.5 animate-ping rounded-full bg-amber-300" />
            )}
            <Clapperboard className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">
              {snapshot.directorActive ? 'Close-up' : snapshot.directorMode ? 'Director' : 'Overview'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleToggleSound}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs backdrop-blur-md transition ${
              soundMuted
                ? 'border-slate-700/70 bg-slate-900/70 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                : 'border-purple-400/40 bg-purple-500/15 text-purple-200 hover:border-purple-400 hover:bg-purple-500/25'
            }`}
            title={soundMuted ? 'Enable pentatonic procedural audio (M)' : 'Mute procedural audio (M) · Mixed into .webm recordings'}
          >
            {soundMuted ? (
              <VolumeX className="h-3.5 w-3.5" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-purple-300" />
            )}
            <span className="hidden xl:inline">{soundMuted ? 'Muted' : 'Audio'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="hidden items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/70 px-2.5 py-1.5 text-xs text-slate-200 backdrop-blur-md transition hover:border-cyan-400/50 hover:text-white sm:flex"
            title="Fuzzy search nodes & fly to location (Ctrl+K or /)"
          >
            <Search className="h-3.5 w-3.5 text-cyan-400" />
            <span className="hidden lg:inline">Find File</span>
            <kbd className="hidden rounded border border-slate-700 bg-slate-950/80 px-1 py-0.5 font-mono text-[10px] leading-none text-slate-400 2xl:inline">
              Ctrl K
            </kbd>
          </button>

          {/* 代码库洞察驾驶舱开关（热力图 / 作者领地 / 热点榜） */}
          <button
            type="button"
            onClick={() => setInsightsOpen((prev) => !prev)}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs backdrop-blur-md transition ${
              insightsOpen || snapshot.analysisMode !== 'language' || snapshot.highlightedAuthorId
                ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30'
                : 'border-slate-700/70 bg-slate-900/70 text-slate-200 hover:border-cyan-400/50 hover:text-white'
            }`}
            title="Open Codebase Insights (I): toggle heatmap/ownership, spotlight author territory, and browse hotspots"
          >
            <BarChart3 className="h-3.5 w-3.5 text-cyan-300" />
            <span className="hidden md:inline">
              {snapshot.analysisMode === 'heatmap'
                ? 'Heatmap'
                : snapshot.analysisMode === 'ownership'
                  ? 'Ownership'
                  : 'Insights'}
            </span>
          </button>

          {/* 一键导出高清 PNG 架构快照 */}
          <button
            type="button"
            onClick={() => void handleCapturePng()}
            className="hidden items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/70 px-2.5 py-1.5 text-xs text-slate-200 backdrop-blur-md transition hover:border-cyan-400/50 hover:text-white md:flex"
            title="Save HD PNG architecture snapshot"
          >
            <Camera className="h-3.5 w-3.5 text-sky-300" />
            <span className="hidden 2xl:inline">Snapshot</span>
          </button>

          {!isRecording && (
            <button
              type="button"
              onClick={() => startWebmRecording(15)}
              className="flex items-center gap-1.5 rounded-lg border border-amber-400/45 bg-amber-500/15 px-2.5 py-1.5 text-xs font-medium text-amber-200 backdrop-blur-md transition hover:border-amber-300 hover:bg-amber-500/25 sm:px-3"
              title="Record a 15-second 60fps .webm highlight clip (auto-stops & downloads at 15s)"
            >
              <Film className="h-3.5 w-3.5" />
              <span>15s Clip</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (isRecording) {
                void stopRecordingAndDownload();
              } else {
                startWebmRecording();
              }
            }}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium backdrop-blur-md transition sm:px-3 ${
              isRecording
                ? 'border-rose-400/70 bg-rose-500/25 text-rose-100 hover:bg-rose-500/35'
                : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:border-emerald-400 hover:bg-emerald-500/25'
            }`}
            title={
              isRecording
                ? 'Click to stop & download .webm video (also auto-downloads when finished)'
                : 'Record full 60fps .webm locally — replays from start if finished and auto-downloads when done'
            }
          >
            {isRecording ? (
              <>
                <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
                <Square className="h-3 w-3 fill-current" />
                <span className="font-mono">
                  {recordingTargetSec !== null
                    ? `Stop ${formatDuration(Math.min(recordingSeconds, recordingTargetSec))}/${formatDuration(recordingTargetSec)}`
                    : `Stop ${formatDuration(recordingSeconds)}`}
                </span>
              </>
            ) : (
              <>
                <Video className="h-3.5 w-3.5" />
                <span>Export .webm</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setLoaderOpen(true)}
            className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1.5 text-xs font-medium text-cyan-200 backdrop-blur-md transition hover:border-cyan-400 hover:bg-cyan-500/25 sm:px-3"
          >
            <Github className="h-3.5 w-3.5" />
            Repos
          </button>

          <button
            type="button"
            onClick={() => engineRef.current?.resetCamera()}
            className="hidden items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/70 px-2.5 py-1.5 text-xs text-slate-300 backdrop-blur-md transition hover:border-cyan-400/50 hover:text-white sm:flex"
            title="Reset to automatic camera tracking"
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Auto Cam</span>
          </button>
        </div>
      </div>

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
              title="Clear selection (Esc)"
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
              title="Copy full path"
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
                  <span>Changes</span>
                  <span className="text-slate-200">{selectedNode.touchCount}×</span>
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
                <span>Direct children</span>
                <span className="text-slate-200">{selectedNode.childCount ?? 0}</span>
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
              Refocus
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

      {/* 顶部居中：里程碑高光字幕（按大版本发布 / 代码暴增日区分视觉样式，避开响应式顶栏） */}
      {!isRecording && snapshot.activeMilestone && (
        <div className="pointer-events-none absolute top-24 left-1/2 z-20 max-w-[calc(100vw-2rem)] -translate-x-1/2 sm:top-20">
          {(() => {
            const kind = snapshot.activeMilestone.kind;
            const isBurst = kind === 'burst';
            const isRelease = kind === 'release';
            const pillClass = isBurst
              ? 'border-rose-400/50 bg-rose-950/80 text-rose-100 shadow-rose-500/20'
              : isRelease
                ? 'border-amber-400/50 bg-amber-950/80 text-amber-100 shadow-amber-500/20'
                : 'border-cyan-400/45 bg-slate-950/85 text-cyan-100 shadow-cyan-500/20';
            const tagClass = isBurst
              ? 'bg-rose-500/25 text-rose-200'
              : isRelease
                ? 'bg-amber-500/25 text-amber-200'
                : 'bg-cyan-500/25 text-cyan-200';
            const descClass = isBurst
              ? 'text-rose-200/85'
              : isRelease
                ? 'text-amber-100/85'
                : 'text-cyan-100/85';
            const badgeText = isBurst ? 'SURGE' : isRelease ? 'RELEASE' : 'MILESTONE';
            return (
              <div
                className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs shadow-lg backdrop-blur-md ${pillClass}`}
              >
                {isBurst ? (
                  <Flame className="h-3.5 w-3.5 shrink-0 text-rose-300" />
                ) : isRelease ? (
                  <Tag className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                )}
                <span className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${tagClass}`}>
                  {badgeText}
                </span>
                <span className="shrink-0 font-semibold">{snapshot.activeMilestone.title}</span>
                {snapshot.activeMilestone.description && (
                  <span className={`truncate ${descClass}`}>
                    — {snapshot.activeMilestone.description}
                  </span>
                )}
              </div>
            );
          })()}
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
          milestones={resolvedMilestones}
          onTogglePlay={() => engineRef.current?.togglePlay()}
          onPause={() => engineRef.current?.pause()}
          onPlay={() => engineRef.current?.play()}
          onRestart={() => engineRef.current?.restart()}
          onStepCommit={(delta) => engineRef.current?.stepCommit(delta)}
          onSeekToCommit={(index) => engineRef.current?.seekToCommit(index)}
          onSetSpeed={(s) => engineRef.current?.setSpeed(s)}
        />
      </div>

      {/* 左侧可折叠：代码库洞察驾驶舱（热力图 / 作者领地 / 高频热点） */}
      {!isRecording && (
        <InsightsDrawer
          open={insightsOpen}
          analysisMode={snapshot.analysisMode}
          highlightedAuthorId={snapshot.highlightedAuthorId}
          topAuthors={snapshot.topAuthors}
          topHotspots={snapshot.topHotspots}
          onClose={() => setInsightsOpen(false)}
          onChangeMode={handleChangeAnalysisMode}
          onHighlightAuthor={(authorId) => engineRef.current?.setHighlightedAuthor(authorId)}
          onFocusFile={(nodeId) => engineRef.current?.focusNode(nodeId)}
        />
      )}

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
        onSelectLocalDataset={handleSelectLocalDataset}
        onLoadedDataset={handleLoadedDataset}
      />
    </div>
  );
}


