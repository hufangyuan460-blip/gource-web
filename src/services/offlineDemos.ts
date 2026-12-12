import type { RepoDataset } from '../types/repo';

export interface OfflineDemoEntry {
  slug: string;
  fullName: string;
  tag: string;
  description: string;
  stars: number;
  commitCount: number;
  file: string;
  generatedAt: string;
}

interface OfflineDemosManifest {
  schemaVersion: 1;
  updatedAt: string;
  demos: OfflineDemoEntry[];
}

let manifestCache: OfflineDemoEntry[] | null = null;
const datasetMemoryCache = new Map<string, RepoDataset>();

function resolvePublicDemoUrl(relativeFile: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}demos/${relativeFile.replace(/^\/+/, '')}`;
}

/** 读取 public/demos/manifest.json 中的离线演示仓库列表（0 GitHub API 消耗） */
export async function fetchOfflineDemoManifest(forceRefresh = false): Promise<OfflineDemoEntry[]> {
  if (manifestCache && !forceRefresh) {
    return manifestCache;
  }

  try {
    const res = await fetch(resolvePublicDemoUrl('manifest.json'), {
      cache: forceRefresh ? 'no-cache' : 'default',
    });
    if (!res.ok) {
      return [];
    }
    const parsed = (await res.json()) as Partial<OfflineDemosManifest>;
    if (!parsed || !Array.isArray(parsed.demos)) {
      return [];
    }
    manifestCache = parsed.demos;
    return parsed.demos;
  } catch {
    return [];
  }
}

/** 按文件名直接加载 public/demos/*.json 离线数据集（0 GitHub API 消耗） */
export async function loadOfflineDemoByFile(file: string): Promise<RepoDataset> {
  const cached = datasetMemoryCache.get(file);
  if (cached) {
    return cached;
  }

  const res = await fetch(resolvePublicDemoUrl(file));
  if (!res.ok) {
    throw new Error(`Failed to load offline dataset public/demos/${file} (HTTP ${res.status})`);
  }

  const dataset = (await res.json()) as RepoDataset;
  if (!dataset || dataset.schemaVersion !== 1 || !Array.isArray(dataset.commits)) {
    throw new Error(`Invalid offline dataset format in ${file}. Please run "npm run fetch:demos" to regenerate.`);
  }

  datasetMemoryCache.set(file, dataset);
  return dataset;
}

/** 按清单项加载 public/demos/*.json 离线数据集（0 GitHub API 消耗） */
export async function loadOfflineDemoDataset(entry: OfflineDemoEntry): Promise<RepoDataset> {
  return loadOfflineDemoByFile(entry.file);
}
