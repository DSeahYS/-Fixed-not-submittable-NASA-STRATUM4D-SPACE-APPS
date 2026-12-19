import { useEffect, type RefObject } from 'react';
import type { BasinFeature } from '../Globe';
import { GIBS_LAYERS, getEffectiveGibsDate, type LayerKind } from '../../lib/gibs';
import { fmtSigned } from '../../lib/glossary';
import { COLORS } from '../../theme/colors';

export type ActiveVariable = 'tws' | 'precip' | 'et' | 'runoff' | 'temp' | 'soil' | 'ndvi' | 'no2';

export interface EofModeEntry {
  mode: number;
  label: string;
  variance_explained_pct: number;
  pc_series: number[];
  loadings: Record<string, number>;
  enso_r?: number | null;
}

export interface EofModesPayload {
  method?: string;
  note?: string;
  n_basins: number;
  n_epochs: number;
  dates: string[];
  modes: EofModeEntry[];
}

export interface TripleCenterEntry {
  jpl_slope: number;
  csr_slope: number;
  gsfc_slope: number;
  gsfc_ci_low: number;
  gsfc_ci_high: number;
  gsfc_p_hr: number;
  gsfc_z_hr: number;
  gsfc_n_valid: number;
  ensemble_mean_slope: number;
  ensemble_std_cm_yr: number;
  ensemble_range_cm_yr: number;
  r_jpl_gsfc: number;
  r_csr_gsfc: number;
  triple_consensus: '3/3_AGREE' | '2/3_MAJORITY' | 'DIVERGE';
}

export interface TripleCenterPayload {
  source?: string;
  gsfc_file?: string;
  basins_evaluated: number;
  consensus_counts?: Record<string, number>;
  basins: Record<string, TripleCenterEntry>;
}

export interface CausalEdgeEntry {
  from: string;
  to: string;
  f_stat: number;
  p_value: number;
  n_obs: number;
  best_lag_months: number;
  std_beta: number;
  delta_r2: number;
  q_fdr: number;
  significant: boolean;
}

export interface MultiChangepointItem {
  date: string;
  year: number;
  mean_before_cm: number;
  mean_after_cm: number;
  shift_cm: number;
}

export interface MultiChangepointsSummary {
  changepoints: MultiChangepointItem[];
  n_segments: number;
  method: string;
  n_valid: number;
  rho1: number;
  n_eff: number;
}

export interface CausalAndCpEntry {
  causal_edges: CausalEdgeEntry[];
  multi_changepoints: MultiChangepointsSummary;
}

export interface CausalAndCpPayload {
  method?: string;
  max_lag_months?: number;
  edges_tested: number;
  edges_significant_fdr05: number;
  basins_evaluated: number;
  basins_with_1_changepoint?: number;
  basins_with_multi_changepoints?: number;
  note?: string;
  basins: Record<string, CausalAndCpEntry>;
}

export interface NisarGranuleEntry {
  granule_name: string;
  start_time: string;
  stop_time: string;
  flight_direction: string;
  path_number: number;
  url: string;
}

export interface NisarHotspotEntry {
  label: string;
  gunw_sample_count: number;
  sme2_sample_count: number;
  latest_gunw_time: string;
  granules: NisarGranuleEntry[];
}

export interface NisarCatalogPayload {
  source?: string;
  note?: string;
  hotspots: Record<string, NisarHotspotEntry>;
}

export interface SwotObservationEntry {
  date: string;
  wse_m: number;
  width_m: number | null;
  discharge_m3s: number | null;
}

export interface SwotReachEntry {
  reach_id: string;
  label: string;
  n_observations: number;
  wse_min_m: number;
  wse_max_m: number;
  discharge_available: boolean;
  observations: SwotObservationEntry[];
}

export interface SwotHydrocronPayload {
  source?: string;
  note?: string;
  reaches: Record<string, SwotReachEntry>;
}

