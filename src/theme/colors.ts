/**
 * Design tokens as hex strings, for places CSS classes cannot reach:
 * Recharts props, canvas drawing and inline SVG attributes.
 * Keep in step with the @theme block in src/index.css. In JSX className, use the Tailwind utilities instead.
 */
export const COLORS = {
  canvas: '#0d1013',
  surface1: '#15191c',
  surface2: '#1e2226',
  line: '#32363a',
  lineStrong: '#494e52',
  ink1: '#eceff2',
  ink2: '#b9bec4',
  ink3: '#9399a0',
  accent: '#bbd2de',
  ok: '#59c886',
  warn: '#eab532',
  danger: '#f75d59',
  /** Data only: drying (dry) to wetting (wet). */
  dry3: '#ff6557',
  dry2: '#cd6151',
  dry1: '#966258',
  trendZero: '#494e52',
  wet1: '#517791',
  wet2: '#478cc4',
  wet3: '#4ea4f1',
} as const;

/**
 * Design tokens as CSS custom properties, for Recharts props and inline SVG attributes
 * that adapt automatically between dark and light themes via src/index.css.
 */
export const COLORS_CSS = {
  canvas: 'var(--color-canvas)',
  surface1: 'var(--color-surface-1)',
  surface2: 'var(--color-surface-2)',
  line: 'var(--color-line)',
  lineStrong: 'var(--color-line-strong)',
  ink1: 'var(--color-ink-1)',
  ink2: 'var(--color-ink-2)',
  ink3: 'var(--color-ink-3)',
  accent: 'var(--color-accent)',
  ok: 'var(--color-ok)',
  warn: 'var(--color-warn)',
  danger: 'var(--color-danger)',
} as const;

/**
 * Categorical series colours for multi-variable charts (rainfall, temperature, soil moisture, ...).
 * Deliberately not red or blue, which mean drying and wetting everywhere else. Use them in this order.
 */
export const SERIES = ['#bbd2de', '#e0a458', '#8fbf8f', '#c59ad6', '#d9c7a3'] as const;

/** Shared Recharts styling so every chart reads as one system. */
export const CHART = {
  tick: { fontSize: 11, fill: COLORS_CSS.ink3 },
  grid: COLORS_CSS.line,
  axis: COLORS_CSS.lineStrong,
  tooltip: {
    contentStyle: {
      background: COLORS_CSS.surface2,
      border: `1px solid ${COLORS_CSS.line}`,
      borderRadius: 6,
      fontSize: 12,
      color: COLORS_CSS.ink1,
    },
    labelStyle: { color: COLORS_CSS.ink2 },
    itemStyle: { color: COLORS_CSS.ink1 },
  },
} as const;

/** Red for a falling trend, blue for a rising one, grey when the sign is not known. */
export function trendColor(slope: number | null | undefined): string {
  if (slope == null || !Number.isFinite(slope) || slope === 0) return COLORS.ink3;
  return slope < 0 ? COLORS.dry3 : COLORS.wet3;
}
