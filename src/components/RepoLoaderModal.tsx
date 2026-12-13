import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Database,
  FileUp,
  Github,
  HardDriveDownload,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { RepoDataset } from '../types/repo';
import {
  GIT_LOG_EXPORT_COMMAND,
  parseLocalRepoText,
} from '../services/gitLogParser';
import {
  GitHubApiError,
  clearRepoCache,
  fetchGitHubRepoDataset,
  getSavedGitHubToken,
  saveGitHubToken,
  type FetchRepoProgress,
  type RateLimitInfo,
} from '../services/github';
import {
  fetchOfflineDemoManifest,
  loadOfflineDemoDataset,
  type OfflineDemoEntry,
} from '../services/offlineDemos';

function formatStars(stars: number): string {
  if (stars >= 1000) return `${(stars / 1000).toFixed(1)}k`;
  return String(stars);
}

interface RepoLoaderModalProps {
  open: boolean;
  currentRepoFullName: string;
  isMockMode: boolean;
  onClose: () => void;
  onSelectMock: () => void;
  onSelectOfflineDemo: (dataset: RepoDataset, slug?: string) => void;
  onSelectLocalDataset: (dataset: RepoDataset) => void;
  onLoadedDataset: (
    dataset: RepoDataset,
    meta: { fromCache: boolean; rateLimit: RateLimitInfo; limit: number }
  ) => void;
}