export type BasinMapMode = 'trend' | 'consensus' | 'jpl_csr' | 'triple_spread' | 'driver' | 'toe' | 'regime' | 'eof1' | 'eof2';

export const MAP_MODE_OPTIONS: { id: BasinMapMode; label: string; description: string }[] = [
  { id: 'trend', label: 'Trend slope', description: 'Colour basins by Theil-Sen trend slope for the selected variable.' },
  { id: 'consensus', label: '4-test consensus', description: 'Agreement across Naive MK, Hamed-Rao, Seasonal MK, and OLS-AR(1).' },
  { id: 'jpl_csr', label: 'JPL vs CSR agreement', description: 'Cross-centre mascon agreement between NASA JPL and UT CSR RL06.3.' },
  { id: 'triple_spread', label: 'Triple-center spread', description: 'Trend standard deviation (cm/yr) across NASA JPL, UT CSR, and NASA GSFC mascons.' },
  { id: 'driver', label: 'Optimal climate driver', description: 'Strongest lagged teleconnection index (ENSO MEI, IOD DMI, or NAO).' },
  { id: 'toe', label: 'Time of emergence', description: 'Year when trend signal-to-noise ratio exceeds 2.' },
  { id: 'regime', label: 'Regime model (BIC)', description: 'Best-fitting temporal trajectory: linear, step change, quadratic, or null.' },
  { id: 'eof1', label: 'EOF Mode 1 (PCA)', description: 'Leading global water-redistribution anomaly pattern (area-weighted SVD loading, −1 to +1).' },
  { id: 'eof2', label: 'EOF Mode 2 (PCA)', description: 'Second orthogonal water-redistribution anomaly pattern (area-weighted SVD loading, −1 to +1).' },
];

export function tripleSpreadColor(std: number | null | undefined): string {
  if (typeof std !== 'number' || !Number.isFinite(std)) return '#6b7280';
  if (std < 0.15) return '#59c886';
  if (std <= 0.5) return '#eab532';
  return '#f75d59';
}

export function eofLoadingColor(loading: number | null | undefined): string {
  if (typeof loading !== 'number' || !Number.isFinite(loading)) return '#494e52';
  if (loading <= -0.5) return '#cd6151';
  if (loading <= -0.15) return '#966258';
  if (loading >= 0.5) return '#0d9488';
  if (loading >= 0.15) return '#2b8c85';
  return '#6b7280';
}

export function getMapModeLegend(mode: BasinMapMode): { label: string; color: string; hatch?: boolean }[] {
  switch (mode) {
    case 'consensus':
      return [
        { label: 'Agree significant', color: '#59c886' },
        { label: 'Methods disagree', color: '#eab532' },
        { label: 'Agree not significant', color: '#6b7280' },
      ];
    case 'jpl_csr':
      return [
        { label: 'Agree', color: '#4ea4f1' },
        { label: 'Diverge', color: '#f75d59' },
        { label: 'Unavailable', color: '#6b7280' },
      ];
    case 'triple_spread':
      return [
        { label: 'Low <0.15 cm/yr', color: '#59c886' },
        { label: 'Moderate 0.15–0.5', color: '#eab532' },
        { label: 'High >0.5 cm/yr', color: '#f75d59' },
        { label: 'Unavailable', color: '#6b7280' },
      ];
    case 'driver':
      return [
        { label: 'ENSO MEI', color: '#e0a458' },
        { label: 'IOD DMI', color: '#c59ad6' },
        { label: 'NAO', color: '#59c886' },
        { label: 'No strong driver', color: '#494e52' },
      ];
    case 'toe':
      return [
        { label: 'Emerged (≤2026)', color: '#59c886' },
        { label: 'Near-term (2027–2040)', color: '#eab532' },
        { label: 'Long-term (>2040)', color: '#f75d59' },
        { label: 'Not significant', color: '#494e52' },
      ];
    case 'regime':
      return [
        { label: 'Step change', color: '#f75d59' },
        { label: 'Accelerating / Quad', color: '#eab532' },
        { label: 'Linear', color: '#4ea4f1' },
        { label: 'Null / flat', color: '#6b7280' },
      ];
    case 'eof1':
    case 'eof2':
      return [
        { label: 'Negative loading (−1)', color: '#cd6151' },
        { label: 'Near zero (0)', color: '#6b7280' },
        { label: 'Positive loading (+1)', color: '#0d9488' },
      ];
    case 'trend':
    default:
      return [
        { label: `Strong drying (≤−${TREND_STRONG})`, color: COLORS.dry3 },
        { label: 'Moderate drying', color: COLORS.dry2 },
        { label: 'Near zero', color: COLORS.trendZero },
        { label: 'Moderate wetting', color: COLORS.wet2 },
        { label: `Strong wetting (≥+${TREND_STRONG})`, color: COLORS.wet3 },
        { label: 'Not significant', color: COLORS.trendZero, hatch: true },
      ];
  }
}

