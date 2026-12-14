import type {
  FileChange,
  FileChangeType,
  RepoAuthor,
  RepoCommit,
  RepoDataset,
  RepoMilestone,
} from '../types/repo';

/** GitHub 官方 API；带用户 Token 的请求始终直连这里，Token 不会经过代理 */
const GITHUB_DIRECT_API_BASE = 'https://api.github.com';
/**
 * 匿名请求使用的 API 根地址。默认走 Cloudflare Worker 代理（服务端 KV 缓存 + 服务端 Token，
 * 额度 5000/小时）；设置 VITE_GITHUB_API_BASE 可覆盖，例如本地调试时直连 https://api.github.com。
 */
const GITHUB_PROXY_API_BASE = 'https://gource-web-proxy.stevemorganai.workers.dev/gh';
const GITHUB_API_BASE = (import.meta.env.VITE_GITHUB_API_BASE?.trim() || GITHUB_PROXY_API_BASE).replace(/\/+$/, '');
const CACHE_PREFIX = 'gource-web:repo-cache:v1:';
const TOKEN_STORAGE_KEY = 'gource-web:github-token';
const DEFAULT_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 小时

const AUTHOR_PALETTE = [
  '#38bdf8',
  '#c084fc',
  '#34d399',
  '#fbbf24',
  '#fb7185',
  '#818cf8',
  '#2dd4bf',
  '#fb923c',
  '#a3e635',
  '#f472b6',
];

export interface RateLimitInfo {
  remaining: number | null;
  limit: number | null;
  resetAt: number | null;
}

export interface FetchRepoProgress {
  phase: 'meta' | 'commits' | 'details' | 'done';
  loaded: number;
  total: number;
  message: string;
}

export interface FetchRepoOptions {
  token?: string;
  /** 拉取最近多少条提交；未传时：无 Token 默认 25，有 Token 默认 50 */
  limit?: number;
  /** 跳过 localStorage 缓存强制重新拉取 */
  forceRefresh?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: FetchRepoProgress) => void;
}

export interface FetchRepoResult {
  dataset: RepoDataset;
  fromCache: boolean;
  rateLimit: RateLimitInfo;
}

export class GitHubApiError extends Error {
  public readonly status: number;
  public readonly rateLimit?: RateLimitInfo;

  constructor(message: string, status: number, rateLimit?: RateLimitInfo) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
    this.rateLimit = rateLimit;
  }
}

interface CachedEntry {
  cachedAt: number;
  dataset: RepoDataset;
}

interface GitHubRepoResponse {
  name: string;
  full_name: string;
  description: string | null;
  stargazers_count: number;
  default_branch: string;
  html_url: string;
  owner: {
    login: string;
  };
}

interface GitHubCommitListItem {
  sha: string;
  commit: {
    message: string;
    author: {
      name: string;
      email?: string;
      date: string;
    } | null;
  };
  author: {
    login: string;
    avatar_url?: string;
  } | null;
}

interface GitHubCommitDetailResponse extends GitHubCommitListItem {
  files?: Array<{
    filename: string;
    previous_filename?: string;
    status: string;
    changes?: number;
  }>;
}

/** 解析用户输入：支持 owner/repo、github.com/owner/repo、完整 URL 及 .git 后缀 */
export function parseRepoInput(raw: string): { owner: string; repo: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const cleaned = trimmed
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');

  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length < 2) return null;

  const [owner, repo] = parts;
  const validPattern = /^[A-Za-z0-9._-]+$/;
  if (!validPattern.test(owner) || !validPattern.test(repo)) {
    return null;
  }
  return { owner, repo };
}

