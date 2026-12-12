import { DIR_NODE_COLOR, ROOT_NODE_COLOR, getColorForExt } from './colors';

export type VisualThemeId = 'nebula' | 'matrix' | 'solar';

export interface VisualThemeConfig {
  id: VisualThemeId;
  label: string;
  shortLabel: string;
  bg: string;
  radialInner: string;
  radialOuter: string;
  starRgb: string;
  linkRgb: string;
  accent: string;
  accentGlow: string;
  milestonePrimary: string;
  milestoneSecondary: string;
  rootColor: string;
  dirColor: string;
  dirStrokeRgb: string;
  dirLabelRgb: string;
  scanlines: boolean;
  swatch: string;
}

export const VISUAL_THEMES: Record<VisualThemeId, VisualThemeConfig> = {
  nebula: {
    id: 'nebula',
    label: 'Deep Space Nebula',
    shortLabel: 'Nebula',
    bg: '#050811',
    radialInner: 'rgba(30, 58, 138, 0.16)',
    radialOuter: 'rgba(5, 8, 17, 0)',
    starRgb: '148, 163, 184',
    linkRgb: '148, 163, 184',
    accent: '#38bdf8',
    accentGlow: 'rgba(56, 189, 248, 0.9)',
    milestonePrimary: '#fbbf24',
    milestoneSecondary: '#38bdf8',
    rootColor: ROOT_NODE_COLOR,
    dirColor: DIR_NODE_COLOR,
    dirStrokeRgb: '203, 213, 225',
    dirLabelRgb: '203, 213, 225',
    scanlines: false,
    swatch: '#38bdf8',
  },
  matrix: {
    id: 'matrix',
    label: 'Hacker Terminal',
    shortLabel: 'Matrix',
    bg: '#020905',
    radialInner: 'rgba(16, 185, 129, 0.14)',
    radialOuter: 'rgba(2, 9, 5, 0)',
    starRgb: '74, 222, 128',
    linkRgb: '34, 197, 94',
    accent: '#4ade80',
    accentGlow: 'rgba(74, 222, 128, 0.92)',
    milestonePrimary: '#a3e635',
    milestoneSecondary: '#2dd4bf',
    rootColor: '#dcfce7',
    dirColor: '#15803d',
    dirStrokeRgb: '134, 239, 172',
    dirLabelRgb: '134, 239, 172',
    scanlines: true,
    swatch: '#4ade80',
  },
  solar: {
    id: 'solar',
    label: 'Solar Flare',
    shortLabel: 'Solar',
    bg: '#0c0507',
    radialInner: 'rgba(194, 65, 12, 0.18)',
    radialOuter: 'rgba(12, 5, 7, 0)',
    starRgb: '253, 186, 116',
    linkRgb: '251, 146, 60',
    accent: '#fb923c',
    accentGlow: 'rgba(251, 146, 60, 0.92)',
    milestonePrimary: '#fde047',
    milestoneSecondary: '#f97316',
    rootColor: '#fef3c7',
    dirColor: '#9a3412',
    dirStrokeRgb: '253, 186, 116',
    dirLabelRgb: '254, 215, 170',
    scanlines: false,
    swatch: '#fb923c',
  },
};

export const THEME_LIST: VisualThemeConfig[] = [
  VISUAL_THEMES.nebula,
  VISUAL_THEMES.matrix,
  VISUAL_THEMES.solar,
];

const MATRIX_FILE_PALETTE = [
  '#4ade80',
  '#22c55e',
  '#34d399',
  '#2dd4bf',
  '#86efac',
  '#a3e635',
  '#10b981',
];

const SOLAR_FILE_PALETTE = [
  '#fbbf24',
  '#fb923c',
  '#f97316',
  '#f59e0b',
  '#fb7185',
  '#fde047',
  '#ef4444',
];

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function getThemeFileColor(themeId: VisualThemeId, ext: string): string {
  if (themeId === 'nebula') {
    return getColorForExt(ext);
  }
  const palette = themeId === 'matrix' ? MATRIX_FILE_PALETTE : SOLAR_FILE_PALETTE;
  if (!ext) return palette[0];
  return palette[hashString(ext) % palette.length];
}

export function getThemeAuthorColor(
  themeId: VisualThemeId,
  authorId: string,
  baseColor: string
): string {
  if (themeId === 'nebula') {
    return baseColor;
  }
  const palette = themeId === 'matrix' ? MATRIX_FILE_PALETTE : SOLAR_FILE_PALETTE;
  return palette[hashString(authorId) % palette.length];
}

export function isValidThemeId(raw: string | null | undefined): raw is VisualThemeId {
  return raw === 'nebula' || raw === 'matrix' || raw === 'solar';
}
