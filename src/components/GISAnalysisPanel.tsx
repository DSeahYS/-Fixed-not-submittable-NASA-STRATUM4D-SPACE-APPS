import { useState, useMemo } from 'react';
import { Trash2, Loader2, Layers } from 'lucide-react';
import type { BasinFeature } from './Globe';
import { COLORS } from '../theme/colors';
import type { AppMode } from './ModeSwitcherHUD';
import { matchesEarthClassOrArchetype } from '../lib/earthClasses';
import { computePolygonBoxOverlapFraction } from '../lib/geo';
import {
  queryVedaAoiStatistics,
  type VedaAoiStatsResult,
} from '../lib/sharedDataLoaders';

export interface AOISelection {
  bounds: [number, number, number, number]; // [minLng, minLat, maxLng, maxLat]
  areaKm2: number;
  intersectingBasins: BasinFeature[];
}

export interface GISAnalysisPanelProps {
  mode: AppMode;
  allBasins: BasinFeature[];
  selectedEarthClass?: string | null;
  aoiSelection: AOISelection | null;
  onClearAOI: () => void;
  onFlyToBasin: (basin: BasinFeature) => void;
  onHoverBasin?: (basin: BasinFeature | null) => void;
}

function matchesEarthClass(basin: BasinFeature, selectedEarthClass?: string | null): boolean {
  return matchesEarthClassOrArchetype(basin, selectedEarthClass);
}

const VEDA_COLLECTION_OPTIONS = [
  { id: 'lis-global-da-evap', label: 'NASA VEDA LIS Evapotranspiration (lis-global-da-evap)' },
  { id: 'no2-monthly', label: 'NASA VEDA OMI Tropospheric NO₂ (no2-monthly)' },
  { id: 'lis-global-da-qs', label: 'NASA VEDA LIS Surface Runoff (lis-global-da-qs)' },
] as const;

type VedaCollectionId = (typeof VEDA_COLLECTION_OPTIONS)[number]['id'];

function computeRingCosineArea(ring: number[][]): number {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  const deg2rad = Math.PI / 180;
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % ring.length];
    const dx = x1 - x0;
    if (Math.abs(dx) < 1e-12) continue;
    const lat0 = Math.max(-90, Math.min(90, y0)) * deg2rad;
    const lat1 = Math.max(-90, Math.min(90, y1)) * deg2rad;
    const dLat = lat1 - lat0;
    if (Math.abs(dLat) < 1e-9) {
      sum += dx * Math.sin(lat0);
    } else {
      sum += dx * ((Math.cos(lat0) - Math.cos(lat1)) / dLat);
    }
  }
  return Math.abs(sum);
}

function computeBasinAoiOverlap(
  basin: BasinFeature,
  bounds: [number, number, number, number]
): number {
  const [minLon, minLat, maxLon, maxLat] = bounds;
  const bbox = { minLon, maxLon, minLat, maxLat };
  const geom = basin.geometry;
  if (!geom || !geom.coordinates) return 0;

  if (geom.type === 'Polygon') {
    return computePolygonBoxOverlapFraction(geom.coordinates as number[][][], bbox);
  }

  if (geom.type === 'MultiPolygon') {
    const polys = geom.coordinates as number[][][][];
    if (!Array.isArray(polys) || polys.length === 0) return 0;
    let totalArea = 0;
    let weightedOverlap = 0;
    for (const poly of polys) {
      if (!Array.isArray(poly) || poly.length === 0) continue;
      const outerArea = computeRingCosineArea(poly[0]);
      if (outerArea <= 1e-12) continue;
      const frac = computePolygonBoxOverlapFraction(poly, bbox);
      totalArea += outerArea;
      weightedOverlap += frac * outerArea;
    }
    if (totalArea <= 1e-12) return 0;
    return Math.max(0, Math.min(1, weightedOverlap / totalArea));
  }

  return 0;
}

