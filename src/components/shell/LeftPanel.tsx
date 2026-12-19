import { useMemo, useState } from 'react';
import { PanelLeftClose, Search, X } from 'lucide-react';
import type { BasinFeature } from '../Globe';
import type { LayerKind } from '../../lib/gibs';
import { GIBS_LAYERS } from '../../lib/gibs';
import Disclosure from './Disclosure';
import EarthClassSidebar from '../EarthClassSidebar';
import { matchesEarthClassOrArchetype } from '../../lib/earthClasses';
import { useI18n } from '../../i18n/I18nContext';
import type { TranslationKey } from '../../i18n/translations';
import {
  type ActiveVariable,
  type BasinMapMode,
  type EofModesPayload,
  type SummaryMeta,
  MAP_MODE_OPTIONS,
  TREND_VARIABLE_OPTIONS,
  VARIABLE_LEGEND_META,
  VARIABLE_OPTIONS,
  fmtSigned,
  formatVariableSlope,
  getMapModeLegend,
  getVariableColorHex,
  getVariableStat,
  isSignificant,
  trendSwatchClass,
  effectiveImageDate,
  regionPairs,
} from './shellUtils';

export type SignificanceLevel = 'all' | 'high' | 'likely' | 'disputed';
type RegionChip = 'all' | 'flagship' | 'drying' | 'wetting' | 'notsig';

export interface LeftPanelProps {
  allBasins: BasinFeature[];
  selectedBasinId: string | null;
  onSelectBasin: (b: BasinFeature) => void;
  activeLayer: LayerKind;
  onChangeLayer: (l: LayerKind) => void;
  significance: SignificanceLevel;
  onChangeSignificance: (s: SignificanceLevel) => void;
  selectedEarthClass: string | null;
  onSelectEarthClass: (c: string | null) => void;
  searchFilter: string;
  onSearchFilter: (q: string) => void;
  viewMode: '3D' | '2D' | '4D';
  activeVariable?: ActiveVariable;
  onChangeVariable?: (v: ActiveVariable) => void;
  mapMode?: BasinMapMode;
  onChangeMapMode?: (m: BasinMapMode) => void;
  eofModes?: EofModesPayload | null;
  overlayEnabled?: boolean;
  onToggleOverlay?: (enabled: boolean) => void;
  summaryMeta?: SummaryMeta | null;
  /** Kept for compatibility; the globe and 2D map always reflect activeVariable. */
  mapVariableIsWater?: boolean;
  onCollapse: () => void;
  /** Timeline year, used to show the date an image layer really shows. */
  year?: number;
}

const BASE_SIG_OPTIONS: { value: Exclude<SignificanceLevel, 'disputed'>; labelKey: TranslationKey; title: string }[] = [
  { value: 'all', labelKey: 'left.all', title: 'Show every region' },
  { value: 'likely', labelKey: 'left.significant', title: 'Emphasise regions with FDR q < 0.05' },
  { value: 'high', labelKey: 'left.strong', title: 'Only regions with FDR q < 0.01' },
];

const MAP_MODE_KEY: Partial<Record<BasinMapMode, TranslationKey>> = {
  trend: 'left.modeTrend',
  consensus: 'left.modeConsensus',
  jpl_csr: 'left.modeJplCsr',
  driver: 'left.modeDriver',
  toe: 'left.modeToe',
  regime: 'left.modeRegime',
};

const MAP_MODE_DESC_KEY: Partial<Record<BasinMapMode, TranslationKey>> = {
  trend: 'left.modeDescTrend',
  consensus: 'left.modeDescConsensus',
  jpl_csr: 'left.modeDescJplCsr',
  driver: 'left.modeDescDriver',
  toe: 'left.modeDescToe',
  regime: 'left.modeDescRegime',
};