/** FDR-corrected significance, the one definition the shell uses everywhere. */
export const FDR_ALPHA = 0.05;

export function isSignificant(b: BasinFeature): boolean {
  return b.properties.p_value_fdr < FDR_ALPHA;
}

/** Signed number with a real minus sign, e.g. "−0.71" or "+0.09" (one shared formatter, see lib/glossary). */
export { fmtSigned };

/**
 * Trend bins used by the globe's water-storage fill (Globe.tsx, getBasinMultiVariableColor):
 * |trend| above 0.9 cm/yr is the strongest colour, 0.18 to 0.9 the moderate one, and below 0.18 neutral grey.
 */
export const TREND_STRONG = 0.9;
export const TREND_WEAK = 0.18;

/** Tailwind background class for a region swatch, matching the legend bins. Not significant uses the hatch. */
export function trendSwatchClass(b: BasinFeature): string {
  if (!isSignificant(b)) return 'hatch';
  const s = b.properties.theil_sen_slope;
  if (s <= -TREND_STRONG) return 'bg-dry-3';
  if (s <= -TREND_WEAK) return 'bg-dry-2';
  if (s >= TREND_STRONG) return 'bg-wet-3';
  if (s >= TREND_WEAK) return 'bg-wet-2';
  return 'bg-trend-zero';
}

export function getVariableSlopeColorHex(slope: number, activeVariable: ActiveVariable): string {
  if (activeVariable === 'tws') {
    if (slope <= -TREND_STRONG) return COLORS.dry3;
    if (slope <= -TREND_WEAK) return COLORS.dry2;
    if (slope >= TREND_STRONG) return COLORS.wet3;
    if (slope >= TREND_WEAK) return COLORS.wet2;
    return COLORS.trendZero;
  }
  if (activeVariable === 'temp') {
    if (slope >= 0.032) return '#DC2626';
    if (slope >= 0.015) return '#F97316';
    if (slope < 0) return '#38BDF8';
    return '#FBBF24';
  }
  if (activeVariable === 'precip') {
    if (slope > 0.3) return '#2563EB';
    if (slope > 0) return '#06B6D4';
    if (slope < -0.3) return '#DC2626';
    return '#F87171';
  }
  if (activeVariable === 'soil') {
    if (slope > 0.001) return '#10B981';
    if (slope > 0) return '#34D399';
    if (slope < -0.001) return '#B45309';
    return '#F59E0B';
  }
  if (activeVariable === 'et') {
    if (slope > 0.005) return '#0EA5E9';
    if (slope > 0) return '#38BDF8';
    if (slope < -0.005) return '#D97706';
    return '#FBBF24';
  }
  if (activeVariable === 'runoff') {
    if (slope > 0.5) return '#2563EB';
    if (slope > 0) return '#38BDF8';
    if (slope < -0.5) return '#E11D48';
    return '#FB7185';
  }
  if (activeVariable === 'ndvi') {
    if (slope > 0.002) return '#059669';
    if (slope > 0) return '#34D399';
    if (slope < -0.002) return '#B45309';
    return '#F59E0B';
  }
  return slope > 0 ? '#C026D3' : '#0EA5E9';
}