export function getSavedGitHubToken(): string {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveGitHubToken(token: string): void {
  try {
    const trimmed = token.trim();
    if (trimmed) {
      localStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // 忽略隐私模式或配额异常
  }
}

function getCacheKey(owner: string, repo: string, limit: number): string {
  return `${CACHE_PREFIX}${owner.toLowerCase()}/${repo.toLowerCase()}:${limit}`;
}

export function getCachedRepoDataset(
  owner: string,
  repo: string,
  limit: number,
  ttlMs = DEFAULT_CACHE_TTL_MS
): RepoDataset | null {
  try {
    const raw = localStorage.getItem(getCacheKey(owner, repo, limit));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedEntry;
    if (!parsed || typeof parsed.cachedAt !== 'number' || !parsed.dataset) {
      return null;
    }
    if (Date.now() - parsed.cachedAt > ttlMs) {
      localStorage.removeItem(getCacheKey(owner, repo, limit));
      return null;
    }
    return parsed.dataset;
  } catch {
    return null;
  }
}

function saveCachedRepoDataset(
  owner: string,
  repo: string,
  limit: number,
  dataset: RepoDataset
): void {
  const key = getCacheKey(owner, repo, limit);
  const payload = JSON.stringify({
    cachedAt: Date.now(),
    dataset,
  } satisfies CachedEntry);

  try {
    localStorage.setItem(key, payload);
  } catch {
    // localStorage 满时清理最旧的缓存后重试一次
    pruneOldestCacheEntries(3);
    try {
      localStorage.setItem(key, payload);
    } catch {
      // 依然超限时放弃缓存，不影响主流程
    }
  }
}

function pruneOldestCacheEntries(count: number): void {
  try {
    const entries: Array<{ key: string; cachedAt: number }> = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(CACHE_PREFIX)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as Partial<CachedEntry>;
        entries.push({ key, cachedAt: parsed.cachedAt ?? 0 });
      } catch {
        entries.push({ key, cachedAt: 0 });
      }
    }
    entries.sort((a, b) => a.cachedAt - b.cachedAt);
    for (const item of entries.slice(0, count)) {
      localStorage.removeItem(item.key);
    }
  } catch {
    // ignore
  }
}

export function clearRepoCache(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(CACHE_PREFIX)) {
        keys.push(key);
      }
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

function pickAuthorColor(authorId: string): string {
  let hash = 0;
  for (let i = 0; i < authorId.length; i += 1) {
    hash = (hash * 31 + authorId.charCodeAt(i)) | 0;
  }
  return AUTHOR_PALETTE[Math.abs(hash) % AUTHOR_PALETTE.length];
}

function mapFileStatus(status: string): FileChangeType {
  if (status === 'added') return 'A';
  if (status === 'removed') return 'D';
  return 'M';
}

function parseRateLimit(headers: Headers): RateLimitInfo {
  const remaining = headers.get('x-ratelimit-remaining');
  const limit = headers.get('x-ratelimit-limit');
  const reset = headers.get('x-ratelimit-reset');
  return {
    remaining: remaining !== null ? Number(remaining) : null,
    limit: limit !== null ? Number(limit) : null,
    resetAt: reset !== null ? Number(reset) * 1000 : null,
  };
}

/** 有 Token 时直连 api.github.com，避免把用户 Token 发给第三方代理；否则使用配置的 API 根地址 */
function resolveApiBase(token: string): string {
  return token.trim() ? GITHUB_DIRECT_API_BASE : GITHUB_API_BASE;
}

function formatResetTime(resetAt: number | null): string {
  if (!resetAt) return 'shortly';
  const diffMin = Math.max(1, Math.ceil((resetAt - Date.now()) / 60000));
  return `in ~${diffMin} min`;
}

async function githubFetchJson<T>(
  url: string,
  token: string,
  signal?: AbortSignal
): Promise<{ data: T; rateLimit: RateLimitInfo }> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  if (token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }

  const res = await fetch(url, { headers, signal });
  const rateLimit = parseRateLimit(res.headers);

  if (!res.ok) {
    if (res.status === 404) {
      throw new GitHubApiError('Repository not found. Check the owner/repo spelling (private repos require a Token).', 404, rateLimit);
    }
    if (res.status === 401) {
      throw new GitHubApiError('Invalid or expired GitHub Token. Please check or clear your Token and try again.', 401, rateLimit);
    }
    if (res.status === 403 || res.status === 429) {
      if (rateLimit.remaining === 0) {
        throw new GitHubApiError(
          `GitHub API rate limit exceeded (resets ${formatResetTime(rateLimit.resetAt)}). Add a personal Token for 5,000 req/hr.`,
          res.status,
          rateLimit
        );
      }
      throw new GitHubApiError('GitHub API access restricted. Please retry later or add a Token.', res.status, rateLimit);
    }
    throw new GitHubApiError(`GitHub API request failed (HTTP ${res.status})`, res.status, rateLimit);
  }

  const data = (await res.json()) as T;
  return { data, rateLimit };
}