// Three regimes, one rule: significance is the FDR-corrected q-value (p_value_fdr < 0.05), direction is the sign of the Theil-Sen slope.
function getBasinRegime(b: BasinFeature): 'DRYING' | 'WETTING' | 'NOISE' {
  const p = b.properties.p_value_fdr;
  const slope = b.properties.theil_sen_slope;

  if (p >= 0.05) {
    return 'NOISE';
  }
  return slope < 0 ? 'DRYING' : 'WETTING';
}

export default function GISAnalysisPanel({
  mode,
  allBasins,
  selectedEarthClass,
  aoiSelection,
  onClearAOI,
  onFlyToBasin,
  onHoverBasin,
}: GISAnalysisPanelProps) {
  // State for interactive donut filtering
  const [activeRegimeFilter, setActiveRegimeFilter] = useState<
    'ALL' | 'DRYING' | 'WETTING' | 'NOISE'
  >('ALL');

  // Selected basin row highlight in ranked overview list
  const [inspectedBasinId, setInspectedBasinId] = useState<string | null>(null);

  // Live NASA VEDA AOI raster query state
  const [vedaCollection, setVedaCollection] = useState<VedaCollectionId>('lis-global-da-evap');
  const [vedaLoading, setVedaLoading] = useState<boolean>(false);
  const [vedaState, setVedaState] = useState<{ key: string; result: VedaAoiStatsResult } | null>(null);

  // Filter basins by selected Earth classification if set
  const filteredByClassBasins = useMemo(() => {
    return allBasins.filter((b) => matchesEarthClass(b, selectedEarthClass));
  }, [allBasins, selectedEarthClass]);

  // Remote Sensing Mode: Trend regime breakdown calculation based on filtered basins
  const regimeStats = useMemo(() => {
    let drying = 0;
    let wetting = 0;
    let insignificant = 0;

    for (const b of filteredByClassBasins) {
      const regime = getBasinRegime(b);
      if (regime === 'DRYING') drying++;
      else if (regime === 'WETTING') wetting++;
      else insignificant++;
    }

    const totalAreaKm2 = filteredByClassBasins.reduce(
      (acc, b) => acc + (b.properties.area_sqkm || 0),
      0
    );

    return {
      drying,
      wetting,
      insignificant,
      total: filteredByClassBasins.length,
      totalAreaKm2,
    };
  }, [filteredByClassBasins]);

  // Basins ranked by FDR q (smallest first), then by size of the trend, filtered by regime and earth class
  const rankedBasins = useMemo(() => {
    return filteredByClassBasins
      .filter((b) => {
        if (activeRegimeFilter === 'ALL') return true;
        return getBasinRegime(b) === activeRegimeFilter;
      })
      .map((b) => ({
        basin: b,
        fdrQ: b.properties.p_value_fdr,
      }))
      .sort(
        (a, b) =>
          a.fdrQ - b.fdrQ ||
          Math.abs(b.basin.properties.theil_sen_slope) - Math.abs(a.basin.properties.theil_sen_slope)
      );
  }, [filteredByClassBasins, activeRegimeFilter]);

  const selectedOverviewBasinId = inspectedBasinId ?? rankedBasins[0]?.basin.properties.basin_id ?? null;

  // GIS AOI Mode stats weighted by exact Sutherland-Hodgman polygon overlap
  const aoiStats = useMemo(() => {
    if (!aoiSelection) {
      return {
        count: 0,
        rawCount: 0,
        areaKm2: 0,
        weightedBasinAreaKm2: 0,
        weightedMeanSlope: 0,
        drying: 0,
        wetting: 0,
        stable: 0,
        fluxGt: 0,
        weightedBasins: [] as Array<{
          basin: BasinFeature;
          overlap: number;
          effectiveAreaKm2: number;
        }>,
      };
    }

    const weightedBasins: Array<{
      basin: BasinFeature;
      overlap: number;
      effectiveAreaKm2: number;
    }> = [];

    for (const b of aoiSelection.intersectingBasins) {
      const overlap = computeBasinAoiOverlap(b, aoiSelection.bounds);
      if (overlap <= 1e-4) continue; // Prevent corner-clipping distortion
      const baseArea = b.properties.area_sqkm || 0;
      weightedBasins.push({
        basin: b,
        overlap,
        effectiveAreaKm2: baseArea * overlap,
      });
    }

    weightedBasins.sort((a, b) => b.overlap - a.overlap);

    let drying = 0;
    let wetting = 0;
    let stable = 0;
    let fluxGt = 0;
    let weightedBasinAreaKm2 = 0;
    let slopeAreaSum = 0;
    let overlapSum = 0;
    let slopeOverlapSum = 0;

    for (const item of weightedBasins) {
      const slope = item.basin.properties.theil_sen_slope;
      if (slope < -0.3) drying++;
      else if (slope > 0.3) wetting++;
      else stable++;

      weightedBasinAreaKm2 += item.effectiveAreaKm2;
      slopeAreaSum += slope * item.effectiveAreaKm2;
      overlapSum += item.overlap;
      slopeOverlapSum += slope * item.overlap;

      // 1 cm/yr * effective overlapping area (km²) * 10^-5 = Gt/yr water equivalent
      const annualGt = slope * item.effectiveAreaKm2 * 1e-5;
      fluxGt += annualGt;
    }

    const weightedMeanSlope =
      weightedBasinAreaKm2 > 0
        ? slopeAreaSum / weightedBasinAreaKm2
        : overlapSum > 0
          ? slopeOverlapSum / overlapSum
          : 0;

    return {
      count: weightedBasins.length,
      rawCount: aoiSelection.intersectingBasins.length,
      areaKm2: aoiSelection.areaKm2,
      weightedBasinAreaKm2: Math.round(weightedBasinAreaKm2),
      weightedMeanSlope: +weightedMeanSlope.toFixed(3),
      drying,
      wetting,
      stable,
      fluxGt: +fluxGt.toFixed(2),
      weightedBasins,
    };
  }, [aoiSelection]);

  const activeVedaKey = aoiSelection
    ? `${aoiSelection.bounds.map((v) => v.toFixed(3)).join(',')}::${vedaCollection}`
    : '';
  const activeVedaResult =
    vedaState && vedaState.key === activeVedaKey ? vedaState.result : null;

  const handleQueryVeda = async () => {
    if (!aoiSelection || vedaLoading) return;
    const targetKey = activeVedaKey;
    const targetCollection = vedaCollection;
    setVedaLoading(true);
    try {
      const result = await queryVedaAoiStatistics(aoiSelection.bounds, targetCollection);
      setVedaState({ key: targetKey, result });
    } finally {
      setVedaLoading(false);
    }
  };

  // Donut chart calculations (Circumference C = 2 * PI * r)
  const r = 38;
  const C = 2 * Math.PI * r;
  const totalCount = regimeStats.total || 1;
  const pCrit = (regimeStats.drying / totalCount) * C;
  const pWet = (regimeStats.wetting / totalCount) * C;
  const pInsignif = (regimeStats.insignificant / totalCount) * C;

  const toggleRegimeFilter = (regime: 'DRYING' | 'WETTING' | 'NOISE') => {
    setActiveRegimeFilter((prev) => (prev === regime ? 'ALL' : regime));
  };

  if (mode === 'AGENT') return null;

  const slopeClass = (v: number) => (v === 0 ? 'text-ink-2' : v < 0 ? 'text-dry-3' : 'text-wet-3');
  const signed = (v: number, digits: number) => `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;

  const donutSegments = [
    {
      key: 'DRYING' as const,
      color: COLORS.dry3,
      len: pCrit,
      offset: 0,
    },
    {
      key: 'WETTING' as const,
      color: COLORS.wet3,
      len: pWet,
      offset: -pCrit,
    },
    {
      key: 'NOISE' as const,
      color: COLORS.ink3,
      len: pInsignif,
      offset: -(pCrit + pWet),
    },
  ];

  return (
    <div className="flex w-full flex-col gap-4 text-label text-ink-2">
      {mode === 'REMOTE_SENSING' ? (
        <>
          {/* Summary line */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="tnum m-0 text-caption text-ink-3">
              {regimeStats.total} regions, {regimeStats.totalAreaKm2.toLocaleString()} km² in total
            </p>
            {selectedEarthClass && <span className="tag">{selectedEarthClass}</span>}
          </div>

          {/* Donut: trend regimes */}
          <section aria-label="Trend regimes" className="flex flex-col items-center gap-3">
            <div className="flex w-full items-center justify-between">
              <h3 className="m-0 text-body font-semibold text-ink-1">Trend regimes (FDR q &lt; 0.05)</h3>
              {activeRegimeFilter !== 'ALL' && (
                <button type="button" onClick={() => setActiveRegimeFilter('ALL')} className="btn btn-ghost btn-sm">
                  Reset
                </button>
              )}
            </div>

            <div className="relative flex h-28 w-28 items-center justify-center">
              <svg className="h-full w-full -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
                {donutSegments.map((seg) => (
                  <circle
                    key={seg.key}
                    cx="50"
                    cy="50"
                    r={r}
                    fill="transparent"
                    stroke={seg.color}
                    strokeWidth={activeRegimeFilter === seg.key ? '14' : '11'}
                    strokeDasharray={`${seg.len} ${C - seg.len}`}
                    strokeDashoffset={seg.offset}
                    className="cursor-pointer transition-all duration-200"
                    style={{
                      opacity: activeRegimeFilter === 'ALL' || activeRegimeFilter === seg.key ? 1 : 0.35,
                    }}
                    onClick={() => toggleRegimeFilter(seg.key)}
                  />
                ))}
              </svg>

              <div className="pointer-events-none absolute flex flex-col items-center text-center">
                <span className="tnum text-title font-semibold text-ink-1">
                  {activeRegimeFilter === 'ALL'
                    ? regimeStats.total
                    : activeRegimeFilter === 'DRYING'
                    ? regimeStats.drying
                    : activeRegimeFilter === 'WETTING'
                    ? regimeStats.wetting
                    : regimeStats.insignificant}
                </span>
                <span className="text-caption text-ink-3">
                  {activeRegimeFilter === 'ALL'
                    ? 'Regions'
                    : activeRegimeFilter === 'DRYING'
                    ? 'Drying'
                    : activeRegimeFilter === 'WETTING'
                    ? 'Wetting'
                    : 'Not significant'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Filter regions by trend regime">
              <button
                type="button"
                onClick={() => toggleRegimeFilter('DRYING')}
                aria-pressed={activeRegimeFilter === 'DRYING'}
                className="chip"
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-dry-3" aria-hidden="true" />
                <span className="tnum">Significant drying ({regimeStats.drying})</span>
              </button>
              <button
                type="button"
                onClick={() => toggleRegimeFilter('WETTING')}
                aria-pressed={activeRegimeFilter === 'WETTING'}
                className="chip"
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-wet-3" aria-hidden="true" />
                <span className="tnum">Significant wetting ({regimeStats.wetting})</span>
              </button>
              <button
                type="button"
                onClick={() => toggleRegimeFilter('NOISE')}
                aria-pressed={activeRegimeFilter === 'NOISE'}
                className="chip"
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-ink-3" aria-hidden="true" />
                <span className="tnum">Not significant ({regimeStats.insignificant})</span>
              </button>
            </div>
          </section>

          {/* Ranked regions */}
          <section aria-label="Regions ranked by FDR q" className="flex min-h-[160px] flex-col gap-2 border-t border-line pt-4">
            <div className="flex items-center justify-between">
              <h3 className="m-0 text-body font-semibold text-ink-1">Regions ranked by FDR q</h3>
              {activeRegimeFilter !== 'ALL' && (
                <button type="button" onClick={() => setActiveRegimeFilter('ALL')} className="btn btn-ghost btn-sm">
                  Clear filter
                </button>
              )}
            </div>

            {/* Not-significant regions: naive vs corrected p, read from the data */}
            {activeRegimeFilter === 'NOISE' && (
              <div className="flex flex-col gap-1 text-caption text-ink-2">
                <span className="tag tag-warn self-start">Not significant after autocorrelation correction and FDR</span>
                {rankedBasins.slice(0, 6).map(({ basin }) => {
                  const bp = basin.properties as any;
                  const fmt = (v: unknown) => (typeof v === 'number' ? v.toFixed(3) : 'n/a');
                  return (
                    <span key={bp.basin_id} className="tnum">
                      <strong className="font-semibold text-ink-1">{bp.basin_name}</strong>: naive p = {fmt(bp.p_value_naive)}, corrected p = {fmt(bp.p_value_corrected)}, FDR q = {fmt(bp.p_value_fdr)}.
                    </span>
                  );
                })}
              </div>
            )}

            <div className="flex flex-col border-y border-line">
              <div className="grid grid-cols-[32px_56px_1fr_72px] items-center px-2 py-1.5 text-caption text-ink-3">
                <span>Rank</span>
                <span>FDR q</span>
                <span>Region</span>
                <span className="text-right">cm/yr</span>
              </div>

              <div className="custom-scrollbar max-h-56 divide-y divide-line overflow-y-auto border-t border-line">
                {rankedBasins.length === 0 ? (
                  <div className="p-4 text-center text-caption text-ink-3">No regions match the active filter.</div>
                ) : (
                  rankedBasins.slice(0, 15).map(({ basin, fdrQ }, idx) => {
                    const slope = basin.properties.theil_sen_slope;
                    const isSelected = selectedOverviewBasinId === basin.properties.basin_id;
                    return (
                      <button
                        type="button"
                        key={basin.properties.basin_id}
                        onClick={() => {
                          setInspectedBasinId(basin.properties.basin_id);
                          onFlyToBasin(basin);
                        }}
                        onMouseEnter={() => onHoverBasin?.(basin)}
                        onMouseLeave={() => onHoverBasin?.(null)}
                        onFocus={() => onHoverBasin?.(basin)}
                        onBlur={() => onHoverBasin?.(null)}
                        aria-current={isSelected ? 'true' : undefined}
                        className={`grid min-h-[32px] w-full cursor-pointer grid-cols-[32px_56px_1fr_72px] items-center border-0 border-l-2 bg-transparent px-2 py-1.5 text-left text-ink-2 hover:bg-surface-2 ${
                          isSelected ? 'border-accent bg-surface-2' : 'border-transparent'
                        }`}
                      >
                        <span className="tnum text-caption text-ink-3">{idx + 1}</span>
                        <span className="tnum text-caption text-ink-2">{fdrQ.toFixed(3)}</span>
                        <span className="truncate pr-2 text-label text-ink-1" title={basin.properties.basin_name}>
                          {basin.properties.basin_name}
                        </span>
                        <span className={`tnum text-right text-label font-semibold ${slopeClass(slope)}`}>
                          {signed(slope, 2)}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </section>

          {/* Concise pointer to deep statistical views */}
          <p className="m-0 rounded-md border border-line bg-surface-1 px-3 py-2 text-caption text-ink-3">
            Select a region above to open its 4-test consensus, diagnostics, and confidence intervals in the{' '}
            <strong className="font-medium text-ink-1">Inspector Statistics</strong> disclosure, or open the{' '}
            <strong className="font-medium text-ink-1">Analytics Dashboard</strong> for full cross-basin test breakdowns.
          </p>
        </>
      ) : (
        <>
          {/* Mode === 'GIS' */}
          <div className="flex items-center justify-between gap-2">
            <p className="tnum m-0 text-caption text-ink-3">
              {aoiStats.count} overlapping regions ({aoiStats.areaKm2.toLocaleString()} km² box)
            </p>
            <button
              type="button"
              onClick={onClearAOI}
              className="btn btn-ghost btn-sm"
              title="Clear selection box"
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>

          <section aria-label="Overlap-weighted AOI summary" className="flex flex-col gap-1.5 rounded-md border border-line bg-surface-1 p-3">
            <div className="flex items-baseline justify-between gap-2 text-caption">
              <span className="text-ink-3">Overlap-weighted basin area</span>
              <span className="tnum font-semibold text-ink-1">
                {aoiStats.weightedBasinAreaKm2.toLocaleString()} km²
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 text-caption">
              <span className="text-ink-3">Area-weighted mean TWS slope</span>
              <span className={`tnum font-semibold ${slopeClass(aoiStats.weightedMeanSlope)}`}>
                {signed(aoiStats.weightedMeanSlope, 2)} cm/yr
              </span>
            </div>
            {aoiStats.rawCount > aoiStats.count && (
              <span className="text-micro text-ink-3">
                Excluded {aoiStats.rawCount - aoiStats.count} corner-clipped bbox hit(s) with 0% polygon overlap.
              </span>
            )}
          </section>

          <section aria-label="Regions in the box by trend" className="flex flex-col gap-2">
            <h3 className="m-0 text-body font-semibold text-ink-1">Regions in the box, by trend</h3>
            <div className="flex flex-col gap-2">
              {[
                { label: 'Drying regions', count: aoiStats.drying, bar: 'bg-dry-2', text: 'text-dry-3' },
                { label: 'Wetting regions', count: aoiStats.wetting, bar: 'bg-wet-2', text: 'text-wet-3' },
                { label: 'Roughly stable', count: aoiStats.stable, bar: 'bg-ink-3', text: 'text-ink-2' },
              ].map((row) => (
                <div key={row.label}>
                  <div className="mb-1 flex justify-between text-caption">
                    <span className={row.text}>{row.label}</span>
                    <span className="tnum text-ink-1">{row.count}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className={`h-full rounded-full ${row.bar} transition-all duration-300`}
                      style={{ width: `${aoiStats.count ? (row.count / aoiStats.count) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section aria-label="Estimated annual flux" className="flex flex-col gap-1 border-t border-line pt-4">
            <h3 className="m-0 text-body font-semibold text-ink-1">Estimated annual water-storage change</h3>
            <div className="flex items-baseline justify-between">
              <span className="text-caption text-ink-3">Overlap-weighted annual flux</span>
              <span className={`tnum text-body font-semibold ${slopeClass(aoiStats.fluxGt)}`}>
                {aoiStats.fluxGt > 0 ? '+' : ''}
                {aoiStats.fluxGt} Gt/yr
              </span>
            </div>
            <span className="text-caption text-ink-3">
              Weighted by exact Sutherland-Hodgman polygon overlap fraction inside the selection box.
            </span>
          </section>

          {/* Overlapping Basins List with Overlap % Badges */}
          {aoiStats.weightedBasins.length > 0 && (
            <section aria-label="Intersecting basins by overlap fraction" className="flex flex-col gap-2 border-t border-line pt-4">
              <h3 className="m-0 text-body font-semibold text-ink-1">Intersecting basins</h3>
              <div className="custom-scrollbar max-h-48 divide-y divide-line overflow-y-auto rounded border border-line bg-surface-1">
                {aoiStats.weightedBasins.map(({ basin, overlap, effectiveAreaKm2 }) => {
                  const pct = overlap * 100;
                  const pctLabel = pct >= 99.5 ? '100%' : pct >= 1 ? `${Math.round(pct)}%` : `${pct.toFixed(1)}%`;
                  const slope = basin.properties.theil_sen_slope;
                  return (
                    <button
                      key={basin.properties.basin_id}
                      type="button"
                      onClick={() => onFlyToBasin(basin)}
                      onMouseEnter={() => onHoverBasin?.(basin)}
                      onMouseLeave={() => onHoverBasin?.(null)}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 bg-transparent px-2.5 py-2 text-left hover:bg-surface-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-caption font-medium text-ink-1">
                          {basin.properties.basin_name}
                        </div>
                        <div className="tnum text-micro text-ink-3">
                          {Math.round(effectiveAreaKm2).toLocaleString()} km² weighted ·{' '}
                          <span className={slopeClass(slope)}>{signed(slope, 2)} cm/yr</span>
                        </div>
                      </div>
                      <span className="tag tnum shrink-0">{pctLabel} overlap</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Live NASA VEDA AOI Raster Statistics */}
          <section aria-label="Live NASA VEDA AOI raster query" className="flex flex-col gap-2 border-t border-line pt-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="m-0 flex items-center gap-1.5 text-body font-semibold text-ink-1">
                <Layers size={14} className="text-ink-3" aria-hidden="true" />
                NASA VEDA AOI raster
              </h3>
              <span className="text-micro text-ink-3">openveda.cloud</span>
            </div>

            <label className="flex flex-col gap-1 text-caption text-ink-3">
              <span>Collection</span>
              <select
                value={vedaCollection}
                onChange={(e) => setVedaCollection(e.target.value as VedaCollectionId)}
                className="field w-full"
                disabled={vedaLoading}
              >
                {VEDA_COLLECTION_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={handleQueryVeda}
              disabled={!aoiSelection || vedaLoading}
              className="btn btn-secondary btn-sm w-full"
            >
              {vedaLoading && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
              <span>{vedaLoading ? 'Querying NASA VEDA...' : 'Query live NASA VEDA AOI raster'}</span>
            </button>

            {activeVedaResult && (
              activeVedaResult.ok ? (
                <dl className="m-0 flex flex-col divide-y divide-line rounded border border-line bg-surface-1 px-2.5 py-1 text-caption">
                  <div className="flex justify-between gap-2 py-1">
                    <dt className="text-ink-3">Mean</dt>
                    <dd className="tnum m-0 font-semibold text-ink-1">
                      {activeVedaResult.mean !== null ? activeVedaResult.mean.toFixed(4) : 'n/a'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 py-1">
                    <dt className="text-ink-3">Min / Max</dt>
                    <dd className="tnum m-0 text-ink-1">
                      {activeVedaResult.min !== null ? activeVedaResult.min.toFixed(4) : 'n/a'} /{' '}
                      {activeVedaResult.max !== null ? activeVedaResult.max.toFixed(4) : 'n/a'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 py-1">
                    <dt className="text-ink-3">Std dev</dt>
                    <dd className="tnum m-0 text-ink-1">
                      {activeVedaResult.std !== null ? activeVedaResult.std.toFixed(4) : 'n/a'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 py-1">
                    <dt className="text-ink-3">Valid pixels</dt>
                    <dd className="tnum m-0 text-ink-1">
                      {activeVedaResult.validCount !== null ? activeVedaResult.validCount.toLocaleString() : 'n/a'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 py-1">
                    <dt className="text-ink-3">Item datetime</dt>
                    <dd className="tnum m-0 text-ink-2">
                      {activeVedaResult.itemDatetime ?? 'Collection summary'}
                    </dd>
                  </div>
                </dl>
              ) : (
                <div role="status" className="rounded border border-warn/50 bg-warn/10 px-2.5 py-2 text-caption text-ink-2">
                  <span className="tag tag-warn mb-1">VEDA offline / unavailable</span>
                  <div className="text-micro text-ink-3">
                    {activeVedaResult.error || 'Could not reach NASA VEDA raster statistics endpoint.'}
                  </div>
                </div>
              )
            )}
          </section>

          <section aria-label="Selection bounds" className="flex flex-col gap-1 border-t border-line pt-4">
            <h3 className="m-0 text-body font-semibold text-ink-1">Selection bounds (WGS84)</h3>
            {aoiSelection ? (
              <div className="flex flex-col gap-1 text-caption text-ink-2">
                <div className="flex justify-between gap-2">
                  <span className="text-ink-3">Bottom-left</span>
                  <span className="tnum">
                    {aoiSelection.bounds[0].toFixed(4)}°, {aoiSelection.bounds[1].toFixed(4)}°
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-3">Top-right</span>
                  <span className="tnum">
                    {aoiSelection.bounds[2].toFixed(4)}°, {aoiSelection.bounds[3].toFixed(4)}°
                  </span>
                </div>
              </div>
            ) : (
              <span className="text-caption text-ink-3">Drag on the map to draw a box.</span>
            )}
          </section>
        </>
      )}
    </div>
  );
}
