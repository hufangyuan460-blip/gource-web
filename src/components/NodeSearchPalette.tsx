import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, FileCode2, Folder, Search, X } from 'lucide-react';
import type { SearchNodeMatch } from '../engine/GourceEngine';

interface NodeSearchPaletteProps {
  open: boolean;
  onClose: () => void;
  searchNodes: (query: string) => SearchNodeMatch[];
  onSelectNode: (nodeId: string) => void;
  /** 用于在播放过程中有新节点生长时刷新列表 */
  nodeCountSignature: number;
}

export function NodeSearchPalette({
  open,
  onClose,
  searchNodes,
  onSelectNode,
  nodeCountSignature,
}: NodeSearchPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const results = useMemo(() => {
    if (!open) return [];
    return searchNodes(query);
    // nodeCountSignature 确保播放新增节点时自动刷新候选
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query, searchNodes, nodeCountSignature]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (activeIndex >= results.length && results.length > 0) {
      setActiveIndex(results.length - 1);
    }
  }, [activeIndex, results.length]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-index="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!open) return null;

  const commitSelection = (node: SearchNodeMatch | undefined) => {
    if (!node) return;
    onSelectNode(node.id);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length > 0) {
        setActiveIndex((prev) => (prev + 1) % results.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length > 0) {
        setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      commitSelection(results[activeIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 px-4 pt-[13vh] backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0a101f]/95 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 搜索栏 */}
        <div className="flex items-center gap-2.5 border-b border-slate-800/90 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-cyan-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Fuzzy search files or paths (e.g. Gource / .ts / src)..."
            className="w-full bg-transparent font-mono text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
              title="Clear"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="hidden rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline">
            ESC
          </kbd>
        </div>

        {/* 列表标题 */}
        <div className="flex items-center justify-between border-b border-slate-800/60 bg-slate-950/50 px-4 py-1.5 text-[11px] text-slate-400">
          <span>{query.trim() ? `Matches (${results.length})` : 'Recently Active Nodes'}</span>
          <span className="font-mono text-[10px] text-slate-500">↑↓ Navigate · Enter Fly to</span>
        </div>

        {/* 候选节点列表 */}
        <div ref={listRef} className="max-h-80 overflow-y-auto p-1.5">
          {results.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500">
              {query.trim()
                ? 'No matching nodes in the current tree (the file may appear in a later commit)'
                : 'No file nodes available on the canvas yet'}
            </div>
          ) : (
            results.map((node, index) => {
              const isActive = index === activeIndex;
              const fullPath = node.kind === 'root' ? `${node.name}/` : node.id;
              const parentDir =
                node.kind === 'root'
                  ? ''
                  : fullPath.includes('/')
                    ? fullPath.slice(0, fullPath.lastIndexOf('/'))
                    : '/';

              return (
                <button
                  key={node.id || '__root__'}
                  type="button"
                  data-index={index}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => commitSelection(node)}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                    isActive
                      ? 'bg-cyan-500/15 text-white ring-1 ring-cyan-400/40'
                      : 'text-slate-300 hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {node.kind === 'file' ? (
                      <FileCode2
                        className="h-4 w-4 shrink-0"
                        style={{ color: node.color }}
                      />
                    ) : (
                      <Folder className="h-4 w-4 shrink-0 text-cyan-400" />
                    )}
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-mono text-xs font-medium text-slate-100">
                        {node.name}
                      </span>
                      {parentDir && (
                        <span className="truncate font-mono text-[10px] text-slate-500">
                          {parentDir}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {node.kind === 'file' && node.touchCount > 0 && (
                      <span className="font-mono text-[10px] text-slate-500">
                        {node.touchCount} {node.touchCount === 1 ? 'edit' : 'edits'}
                      </span>
                    )}
                    <span
                      className="rounded px-1.5 py-0.5 font-mono text-[10px] font-medium"
                      style={{
                        backgroundColor:
                          node.kind === 'file'
                            ? `${node.color}20`
                            : 'rgba(56, 189, 248, 0.15)',
                        color: node.kind === 'file' ? node.color : '#38bdf8',
                      }}
                    >
                      {node.kind === 'root'
                        ? 'ROOT'
                        : node.kind === 'dir'
                          ? 'DIR'
                          : node.ext
                            ? `.${node.ext}`
                            : 'FILE'}
                    </span>
                    {isActive && <CornerDownLeft className="h-3.5 w-3.5 text-cyan-300" />}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