function buildAutoMilestones(commits: RepoCommit[]): RepoMilestone[] {
  if (commits.length === 0) return [];
  const milestones: RepoMilestone[] = [];
  const usedTimestamps = new Set<number>();

  // 1. 寻找带有 release / tag 关键词的提交
  const releaseRegex = /\b(release|v\d+\.\d+(\.\d+)?)\b/i;
  for (const commit of commits) {
    if (releaseRegex.test(commit.message) && milestones.length < 3) {
      milestones.push({
        timestamp: commit.timestamp,
        title: 'Release',
        description: commit.message.slice(0, 48),
        kind: 'release',
      });
      usedTimestamps.add(commit.timestamp);
    }
  }

  // 2. 寻找改动文件数最多的一次爆发提交
  let peakCommit: RepoCommit | null = null;
  for (const commit of commits) {
    if (usedTimestamps.has(commit.timestamp)) continue;
    if (!peakCommit || commit.files.length > peakCommit.files.length) {
      peakCommit = commit;
    }
  }
  if (peakCommit && peakCommit.files.length >= 6) {
    milestones.push({
      timestamp: peakCommit.timestamp,
      title: `Code Burst (${peakCommit.files.length} files)`,
      description: peakCommit.message.slice(0, 48),
      kind: 'burst',
    });
  }

  return milestones.sort((a, b) => a.timestamp - b.timestamp);
}

/**
 * 实时拉取任意 GitHub 仓库的提交演化数据，自动处理 localStorage 缓存与并发限流控制。
 */