export function getVariableColorHex(basin: BasinFeature, activeVariable: ActiveVariable): string {
  if (activeVariable === 'tws') {
    return getVariableSlopeColorHex(basin.properties.theil_sen_slope ?? 0, 'tws');
  }
  const vs = basin.properties.var_stats?.[activeVariable] ?? null;
  if (!vs) return '#1E293B';
  return getVariableSlopeColorHex(vs.slope, activeVariable);
}

export interface VariableStatResolved {
  available: boolean;
  slope: number;
  p: number;
  significant: boolean;
  unit: string;
}

export interface VariableLegendMeta {
  title: string;
  unit: string;
  minLabel: string;
  midLabel: string;
  maxLabel: string;
  bins: string[];
  help: string;
}

export const VARIABLE_LEGEND_META: Record<ActiveVariable, VariableLegendMeta> = {
  tws: {
    title: 'Water-storage trend, cm/yr',
    unit: 'cm/yr',
    minLabel: `−${TREND_STRONG} drying`,
    midLabel: '0',
    maxLabel: `wetting +${TREND_STRONG}`,
    bins: [COLORS.dry3, COLORS.dry2, COLORS.trendZero, COLORS.wet2, COLORS.wet3],
    help: 'Same scale in 3D and 2D. Between −0.18 and +0.18 cm/yr is neutral grey.',
  },
  precip: {
    title: 'Precipitation trend, mm/mo/yr',
    unit: 'mm/mo/yr',
    minLabel: '−0.3 drier',
    midLabel: '0',
    maxLabel: 'wetter +0.3',
    bins: ['#DC2626', '#F87171', '#06B6D4', '#2563EB'],
    help: 'NASA POWER (MERRA-2) monthly precipitation trend; FDR q < 0.05.',
  },
  temp: {
    title: 'Air temperature trend, °C/yr',
    unit: '°C/yr',
    minLabel: 'cooling',
    midLabel: '0',
    maxLabel: 'warming +0.032',
    bins: ['#38BDF8', '#FBBF24', '#F97316', '#DC2626'],
    help: 'NASA POWER 2 m air temperature trend; FDR q < 0.05.',
  },
  soil: {
    title: 'Root-zone soil moisture trend, /yr',
    unit: '/yr',
    minLabel: '−0.001 drier',
    midLabel: '0',
    maxLabel: 'wetter +0.001',
    bins: ['#B45309', '#F59E0B', '#34D399', '#10B981'],
    help: 'NASA POWER root-zone soil wetness fraction trend; FDR q < 0.05.',
  },
  et: {
    title: 'Evapotranspiration trend, MJ/m²/day/yr',
    unit: 'MJ/m²/day/yr',
    minLabel: '−0.005 lower',
    midLabel: '0',
    maxLabel: 'higher +0.005',
    bins: ['#D97706', '#FBBF24', '#38BDF8', '#0EA5E9'],
    help: 'NASA POWER EVPTRNS energy flux (MJ/m²/day/yr); VEDA LIS basins use mm/mo/yr; FDR q < 0.05.',
  },
  runoff: {
    title: 'Total runoff trend, mm/mo/yr',
    unit: 'mm/mo/yr',
    minLabel: '−0.5 lower',
    midLabel: '0',
    maxLabel: 'higher +0.5',
    bins: ['#E11D48', '#FB7185', '#38BDF8', '#2563EB'],
    help: 'NASA VEDA LIS surface runoff trend on sampled basins; dark slate if unavailable.',
  },
  ndvi: {
    title: 'MODIS NDVI trend, /yr',
    unit: '/yr',
    minLabel: '−0.002 browning',
    midLabel: '0',
    maxLabel: 'greening +0.002',
    bins: ['#B45309', '#F59E0B', '#34D399', '#059669'],
    help: 'MODIS MOD13Q1 / VIIRS vegetation greenness trend; polar basins excluded.',
  },
  no2: {
    title: 'Tropospheric NO₂ trend, 1e15 molec/cm²/yr',
    unit: '1e15 molec/cm²/yr',
    minLabel: 'falling',
    midLabel: '0',
    maxLabel: 'rising',
    bins: ['#0EA5E9', '#C026D3'],
    help: 'NASA VEDA Aura OMI tropospheric NO₂ trend (×10¹⁵ molec/cm²/yr) on sampled basins; dark slate if unavailable.',
  },
};

