/**
 * SafeHer design tokens.
 *
 * The palette is deliberately restrained: a safety application should read as an
 * instrument, not a consumer app. Semantic colours (safe / caution / critical)
 * are kept separate from the brand accent so that emergency state is never
 * signalled by the same colour as an ordinary button.
 */

export type ColorScheme = 'light' | 'dark';

export interface Palette {
  ground: string;
  surface: string;
  surfaceAlt: string;
  ink: string;
  inkMuted: string;
  line: string;
  lineStrong: string;
  accent: string;
  accentInk: string;
  accentSoft: string;
  safe: string;
  safeSoft: string;
  caution: string;
  cautionSoft: string;
  critical: string;
  criticalSoft: string;
  onCritical: string;
}

const light: Palette = {
  ground: '#F3F4F7',
  surface: '#FFFFFF',
  surfaceAlt: '#EBECF1',
  ink: '#17181F',
  inkMuted: '#5F6377',
  line: '#DBDDE5',
  lineStrong: '#C2C5D2',
  accent: '#4335C4',
  accentInk: '#FFFFFF',
  accentSoft: '#EAE8FB',
  safe: '#0B6E5F',
  safeSoft: '#DCEFEA',
  caution: '#9A5E02',
  cautionSoft: '#FBEEDA',
  critical: '#B32D26',
  criticalSoft: '#FAE3E1',
  onCritical: '#FFFFFF',
};

const dark: Palette = {
  ground: '#101118',
  surface: '#181A23',
  surfaceAlt: '#20222D',
  ink: '#E9EAF0',
  inkMuted: '#9FA3B6',
  line: '#2C2F3C',
  lineStrong: '#3D4152',
  accent: '#A79BFF',
  accentInk: '#14121F',
  accentSoft: '#241F4A',
  safe: '#5FD3BC',
  safeSoft: '#123029',
  caution: '#E8AE51',
  cautionSoft: '#332413',
  critical: '#F4837A',
  criticalSoft: '#391816',
  onCritical: '#2A0D0B',
};

export const palettes: Record<ColorScheme, Palette> = { light, dark };

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  sm: 4,
  md: 8,
  lg: 12,
  pill: 999,
} as const;

/**
 * Minimum touch target. Emergency controls must never fall below this — a
 * person under stress cannot aim precisely.
 */
export const MIN_TOUCH_TARGET = 48;

export const typography = {
  display: { fontSize: 32, lineHeight: 38, fontWeight: '700' },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  heading: { fontSize: 17, lineHeight: 23, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '400' },
  bodyStrong: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  label: { fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 1.1 },
} as const;