export async function fetchGitHubRepoDataset(
  repoInput: string,
  options: FetchRepoOptions = {}
): Promise<FetchRepoResult> {
  const parsed = parseRepoInput(repoInput);
  if (!parsed) {
    throw new GitHubApiError('Invalid repository format. Enter owner/repo or a GitHub URL.', 400);
  }

  const token = (options.token ?? getSavedGitHubToken()).trim();
  const limit = Math.max(5, Math.min(100, options.limit ?? (token ? 50 : 25)));

  if (!options.forceRefresh) {
    const cached = getCachedRepoDataset(parsed.owner, parsed.repo, limit);
    if (cached) {
      options.onProgress?.({
        phase: 'done',
        loaded: cached.commits.length,
        total: cached.commits.length,
        message: 'Loaded instantly from local cache',
      });
      return {
        dataset: cached,
        fromCache: true,
        rateLimit: { remaining: null, limit: null, resetAt: null },
      };
    }
  }

  let latestRateLimit: RateLimitInfo = { remaining: null, limit: null, resetAt: null };
  const apiBase = resolveApiBase(token);

  // 1. 拉取仓库元信息
  options.onProgress?.({
    phase: 'meta',
    loaded: 0,
    total: limit,
    message: `Connecting to ${parsed.owner}/${parsed.repo}...`,
  });

  const metaRes = await githubFetchJson<GitHubRepoResponse>(
    `${apiBase}/repos/${parsed.owner}/${parsed.repo}`,
    token,
    options.signal
  );
  latestRateLimit = metaRes.rateLimit;
  const repoMeta = metaRes.data;

  // 2. 拉取最近 N 条提交列表
  options.onProgress?.({
    phase: 'commits',
    loaded: 0,
    total: limit,
    message: `Fetching latest ${limit} commits...`,
  });

  const listRes = await githubFetchJson<GitHubCommitListItem[]>(
    `${apiBase}/repos/${parsed.owner}/${parsed.repo}/commits?per_page=${limit}`,
    token,
    options.signal
  );
  latestRateLimit = listRes.rateLimit;

  const commitItems = listRes.data;
  if (!Array.isArray(commitItems) || commitItems.length === 0) {
    throw new GitHubApiError('No renderable commits found in this repository.', 404, latestRateLimit);
  }

  // 3. 受控并发拉取每条提交的文件变更详情（并发 4，避免瞬时触发风控）
  const concurrency = 4;
  const details: Array<GitHubCommitDetailResponse | null> = new Array(commitItems.length).fill(null);
  let completed = 0;
  let cursor = 0;

  const worker = async () => {
    while (cursor < commitItems.length) {
      const idx = cursor;
      cursor += 1;
      const item = commitItems[idx];
      try {
        const detailRes = await githubFetchJson<GitHubCommitDetailResponse>(
          `${apiBase}/repos/${parsed.owner}/${parsed.repo}/commits/${item.sha}`,
          token,
          options.signal
        );
        latestRateLimit = detailRes.rateLimit;
        details[idx] = detailRes.data;
      } catch (err) {
        if (options.signal?.aborted) {
          throw err;
        }
        // 如果是限流错误且已经拉到不少提交，保留已有部分继续渲染；否则抛出
        if (err instanceof GitHubApiError && (err.status === 403 || err.status === 429)) {
          if (completed >= 8) {
            break;
          }
          throw err;
        }
        details[idx] = null;
      }
      completed += 1;
      options.onProgress?.({
        phase: 'details',
        loaded: completed,
        total: commitItems.length,
        message: `Parsing commit file trees (${completed}/${commitItems.length})...`,
      });
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, commitItems.length) }, () => worker())
  );

  // 4. 组装符合 RepoDataset 协议的数据（按时间升序排列）
  const authors: Record<string, RepoAuthor> = {};
  const commits: RepoCommit[] = [];

  for (const detail of details) {
    if (!detail || !detail.files || detail.files.length === 0) continue;

    const authorId =
      detail.author?.login ??
      detail.commit.author?.name ??
      'unknown';
    const authorName =
      detail.commit.author?.name ??
      detail.author?.login ??
      'Unknown';

    if (!authors[authorId]) {
      authors[authorId] = {
        id: authorId,
        name: authorName,
        avatarUrl: detail.author?.avatar_url,
        color: pickAuthorColor(authorId),
      };
    }

    const files: FileChange[] = [];
    // 单条 commit 最多取 60 个文件，避免超大初始化提交瞬间卡顿
    for (const f of detail.files.slice(0, 60)) {
      if (f.status === 'renamed' && f.previous_filename) {
        files.push({ path: f.previous_filename, action: 'D' });
        files.push({ path: f.filename, action: 'A', changes: f.changes });
      } else {
        files.push({
          path: f.filename,
          action: mapFileStatus(f.status),
          changes: f.changes,
        });
      }
    }

    const isoDate = detail.commit.author?.date ?? new Date().toISOString();
    const firstLine = detail.commit.message.split('\n')[0].trim().slice(0, 96);

    commits.push({
      sha: detail.sha.slice(0, 7),
      timestamp: Date.parse(isoDate) || Date.now(),
      date: isoDate,
      authorId,
      message: firstLine || 'update files',
      files,
    });
  }

  commits.sort((a, b) => a.timestamp - b.timestamp);

  if (commits.length === 0) {
    throw new GitHubApiError('No displayable file changes found in the fetched commits.', 422, latestRateLimit);
  }

  const dataset: RepoDataset = {
    schemaVersion: 1,
    repo: {
      owner: repoMeta.owner.login,
      name: repoMeta.name,
      fullName: repoMeta.full_name,
      description: repoMeta.description ?? undefined,
      stars: repoMeta.stargazers_count,
      defaultBranch: repoMeta.default_branch,
      url: repoMeta.html_url,
    },
    generatedAt: new Date().toISOString(),
    authors,
    commits,
    milestones: buildAutoMilestones(commits),
  };

  saveCachedRepoDataset(parsed.owner, parsed.repo, limit, dataset);

  options.onProgress?.({
    phase: 'done',
    loaded: commits.length,
    total: commits.length,
    message: `Loaded ${commits.length} commits`,
  });

  return {
    dataset,
    fromCache: false,
    rateLimit: latestRateLimit,
  };
}