const LEGEND_LABEL_KEY: Record<string, TranslationKey | undefined> = {
  'Agree significant': 'left.legendAgreeSig',
  'Methods disagree': 'left.legendMethodsDisagree',
  'Agree not significant': 'left.legendAgreeNs',
  Agree: 'left.legendAgree',
  Diverge: 'left.legendDiverge',
  Unavailable: 'left.legendUnavailable',
  'ENSO MEI': 'left.legendDriverEnso',
  'IOD DMI': 'left.legendDriverIod',
  NAO: 'left.legendDriverNao',
  'No strong driver': 'left.legendNoStrongDriver',
  'Emerged (≤2026)': 'left.legendToeEmerged',
  'Near-term (2027–2040)': 'left.legendToeNearTerm',
  'Long-term (>2040)': 'left.legendToeLongTerm',
  'Not significant': 'left.notSignificant',
  'Step change': 'left.legendRegimeStep',
  'Accelerating / Quad': 'left.legendRegimeQuad',
  Linear: 'left.legendRegimeLinear',
  'Null / flat': 'left.legendRegimeNull',
  'Negative loading (−1)': undefined,
  'Near zero (0)': undefined,
  'Positive loading (+1)': undefined,
  'Low <0.15 cm/yr': undefined,
  'Moderate 0.15–0.5': undefined,
  'High >0.5 cm/yr': undefined,
};

