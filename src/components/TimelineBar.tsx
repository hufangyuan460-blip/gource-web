import { useId, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Flame,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Tag,
  Users,
} from 'lucide-react';
import type { ResolvedDatasetMilestone } from '../engine/milestones';
import type { RepoCommit, RepoMilestone } from '../types/repo';

const SPEEDS = [0.5, 1, 2, 5];

interface ResolvedMilestone {
  milestone: RepoMilestone;
  commitIndex: number;
  percent: number;
  dateLabel: string;
}

interface SparklinePaths {
  areaPath: string;
  linePath: string;
  peakPercent: number;
  peakFiles: number;
}

function buildSparklinePaths(commits: RepoCommit[]): SparklinePaths | null {
  if (commits.length < 2) return null;

  const bucketCount = Math.min(commits.length, 48);
  const values: number[] = [];
  let maxVal = 0;
  let peakIdx = 0;
  let peakFiles = 0;

  for (let b = 0; b < bucketCount; b += 1) {
    const start = Math.floor((b / bucketCount) * commits.length);
    const end = Math.max(start + 1, Math.floor(((b + 1) / bucketCount) * commits.length));
    let bucketWeight = 0;
    for (let i = start; i < end; i += 1) {
      const filesCount = commits[i].files.length;
      if (filesCount > peakFiles) {
        peakFiles = filesCount;
        peakIdx = i;
      }
      bucketWeight += 1 + Math.log2(1 + filesCount);
    }
    const avgWeight = bucketWeight / (end - start);
    values.push(avgWeight);
    if (avgWeight > maxVal) maxVal = avgWeight;
  }

  const width = 100;
  const height = 24;
  const topPad = 3;
  const bottomY = height;
  const denom = Math.max(1, values.length - 1);

  const pts = values.map((v, idx) => {
    const x = (idx / denom) * width;
    const norm = maxVal > 0 ? v / maxVal : 0;
    const y = bottomY - (3 + norm * (height - topPad - 3));
    return { x, y };
  });

  // 平滑二次贝塞尔曲线连接每个采样点
  let linePath = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const midX = ((prev.x + curr.x) / 2).toFixed(2);
    const midY = ((prev.y + curr.y) / 2).toFixed(2);
    linePath += ` Q ${prev.x.toFixed(2)} ${prev.y.toFixed(2)}, ${midX} ${midY}`;
  }
  const last = pts[pts.length - 1];
  linePath += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;

  const areaPath = `${linePath} L ${width} ${bottomY} L 0 ${bottomY} Z`;
  const peakPercent = commits.length > 1 ? (peakIdx / (commits.length - 1)) * 100 : 0;

  return { areaPath, linePath, peakPercent, peakFiles };
}

interface TimelineBarProps {
  isPlaying: boolean;
  speed: number;
  commitIndex: number;
  commits: RepoCommit[];
  milestones: ResolvedDatasetMilestone[];
  onTogglePlay: () => void;
  onPause?: () => void;
  onPlay?: () => void;
  onRestart: () => void;
  onStepCommit: (delta: number) => void;
  onSeekToCommit: (index: number) => void;
  onSetSpeed: (speed: number) => void;
}

function getMilestoneStyle(kind: RepoMilestone['kind']) {
  switch (kind) {
    case 'release':
      return {
        dot: 'bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.9)] ring-amber-300/60',
        badge: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
        Icon: Tag,
      };
    case 'burst':
      return {
        dot: 'bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.9)] ring-rose-300/60',
        badge: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
        Icon: Flame,
      };
    case 'contributor':
      return {
        dot: 'bg-purple-400 shadow-[0_0_10px_rgba(192,132,252,0.9)] ring-purple-300/60',
        badge: 'border-purple-400/40 bg-purple-500/15 text-purple-200',
        Icon: Users,
      };
    default:
      return {
        dot: 'bg-cyan-300 shadow-[0_0_10px_rgba(103,232,249,0.9)] ring-cyan-300/60',
        badge: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200',
        Icon: Sparkles,
      };
  }
}

