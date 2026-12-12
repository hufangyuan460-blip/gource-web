import { Flame, Layers, ShieldCheck, UserCheck, X } from 'lucide-react';
import type { AnalysisMode, AuthorStat, HotspotStat } from '../engine/GourceEngine';

interface InsightsDrawerProps {
  open: boolean;
  analysisMode: AnalysisMode;
  highlightedAuthorId: string | null;
  topAuthors: AuthorStat[];
  topHotspots: HotspotStat[];
  onClose: () => void;
  onChangeMode: (mode: AnalysisMode) => void;
  onHighlightAuthor: (authorId: string | null) => void;
  onFocusFile: (nodeId: string) => void;
}

const MODE_OPTIONS: Array<{
  id: AnalysisMode;
  label: string;
  desc: string;
  Icon: typeof Layers;
}> = [
  { id: 'language', label: 'Language', desc: 'Color by extension', Icon: Layers },
  { id: 'heatmap', label: 'Heatmap', desc: 'High churn glows red', Icon: Flame },
  { id: 'ownership', label: 'Ownership', desc: 'Color by top author', Icon: ShieldCheck },
];

export function InsightsDrawer({
  open,
  analysisMode,
  highlightedAuthorId,
  topAuthors,
  topHotspots,
  onClose,
  onChangeMode,
  onHighlightAuthor,
  onFocusFile,
}: InsightsDrawerProps) {
  if (!open) return null;

  const maxAuthorCommits = topAuthors[0]?.commits ?? 1;
  const maxHotspotTouches = topHotspots[0]?.touchCount ?? 1;

  return (
    <aside className="absolute top-24 left-5 z-20 flex max-h-[calc(100vh-11rem)] w-72 flex-col gap-3 overflow-y-auto rounded-2xl border border-slate-700/80 bg-slate-950/85 p-3.5 text-slate-100 shadow-2xl backdrop-blur-md">
      {/* 标题栏 */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee]" />
          <h3 className="font-mono text-xs font-semibold tracking-wide text-white">
            Codebase Insights
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          title="Close insights drawer (I)"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 三大分析视图切换 */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-[10px] text-slate-400">
          <span className="font-mono uppercase">Color Mode (V)</span>
          <span className="text-slate-500">
            {MODE_OPTIONS.find((m) => m.id === analysisMode)?.desc}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-900/90 p-1">
          {MODE_OPTIONS.map((item) => {
            const Icon = item.Icon;
            const active = analysisMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeMode(item.id)}
                className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3 w-3" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* 热力图图例 */}
        {analysisMode === 'heatmap' && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-900/60 px-2.5 py-1.5 font-mono text-[10px] text-slate-400">
            <span>Stable</span>
            <div className="h-1.5 flex-1 rounded-full bg-gradient-to-r from-sky-400 via-teal-400 via-amber-400 to-rose-500" />
            <span className="text-rose-300">High Churn</span>
          </div>
        )}
      </div>

      {/* 贡献者代码领地（点击/悬停聚光灯高亮） */}
      <div className="flex flex-col gap-1.5 border-t border-slate-800/80 pt-2.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1 font-mono text-[10px] tracking-wide text-slate-400 uppercase">
            <UserCheck className="h-3 w-3 text-cyan-400" />
            Contributors (click to focus)
          </span>
          {highlightedAuthorId && (
            <button
              type="button"
              onClick={() => onHighlightAuthor(null)}
              className="text-[10px] text-cyan-300 hover:underline"
            >
              Clear
            </button>
          )}
        </div>

        {topAuthors.length === 0 ? (
          <div className="py-2 text-center text-[11px] text-slate-500">Waiting for commits...</div>
        ) : (
          <div className="flex flex-col gap-1">
            {topAuthors.map((author) => {
              const active = highlightedAuthorId === author.id;
              const pct = Math.max(8, Math.round((author.commits / maxAuthorCommits) * 100));
              return (
                <button
                  key={author.id}
                  type="button"
                  onClick={() => onHighlightAuthor(active ? null : author.id)}
                  className={`group flex flex-col gap-1 rounded-xl px-2.5 py-1.5 text-left transition ${
                    active
                      ? 'bg-slate-800/90 ring-1 ring-cyan-400/50'
                      : 'bg-slate-900/45 hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium text-slate-100">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: author.color,
                          boxShadow: `0 0 6px ${author.color}`,
                        }}
                      />
                      <span className="truncate">{author.name}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-slate-400">
                      {author.commits}c · {author.filesOwned}f
                    </span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${pct}%`, backgroundColor: author.color }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 高频代码热点榜（点击一键飞往定位） */}
      <div className="flex flex-col gap-1.5 border-t border-slate-800/80 pt-2.5">
        <span className="flex items-center gap-1 font-mono text-[10px] tracking-wide text-slate-400 uppercase">
          <Flame className="h-3 w-3 text-rose-400" />
          Hotspot Files (click to focus)
        </span>

        {topHotspots.length === 0 ? (
          <div className="py-2 text-center text-[11px] text-slate-500">No hotspots yet</div>
        ) : (
          <div className="flex flex-col gap-1">
            {topHotspots.map((file) => {
              const heatRatio = file.touchCount / maxHotspotTouches;
              const heatColor =
                heatRatio >= 0.78
                  ? '#f43f5e'
                  : heatRatio >= 0.5
                    ? '#fbbf24'
                    : '#38bdf8';
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => onFocusFile(file.id)}
                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-900/45 px-2.5 py-1.5 text-left transition hover:bg-slate-800/75"
                  title={`${file.id} · Primary author: ${file.primaryAuthorName}`}
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-mono text-[11px] font-medium text-slate-200">
                      {file.name}
                    </span>
                    <span className="truncate font-mono text-[9.5px] text-slate-500">
                      {file.id}
                    </span>
                  </div>
                  <span
                    className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                    style={{ backgroundColor: `${heatColor}22`, color: heatColor }}
                  >
                    {file.touchCount}×
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
