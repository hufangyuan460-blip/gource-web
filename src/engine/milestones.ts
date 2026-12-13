import type { RepoCommit, RepoDataset, RepoMilestone } from '../types/repo';

export interface ResolvedDatasetMilestone {
  milestone: RepoMilestone;
  commitIndex: number;
}

const SEMVER_REGEX = /\bv?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/;
const EXPLICIT_RELEASE_REGEX =
  /(?:^|\b)(?:release|version packages|publish|tag)\b|^chore(?:\([^)]*\))?:\s*v?\d+\.\d+\.\d+/i;
const NOISE_COMMIT_REGEX = /^(?:merge pull request|revert|chore\(deps\)|build\(deps\)|ci:)/i;

function extractVersionTag(text: string | undefined): string | null {
  if (!text) return null;
  const match = text.match(SEMVER_REGEX);
  if (!match) return null;
  return `v${match[1]}`;
}

function findNearestCommitIndex(commits: RepoCommit[], timestamp: number): number {
  const exact = commits.findIndex((c) => c.timestamp === timestamp);
  if (exact !== -1) return exact;

  let bestIdx = 0;
  let minDiff = Infinity;
  for (let i = 0; i < commits.length; i += 1) {
    const diff = Math.abs(commits[i].timestamp - timestamp);
    if (diff < minDiff) {
      minDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * 统一解析并补全仓库里程碑（供 GourceEngine 实时触发与 TimelineBar 打点共用）：
 * 1. 保留并精炼原有里程碑（为泛化 "Release" 补全版本号，并绑定精确 commitIndex）
 * 2. 补充遗漏的大版本发布（Release）提交
 * 3. 自动识别单日提交/改动暴增日（Code Surge Day），确保每个仓库都有清晰的高光节奏
 */
export function resolveDatasetMilestones(dataset: RepoDataset): ResolvedDatasetMilestone[] {
  const commits = dataset.commits;
  if (commits.length === 0) return [];

  const resolved: ResolvedDatasetMilestone[] = [];
  const usedIndices = new Set<number>();

  // 1. 解析数据集自带里程碑，并精炼标题
  for (const raw of dataset.milestones ?? []) {
    const commitIndex = findNearestCommitIndex(commits, raw.timestamp);
    if (usedIndices.has(commitIndex)) continue;

    const commit = commits[commitIndex];
    let title = raw.title.trim();
    let description = raw.description?.trim();

    if (raw.kind === 'release' && /^release$/i.test(title)) {
      const ver = extractVersionTag(description) ?? extractVersionTag(commit?.message);
      if (ver) {
        title = `Release ${ver}`;
      }
    }

    if (!description && commit?.message) {
      description = commit.message;
    }

    resolved.push({
      commitIndex,
      milestone: {
        ...raw,
        timestamp: commit?.timestamp ?? raw.timestamp,
        title,
        description,
      },
    });
    usedIndices.add(commitIndex);
  }

  // 2. 补充遗漏的大版本发布（Release）里程碑
  const existingReleaseIndices = resolved
    .filter((item) => item.milestone.kind === 'release')
    .map((item) => item.commitIndex);

  let releaseCount = existingReleaseIndices.length;
  for (let i = 0; i < commits.length && releaseCount < 4; i += 1) {
    if (usedIndices.has(i)) continue;
    const commit = commits[i];
    if (NOISE_COMMIT_REGEX.test(commit.message)) continue;

    const ver = extractVersionTag(commit.message);
    const looksLikeRelease =
      (ver !== null && (EXPLICIT_RELEASE_REGEX.test(commit.message) || /^v?\d+\.\d+\.\d+/.test(commit.message.trim()))) ||
      /^chore(?:\([^)]*\))?:\s*version packages\b/i.test(commit.message);

    if (!looksLikeRelease) continue;

    const tooClose = existingReleaseIndices.some((idx) => Math.abs(idx - i) <= 3);
    if (tooClose) continue;

    resolved.push({
      commitIndex: i,
      milestone: {
        timestamp: commit.timestamp,
        title: ver ? `Release ${ver}` : 'Version Release',
        description: commit.message,
        kind: 'release',
      },
    });
    usedIndices.add(i);
    existingReleaseIndices.push(i);
    releaseCount += 1;
  }

  // 3. 检测代码暴增日（Code Surge Day）
  interface DayAggregate {
    dayKey: string;
    commitIndices: number[];
    totalFiles: number;
    totalChanges: number;
    peakCommitIdx: number;
    peakCommitFiles: number;
    score: number;
  }

  const dayMap = new Map<string, DayAggregate>();
  for (let i = 0; i < commits.length; i += 1) {
    const commit = commits[i];
    const dayKey = commit.date.slice(0, 10);
    const filesCount = commit.files.length;
    const changesSum = commit.files.reduce((acc, f) => acc + (f.changes ?? 0), 0);

    const existing = dayMap.get(dayKey);
    if (!existing) {
      dayMap.set(dayKey, {
        dayKey,
        commitIndices: [i],
        totalFiles: filesCount,
        totalChanges: changesSum,
        peakCommitIdx: i,
        peakCommitFiles: filesCount,
        score: 0,
      });
    } else {
      existing.commitIndices.push(i);
      existing.totalFiles += filesCount;
      existing.totalChanges += changesSum;
      if (filesCount >= existing.peakCommitFiles) {
        existing.peakCommitFiles = filesCount;
        existing.peakCommitIdx = i;
      }
    }
  }

  const days = Array.from(dayMap.values());
  const medCommits = median(days.map((d) => d.commitIndices.length));
  const medFiles = median(days.map((d) => d.totalFiles));

  for (const day of days) {
    const commitCount = day.commitIndices.length;
    const isCommitSurge = commitCount >= 6 && commitCount >= Math.max(4, medCommits * 2.4);
    const isFileSurge = day.totalFiles >= 32 && day.totalFiles >= Math.max(24, medFiles * 2.8);
    const isChangeSurge = day.totalChanges >= 1200 && day.totalFiles >= 12;

    if (isCommitSurge || isFileSurge || isChangeSurge) {
      day.score = day.totalFiles * 1.4 + commitCount * 4 + Math.min(200, day.totalChanges / 15);
    }
  }

  const surgeCandidates = days
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score);

  const existingBurstIndices = resolved
    .filter((item) => item.milestone.kind === 'burst')
    .map((item) => item.commitIndex);

  let addedSurges = 0;
  for (const day of surgeCandidates) {
    if (existingBurstIndices.length + addedSurges >= 3) break;

    // 挑选该日最具代表性且未占用的提交下标
    let targetIdx = day.peakCommitIdx;
    if (usedIndices.has(targetIdx)) {
      const alt = [...day.commitIndices]
        .reverse()
        .find((idx) => !usedIndices.has(idx));
      if (alt === undefined) continue;
      targetIdx = alt;
    }

    const tooClose = existingBurstIndices.some((idx) => Math.abs(idx - targetIdx) <= 6);
    if (tooClose) continue;

    const commit = commits[targetIdx];
    const commitCount = day.commitIndices.length;
    const description =
      commitCount > 1
        ? `${commitCount} commits · ${day.totalFiles} files touched on ${day.dayKey}`
        : `${day.totalFiles} files touched · ${commit.message}`;

    resolved.push({
      commitIndex: targetIdx,
      milestone: {
        timestamp: commit.timestamp,
        title: commitCount > 1 ? 'Code Surge Day' : 'Major Code Burst',
        description,
        kind: 'burst',
      },
    });
    usedIndices.add(targetIdx);
    existingBurstIndices.push(targetIdx);
    addedSurges += 1;
  }

  // 兜底：若小仓库没有任何 burst 里程碑，标记单次触及文件最多的大提交（>= 8 个文件）
  if (existingBurstIndices.length === 0) {
    let peakIdx = -1;
    let peakFiles = 0;
    for (let i = 0; i < commits.length; i += 1) {
      if (usedIndices.has(i)) continue;
      if (commits[i].files.length > peakFiles) {
        peakFiles = commits[i].files.length;
        peakIdx = i;
      }
    }
    if (peakIdx !== -1 && peakFiles >= 8) {
      const commit = commits[peakIdx];
      resolved.push({
        commitIndex: peakIdx,
        milestone: {
          timestamp: commit.timestamp,
          title: 'Code Surge Peak',
          description: `${peakFiles} files touched · ${commit.message}`,
          kind: 'burst',
        },
      });
      usedIndices.add(peakIdx);
    }
  }

  resolved.sort((a, b) => a.commitIndex - b.commitIndex);
  return resolved;
}