export function getVariableStat(b: BasinFeature, variable: ActiveVariable): VariableStatResolved {
  if (variable === 'tws') {
    const p = b.properties.p_value_fdr;
    return {
      available: true,
      slope: b.properties.theil_sen_slope,
      p,
      significant: p < FDR_ALPHA,
      unit: 'cm/yr',
    };
  }
  const vs = b.properties.var_stats?.[variable] ?? null;
  if (!vs) {
    return {
      available: false,
      slope: 0,
      p: 1,
      significant: false,
      unit: VARIABLE_LEGEND_META[variable].unit,
    };
  }
  const p = vs.q_fdr ?? vs.p_hr;
  return {
    available: true,
    slope: vs.slope,
    p,
    significant: Boolean(vs.significant && p < FDR_ALPHA),
    unit: vs.unit || VARIABLE_LEGEND_META[variable].unit,
  };
}

export function formatVariableSlope(slope: number, variable: ActiveVariable): string {
  if (variable === 'tws' || variable === 'precip') return fmtSigned(slope, 2);
  if (variable === 'temp') return fmtSigned(slope, 3);
  if (variable === 'soil' || variable === 'ndvi') return fmtSigned(slope, 4);
  if (variable === 'et') return fmtSigned(slope, Math.abs(slope) >= 0.1 ? 3 : 4);
  if (variable === 'runoff') return fmtSigned(slope, Math.abs(slope) >= 0.1 ? 2 : 3);
  if (slope === 0) return '0';
  if (Math.abs(slope) >= 1e6) {
    return `${slope > 0 ? '+' : '−'}${Math.abs(slope).toExponential(1)}`;
  }
  return fmtSigned(slope, 3);
}

export interface TrendVariableOption {
  id: ActiveVariable;
  label: string;
}

export const TREND_VARIABLE_OPTIONS: TrendVariableOption[] = [
  { id: 'tws', label: 'Water stored on land [GRACE RL06.3]' },
  { id: 'precip', label: 'Precipitation [NASA POWER]' },
  { id: 'temp', label: 'Air temperature 2m [NASA POWER]' },
  { id: 'soil', label: 'Root-zone soil moisture [NASA POWER]' },
  { id: 'et', label: 'Evapotranspiration [POWER / VEDA LIS]' },
  { id: 'runoff', label: 'Total runoff [NASA VEDA LIS]' },
  { id: 'ndvi', label: 'Vegetation greenness [MODIS MOD13Q1]' },
  { id: 'no2', label: 'Tropospheric NO₂ [NASA VEDA OMI]' },
];

/** "Ctrl K" on Windows and Linux, "⌘K" on Apple platforms. */
export function shortcutHint(): string {
  try {
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent || '';
    return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘K' : 'Ctrl K';
  } catch {
    return 'Ctrl K';
  }
}

/** Plain names for the existing layer keys. No new data: each option maps to a LayerKind that already exists. */
export interface VariableOption {
  layer: LayerKind;
  label: string;
  help: string;
  group: 'trend' | 'overlay';
}

