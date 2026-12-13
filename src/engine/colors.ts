/**
 * 文件扩展名与节点配色映射
 * 采用高对比度暗黑霓虹色板，保证在 #050811 深色画布上清晰区分语言与模块。
 */
const EXT_COLOR_MAP: Record<string, string> = {
  ts: '#38bdf8',     // Sky Blue
  mts: '#38bdf8',
  cts: '#38bdf8',
  tsx: '#818cf8',    // Indigo (clearly separated from .ts)
  js: '#facc15',     // Vivid Yellow
  mjs: '#facc15',
  cjs: '#facc15',
  jsx: '#fb923c',    // Bright Orange (clearly separated from .js)
  json: '#c084fc',   // Purple (clearly separated from .js/.jsx)
  toml: '#a855f7',
  md: '#34d399',     // Emerald
  mdx: '#10b981',
  yml: '#f472b6',    // Pink
  yaml: '#f472b6',
  css: '#e879f9',    // Fuchsia
  scss: '#d946ef',
  less: '#d946ef',
  html: '#fb7185',   // Rose
  htm: '#fb7185',
  glsl: '#a78bfa',   // Violet
  wgsl: '#6366f1',
  rs: '#f97316',
  go: '#22d3ee',
  py: '#60a5fa',
  sh: '#4ade80',
  svg: '#f43f5e',
  png: '#fb7185',
  jpg: '#fb7185',
  webp: '#fb7185',
  test: '#2dd4bf',
  lock: '#94a3b8',
};

const FALLBACK_PALETTE = [
  '#38bdf8',
  '#34d399',
  '#c084fc',
  '#fbbf24',
  '#fb7185',
  '#818cf8',
  '#2dd4bf',
];

export function getExtension(filePath: string): string {
  const name = filePath.split('/').pop() ?? '';
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === name.length - 1) return '';
  return name.slice(dotIdx + 1).toLowerCase();
}

export function getColorForExt(ext: string): string {
  if (!ext) return '#94a3b8';
  const mapped = EXT_COLOR_MAP[ext];
  if (mapped) return mapped;

  let hash = 0;
  for (let i = 0; i < ext.length; i += 1) {
    hash = (hash * 31 + ext.charCodeAt(i)) | 0;
  }
  return FALLBACK_PALETTE[Math.abs(hash) % FALLBACK_PALETTE.length];
}

export const DIR_NODE_COLOR = '#64748b';
export const ROOT_NODE_COLOR = '#e2e8f0';