export function TimelineBar({
  isPlaying,
  speed,
  commitIndex,
  commits,
  milestones,
  onTogglePlay,
  onPause,
  onPlay,
  onRestart,
  onStepCommit,
  onSeekToCommit,
  onSetSpeed,
}: TimelineBarProps) {
  const [hoveredMilestoneIdx, setHoveredMilestoneIdx] = useState<number | null>(null);
  const resumeAfterScrubRef = useRef(false);
  const sparkScrubbingRef = useRef(false);
  const sparkId = useId();

  const totalCommits = commits.length;
  const progressMax = Math.max(0, totalCommits - 1);
  const clampedIndex = Math.max(0, Math.min(commitIndex, progressMax));
  const fillPercent = progressMax > 0 ? (clampedIndex / progressMax) * 100 : 0;

  const sparkline = useMemo(() => buildSparklinePaths(commits), [commits]);

  const resolvedMilestones = useMemo<ResolvedMilestone[]>(() => {
    if (commits.length === 0 || milestones.length === 0) return [];

    return milestones.map((item) => {
      const safeIdx = Math.max(0, Math.min(item.commitIndex, progressMax));
      const percent = progressMax > 0 ? (safeIdx / progressMax) * 100 : 0;
      const dateLabel = commits[safeIdx]?.date.slice(0, 10) ?? '';
      return {
        milestone: item.milestone,
        commitIndex: safeIdx,
        percent,
        dateLabel,
      };
    });
  }, [commits, milestones, progressMax]);

  const beginScrub = () => {
    if (isPlaying) {
      resumeAfterScrubRef.current = true;
      onPause?.();
    } else {
      resumeAfterScrubRef.current = false;
    }
  };

  const endScrub = () => {
    if (resumeAfterScrubRef.current) {
      resumeAfterScrubRef.current = false;
      onPlay?.();
    }
  };

  const seekFromSparkPointer = (clientX: number, rect: DOMRect) => {
    if (progressMax <= 0 || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onSeekToCommit(Math.round(ratio * progressMax));
  };

  const canStepPrev = commitIndex > 0;
  const canStepNext = totalCommits > 0 && commitIndex < totalCommits - 1;

  return (
    <div className="flex flex-col gap-1.5 rounded-2xl border border-slate-800/80 bg-slate-950/80 px-4 py-2.5 shadow-2xl backdrop-blur-md">
      <div className="flex items-center gap-2.5">
        {/* 播放/暂停 */}
        <button
          type="button"
          onClick={onTogglePlay}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cyan-500 text-slate-950 transition hover:bg-cyan-400"
          title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
        >
          {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 pl-0.5" />}
        </button>

        {/* 上一条 / 下一条 Commit 步进 */}
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            disabled={!canStepPrev}
            onClick={() => onStepCommit(-1)}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 text-slate-300 transition hover:border-slate-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
            title="Previous commit (←)"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!canStepNext}
            onClick={() => onStepCommit(1)}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 text-slate-300 transition hover:border-slate-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
            title="Next commit (→)"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* 重播 */}
        <button
          type="button"
          onClick={onRestart}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-700/80 text-slate-300 transition hover:border-slate-500 hover:text-white"
          title="Restart from beginning (R)"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        {/* 带 Commit 活跃度面积波形图与里程碑高光标记点的时间轴轨道 */}
        <div className="relative flex flex-1 flex-col justify-center gap-0.5">
          {/* 里程碑悬停高光卡片：独立锚定在整个时间轴容器上方，完全不遮挡滑块与波形图 */}
          {hoveredMilestoneIdx !== null &&
            resolvedMilestones[hoveredMilestoneIdx] &&
            (() => {
              const item = resolvedMilestones[hoveredMilestoneIdx];
              const style = getMilestoneStyle(item.milestone.kind);
              const Icon = style.Icon;
              return (
                <div
                  className="pointer-events-none absolute bottom-[calc(100%+20px)] z-30 w-64 rounded-xl border border-slate-700/90 bg-slate-950/95 p-2.5 text-left shadow-2xl backdrop-blur-md"
                  style={
                    item.percent < 18
                      ? { left: '0%' }
                      : item.percent > 82
                        ? { right: '0%' }
                        : { left: `${item.percent}%`, transform: 'translateX(-50%)' }
                  }
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${style.badge}`}
                    >
                      <Icon className="h-2.5 w-2.5" />
                      {item.milestone.title}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">{item.dateLabel}</span>
                  </div>
                  {item.milestone.description && (
                    <p className="mt-1.5 line-clamp-2 font-mono text-[11px] text-slate-300">
                      {item.milestone.description}
                    </p>
                  )}
                  <div className="mt-1 font-mono text-[10px] text-cyan-400/90">
                    Click to jump to Commit #{item.commitIndex + 1}
                  </div>
                </div>
              );
            })()}

          {/* Commit 活跃度面积波形图（Sparkline，支持点击与拖拽拖动至任意波峰） */}
          {sparkline && (
            <svg
              viewBox="0 0 100 24"
              preserveAspectRatio="none"
              role="presentation"
              onPointerDown={(e) => {
                if (progressMax <= 0) return;
                sparkScrubbingRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                beginScrub();
                seekFromSparkPointer(e.clientX, e.currentTarget.getBoundingClientRect());
              }}
              onPointerMove={(e) => {
                if (!sparkScrubbingRef.current) return;
                seekFromSparkPointer(e.clientX, e.currentTarget.getBoundingClientRect());
              }}
              onPointerUp={(e) => {
                if (!sparkScrubbingRef.current) return;
                sparkScrubbingRef.current = false;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
                endScrub();
              }}
              onPointerCancel={() => {
                if (!sparkScrubbingRef.current) return;
                sparkScrubbingRef.current = false;
                endScrub();
              }}
              className="h-5 w-full cursor-pointer overflow-visible touch-none"
            >
              <defs>
                <linearGradient id={`${sparkId}-idle`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.02" />
                </linearGradient>
                <linearGradient id={`${sparkId}-active`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.58" />
                  <stop offset="55%" stopColor="#38bdf8" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#818cf8" stopOpacity="0.05" />
                </linearGradient>
                <clipPath id={`${sparkId}-clip`}>
                  <rect x="0" y="0" width={fillPercent} height="24" />
                </clipPath>
              </defs>

              {/* 未播放全局轮廓 */}
              <path d={sparkline.areaPath} fill={`url(#${sparkId}-idle)`} />
              <path
                d={sparkline.linePath}
                fill="none"
                stroke="rgba(148, 163, 184, 0.34)"
                strokeWidth="0.7"
                vectorEffect="non-scaling-stroke"
              />

              {/* 已播放高亮面积与霓虹描边 */}
              <g clipPath={`url(#${sparkId}-clip)`}>
                <path d={sparkline.areaPath} fill={`url(#${sparkId}-active)`} />
                <path
                  d={sparkline.linePath}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="1.25"
                  vectorEffect="non-scaling-stroke"
                />
              </g>

              {/* 当前播放游标垂直微光线 */}
              <line
                x1={fillPercent}
                y1="1"
                x2={fillPercent}
                y2="24"
                stroke="rgba(56, 189, 248, 0.7)"
                strokeWidth="0.8"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          )}

          {/* 轨道与滑块行（滑块圆点与里程碑严格对齐在轨道中轴线上） */}
          <div className="relative flex h-4 items-center">
            <div className="pointer-events-none relative h-1.5 w-full rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-300 transition-[width] duration-100"
                style={{ width: `${fillPercent}%` }}
              />
            </div>

            <input
              type="range"
              min={0}
              max={progressMax}
              value={clampedIndex}
              onPointerDown={beginScrub}
              onPointerUp={endScrub}
              onPointerCancel={endScrub}
              onBlur={endScrub}
              onChange={(e) => onSeekToCommit(Number(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === ' ') {
                  e.preventDefault();
                }
              }}
              aria-label="Commit timeline progress"
              className="timeline-range absolute inset-0 z-10 h-full w-full cursor-pointer appearance-none bg-transparent accent-cyan-400"
            />

            {/* 里程碑高光标记点 */}
            {resolvedMilestones.map((item, idx) => {
              const style = getMilestoneStyle(item.milestone.kind);
              const isActive = commitIndex === item.commitIndex;
              const isReached = commitIndex >= item.commitIndex;

              return (
                <div
                  key={`${item.commitIndex}-${item.milestone.kind}-${idx}`}
                  className="absolute top-1/2 z-20 -translate-x-1/2 -translate-y-1/2"
                  style={{ left: `${item.percent}%` }}
                  onMouseEnter={() => setHoveredMilestoneIdx(idx)}
                  onMouseLeave={() => setHoveredMilestoneIdx((prev) => (prev === idx ? null : prev))}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSeekToCommit(item.commitIndex);
                    }}
                    aria-label={`Jump to milestone: ${item.milestone.title}`}
                    className={`flex h-3.5 w-3.5 items-center justify-center rounded-full transition-transform hover:scale-135 ${
                      isActive ? 'scale-125' : ''
                    }`}
                  >
                    <span
                      className={`block h-2.5 w-2.5 rotate-45 rounded-[2px] ring-2 transition ${style.dot} ${
                        isReached ? 'opacity-100' : 'opacity-70 hover:opacity-100'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* 倍速切换 */}
        <div className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 p-1">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onSetSpeed(s)}
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] transition ${
                speed === s
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {s}x
            </button>
          ))}
        </div>
      </div>

      {/* 底部极简快捷键与里程碑提示 */}
      <div className="flex items-center justify-between px-1 font-mono text-[10px] text-slate-500">
        <span>Space Play · ←/→ Step · I Insights · V Color · T Theme · D Director · M Audio · Ctrl+K Search</span>
        {resolvedMilestones.length > 0 && (
          <span className="text-amber-300/80">
            ◆ {resolvedMilestones.length} {resolvedMilestones.length === 1 ? 'milestone' : 'milestones'} (click to jump)
          </span>
        )}
      </div>
    </div>
  );
}