export function RepoLoaderModal({
  open,
  currentRepoFullName,
  isMockMode,
  onClose,
  onSelectMock,
  onSelectOfflineDemo,
  onSelectLocalDataset,
  onLoadedDataset,
}: RepoLoaderModalProps) {
  const [activeTab, setActiveTab] = useState<'github' | 'local'>('github');
  const [repoInput, setRepoInput] = useState(isMockMode ? '' : currentRepoFullName);
  const [token, setToken] = useState(() => getSavedGitHubToken());
  const [showTokenField, setShowTokenField] = useState(false);
  const [commitLimit, setCommitLimit] = useState(() => (getSavedGitHubToken() ? 50 : 25));

  const [localRepoName, setLocalRepoName] = useState('local/my-project');
  const [localLogText, setLocalLogText] = useState('');
  const [copiedCmd, setCopiedCmd] = useState(false);

  const [offlineDemos, setOfflineDemos] = useState<OfflineDemoEntry[]>([]);
  const [loadingOfflineSlug, setLoadingOfflineSlug] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<FetchRepoProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cacheClearedHint, setCacheClearedHint] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      if (!isMockMode && currentRepoFullName) {
        setRepoInput(currentRepoFullName);
      }
      let active = true;
      void fetchOfflineDemoManifest().then((entries) => {
        if (active) setOfflineDemos(entries);
      });
      return () => {
        active = false;
      };
    }

    abortRef.current?.abort();
    setLoading(false);
    setLoadingOfflineSlug(null);
    setError(null);
    setProgress(null);
  }, [currentRepoFullName, isMockMode, open]);

  if (!open) return null;

  const isBusy = loading || loadingOfflineSlug !== null;

  const handleSelectOffline = async (entry: OfflineDemoEntry) => {
    setError(null);
    setLoadingOfflineSlug(entry.slug);
    try {
      const dataset = await loadOfflineDemoDataset(entry);
      onSelectOfflineDemo(dataset, entry.slug);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load offline repository.');
    } finally {
      setLoadingOfflineSlug(null);
    }
  };

  const handleLoad = async (targetRepo?: string, forceRefresh = false) => {
    const query = (targetRepo ?? repoInput).trim();
    if (!query) {
      setError('Please enter a GitHub repository, e.g. pmndrs/zustand');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    saveGitHubToken(token);
    setLoading(true);
    setError(null);
    setProgress({
      phase: 'meta',
      loaded: 0,
      total: commitLimit,
      message: 'Connecting to GitHub API...',
    });

    try {
      const result = await fetchGitHubRepoDataset(query, {
        token,
        limit: commitLimit,
        forceRefresh,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
      });
      onLoadedDataset(result.dataset, {
        fromCache: result.fromCache,
        rateLimit: result.rateLimit,
        limit: commitLimit,
      });
      onClose();
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof GitHubApiError) {
        setError(err.message);
        if (err.status === 403 || err.status === 429 || err.status === 401) {
          setShowTokenField(true);
        }
      } else {
        setError(err instanceof Error ? err.message : 'Failed to fetch repository. Please check your network connection.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleClearCache = () => {
    clearRepoCache();
    setCacheClearedHint(true);
    setTimeout(() => setCacheClearedHint(false), 2000);
  };

  const handleCopyGitCommand = async () => {
    try {
      await navigator.clipboard.writeText(GIT_LOG_EXPORT_COMMAND);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleParseLocalText = (text: string, fallbackName?: string) => {
    setError(null);
    try {
      const dataset = parseLocalRepoText(text, fallbackName || localRepoName);
      onSelectLocalDataset(dataset);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse local log.');
    }
  };

  const handleLocalFileChange = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      handleParseLocalText(text, file.name);
    } catch {
      setError('Failed to read local file. Please ensure it is a UTF-8 text file.');
    }
  };

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.loaded / progress.total) * 100))
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#0a101f] p-5 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 标题栏 */}
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Github className="h-5 w-5 text-cyan-400" />
            <h2 className="text-base font-semibold text-white">Switch or Import Repository</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 双模式标签页：GitHub / 离线快照 vs 本地私有仓库 Git 日志 */}
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-900/90 p-1 text-xs">
          <button
            type="button"
            onClick={() => {
              setActiveTab('github');
              setError(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-medium transition ${
              activeTab === 'github'
                ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/35'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Github className="h-3.5 w-3.5" />
            GitHub & Offline
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('local');
              setError(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-medium transition ${
              activeTab === 'local'
                ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/35'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            Local / Private Repo
          </button>
        </div>

        {activeTab === 'local' ? (
          <div className="flex flex-col gap-3">
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
              <div className="mb-1.5 flex items-center justify-between text-xs text-emerald-200">
                <span className="font-medium">1. Run this command in any local repo root</span>
                <button
                  type="button"
                  onClick={() => void handleCopyGitCommand()}
                  className="flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-200 transition hover:bg-emerald-500/25"
                >
                  {copiedCmd ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedCmd ? 'Copied' : 'Copy command'}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-slate-950/90 p-2 font-mono text-[11px] text-slate-300">
                {GIT_LOG_EXPORT_COMMAND}
              </pre>
              <p className="mt-1.5 text-[11px] text-slate-400">
                100% parsed locally in your browser with zero uploads and no rate limits — ideal for private repos.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={localRepoName}
                onChange={(e) => setLocalRepoName(e.target.value)}
                placeholder="Display name, e.g. team/core-service"
                className="flex-1 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
              />
              <input
                ref={fileInputRef}
                type="file"
                accept=".log,.txt,.json"
                className="hidden"
                onChange={(e) => void handleLocalFileChange(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25"
              >
                <FileUp className="h-3.5 w-3.5" />
                Choose .log / .json
              </button>
            </div>

            <textarea
              rows={4}
              value={localLogText}
              onChange={(e) => setLocalLogText(e.target.value)}
              placeholder="Or paste your repo.log contents here and click below to generate the documentary..."
              className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 p-2.5 font-mono text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => handleParseLocalText(localLogText)}
              className="w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              Parse & Play Now
            </button>
          </div>
        ) : (
          <>
            {/* 搜索输入框 */}
            <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleLoad();
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="owner/repo or full GitHub URL"
              disabled={loading}
              className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 py-2.5 pr-3 pl-9 font-mono text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none disabled:opacity-60"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Render'}
          </button>
        </form>

        {/* 提交数量与强制刷新 */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <span>Commits</span>
            {[15, 25, 50, 80].map((n) => (
              <button
                key={n}
                type="button"
                disabled={loading}
                onClick={() => setCommitLimit(n)}
                className={`rounded-md px-2 py-0.5 font-mono transition ${
                  commitLimit === n
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                {n}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {repoInput.trim() && !loading && (
              <button
                type="button"
                onClick={() => void handleLoad(repoInput, true)}
                className="flex items-center gap-1 rounded-md px-2 py-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
                title="Bypass local cache and re-fetch"
              >
                <RefreshCw className="h-3 w-3" />
                Refresh
              </button>
            )}
            <button
              type="button"
              onClick={handleClearCache}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
              title="Clear localStorage repo cache"
            >
              <Trash2 className="h-3 w-3" />
              {cacheClearedHint ? 'Cleared' : 'Clear cache'}
            </button>
          </div>
        </div>

        {/* 可选 GitHub Token 折叠区 */}
        <div className="mt-3 rounded-xl border border-slate-800/80 bg-slate-900/50 p-3">
          <button
            type="button"
            onClick={() => setShowTokenField((v) => !v)}
            className="flex w-full items-center justify-between text-xs text-slate-300"
          >
            <span className="flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-amber-400" />
              GitHub Token (optional, unlocks 5,000 req/hr)
              {token.trim() && (
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                  Configured
                </span>
              )}
            </span>
            <span className="text-slate-500">{showTokenField ? 'Hide' : 'Expand'}</span>
          </button>

          {showTokenField && (
            <div className="mt-2.5 flex flex-col gap-1.5">
              <input
                type="password"
                value={token}
                onChange={(e) => {
                  setToken(e.target.value);
                  saveGitHubToken(e.target.value);
                }}
                placeholder="ghp_... or github_pat_... (stored locally in browser only)"
                className="w-full rounded-lg border border-slate-700/80 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-200 placeholder:text-slate-600 focus:border-cyan-400 focus:outline-none"
              />
              <p className="text-[11px] text-slate-500">
                No write scopes needed for public repos. Your token connects directly to the GitHub API and is never sent to any third-party server.
              </p>
            </div>
          )}
        </div>

        {/* 加载进度 */}
        {loading && progress && (
          <div className="mt-3 rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3">
            <div className="mb-1.5 flex items-center justify-between text-xs text-cyan-200">
              <span>{progress.message}</span>
              <span className="font-mono">{pct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-cyan-400 transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        {/* 错误提示 */}
        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* 快捷选择：0 API 消耗离线开源仓库 + 内置演示 */}
        <div className="mt-4 border-t border-slate-800/80 pt-3">
          <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5 text-emerald-300">
              <HardDriveDownload className="h-3.5 w-3.5" />
              Offline Demo Repos (0 API cost · Instant)
            </span>
            <span className="flex items-center gap-1 text-slate-500">
              <Database className="h-3 w-3" />
              6h live cache
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {offlineDemos.map((entry) => {
              const isCurrent = !isMockMode && currentRepoFullName === entry.fullName;
              const isEntryLoading = loadingOfflineSlug === entry.slug;
              return (
                <button
                  key={entry.slug}
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSelectOffline(entry)}
                  className={`flex flex-col items-start gap-1 rounded-xl border px-3 py-2 text-left transition disabled:opacity-50 ${
                    isCurrent
                      ? 'border-emerald-400/60 bg-emerald-500/15'
                      : 'border-slate-800 bg-slate-900/70 hover:border-emerald-500/40 hover:bg-slate-800/80'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="truncate font-mono text-xs font-medium text-slate-100">
                      {entry.fullName}
                    </span>
                    {isEntryLoading ? (
                      <Loader2 className="h-3 w-3 shrink-0 animate-spin text-emerald-300" />
                    ) : (
                      <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                        OFFLINE
                      </span>
                    )}
                  </div>
                  <span className="line-clamp-1 text-[11px] text-slate-400">{entry.tag}</span>
                  <div className="flex items-center gap-2 font-mono text-[10px] text-slate-500">
                    {entry.stars > 0 && (
                      <span className="flex items-center gap-0.5">
                        <Star className="h-2.5 w-2.5 text-amber-400/80" />
                        {formatStars(entry.stars)}
                      </span>
                    )}
                    <span>{entry.commitCount} commits</span>
                  </div>
                </button>
              );
            })}

            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                onSelectMock();
                onClose();
              }}
              className={`flex flex-col items-start justify-between gap-1 rounded-xl border px-3 py-2 text-left transition disabled:opacity-50 ${
                isMockMode
                  ? 'border-cyan-400/60 bg-cyan-500/15'
                  : 'border-cyan-500/25 bg-cyan-500/10 hover:border-cyan-400/60'
              }`}
            >
              <span className="flex items-center gap-1 font-mono text-xs font-medium text-cyan-300">
                <Sparkles className="h-3 w-3" />
                Built-in Demo
              </span>
              <span className="text-[11px] text-slate-400">nebula-labs/aurora-ui</span>
              <span className="font-mono text-[10px] text-slate-500">0 API cost · Built-in</span>
            </button>
          </div>
        </div>
          </>
        )}
      </div>
    </div>
  );
}