export const VARIABLE_OPTIONS: VariableOption[] = [
  {
    layer: 'base',
    label: 'Water stored on land (GRACE)',
    help: 'Regions are coloured by their GRACE water-storage trend. No satellite overlay; the base map is Natural Earth.',
    group: 'trend',
  },
  {
    layer: 'grace-ewt',
    label: 'Water storage map (GRACE)',
    help: 'NASA GIBS image of water-storage anomaly, drawn over the region trends.',
    group: 'overlay',
  },
  {
    layer: 'surface-temp',
    label: 'Land temperature (VIIRS)',
    help: 'NASA GIBS daytime land surface temperature. Imagery starts in 2018; earlier years show the 2018 image.',
    group: 'overlay',
  },
  {
    layer: 'precipitation',
    label: 'Rainfall (GPM IMERG)',
    help: 'NASA GIBS precipitation rate. Imagery starts in 2014; earlier years show the 2014 image.',
    group: 'overlay',
  },
  {
    layer: 'ndvi',
    label: 'Vegetation (NDVI)',
    help: 'NASA GIBS vegetation greenness. Imagery starts in Feb 2000; earlier years show that image.',
    group: 'overlay',
  },
  {
    layer: 'AIRS_CO_500HPA',
    label: 'Carbon monoxide (AIRS)',
    help: 'NASA GIBS image of carbon monoxide at about 5,500 m (500 hPa).',
    group: 'overlay',
  },
  {
    layer: 'OMI_NO2',
    label: 'Nitrogen dioxide (OMI)',
    help: 'NASA GIBS image of tropospheric nitrogen dioxide.',
    group: 'overlay',
  },
];

/** Close a popover on Escape or on a pointer press outside `ref` (and outside any extra refs, such as its trigger). */
export function useDismiss(
  open: boolean,
  onClose: () => void,
  refs: RefObject<HTMLElement | null>[]
) {
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (refs.some((r) => r.current && r.current.contains(target))) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
    // refs are stable ref objects
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose]);
}

/** Paired regions from the data (dipole_partner_id and auto_discovered_dipoles), each pair once, the featured Antarctic dipole first. */
export type PairType = 'confirmed_dipole' | 'regional_contrast';

export interface AutoDiscoveredDipoleMeta {
  system?: string;
  basin_a: string;
  basin_b: string;
  name_a?: string;
  name_b?: string;
  continent_a?: string;
  continent_b?: string;
  slope_a?: number;
  slope_b?: number;
  q_fdr_a?: number;
  q_fdr_b?: number;
  opposing_divergence?: number;
  detrended_r?: number;
  inverse_correlation_r?: number;
  p_hac?: number;
  hac_delta_beta?: number;
  distance_km?: number;
  anti_phase_driver?: string | null;
  anti_phase_r_a?: number | null;
  anti_phase_r_b?: number | null;
  dipole_strength?: number;
  pair_type?: PairType | string;
  mechanism?: string;
}

export interface SummaryMeta {
  auto_discovered_dipoles?: AutoDiscoveredDipoleMeta[];
  dipole_pairs?: AutoDiscoveredDipoleMeta[];
  dipoles_detected?: unknown[];
  [key: string]: unknown;
}

export interface RegionPair {
  a: BasinFeature;
  b: BasinFeature;
  name: string;
  mechanism?: string;
  pairType: PairType;
  detrendedR?: number;
  pHac?: number;
  antiPhaseDriver?: string | null;
}

export const FEATURED_PAIR = ['BASIN_WEST_ANTARCTICA', 'BASIN_EAST_ANTARCTICA'] as const;
export const FEATURED_PAIR_LABEL = 'West vs. East Antarctica ice balance';

function resolvePairType(a: BasinFeature, b: BasinFeature, explicitOverride?: string | null): PairType {
  const explicit = explicitOverride ?? a.properties.pair_type ?? b.properties.pair_type;
  if (explicit === 'confirmed_dipole' || explicit === 'regional_contrast') {
    return explicit;
  }
  const opposingSlopes = a.properties.theil_sen_slope * b.properties.theil_sen_slope < 0;
  const r = a.properties.dipole_r ?? b.properties.dipole_r ?? 0;
  return opposingSlopes && r <= -0.3 ? 'confirmed_dipole' : 'regional_contrast';
}

