import { useMemo, useState } from 'react';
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
import type { RepoCommit, RepoMilestone } from '../types/repo';

const SPEEDS = [0.5, 1, 2, 5];

interface ResolvedMilestone {
  milestone: RepoMilestone;
  commitIndex: number;
  percent: number;
  dateLabel: string;
}

interface TimelineBarProps {
  isPlaying: boolean;
  speed: number;
  commitIndex: number;
  commits: RepoCommit[];
  milestones: RepoMilestone[];
  onTogglePlay: () => void;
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
  onRestart,
  onStepCommit,
  onSeekToCommit,
  onSetSpeed,
}: TimelineBarProps) {
  const [hoveredMilestoneIdx, setHoveredMilestoneIdx] = useState<number | null>(null);

  const totalCommits = commits.length;
  const progressMax = Math.max(0, totalCommits - 1);
  const clampedIndex = Math.max(0, Math.min(commitIndex, progressMax));
  const fillPercent = progressMax > 0 ? (clampedIndex / progressMax) * 100 : 0;

  const resolvedMilestones = useMemo<ResolvedMilestone[]>(() => {
    if (commits.length === 0 || milestones.length === 0) return [];

    return milestones.map((milestone) => {
      let bestIdx = commits.findIndex((c) => c.timestamp === milestone.timestamp);
      if (bestIdx === -1) {
        let minDiff = Infinity;
        for (let i = 0; i < commits.length; i += 1) {
          const diff = Math.abs(commits[i].timestamp - milestone.timestamp);
          if (diff < minDiff) {
            minDiff = diff;
            bestIdx = i;
          }
        }
      }
      const safeIdx = Math.max(0, bestIdx);
      const percent = progressMax > 0 ? (safeIdx / progressMax) * 100 : 0;
      const dateLabel = commits[safeIdx]?.date.slice(0, 10) ?? '';
      return { milestone, commitIndex: safeIdx, percent, dateLabel };
    });
  }, [commits, milestones, progressMax]);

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
          title={isPlaying ? '暂停 (Space)' : '播放 (Space)'}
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
            title="上一条 Commit (←)"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!canStepNext}
            onClick={() => onStepCommit(1)}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 text-slate-300 transition hover:border-slate-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
            title="下一条 Commit (→)"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* 重播 */}
        <button
          type="button"
          onClick={onRestart}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-700/80 text-slate-300 transition hover:border-slate-500 hover:text-white"
          title="从头重播"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        {/* 带里程碑高光标记点的时间轴轨道 */}
        <div className="relative flex h-7 flex-1 items-center">
          {/* 轨道底层与已播放高亮条 */}
          <div className="pointer-events-none relative h-1.5 w-full rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-300 transition-[width] duration-100"
              style={{ width: `${fillPercent}%` }}
            />
          </div>

          {/* 原生 Range 滑块（透明轨道覆盖交互） */}
          <input
            type="range"
            min={0}
            max={progressMax}
            value={clampedIndex}
            onChange={(e) => onSeekToCommit(Number(e.target.value))}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === ' ') {
                e.preventDefault();
              }
            }}
            aria-label="Commit 时间轴进度"
            className="timeline-range absolute inset-0 z-10 h-full w-full cursor-pointer appearance-none bg-transparent accent-cyan-400"
          />

          {/* 里程碑高光标记点 */}
          {resolvedMilestones.map((item, idx) => {
            const style = getMilestoneStyle(item.milestone.kind);
            const Icon = style.Icon;
            const isHovered = hoveredMilestoneIdx === idx;
            const isActive = commitIndex === item.commitIndex;
            const isReached = commitIndex >= item.commitIndex;

            return (
              <div
                key={`${item.milestone.timestamp}-${idx}`}
                className="absolute top-1/2 z-20 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${item.percent}%` }}
                onMouseEnter={() => setHoveredMilestoneIdx(idx)}
                onMouseLeave={() => setHoveredMilestoneIdx((prev) => (prev === idx ? null : prev))}
              >
                {/* 悬停高光卡片 */}
                {isHovered && (
                  <div className="pointer-events-none absolute bottom-5 left-1/2 z-30 w-56 -translate-x-1/2 rounded-xl border border-slate-700/90 bg-slate-950/95 p-2.5 text-left shadow-2xl backdrop-blur-md">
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
                      点击跳至 Commit #{item.commitIndex + 1}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeekToCommit(item.commitIndex);
                  }}
                  aria-label={`跳至里程碑：${item.milestone.title}`}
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
        <span>Space 播放/暂停 · ←/→ 逐条步进 · Ctrl+K 定位文件</span>
        {resolvedMilestones.length > 0 && (
          <span className="text-amber-300/80">
            ◆ {resolvedMilestones.length} 个里程碑可点击跳转
          </span>
        )}
      </div>
    </div>
  );
}
