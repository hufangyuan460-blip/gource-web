#!/usr/bin/env node
/**
 * 抓取真实 GitHub 仓库的最近提交记录并保存为离线 RepoDataset JSON（public/demos/*.json）
 * 同时自动维护 public/demos/manifest.json 索引文件，供前端 0 API 消耗离线切换。
 *
 * 用法：
 *   node scripts/fetch-demo.mjs                        # 抓取默认 3 个知名开源仓库
 *   node scripts/fetch-demo.mjs vuejs/core --limit=50  # 抓取指定仓库并合并到 manifest
 *   GITHUB_TOKEN=ghp_xxx node scripts/fetch-demo.mjs   # 配置 Token 解锁 5000 次/小时配额
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const OUTPUT_DIR = path.join(PROJECT_ROOT, 'public', 'demos');
const MANIFEST_PATH = path.join(OUTPUT_DIR, 'manifest.json');
const GITHUB_API_BASE = 'https://api.github.com';

const DEFAULT_TARGETS = [
  { repo: 'pmndrs/zustand', slug: 'zustand', tag: 'Minimal React State' },
  { repo: 'colinhacks/zod', slug: 'zod', tag: 'TypeScript Schema Validation' },
  { repo: 'preactjs/preact', slug: 'preact', tag: 'Lightweight React Alternative' },
];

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

function parseCliArgs(argv) {
  const repos = [];
  let limit = null;
  let token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--limit=')) {
      limit = Number(arg.slice('--limit='.length));
    } else if (arg === '--limit' && argv[i + 1]) {
      limit = Number(argv[++i]);
    } else if (arg.startsWith('--token=')) {
      token = arg.slice('--token='.length);
    } else if (arg === '--token' && argv[i + 1]) {
      token = argv[++i];
    } else if (!arg.startsWith('-')) {
      repos.push(arg);
    }
  }

  const resolvedLimit = Number.isFinite(limit) && limit > 0
    ? Math.min(100, Math.max(5, Math.floor(limit)))
    : token
      ? 45
      : 16;

  return { repos, limit: resolvedLimit, token: token.trim() };
}

function normalizeRepo(raw) {
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new Error(`Invalid repository format: "${raw}". Use owner/repo.`);
  }
  const [owner, name] = parts;
  const slug = name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  return { owner, name, fullName: `${owner}/${name}`, slug };
}

function pickAuthorColor(authorId) {
  let hash = 0;
  for (let i = 0; i < authorId.length; i += 1) {
    hash = (hash * 31 + authorId.charCodeAt(i)) | 0;
  }
  return AUTHOR_PALETTE[Math.abs(hash) % AUTHOR_PALETTE.length];
}

function mapFileStatus(status) {
  if (status === 'added') return 'A';
  if (status === 'removed') return 'D';
  return 'M';
}

async function githubGetJson(url, token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'gource-web-demo-fetcher',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, { headers });
  const remaining = res.headers.get('x-ratelimit-remaining');
  const limitHeader = res.headers.get('x-ratelimit-limit');

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 403 && remaining === '0') {
      throw new Error(
        `GitHub API rate limit exceeded (remaining 0/${limitHeader ?? '?'}). Set GITHUB_TOKEN and retry.`
      );
    }
    throw new Error(`GitHub API request failed (${res.status}) ${url}: ${body.slice(0, 160)}`);
  }

  return {
    data: await res.json(),
    remaining: remaining !== null ? Number(remaining) : null,
    limit: limitHeader !== null ? Number(limitHeader) : null,
  };
}

function buildAutoMilestones(commits) {
  if (commits.length === 0) return [];
  const milestones = [];
  const used = new Set();

  const releaseRegex = /\b(release|v\d+\.\d+(\.\d+)?)\b/i;
  for (const commit of commits) {
    if (releaseRegex.test(commit.message) && milestones.length < 3) {
      milestones.push({
        timestamp: commit.timestamp,
        title: 'Release',
        description: commit.message.slice(0, 48),
        kind: 'release',
      });
      used.add(commit.timestamp);
    }
  }

  let peak = null;
  for (const commit of commits) {
    if (used.has(commit.timestamp)) continue;
    if (!peak || commit.files.length > peak.files.length) {
      peak = commit;
    }
  }
  if (peak && peak.files.length >= 6) {
    milestones.push({
      timestamp: peak.timestamp,
      title: `Code Burst (${peak.files.length} files)`,
      description: peak.message.slice(0, 48),
      kind: 'burst',
    });
  }

  return milestones.sort((a, b) => a.timestamp - b.timestamp);
}

async function fetchRepoDataset(target, limit, token) {
  const { owner, name } = normalizeRepo(target.repo);
  console.log(`\n[fetch-demo] Fetching ${owner}/${name} (latest ${limit} commits)...`);

  const metaRes = await githubGetJson(`${GITHUB_API_BASE}/repos/${owner}/${name}`, token);
  const repoMeta = metaRes.data;

  const listRes = await githubGetJson(
    `${GITHUB_API_BASE}/repos/${owner}/${name}/commits?per_page=${limit}`,
    token
  );
  const commitItems = Array.isArray(listRes.data) ? listRes.data : [];
  if (commitItems.length === 0) {
    throw new Error(`No commits found for ${owner}/${name}`);
  }

  const concurrency = 4;
  const details = new Array(commitItems.length).fill(null);
  let cursor = 0;
  let done = 0;

  async function worker() {
    while (cursor < commitItems.length) {
      const idx = cursor;
      cursor += 1;
      const item = commitItems[idx];
      try {
        const res = await githubGetJson(
          `${GITHUB_API_BASE}/repos/${owner}/${name}/commits/${item.sha}`,
          token
        );
        details[idx] = res.data;
      } catch (err) {
        console.warn(`  ! Skipped commit ${item.sha.slice(0, 7)}: ${err.message}`);
      }
      done += 1;
      process.stdout.write(`\r  Progress: ${done}/${commitItems.length}`);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, commitItems.length) }, () => worker()));
  process.stdout.write('\n');

  const authors = {};
  const commits = [];

  for (const detail of details) {
    if (!detail || !Array.isArray(detail.files) || detail.files.length === 0) continue;

    const authorId = detail.author?.login ?? detail.commit?.author?.name ?? 'unknown';
    const authorName = detail.commit?.author?.name ?? detail.author?.login ?? 'Unknown';

    if (!authors[authorId]) {
      authors[authorId] = {
        id: authorId,
        name: authorName,
        ...(detail.author?.avatar_url ? { avatarUrl: detail.author.avatar_url } : {}),
        color: pickAuthorColor(authorId),
      };
    }

    const files = [];
    for (const f of detail.files.slice(0, 60)) {
      if (f.status === 'renamed' && f.previous_filename) {
        files.push({ path: f.previous_filename, action: 'D' });
        files.push({
          path: f.filename,
          action: 'A',
          ...(typeof f.changes === 'number' ? { changes: f.changes } : {}),
        });
      } else {
        files.push({
          path: f.filename,
          action: mapFileStatus(f.status),
          ...(typeof f.changes === 'number' ? { changes: f.changes } : {}),
        });
      }
    }

    const isoDate = detail.commit?.author?.date ?? new Date().toISOString();
    const firstLine = (detail.commit?.message ?? 'update files').split('\n')[0].trim().slice(0, 96);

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
    throw new Error(`No usable file-change commits found for ${owner}/${name}`);
  }

  return {
    schemaVersion: 1,
    repo: {
      owner: repoMeta.owner.login,
      name: repoMeta.name,
      fullName: repoMeta.full_name,
      ...(repoMeta.description ? { description: repoMeta.description } : {}),
      stars: repoMeta.stargazers_count,
      defaultBranch: repoMeta.default_branch,
      url: repoMeta.html_url,
    },
    generatedAt: new Date().toISOString(),
    authors,
    commits,
    milestones: buildAutoMilestones(commits),
  };
}

async function readExistingManifest() {
  try {
    const raw = await fs.readFile(MANIFEST_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.demos) ? parsed.demos : [];
  } catch {
    return [];
  }
}

async function main() {
  const { repos, limit, token } = parseCliArgs(process.argv.slice(2));
  await fs.mkdir(OUTPUT_DIR, { recursive: true });

  const targets =
    repos.length > 0
      ? repos.map((r) => {
          const info = normalizeRepo(r);
          return { repo: info.fullName, slug: info.slug, tag: 'Offline Repo Snapshot' };
        })
      : DEFAULT_TARGETS;

  if (!token) {
    console.log(
      `[fetch-demo] No GITHUB_TOKEN detected; fetching anonymously (${limit} commits/repo to preserve the 60 req/hr quota).`
    );
  }

  const existingEntries = await readExistingManifest();
  const manifestMap = new Map(existingEntries.map((item) => [item.slug, item]));

  for (const target of targets) {
    try {
      const dataset = await fetchRepoDataset(target, limit, token);
      const filename = `${target.slug}.json`;
      const outPath = path.join(OUTPUT_DIR, filename);
      await fs.writeFile(outPath, `${JSON.stringify(dataset, null, 2)}\n`, 'utf8');

      manifestMap.set(target.slug, {
        slug: target.slug,
        fullName: dataset.repo.fullName,
        tag: target.tag,
        description: dataset.repo.description ?? target.tag,
        stars: dataset.repo.stars ?? 0,
        commitCount: dataset.commits.length,
        file: filename,
        generatedAt: dataset.generatedAt,
      });

      console.log(
        `  ✓ Wrote public/demos/${filename} (${dataset.commits.length} commits, ${Object.keys(dataset.authors).length} authors)`
      );
    } catch (err) {
      console.error(`  ✗ Failed to fetch ${target.repo}: ${err.message}`);
    }
  }

  const manifest = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    demos: Array.from(manifestMap.values()),
  };
  await fs.writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`\n[fetch-demo] Done! Updated public/demos/manifest.json (${manifest.demos.length} offline repos).`);
}

main().catch((err) => {
  console.error('[fetch-demo] Execution error:', err);
  process.exit(1);
});