const VARIABLE_LABEL_META: Record<ActiveVariable, { nameKey: TranslationKey; source: string }> = {
  tws: { nameKey: 'left.varTws', source: 'GRACE RL06.3' },
  precip: { nameKey: 'left.varPrecip', source: 'NASA POWER' },
  temp: { nameKey: 'left.varTemp', source: 'NASA POWER' },
  soil: { nameKey: 'left.varSoil', source: 'NASA POWER' },
  et: { nameKey: 'left.varEt', source: 'POWER / VEDA LIS' },
  runoff: { nameKey: 'left.varRunoff', source: 'NASA VEDA LIS' },
  ndvi: { nameKey: 'left.varNdvi', source: 'MODIS MOD13Q1' },
  no2: { nameKey: 'left.varNo2', source: 'NASA VEDA OMI' },
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2015-10-14 becomes "14 Oct 2015". */
function fmtImageryDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export default function LeftPanel({
  allBasins,
  selectedBasinId,
  onSelectBasin,
  activeLayer,
  onChangeLayer,
  significance,
  onChangeSignificance,
  selectedEarthClass,
  onSelectEarthClass,
  searchFilter,
  onSearchFilter,
  viewMode,
  activeVariable = 'tws',
  onChangeVariable,
  mapMode = 'trend',
  onChangeMapMode,
  eofModes = null,
  overlayEnabled,
  onToggleOverlay,
  summaryMeta,
  onCollapse,
  year,
}: LeftPanelProps) {
  const { t } = useI18n();
  const [chip, setChip] = useState<RegionChip>('all');
  const [showAllRegions, setShowAllRegions] = useState(false);

  const stats = useMemo(() => {
    let sig = 0;
    let drying = 0;
    let wetting = 0;
    let strong = 0;
    let flagships = 0;
    let available = 0;
    for (const b of allBasins) {
      if (b.properties.is_flagship) flagships += 1;
      const st = getVariableStat(b, activeVariable);
      if (!st.available) continue;
      available += 1;
      if (st.p < 0.01) strong += 1;
      if (st.significant) {
        sig += 1;
        if (st.slope < 0) drying += 1;
        else if (st.slope > 0) wetting += 1;
      }
    }
    return {
      total: allBasins.length,
      available,
      sig,
      drying,
      wetting,
      notsig: available - sig,
      strong,
      flagships,
    };
  }, [allBasins, activeVariable]);

  const variableCounts = useMemo(() => {
    const rawMv = summaryMeta?.multi_var_summary;
    const mv =
      typeof rawMv === 'object' && rawMv !== null ? (rawMv as Record<string, unknown>) : null;
    const counts = new Map<ActiveVariable, number>();
    for (const v of TREND_VARIABLE_OPTIONS) {
      const entry = mv?.[v.id];
      const evaluated =
        typeof entry === 'object' && entry !== null
          ? (entry as Record<string, unknown>).basins_evaluated
          : undefined;
      if (typeof evaluated === 'number' && Number.isFinite(evaluated)) {
        counts.set(v.id, evaluated);
        continue;
      }
      let count = 0;
      for (const b of allBasins) {
        if (v.id === 'tws') {
          if (Number.isFinite(b.properties.theil_sen_slope)) count += 1;
        } else {
          const vs = b.properties.var_stats?.[v.id];
          if (vs != null && typeof vs.slope === 'number' && Number.isFinite(vs.slope)) count += 1;
        }
      }
      counts.set(v.id, count);
    }
    return counts;
  }, [allBasins, summaryMeta]);

  const activeVarEvaluatedCount = variableCounts.get(activeVariable) ?? stats.available;
  const isSparseVariable = allBasins.length > 0 && activeVarEvaluatedCount < 50;

  const disputedCount = useMemo(
    () => allBasins.filter((b) => b.properties.test_consensus === 'METHODS_DISAGREE').length,
    [allBasins]
  );

  const sigOptions = useMemo(
    () => [
      ...BASE_SIG_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey), title: o.title })),
      {
        value: 'disputed' as const,
        label: `${t('left.disputed')} (${disputedCount})`,
        title: 'Regions where the 4 trend tests disagree (METHODS_DISAGREE)',
      },
    ],
    [disputedCount, t]
  );

  const pairs = useMemo(() => regionPairs(allBasins, summaryMeta), [allBasins, summaryMeta]);
  const confirmedDipoles = useMemo(() => pairs.filter((p) => p.pairType === 'confirmed_dipole'), [pairs]);
  const regionalContrasts = useMemo(() => pairs.filter((p) => p.pairType === 'regional_contrast'), [pairs]);

  const regions = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return allBasins
      .filter((b) => {
        const p = b.properties;
        if (significance === 'disputed' && p.test_consensus !== 'METHODS_DISAGREE') {
          return false;
        }
        if (
          q &&
          !p.basin_name.toLowerCase().includes(q) &&
          !p.continent.toLowerCase().includes(q) &&
          !p.basin_id.toLowerCase().includes(q)
        ) {
          return false;
        }
        if (!matchesEarthClassOrArchetype(b, selectedEarthClass)) return false;
        const st = getVariableStat(b, activeVariable);
        if (chip === 'flagship') return Boolean(p.is_flagship);
        if (chip === 'drying') return st.available && st.significant && st.slope < 0;
        if (chip === 'wetting') return st.available && st.significant && st.slope > 0;
        if (chip === 'notsig') return st.available && !st.significant;
        return true;
      })
      .sort((a, b) => {
        const fa = a.properties.is_flagship ? 0 : 1;
        const fb = b.properties.is_flagship ? 0 : 1;
        if (fa !== fb) return fa - fb;
        const sa = getVariableStat(a, activeVariable);
        const sb = getVariableStat(b, activeVariable);
        if (sa.available !== sb.available) return sa.available ? -1 : 1;
        return Math.abs(sb.slope) - Math.abs(sa.slope);
      });
  }, [allBasins, searchFilter, selectedEarthClass, chip, activeVariable, significance]);

  const visibleRegions = useMemo(() => {
    if (showAllRegions || searchFilter.trim().length > 0 || regions.length <= 60) {
      return regions;
    }
    return regions.slice(0, 60);
  }, [regions, showAllRegions, searchFilter]);

  const isOverlayOn = overlayEnabled ?? activeLayer !== 'base';
  const overlayOption = VARIABLE_OPTIONS.find((v) => v.layer === activeLayer);
  const overlay = isOverlayOn && activeLayer !== 'base' ? GIBS_LAYERS[activeLayer] : undefined;
  const legendMeta = VARIABLE_LEGEND_META[activeVariable];
  const mapModeOption = MAP_MODE_OPTIONS.find((m) => m.id === mapMode) ?? MAP_MODE_OPTIONS[0];
  const modeLegend = useMemo(() => getMapModeLegend(mapMode), [mapMode]);
  const getMapModeLabel = (mode: BasinMapMode): string => {
    if (mode === 'eof1') {
      const v = eofModes?.modes?.[0]?.variance_explained_pct;
      return typeof v === 'number' && Number.isFinite(v)
        ? `EOF Mode 1 (${v.toFixed(1)}% var.)`
        : 'EOF Mode 1 (PCA)';
    }
    if (mode === 'eof2') {
      const v = eofModes?.modes?.[1]?.variance_explained_pct;
      return typeof v === 'number' && Number.isFinite(v)
        ? `EOF Mode 2 (${v.toFixed(1)}% var.)`
        : 'EOF Mode 2 (PCA)';
    }
    const key = MAP_MODE_KEY[mode];
    const fallback = MAP_MODE_OPTIONS.find((m) => m.id === mode)?.label ?? mode;
    return key ? t(key) : fallback;
  };
  const getMapModeDesc = (mode: BasinMapMode): string => {
    if (mode === 'eof1') {
      const v = eofModes?.modes?.[0]?.variance_explained_pct;
      if (typeof v === 'number' && Number.isFinite(v)) {
        return `Leading area-weighted PCA water-redistribution pattern (${v.toFixed(1)}% var., loadings −1 to +1).`;
      }
      return MAP_MODE_OPTIONS.find((m) => m.id === 'eof1')?.description ?? '';
    }
    if (mode === 'eof2') {
      const v = eofModes?.modes?.[1]?.variance_explained_pct;
      if (typeof v === 'number' && Number.isFinite(v)) {
        return `Second orthogonal PCA water-redistribution pattern (${v.toFixed(1)}% var., loadings −1 to +1).`;
      }
      return MAP_MODE_OPTIONS.find((m) => m.id === 'eof2')?.description ?? '';
    }
    const key = MAP_MODE_DESC_KEY[mode];
    const fallback = MAP_MODE_OPTIONS.find((m) => m.id === mode)?.description ?? '';
    return key ? t(key) || fallback : fallback;
  };
  const is2D = viewMode === '2D';

  const chips: { id: RegionChip; label: string; count: number }[] = [
    { id: 'all', label: t('left.all'), count: stats.total },
    ...(stats.flagships > 0 ? [{ id: 'flagship' as const, label: t('left.flagships'), count: stats.flagships }] : []),
    { id: 'drying', label: activeVariable === 'tws' ? t('left.drying') : t('left.negative'), count: stats.drying },
    { id: 'wetting', label: activeVariable === 'tws' ? t('left.wetting') : t('left.positive'), count: stats.wetting },
    { id: 'notsig', label: t('left.notSignificant'), count: stats.notsig },
  ];

  const handleClearFilters = () => {
    setChip('all');
    onSearchFilter('');
    onSelectEarthClass(null);
    onChangeSignificance('all');
  };

  return (
    <aside
      aria-label={t('left.title')}
      className="w-72 shrink-0 flex flex-col min-h-0 bg-surface-1 border-r border-line"
    >
      <div className="flex items-center justify-between gap-2 h-12 px-4 border-b border-line shrink-0">
        <h2 className="m-0 text-body font-semibold text-ink-1">{t('left.title')}</h2>
        <button
          type="button"
          className="btn btn-ghost btn-sm px-1.5"
          aria-label={t('left.hidePanel')}
          title={t('left.hidePanel')}
          onClick={onCollapse}
        >
          <PanelLeftClose size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 flex flex-col gap-3">
        {/* Basin trend variable */}
        <div>
          <label htmlFor="variable-select" className="block mb-1.5 text-label font-medium text-ink-2">
            {t('left.variable')}
          </label>
          <select
            id="variable-select"
            className="field w-full"
            value={activeVariable}
            onChange={(e) => onChangeVariable?.(e.target.value as ActiveVariable)}
          >
            {TREND_VARIABLE_OPTIONS.map((v) => {
              const meta = VARIABLE_LABEL_META[v.id];
              const count = variableCounts.get(v.id) ?? 0;
              const isSparse = allBasins.length > 0 && count < allBasins.length * 0.5;
              const coverageSuffix = isSparse ? ` · ${count}/${allBasins.length}` : '';
              return (
                <option key={v.id} value={v.id}>
                  {t(meta.nameKey)} [{meta.source}]{coverageSuffix}
                </option>
              );
            })}
          </select>
          {isSparseVariable && (
            <p
              role="note"
              className="m-0 mt-1.5 rounded-md border border-warn/40 bg-warn/10 px-2.5 py-2 text-caption text-ink-2 leading-snug tnum"
            >
              Coverage notice: Only {activeVarEvaluatedCount} of {allBasins.length} basins have full monthly records (≥24 mo) in this release (other flagships carry annual mid-year values only). Dark slate means no monthly record, not zero change.
            </p>
          )}
          {activeVariable === 'ndvi' && (
            <p
              role="note"
              className="m-0 mt-1.5 rounded-md border border-line bg-surface-2 px-2.5 py-2 text-caption text-ink-3 leading-snug"
            >
              Scale note: MODIS MOD13Q1 v061 NDVI samples a single 250 m centroid pixel (or 3×3 0.05° VIIRS patch) per basin, not a basin-wide average like GRACE.
            </p>
          )}
        </div>

        {/* Color basins by */}
        <div>
          <label htmlFor="map-mode-select" className="block mb-1.5 text-label font-medium text-ink-2">
            {t('left.colorBasinsBy')}
          </label>
          <select
            id="map-mode-select"
            className="field w-full"
            value={mapMode}
            onChange={(e) => onChangeMapMode?.(e.target.value as BasinMapMode)}
          >
            {MAP_MODE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {getMapModeLabel(opt.id)}
              </option>
            ))}
          </select>
          {mapMode !== 'trend' && (
            <p className="m-0 mt-1.5 text-caption text-ink-3">
              {getMapModeDesc(mapModeOption.id)}
            </p>
          )}
        </div>

        {/* Satellite imagery overlay (GIBS) */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="overlay-select" className="text-label font-medium text-ink-2">
              {t('left.overlayLabel')}
            </label>
            <button
              type="button"
              role="switch"
              aria-checked={isOverlayOn}
              aria-label={isOverlayOn ? t('left.hideImagery') : t('left.showImagery')}
              title={isOverlayOn ? t('left.hideImagery') : t('left.showImagery')}
              onClick={() => {
                if (onToggleOverlay) {
                  onToggleOverlay(!isOverlayOn);
                } else {
                  onChangeLayer(isOverlayOn ? 'base' : activeLayer !== 'base' ? activeLayer : 'grace-ewt');
                }
              }}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                isOverlayOn
                  ? 'bg-accent border-accent'
                  : 'bg-surface-2 border-line-strong'
              }`}
            >
              <span
                aria-hidden="true"
                className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                  isOverlayOn ? 'translate-x-4 bg-accent-ink' : 'translate-x-0.5 bg-ink-2'
                }`}
              />
            </button>
          </div>
          <select
            id="overlay-select"
            className="field w-full"
            value={activeLayer}
            onChange={(e) => onChangeLayer(e.target.value as LayerKind)}
          >
            <option value="base">{t('left.overlayNone')}</option>
            {VARIABLE_OPTIONS.filter((v) => v.group === 'overlay').map((v) => (
              <option key={v.layer} value={v.layer}>
                {v.label}
              </option>
            ))}
          </select>
          {isOverlayOn && activeLayer !== 'base' && overlayOption && (
            <p className="m-0 text-caption text-ink-3">{overlayOption.help}</p>
          )}
          {!isOverlayOn && activeLayer !== 'base' && (
            <p className="m-0 text-caption text-ink-3">{t('left.imageryPaused')}</p>
          )}
          {isOverlayOn && activeLayer !== 'base' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm mt-0.5 w-full h-auto min-h-7 py-1 justify-start whitespace-normal text-left"
              onClick={() => onChangeLayer('base')}
            >
              <X size={14} aria-hidden="true" className="shrink-0" />
              {t('left.removeImageLayer')}
            </button>
          )}
        </div>

        {/* Legend */}
        <section aria-labelledby="legend-title" className="flex flex-col gap-2">
          {mapMode === 'trend' ? (
            <>
              <div className="flex items-baseline justify-between gap-2">
                <h3 id="legend-title" className="m-0 text-label font-medium text-ink-2">
                  {t('left.legend')}
                </h3>
                <span className="text-micro text-ink-3">{legendMeta.unit}</span>
              </div>
              <div aria-hidden="true" className="flex h-2.5 rounded-sm overflow-hidden">
                {legendMeta.bins.map((hex, idx) => (
                  <div key={idx} className="flex-1" style={{ backgroundColor: hex }} />
                ))}
              </div>
              <div className="flex justify-between text-caption text-ink-3 tnum">
                <span>{legendMeta.minLabel}</span>
                <span>{legendMeta.midLabel}</span>
                <span>{legendMeta.maxLabel}</span>
              </div>
            </>
          ) : (
            <>
              <h3 id="legend-title" className="m-0 text-label font-medium text-ink-2">
                {t('left.legend')} · {getMapModeLabel(mapMode)}
              </h3>
              <ul className="m-0 p-0 list-none flex flex-col gap-1.5 text-caption text-ink-2">
                {modeLegend.map((item) => {
                  const labelKey = LEGEND_LABEL_KEY[item.label];
                  return (
                    <li key={item.label} className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={`shrink-0 w-4 h-2.5 rounded-xs border border-line ${item.hatch ? 'hatch' : ''}`}
                        style={item.hatch ? undefined : { backgroundColor: item.color }}
                      />
                      <span>{labelKey ? t(labelKey) : item.label}</span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          <Disclosure title={t('left.mapKey')} id="map-key">
            <p className="m-0 text-caption text-ink-3 tnum">{legendMeta.help}</p>
            <ul className="m-0 p-0 list-none flex flex-col gap-1.5 text-caption text-ink-3">
              {is2D ? (
                <>
                  <li className="flex items-start gap-2">
                    <span aria-hidden="true" className="hatch shrink-0 mt-0.5 w-5 h-2.5 rounded-sm" />
                    <span>Not significant (FDR q ≥ 0.05): diagonal hatch over the fill.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span aria-hidden="true" className="shrink-0 mt-0.5 w-5 h-2.5 rounded-sm border-2 border-accent" />
                    <span>Selected region: light outline.</span>
                  </li>
                </>
              ) : (
                <>
                  <li className="flex items-start gap-2">
                    <span aria-hidden="true" className="shrink-0 mt-0.5 w-5 h-2.5 rounded-sm bg-dry-2 border border-ink-1" />
                    <span>Significant (FDR q &lt; 0.05): trend colour, white outline.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span aria-hidden="true" className="hatch shrink-0 mt-0.5 w-5 h-2.5 rounded-sm" />
                    <span>Not significant: grey stripes, direction not shown.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span aria-hidden="true" className="shrink-0 mt-0.5 w-5 h-2.5 rounded-sm bg-dry-3 border-2 border-ink-1" />
                    <span>Selected region: brighter fill, solid white outline.</span>
                  </li>
                </>
              )}
            </ul>
          </Disclosure>

          <div className="mt-1">
            <div id="significance-label" className="sr-only">
              Significance
            </div>
            <div
              id="significance-lock-btn"
              className="seg w-full grid grid-cols-2 gap-0.5"
              role="group"
              aria-labelledby="significance-label"
            >
              {sigOptions.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  className="seg-item h-7 px-2 text-label tnum"
                  aria-pressed={significance === o.value}
                  title={o.value === 'high' && stats.strong === 0 ? 'No regions meet FDR q < 0.01 in this data' : o.title}
                  disabled={o.value === 'high' && stats.strong === 0}
                  onClick={() => onChangeSignificance(o.value)}
                >
                  {o.label}
                  {o.value === 'high' && stats.strong === 0 && <span className="tnum"> 0</span>}
                </button>
              ))}
            </div>
            {significance === 'likely' && (
              <p className="m-0 mt-1.5 text-caption text-ink-3 tnum">
                {is2D
                  ? `Showing the ${stats.sig} regions with FDR q < 0.05.`
                  : `Fading regions that are not significant (${stats.notsig} of ${stats.available}).`}
              </p>
            )}
            {significance === 'high' && (
              <p className="m-0 mt-1.5 text-caption text-ink-3 tnum">
                {`Strong means FDR q < 0.01. ${stats.strong} of ${stats.available} regions meet it in this data.`}
              </p>
            )}
            {significance === 'disputed' && (
              <div
                role="note"
                className="mt-2 rounded-md border border-warn/40 bg-surface-2 px-2.5 py-2 text-caption text-ink-2"
              >
                <div className="font-medium text-ink-1 tnum">
                  Why 4 trend tests split ({disputedCount} basins)
                </div>
                <p className="m-0 mt-0.5 text-ink-3 leading-snug">
                  Red-noise autocorrelation (ρ₁ ~ 0.85–0.91) shrinks effective N*, so Naive Mann-Kendall rejects the null while Hamed–Rao, Seasonal MK, or OLS-AR(1) withhold significance.
                </p>
              </div>
            )}
          </div>

          {overlay && (
            <div className="mt-1 pt-3 border-t border-line flex flex-col gap-1.5">
              <div className="text-label font-medium text-ink-2">Image layer: {overlay.title}</div>
              {(() => {
                const eff = effectiveImageDate(activeLayer, year ?? 2026);
                if (!eff) return null;
                return (
                  <div className="text-caption text-ink-3 tnum">
                    Imagery date: {fmtImageryDate(eff.date)}
                    {eff.clamped ? ' (first available; this layer has no earlier imagery)' : ''}
                  </div>
                );
              })()}
              <div
                aria-hidden="true"
                className="h-2.5 rounded-sm"
                style={{ background: `linear-gradient(to right, ${overlay.legend.colors.join(', ')})` }}
              />
              <div className="flex justify-between text-caption text-ink-3 tnum">
                <span>{overlay.legend.min}</span>
                <span>{overlay.legend.max}</span>
              </div>
            </div>
          )}
        </section>

        {/* Regions */}
        <section aria-labelledby="regions-title" className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <h3 id="regions-title" className="m-0 text-body font-semibold text-ink-1">
              {t('left.regions')}
            </h3>
            <span className="text-caption text-ink-3 tnum">
              {stats.total > 0 ? t('left.sigCount', { sig: stats.sig, total: stats.total }) : t('left.loading')}
            </span>
          </div>
          <div className="relative">
            <Search
              size={14}
              aria-hidden="true"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3 pointer-events-none"
            />
            <input
              id="region-search"
              type="search"
              className="field w-full pl-8"
              aria-label={t('left.searchRegions')}
              placeholder={t('left.searchPlaceholder')}
              value={searchFilter}
              onChange={(e) => onSearchFilter(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('left.filterGroupAria')}>
            {chips.map((c) => (
              <button
                key={c.id}
                type="button"
                className="chip"
                aria-pressed={chip === c.id}
                onClick={() => setChip(c.id)}
              >
                {c.label} <span className="tnum">{c.count}</span>
              </button>
            ))}
          </div>
          <EarthClassSidebar
            selectedClass={selectedEarthClass}
            onSelectClass={onSelectEarthClass}
            allBasins={allBasins}
            summaryMeta={summaryMeta}
          />
          {pairs.length > 0 && (
            <Disclosure title={t('left.pairedRegions')} meta={String(pairs.length)} id="left-panel-pairs">
              {confirmedDipoles.length > 0 && (
                <div className="flex flex-col gap-1">
                  <div className="text-micro font-semibold uppercase tracking-wide text-ink-3">
                    Confirmed Anti-Phase Dipoles
                  </div>
                  {confirmedDipoles.map((pair) => (
                    <button
                      key={`${pair.a.properties.basin_id}|${pair.b.properties.basin_id}`}
                      type="button"
                      onClick={() => onSelectBasin(pair.a)}
                      className="w-full text-left px-2 py-1.5 rounded border border-line bg-surface-1 hover:border-line-strong cursor-pointer flex flex-col gap-0.5"
                    >
                      <span className="text-caption font-medium text-ink-1 truncate">{pair.name}</span>
                      <span className="tnum text-micro text-ink-3">
                        {pair.a.properties.basin_name} ({fmtSigned(pair.a.properties.theil_sen_slope)}) vs {pair.b.properties.basin_name} ({fmtSigned(pair.b.properties.theil_sen_slope)})
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {regionalContrasts.length > 0 && (
                <div className="flex flex-col gap-1">
                  <div className="text-micro font-semibold uppercase tracking-wide text-ink-3">
                    Paired Regional Contrasts
                  </div>
                  {regionalContrasts.map((pair) => (
                    <button
                      key={`${pair.a.properties.basin_id}|${pair.b.properties.basin_id}`}
                      type="button"
                      onClick={() => onSelectBasin(pair.a)}
                      className="w-full text-left px-2 py-1.5 rounded border border-line bg-transparent hover:border-line-strong cursor-pointer flex flex-col gap-0.5"
                    >
                      <span className="text-caption font-medium text-ink-1 truncate">{pair.name}</span>
                      <span className="tnum text-micro text-ink-3">
                        {pair.a.properties.basin_name} ({fmtSigned(pair.a.properties.theil_sen_slope)}) vs {pair.b.properties.basin_name} ({fmtSigned(pair.b.properties.theil_sen_slope)})
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </Disclosure>
          )}
          <ul className="m-0 p-0 list-none flex flex-col gap-0.5" aria-label="Regions, flagship and strongest change first">
            {visibleRegions.map((b) => {
              const p = b.properties;
              const selected = p.basin_id === selectedBasinId;
              const isTws = activeVariable === 'tws';
              const st = getVariableStat(b, activeVariable);
              const sig = isTws ? isSignificant(b) : st.significant;
              const swatchClass = isTws
                ? trendSwatchClass(b)
                : st.available && !sig
                ? 'hatch'
                : '';
              const swatchStyle =
                !isTws && st.available && sig
                  ? { backgroundColor: getVariableColorHex(b, activeVariable) }
                  : !isTws && !st.available
                  ? { backgroundColor: '#1E293B' }
                  : undefined;

              return (
                <li key={p.basin_id}>
                  <button
                    type="button"
                    aria-current={selected ? 'true' : undefined}
                    onClick={() => onSelectBasin(b)}
                    className={`w-full flex items-center gap-2 h-[34px] px-2 rounded-md border-0 text-left text-body cursor-pointer ${
                      selected
                        ? 'bg-surface-2 text-ink-1 font-medium shadow-[inset_0_0_0_1px_var(--color-ink-1)]'
                        : 'bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink-1'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`shrink-0 w-2.5 h-2.5 rounded-xs ${swatchClass}`}
                      style={swatchStyle}
                    />
                    <span className="flex-1 min-w-0 truncate">{p.basin_name}</span>
                    {p.is_flagship && (
                      <span className="text-micro px-1 rounded border border-line text-ink-2 shrink-0">{t('left.flagshipBadge')}</span>
                    )}
                    {st.available && !sig && <span className="text-caption text-ink-3 shrink-0">n.s.</span>}
                    <span className="tnum text-ink-1 shrink-0">
                      {st.available ? (
                        <>
                          {isTws ? fmtSigned(p.theil_sen_slope) : formatVariableSlope(st.slope, activeVariable)}
                          <span className="sr-only"> {st.unit}</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
            {regions.length > visibleRegions.length && (
              <li className="pt-1.5">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm w-full"
                  onClick={() => setShowAllRegions(true)}
                >
                  {t('left.showAllRegions', { count: regions.length })}
                </button>
              </li>
            )}
            {regions.length === 0 && stats.total > 0 && (
              <li className="flex flex-col items-start gap-2 text-caption text-ink-3 py-2">
                <span>{t('left.noRegionsMatch')}</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleClearFilters}>
                  {t('left.clearFilters')}
                </button>
              </li>
            )}
          </ul>
        </section>
      </div>
    </aside>
  );
}
