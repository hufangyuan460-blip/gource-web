/**
 * 文件扩展名与节点配色映射
 * 采用高对比度暗黑霓虹色板，保证在 #050811 深色画布上清晰区分语言与模块。
 */
const EXT_COLOR_MAP: Record<string, string> = {
  ts: '#38bdf8',     // Sky Blue
  tsx: '#22d3ee',    // Cyan
  js: '#facc15',     // Yellow
  jsx: '#fde047',
  css: '#c084fc',    // Purple
  scss: '#e879f9',
  html: '#fb923c',   // Orange
  json: '#fbbf24',   // Amber
  md: '#34d399',     // Emerald
  mdx: '#10b981',
  yml: '#f472b6',    // Pink
  yaml: '#f472b6',
  glsl: '#a78bfa',   // Violet
  wgsl: '#818cf8',
  rs: '#f97316',
  go: '#06b6d4',
  py: '#60a5fa',
  sh: '#4ade80',
  svg: '#fb7185',
  png: '#f43f5e',
  test: '#2dd4bf',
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
