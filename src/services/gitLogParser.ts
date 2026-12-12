import type {
  FileChange,
  FileChangeType,
  RepoAuthor,
  RepoCommit,
  RepoDataset,
  RepoMilestone,
} from '../types/repo';

export const GIT_LOG_EXPORT_COMMAND =
  'git log --name-status --date=iso-strict --pretty=format:"===COMMIT===%h|%ad|%an|%s" -n 200 > repo.log';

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

function pickAuthorColor(authorId: string): string {
  let hash = 0;
  for (let i = 0; i < authorId.length; i += 1) {
    hash = (hash * 31 + authorId.charCodeAt(i)) | 0;
  }
  return AUTHOR_PALETTE[Math.abs(hash) % AUTHOR_PALETTE.length];
}

function buildAutoMilestones(commits: RepoCommit[]): RepoMilestone[] {
  if (commits.length === 0) return [];
  const milestones: RepoMilestone[] = [];
  const used = new Set<number>();

  const releaseRegex = /\b(release|v\d+\.\d+(\.\d+)?)\b/i;
  for (const commit of commits) {
    if (releaseRegex.test(commit.message) && milestones.length < 4) {
      milestones.push({
        timestamp: commit.timestamp,
        title: 'Release',
        description: commit.message.slice(0, 48),
        kind: 'release',
      });
      used.add(commit.timestamp);
    }
  }

  let peak: RepoCommit | null = null;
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

/**
 * 纯本地解析用户拖入或粘贴的 git log 文本（或 RepoDataset JSON），
 * 零网络上传、零 GitHub API 限流，支持任意私有/本地仓库。
 */
export function parseLocalRepoText(rawText: string, repoLabel = 'local/repository'): RepoDataset {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Import content is empty. Paste git log output or choose a .log / .json file.');
  }

  // 1. 兼容直接拖入标准 RepoDataset JSON
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<RepoDataset>;
      if (parsed && parsed.schemaVersion === 1 && Array.isArray(parsed.commits) && parsed.repo) {
        return parsed as RepoDataset;
      }
    } catch {
      // 不是合法 JSON，继续按 git log 解析
    }
  }

  const lines = trimmed.split(/\r?\n/);
  const authors: Record<string, RepoAuthor> = {};
  const commits: RepoCommit[] = [];

  let current: RepoCommit | null = null;

  const flushCurrent = () => {
    if (current && current.files.length > 0) {
      commits.push(current);
    }
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('===COMMIT===')) {
      flushCurrent();
      const payload = line.slice('===COMMIT==='.length);
      const parts = payload.split('|');
      if (parts.length < 3) continue;

      const sha = (parts[0] || '0000000').trim().slice(0, 7);
      const isoDate = (parts[1] || new Date().toISOString()).trim();
      const authorName = (parts[2] || 'Unknown').trim();
      const message = parts.slice(3).join('|').trim().slice(0, 96) || 'update files';
      const authorId = authorName.toLowerCase().replace(/\s+/g, '-') || 'unknown';

      if (!authors[authorId]) {
        authors[authorId] = {
          id: authorId,
          name: authorName,
          color: pickAuthorColor(authorId),
        };
      }

      current = {
        sha,
        timestamp: Date.parse(isoDate) || Date.now(),
        date: isoDate,
        authorId,
        message,
        files: [],
      };
      continue;
    }

    if (!current) continue;
    if (current.files.length >= 60) continue;

    // 解析 git --name-status 输出行：A\tpath、M\tpath、D\tpath、R100\told\tnew
    const tabParts = rawLine.split('\t').map((s) => s.trim()).filter(Boolean);
    if (tabParts.length < 2) continue;

    const statusCode = tabParts[0].toUpperCase();
    if (statusCode.startsWith('R') && tabParts.length >= 3) {
      current.files.push({ path: tabParts[1], action: 'D' });
      current.files.push({ path: tabParts[2], action: 'A' });
    } else if (statusCode.startsWith('C') && tabParts.length >= 3) {
      current.files.push({ path: tabParts[2], action: 'A' });
    } else {
      let action: FileChangeType = 'M';
      if (statusCode.startsWith('A')) action = 'A';
      else if (statusCode.startsWith('D')) action = 'D';
      const fileChange: FileChange = { path: tabParts[1], action };
      current.files.push(fileChange);
    }
  }

  flushCurrent();

  if (commits.length === 0) {
    throw new Error(
      'No valid commits parsed. Use the git log command shown in the modal to generate a log file, or drop a standard .json snapshot.'
    );
  }

  commits.sort((a, b) => a.timestamp - b.timestamp);

  const cleanName = repoLabel
    .replace(/\.(log|txt|json)$/i, '')
    .replace(/[^A-Za-z0-9._/-]+/g, '-')
    .replace(/^\/+|\/+$/g, '');
  const parts = cleanName.split('/').filter(Boolean);
  const owner = parts.length >= 2 ? parts[0] : 'local';
  const name = parts.length >= 2 ? parts[1] : (parts[0] || 'repository');

  return {
    schemaVersion: 1,
    repo: {
      owner,
      name,
      fullName: `${owner}/${name}`,
      description: 'Local Git log parsed offline (100% in-browser, zero data uploaded)',
      defaultBranch: 'main',
      url: '',
    },
    generatedAt: new Date().toISOString(),
    authors,
    commits,
    milestones: buildAutoMilestones(commits),
  };
}