export function regionPairs(
  allBasins: BasinFeature[],
  summaryMeta?: SummaryMeta | null
): RegionPair[] {
  const seen = new Set<string>();
  const pairs: RegionPair[] = [];
  const byId = new Map(allBasins.map((b) => [b.properties.basin_id, b]));
  const featuredKey = [...FEATURED_PAIR].sort().join('|');

  const pushPair = (
    a: BasinFeature | undefined,
    b: BasinFeature | undefined,
    meta?: Partial<AutoDiscoveredDipoleMeta>
  ) => {
    if (!a || !b) return;
    const key = [a.properties.basin_id, b.properties.basin_id].sort().join('|');
    if (seen.has(key)) return;
    seen.add(key);

    const defaultName =
      key === featuredKey
        ? FEATURED_PAIR_LABEL
        : `${a.properties.basin_name} and ${b.properties.basin_name}`;

    pairs.push({
      a,
      b,
      name:
        key === featuredKey
          ? FEATURED_PAIR_LABEL
          : meta?.system || a.properties.dipole_system || defaultName,
      mechanism: meta?.mechanism || a.properties.dipole_mechanism || b.properties.dipole_mechanism,
      pairType: resolvePairType(a, b, meta?.pair_type),
      detrendedR:
        typeof meta?.detrended_r === 'number'
          ? meta.detrended_r
          : typeof meta?.inverse_correlation_r === 'number'
            ? meta.inverse_correlation_r
            : a.properties.dipole_r,
      pHac: typeof meta?.p_hac === 'number' ? meta.p_hac : undefined,
      antiPhaseDriver: meta?.anti_phase_driver ?? null,
    });
  };

  if (Array.isArray(summaryMeta?.auto_discovered_dipoles)) {
    for (const d of summaryMeta.auto_discovered_dipoles) {
      pushPair(byId.get(d.basin_a), byId.get(d.basin_b), d);
    }
  }

  if (Array.isArray(summaryMeta?.dipole_pairs)) {
    for (const d of summaryMeta.dipole_pairs) {
      pushPair(byId.get(d.basin_a), byId.get(d.basin_b), d);
    }
  }

  for (const a of allBasins) {
    const pid = a.properties.dipole_partner_id;
    if (!pid) continue;
    pushPair(a, byId.get(pid));
  }

  pairs.sort((p, q) => {
    const pk = [p.a.properties.basin_id, p.b.properties.basin_id].sort().join('|') === featuredKey ? 0 : 1;
    const qk = [q.a.properties.basin_id, q.b.properties.basin_id].sort().join('|') === featuredKey ? 0 : 1;
    if (pk !== qk) return pk - qk;
    if (p.pairType !== q.pairType) return p.pairType === 'confirmed_dipole' ? -1 : 1;
    return 0;
  });
  return pairs;
}

/** The baseline date the globe's "change since the first year" mode compares against. */
export const EPOCH_BASELINE = '2003-07-15';

/**
 * The date an image layer really shows for a timeline year, after GIBS clamps to the layer's first available
 * date (same rule as the globe: year limited to 2002..2026, mid-July). AIRS carbon monoxide uses its own archive date.
 */
export function effectiveImageDate(layer: LayerKind, year: number): { date: string; clamped: boolean } | null {
  const def = layer === 'base' ? undefined : GIBS_LAYERS[layer];
  if (!def) return null;
  const date = getEffectiveGibsDate(layer, year);
  const targetMonthDay = layer === 'AIRS_CO_500HPA' ? '10-14' : '02-15';
  const wanted = `${Math.round(year)}-${targetMonthDay}`;
  return { date, clamped: wanted < def.minDate };
}

/** "Change since the first year" is only meaningful when the layer has imagery by the baseline date. */
export function epochDeltaSupported(layer: LayerKind): boolean {
  if (layer === 'base') return false;
  if (layer === 'AIRS_CO_500HPA') return true;
  const def = GIBS_LAYERS[layer];
  return !!def && def.minDate <= EPOCH_BASELINE;
}
