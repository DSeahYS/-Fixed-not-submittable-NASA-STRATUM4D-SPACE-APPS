import { useState, useMemo, useEffect } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  ZAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ReferenceLine,
  ReferenceArea,
  Area,
  ComposedChart,
} from 'recharts';
import {
  X,
  ArrowRightLeft,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Activity,
} from 'lucide-react';
import { useModalDialog } from './shell/useModalDialog';
import { fmtSigned, regionPairs, type SummaryMeta } from './shell/shellUtils';
import { COLORS_CSS, SERIES, CHART } from '../theme/colors';
import type { BasinFeature } from './Globe';
import {
  evaluateCustomDipole,
  gradeDipoleCorrelation,
  calculatePearsonR,
  calculateAttributionPercentage,
  computeLaggedCorrelation,
  isolateSecularTrend,
  calculatePairedNeweyWestHAC,
  type CustomDipoleVerdict,
} from '../lib/statistics';
import { loadClimateIndices } from '../lib/sharedDataLoaders';

interface RegionTrendText {
  annualSlopeText: string;
  decadalSlopeText: string;
  ci95Text: string;
  significanceBadge: string;
}

/** Trend text in cm/yr first (the unit used across the app), decade rate second, real minus signs, no scientific notation. */
function formatRegionTrend(
  slope: number,
  p: number,
  q: number | undefined,
  ciLow?: number,
  ciHigh?: number,
  isStudentMode = false
): RegionTrendText {
  const fmtP = (v: number) => (v < 0.001 ? 'p < 0.001' : `p = ${v.toFixed(3)}`);
  const effective = q ?? p;
  const qLabel = isStudentMode ? 'multiple-test adjusted p' : 'FDR q';
  const qText = q !== undefined ? ` (${qLabel} = ${q < 0.001 ? '< 0.001' : q.toFixed(3)})` : '';
  return {
    annualSlopeText: `${fmtSigned(slope)} cm/yr`,
    decadalSlopeText: `${fmtSigned(slope * 10)} cm per decade`,
    ci95Text:
      ciLow !== undefined && ciHigh !== undefined
        ? `${isStudentMode ? 'Likely range' : '95% CI'} ${fmtSigned(ciLow)} to ${fmtSigned(ciHigh)} cm/yr`
        : isStudentMode
          ? 'Range estimated from trend spread'
          : '95% CI: Sen non-parametric',
    significanceBadge: effective < 0.05 ? `${fmtP(p)}${qText}, significant` : `${fmtP(p)}, not significant`,
  };
}

/** Sentence case for a label that arrives in capitals. */
function sentenceCase(text: string): string {
  const lower = text.toLowerCase().replace(/β_([ab])/g, (_m, s: string) => `β_${s.toUpperCase()}`);
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export interface DualCompareInspectorProps {
  regionA: BasinFeature;
  regionB: BasinFeature;
  allBasins?: BasinFeature[];
  summaryMeta?: SummaryMeta | null;
  dipoleName?: string;
  driverMechanism?: string;
  onClose: () => void;
  onChangeRegionA?: (basin: BasinFeature) => void;
  onChangeRegionB?: (basin: BasinFeature) => void;
  onSwapRegions?: () => void;
  isStudentMode?: boolean;
}

interface ClimateIndexRecord {
  date: string;
  mei: number | null;
  iod: number | null;
  nao?: number | null;
}

export default function DualCompareInspector({
  regionA,
  regionB,
  allBasins = [],
  summaryMeta = null,
  dipoleName = 'Atmospheric Teleconnection Dipole',
  driverMechanism = 'Possible explanations: opposing regional moisture shifts or orographic barriers (not tested here).',
  onClose,
  onChangeRegionA,
  onChangeRegionB,
  onSwapRegions,
  isStudentMode = false,
}: DualCompareInspectorProps) {
  const dialog = useModalDialog<HTMLDivElement>(onClose);
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const [showClimateDriver, setShowClimateDriver] = useState(true);
  const [activeDriver, setActiveDriver] = useState<'mei' | 'iod'>('mei');
  const [butterflyMode, setButterflyMode] = useState<'mirrored' | 'superimposed'>('mirrored');
  const [climateIndices, setClimateIndices] = useState<ClimateIndexRecord[]>([]);

  // Load climate oscillation dataset
  useEffect(() => {
    let cancelled = false;
    loadClimateIndices()
      .then((data) => {
        if (!cancelled && data && Array.isArray(data.indices)) {
          setClimateIndices(data.indices);
        }
      })
      .catch((err) => console.error('Failed to load climate_indices in DualCompare:', err));
    return () => {
      cancelled = true;
    };
  }, []);

  // Auto-select the basin pair's primary climate driver (ENSO MEI vs IOD DMI)
  useEffect(() => {
    const opt = regionA.properties.optimal_driver || regionB.properties.optimal_driver || '';
    if (opt.toUpperCase().includes('IOD')) {
      setActiveDriver('iod');
    } else {
      setActiveDriver('mei');
    }
  }, [regionA, regionB]);

  // Synchronized time-series datasets aligned by date with null-safe (number | null)[] handling
  const timeData = useMemo(() => {
    const tsA = regionA.properties.time_series;
    const tsB = regionB.properties.time_series;
    const datesA = tsA?.dates ?? tsA?.timestamps ?? [];
    const datesB = tsB?.dates ?? tsB?.timestamps ?? [];

    const idxMapA = new Map<string, number>();
    datesA.forEach((d, idx) => idxMapA.set(d.trim(), idx));
    const idxMapB = new Map<string, number>();
    datesB.forEach((d, idx) => idxMapB.set(d.trim(), idx));

    const allDates = Array.from(new Set([...datesA.map((d) => d.trim()), ...datesB.map((d) => d.trim())])).sort();

    return allDates.map((t) => {
      const iA = idxMapA.get(t);
      const iB = idxMapB.get(t);

      const rawA = iA !== undefined ? (tsA?.raw?.[iA] ?? null) : null;
      const deseasA = iA !== undefined ? (tsA?.deseasonalized?.[iA] ?? rawA) : null;
      const lineA = iA !== undefined ? (tsA?.trend_line?.[iA] ?? tsA?.stl_trend?.[iA] ?? null) : null;
      const anomA =
        typeof deseasA === 'number' && Number.isFinite(deseasA)
          ? parseFloat((deseasA - (typeof lineA === 'number' && Number.isFinite(lineA) ? lineA : 0)).toFixed(3))
          : null;

      const rawB = iB !== undefined ? (tsB?.raw?.[iB] ?? null) : null;
      const deseasB = iB !== undefined ? (tsB?.deseasonalized?.[iB] ?? rawB) : null;
      const lineB = iB !== undefined ? (tsB?.trend_line?.[iB] ?? tsB?.stl_trend?.[iB] ?? null) : null;
      const anomB =
        typeof deseasB === 'number' && Number.isFinite(deseasB)
          ? parseFloat((deseasB - (typeof lineB === 'number' && Number.isFinite(lineB) ? lineB : 0)).toFixed(3))
          : null;

      return {
        date: t,
        rawA: typeof rawA === 'number' && Number.isFinite(rawA) ? rawA : null,
        deseasA: typeof deseasA === 'number' && Number.isFinite(deseasA) ? deseasA : null,
        trendA: typeof lineA === 'number' && Number.isFinite(lineA) ? lineA : null,
        anomA,
        rawB: typeof rawB === 'number' && Number.isFinite(rawB) ? rawB : null,
        deseasB: typeof deseasB === 'number' && Number.isFinite(deseasB) ? deseasB : null,
        trendB: typeof lineB === 'number' && Number.isFinite(lineB) ? lineB : null,
        anomB,
      };
    });
  }, [regionA, regionB]);

  const graceGapBounds = useMemo(() => {
    if (!timeData.length) return null;
    const exactStart = timeData.find((d) => d.date === '2017-07')?.date;
    const exactEnd = timeData.find((d) => d.date === '2018-05')?.date;
    if (exactStart && exactEnd) return { x1: exactStart, x2: exactEnd };
    const pts2017 = timeData.filter((d) => d.date.startsWith('2017'));
    const pts2018 = timeData.filter((d) => d.date.startsWith('2018'));
    if (!pts2017.length || !pts2018.length) return null;
    return { x1: pts2017[pts2017.length - 1].date, x2: pts2018[0].date };
  }, [timeData]);

  // Paired Newey-West HAC Difference-in-Slopes test on matched epochs
  const hacComparison = useMemo(() => {
    const tsA = regionA.properties.time_series;
    const tsB = regionB.properties.time_series;
    if (!tsA || !tsB) return null;
    const datesA = tsA.dates ?? tsA.timestamps ?? [];
    const datesB = tsB.dates ?? tsB.timestamps ?? [];
    const rawA = tsA.raw ?? tsA.deseasonalized ?? [];
    const rawB = tsB.raw ?? tsB.deseasonalized ?? [];
    return calculatePairedNeweyWestHAC(datesA, rawA, datesB, rawB);
  }, [regionA, regionB]);

  // Detrended deseasonalized anomaly vectors for true teleconnection correlation (null-safe)
  const seriesA = useMemo(() => timeData.map((d) => d.anomA), [timeData]);
  const seriesB = useMemo(() => timeData.map((d) => d.anomB), [timeData]);

  // Matched finite pairs for functions expecting number[]
  const matchedFinite = useMemo(() => {
    const dates: string[] = [];
    const a: number[] = [];
    const b: number[] = [];
    for (const d of timeData) {
      if (d.anomA !== null && d.anomB !== null) {
        dates.push(d.date);
        a.push(d.anomA);
        b.push(d.anomB);
      }
    }
    return { dates, a, b };
  }, [timeData]);

  // Dynamically compute inter-basin detrended anomaly correlation r(A, B)
  const rAB = useMemo(() => calculatePearsonR(seriesA, seriesB), [seriesA, seriesB]);

  const trendA = useMemo(
    () =>
      formatRegionTrend(
        regionA.properties.theil_sen_slope,
        regionA.properties.p_value_raw ?? regionA.properties.p_value_fdr,
        regionA.properties.p_value_fdr,
        regionA.properties.theil_sen_ci_low,
        regionA.properties.theil_sen_ci_high,
        isStudentMode
      ),
    [regionA, isStudentMode]
  );

  const trendB = useMemo(
    () =>
      formatRegionTrend(
        regionB.properties.theil_sen_slope,
        regionB.properties.p_value_raw ?? regionB.properties.p_value_fdr,
        regionB.properties.p_value_fdr,
        regionB.properties.theil_sen_ci_low,
        regionB.properties.theil_sen_ci_high,
        isStudentMode
      ),
    [regionB, isStudentMode]
  );

  // Extract active climate index time series Z aligned to the full monthly timeData grid
  const fullSeriesZ = useMemo<(number | null)[]>(() => {
    if (!climateIndices.length || !timeData.length) return [];
    const climMap = new Map<string, ClimateIndexRecord>();
    climateIndices.forEach((c) => {
      climMap.set(c.date, c);
      climMap.set(c.date.slice(0, 7), c);
    });
    return timeData.map((d) => {
      const rec = climMap.get(d.date) || climMap.get(d.date.slice(0, 7));
      if (!rec) return null;
      const val = activeDriver === 'mei' ? rec.mei : rec.iod;
      return typeof val === 'number' && Number.isFinite(val) ? val : null;
    });
  }, [climateIndices, timeData, activeDriver]);

  // Each step in the monthly time_series grid represents 1 month
  // Compute lagged correlations r(A, Z; tau*) and r(B, Z; tau*) across 0..12 monthly steps (0..12 months)
  const lagResultA = useMemo(() => {
    if (!fullSeriesZ.length || !seriesA.length) {
      return { maxR: 0, laggedR: 0, optimalLag: 0, optimalLagSteps: 0, correlationByLag: [] };
    }
    return computeLaggedCorrelation(seriesA, fullSeriesZ, 12, 1);
  }, [seriesA, fullSeriesZ]);

  const lagResultB = useMemo(() => {
    if (!fullSeriesZ.length || !seriesB.length) {
      return { maxR: 0, laggedR: 0, optimalLag: 0, optimalLagSteps: 0, correlationByLag: [] };
    }
    return computeLaggedCorrelation(seriesB, fullSeriesZ, 12, 1);
  }, [seriesB, fullSeriesZ]);

  const rAZ = lagResultA.maxR;
  const rBZ = lagResultB.maxR;

  // First-order partial correlation r(A,B · Z) controlling for lagged climate index Z
  const rAB_Z = useMemo(() => {
    if (!seriesA.length || !seriesB.length || !fullSeriesZ.length) return rAB;
    const lagA = lagResultA.optimalLagSteps ?? 0;
    const lagB = lagResultB.optimalLagSteps ?? 0;
    const { residualSeries: eA } = isolateSecularTrend(seriesA, fullSeriesZ, lagA);
    const { residualSeries: eB } = isolateSecularTrend(seriesB, fullSeriesZ, lagB);
    return calculatePearsonR(eA, eB);
  }, [seriesA, seriesB, fullSeriesZ, lagResultA, lagResultB, rAB]);

  // Compute Shared Process Attribution %
  const attributionPct = useMemo(() => calculateAttributionPercentage(rAB, rAB_Z), [rAB, rAB_Z]);

  // Shared Teleconnection Butterfly Timeline Data (preserving null gaps)
  const butterflyData = useMemo(() => {
    if (!timeData.length || !matchedFinite.a.length) {
      return { data: [], divergenceBands: [], sigmaSpread: 0, maxSpread: 0 };
    }

    const valsA = matchedFinite.a;
    const valsB = matchedFinite.b;

    const meanA = valsA.reduce((a, b) => a + b, 0) / (valsA.length || 1);
    const meanB = valsB.reduce((a, b) => a + b, 0) / (valsB.length || 1);

    const stdA = Math.sqrt(valsA.reduce((a, b) => a + (b - meanA) ** 2, 0) / Math.max(1, valsA.length - 1)) || 1;
    const stdB = Math.sqrt(valsB.reduce((a, b) => a + (b - meanB) ** 2, 0) / Math.max(1, valsB.length - 1)) || 1;

    const climateMap = new Map<string, ClimateIndexRecord>();
    climateIndices.forEach((c) => {
      climateMap.set(c.date, c);
      climateMap.set(c.date.slice(0, 7), c);
    });

    const records = timeData.map((d) => {
      const zA = d.anomA !== null ? parseFloat(((d.anomA - meanA) / stdA).toFixed(3)) : null;
      const zB = d.anomB !== null ? parseFloat(((d.anomB - meanB) / stdB).toFixed(3)) : null;
      const spread = zA !== null && zB !== null ? parseFloat(Math.abs(zA - zB).toFixed(3)) : null;
      const clim = climateMap.get(d.date) || climateMap.get(d.date.slice(0, 7));
      const mei = typeof clim?.mei === 'number' && Number.isFinite(clim.mei) ? parseFloat(clim.mei.toFixed(2)) : null;
      const iod = typeof clim?.iod === 'number' && Number.isFinite(clim.iod) ? parseFloat(clim.iod.toFixed(2)) : null;

      return {
        date: d.date,
        zA,
        zB,
        mirroredZB: zB !== null ? parseFloat((-zB).toFixed(3)) : null,
        spread,
        mei,
        iod,
      };
    });

    const diffs = records.map((r) => r.spread).filter((s): s is number => s !== null);
    const meanSpread = diffs.reduce((a, b) => a + b, 0) / (diffs.length || 1);
    const sigmaSpread = Math.sqrt(diffs.reduce((a, b) => a + (b - meanSpread) ** 2, 0) / Math.max(1, diffs.length - 1)) || 1;
    const divergenceThreshold = 2.0;

    const divergenceBands: Array<{ start: string; end: string; maxSpread: number; label: string }> = [];
    let curBand: { start: string; end: string; maxSpread: number } | null = null;

    for (const r of records) {
      if (r.spread !== null && r.spread > divergenceThreshold) {
        if (!curBand) {
          curBand = { start: r.date, end: r.date, maxSpread: r.spread };
        } else {
          curBand.end = r.date;
          curBand.maxSpread = Math.max(curBand.maxSpread, r.spread);
        }
      } else {
        if (curBand) {
          divergenceBands.push({
            ...curBand,
            label: `|ΔZ| = ${curBand.maxSpread.toFixed(1)}σ`,
          });
          curBand = null;
        }
      }
    }
    if (curBand) {
      divergenceBands.push({
        ...curBand,
        label: `|ΔZ| = ${curBand.maxSpread.toFixed(1)}σ`,
      });
    }

    const maxSpread = diffs.length ? Math.max(...diffs) : 0;

    return { data: records, divergenceBands, sigmaSpread, maxSpread };
  }, [timeData, matchedFinite, climateIndices]);

  // Contiguous ENSO MEI climate oscillation intervals
  const climateBands = useMemo(() => {
    if (!showClimateDriver || !climateIndices.length || !timeData.length) return [];
    const datesInSeries = new Set(timeData.map((d) => d.date));
    const sortedIndices = climateIndices.filter((c) => datesInSeries.has(c.date));

    const bands: Array<{ start: string; end: string; phase: 'el_nino' | 'la_nina'; color: string }> = [];
    let currentBand: { start: string; end: string; phase: 'el_nino' | 'la_nina' } | null = null;

    for (const rec of sortedIndices) {
      const isElNino = typeof rec.mei === 'number' && rec.mei > 0.5;
      const isLaNina = typeof rec.mei === 'number' && rec.mei < -0.5;

      if (isElNino) {
        if (!currentBand || currentBand.phase !== 'el_nino') {
          if (currentBand) bands.push({ ...currentBand, color: currentBand.phase === 'el_nino' ? SERIES[3] : SERIES[2] });
          currentBand = { start: rec.date, end: rec.date, phase: 'el_nino' };
        } else {
          currentBand.end = rec.date;
        }
      } else if (isLaNina) {
        if (!currentBand || currentBand.phase !== 'la_nina') {
          if (currentBand) bands.push({ ...currentBand, color: currentBand.phase === 'el_nino' ? SERIES[3] : SERIES[2] });
          currentBand = { start: rec.date, end: rec.date, phase: 'la_nina' };
        } else {
          currentBand.end = rec.date;
        }
      } else {
        if (currentBand) {
          bands.push({ ...currentBand, color: currentBand.phase === 'el_nino' ? SERIES[3] : SERIES[2] });
          currentBand = null;
        }
      }
    }
    if (currentBand) {
      bands.push({ ...currentBand, color: currentBand.phase === 'el_nino' ? SERIES[3] : SERIES[2] });
    }

    return bands;
  }, [showClimateDriver, climateIndices, timeData]);

  // Teleconnection Scatter Plot & Regression Line (filtering nulls)
  const { scatterData, regressionLine } = useMemo(() => {
    const pts: Array<{ x: number; y: number; date: string }> = [];
    let sumX = 0;
    let sumY = 0;

    for (const d of timeData) {
      if (d.anomA === null || d.anomB === null) continue;
      pts.push({ x: d.anomA, y: d.anomB, date: d.date });
      sumX += d.anomA;
      sumY += d.anomB;
    }

    const n = pts.length;
    if (n === 0) return { scatterData: [], regressionLine: [] };

    const meanX = sumX / n;
    const meanY = sumY / n;

    let num = 0;
    let denX = 0;

    for (const p of pts) {
      const dx = p.x - meanX;
      const dy = p.y - meanY;
      num += dx * dy;
      denX += dx * dx;
    }

    const slopeM = denX > 0 ? num / denX : 0;
    const interceptC = meanY - slopeM * meanX;

    let minX = 0,
      maxX = 0;
    if (pts.length > 0) {
      minX = Math.min(...pts.map((p) => p.x));
      maxX = Math.max(...pts.map((p) => p.x));
    }

    const line = [
      { x: minX, y: slopeM * minX + interceptC },
      { x: maxX, y: slopeM * maxX + interceptC },
    ];

    return { scatterData: pts, regressionLine: line };
  }, [timeData]);

  const dipoleVerdict: CustomDipoleVerdict = useMemo(() => {
    return evaluateCustomDipole(
      matchedFinite.a,
      matchedFinite.b,
      regionA.properties.theil_sen_slope,
      regionB.properties.theil_sen_slope
    );
  }, [matchedFinite.a, matchedFinite.b, regionA, regionB]);

  const sortedBasinsForSelect = useMemo(
    () =>
      [...allBasins].sort((a, b) => {
        const fa = a.properties.is_flagship ? 0 : 1;
        const fb = b.properties.is_flagship ? 0 : 1;
        if (fa !== fb) return fa - fb;
        return a.properties.basin_name.localeCompare(b.properties.basin_name);
      }),
    [allBasins]
  );

  const pairs = useMemo(() => regionPairs(allBasins, summaryMeta), [allBasins, summaryMeta]);
  const confirmedDipolePairs = useMemo(() => pairs.filter((p) => p.pairType === 'confirmed_dipole'), [pairs]);
  const regionalContrastPairs = useMemo(() => pairs.filter((p) => p.pairType === 'regional_contrast'), [pairs]);
  const activePairKey = [regionA.properties.basin_id, regionB.properties.basin_id].sort().join('|');
  const activeKnownPair = useMemo(
    () => pairs.find((p) => [p.a.properties.basin_id, p.b.properties.basin_id].sort().join('|') === activePairKey),
    [pairs, activePairKey]
  );

  const activeHoverPoint = useMemo(() => {
    if (!hoveredDate) return null;
    return scatterData.find((p) => p.date === hoveredDate) || null;
  }, [hoveredDate, scatterData]);

  const fmtR = (r: number) => fmtSigned(r);
  const oppositeSigns = regionA.properties.theil_sen_slope * regionB.properties.theil_sen_slope < 0;
  const hoverRecord = hoveredDate ? butterflyData.data.find((d) => d.date === hoveredDate) : undefined;
  const COLOR_A = SERIES[0];
  const COLOR_B = SERIES[1];

  const regionPanel = (
    side: 'A' | 'B',
    basin: BasinFeature,
    trend: RegionTrendText,
    colour: string,
    rawKey: 'rawA' | 'rawB',
    trendKey: 'trendA' | 'trendB'
  ) => {
    const slope = basin.properties.theil_sen_slope;
    const z = basin.properties.mann_kendall_z;
    const slopeClass = slope < 0 ? 'text-dry-3' : 'text-wet-3';
    return (
      <section aria-labelledby={`dual-region-${side}`} className="p-5 flex flex-col gap-4 min-w-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-caption text-ink-3 flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: colour }} aria-hidden="true" />
              Region {side}
            </p>
            <h3 id={`dual-region-${side}`} className="text-body font-semibold text-ink-1 mt-0.5">
              {basin.properties.basin_name}
            </h3>
            <p className="text-caption text-ink-2">{basin.properties.continent}</p>
          </div>
          <span className={slopeClass} aria-hidden="true">
            {slope < 0 ? <TrendingDown size={18} strokeWidth={1.75} /> : <TrendingUp size={18} strokeWidth={1.75} />}
          </span>
        </div>

        <dl className="grid grid-cols-2 gap-4 text-label">
          <div>
            <dt className="text-caption text-ink-3">{isStudentMode ? 'Typical yearly change' : 'Trend (Theil-Sen)'}</dt>
            <dd className={`text-body font-semibold tnum ${slopeClass}`}>{trend.annualSlopeText}</dd>
            <dd className="text-caption text-ink-2 tnum">{trend.decadalSlopeText}</dd>
            <dd className="text-caption text-ink-3 tnum mt-1">{trend.ci95Text}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-3">{isStudentMode ? 'Trend consistency score' : 'Mann-Kendall Z'}</dt>
            <dd className="text-body font-semibold text-ink-1 tnum">
              {isStudentMode ? `${fmtSigned(z)}` : `Z = ${fmtSigned(z)}`}
            </dd>
            <dd className="text-caption text-ink-2 tnum mt-1">{trend.significanceBadge}</dd>
          </div>
        </dl>

        <div className="flex flex-col gap-1 border-t border-line pt-3">
          <div className="flex justify-between items-baseline gap-2">
            <h4 className="text-label font-medium text-ink-1">
              {isStudentMode ? 'Water storage over time, cm (smoothed trend)' : 'Water storage anomaly, cm: series and STL trend'}
            </h4>
            {hoveredDate && <span className="text-caption text-ink-2 tnum">{hoveredDate}</span>}
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={timeData}
                syncId="dual-compare-sync"
                margin={{ top: 5, right: 8, left: -12, bottom: 2 }}
                onMouseMove={(e) => {
                  if (e && e.activeLabel !== undefined && e.activeLabel !== null) setHoveredDate(String(e.activeLabel));
                }}
                onMouseLeave={() => setHoveredDate(null)}
              >
                <CartesianGrid strokeDasharray="2 2" stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="date" stroke={CHART.axis} tick={CHART.tick} minTickGap={35} />
                <YAxis stroke={CHART.axis} tick={CHART.tick} domain={['auto', 'auto']} width={36} />
                <RechartsTooltip {...CHART.tooltip} />

                {climateBands.map((band, idx) => (
                  <ReferenceArea key={idx} x1={band.start} x2={band.end} fill={band.color} fillOpacity={0.14} strokeOpacity={0} />
                ))}
                {graceGapBounds && (
                  <ReferenceArea
                    x1={graceGapBounds.x1}
                    x2={graceGapBounds.x2}
                    fill={COLORS_CSS.ink3}
                    fillOpacity={0.14}
                    stroke={COLORS_CSS.ink3}
                    strokeOpacity={0.4}
                    strokeDasharray="3 3"
                  />
                )}

                {hoveredDate && <ReferenceLine x={hoveredDate} stroke={COLORS_CSS.ink2} strokeWidth={1} strokeDasharray="3 3" />}
                <Line
                  type="monotone"
                  name="Series (cm)"
                  dataKey={rawKey}
                  stroke={colour}
                  strokeWidth={1}
                  strokeOpacity={0.55}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  name="STL trend (cm)"
                  dataKey={trendKey}
                  stroke={colour}
                  strokeWidth={2}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 backdrop-blur-sm p-4 sm:p-6" onClick={onClose}>
      <div
        {...dialog.props}
        aria-labelledby="dual-compare-title"
        onClick={(e) => e.stopPropagation()}
        className="popover w-full max-w-6xl flex flex-col max-h-[92vh] overflow-hidden outline-none"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="dual-compare-title" className="text-title text-ink-1 font-semibold">
                Compare two regions
              </h2>
              <span className="tag">{dipoleName}</span>
              {activeKnownPair && (
                <span className={activeKnownPair.pairType === 'confirmed_dipole' ? 'tag' : 'tag tag-warn'}>
                  {activeKnownPair.pairType === 'confirmed_dipole'
                    ? isStudentMode ? 'Opposite-moving pair' : 'Confirmed Anti-Phase Dipole'
                    : isStudentMode ? 'Different-rate pair' : 'Paired Regional Contrast'}
                </span>
              )}
            </div>
            <p className="text-label text-ink-2 mt-1 max-w-3xl">
              {driverMechanism.startsWith('Custom teleconnection')
                ? 'Your own pair, not a published dipole.'
                : /^(Possible|Restored)/.test(driverMechanism)
                  ? driverMechanism
                  : `Proposed mechanism (not tested here): ${driverMechanism}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onSwapRegions && (
              <button type="button" onClick={onSwapRegions} className="btn btn-secondary btn-sm">
                <ArrowRightLeft size={14} strokeWidth={1.75} />
                <span>Swap A and B</span>
              </button>
            )}
            <button
              type="button"
              className="chip"
              aria-pressed={showClimateDriver}
              onClick={() => setShowClimateDriver(!showClimateDriver)}
            >
              <Activity size={14} strokeWidth={1.75} />
              <span>Climate driver {showClimateDriver ? 'on' : 'off'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close comparison"
              className="btn btn-ghost btn-sm w-7 px-0"
            >
              <X size={16} strokeWidth={1.75} />
            </button>
          </div>

          {allBasins.length > 0 && onChangeRegionA && onChangeRegionB && (
            <div className="w-full flex flex-wrap items-center gap-2 text-label">
              {pairs.length > 0 && (
                <label className="flex items-center gap-2 text-ink-2">
                  <span>Pair preset</span>
                  <select
                    value={activeKnownPair ? activePairKey : ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const found = pairs.find(
                        (p) => [p.a.properties.basin_id, p.b.properties.basin_id].sort().join('|') === val
                      );
                      if (found) {
                        onChangeRegionA(found.a);
                        onChangeRegionB(found.b);
                      }
                    }}
                    className="field max-w-72"
                  >
                    <option value="">Custom pair…</option>
                    {confirmedDipolePairs.length > 0 && (
                      <optgroup label="Confirmed Anti-Phase Dipoles">
                        {confirmedDipolePairs.map((p) => {
                          const key = [p.a.properties.basin_id, p.b.properties.basin_id].sort().join('|');
                          return (
                            <option key={key} value={key}>
                              {p.name}
                            </option>
                          );
                        })}
                      </optgroup>
                    )}
                    {regionalContrastPairs.length > 0 && (
                      <optgroup label="Paired Regional Contrasts">
                        {regionalContrastPairs.map((p) => {
                          const key = [p.a.properties.basin_id, p.b.properties.basin_id].sort().join('|');
                          return (
                            <option key={key} value={key}>
                              {p.name}
                            </option>
                          );
                        })}
                      </optgroup>
                    )}
                  </select>
                </label>
              )}
              <label className="flex items-center gap-2 text-ink-2">
                <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: COLOR_A }} aria-hidden="true" />
                <span>Region A</span>
                <select
                  value={regionA.properties.basin_id}
                  onChange={(e) => {
                    const b = allBasins.find((x) => x.properties.basin_id === e.target.value);
                    if (b) onChangeRegionA(b);
                  }}
                  className="field max-w-64"
                >
                  {sortedBasinsForSelect.map((b) => (
                    <option key={b.properties.basin_id} value={b.properties.basin_id}>
                      {b.properties.is_flagship ? `★ ${b.properties.basin_name}` : b.properties.basin_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 text-ink-2">
                <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: COLOR_B }} aria-hidden="true" />
                <span>Region B</span>
                <select
                  value={regionB.properties.basin_id}
                  onChange={(e) => {
                    const b = allBasins.find((x) => x.properties.basin_id === e.target.value);
                    if (b) onChangeRegionB(b);
                  }}
                  className="field max-w-64"
                >
                  {sortedBasinsForSelect.map((b) => (
                    <option key={b.properties.basin_id} value={b.properties.basin_id}>
                      {b.properties.is_flagship ? `★ ${b.properties.basin_name}` : b.properties.basin_name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>

        {/* Verdict strip */}
        <div className="px-5 py-2.5 border-b border-line bg-surface-1 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-label">
          <p className="flex items-center gap-2 text-ink-1 font-medium">
            <Sparkles size={14} strokeWidth={1.75} className="text-ink-2" aria-hidden="true" />
            {sentenceCase(dipoleVerdict.badgeTitle)}
          </p>
          <dl className="flex flex-wrap items-center gap-x-5 gap-y-1 text-ink-2">
            <div className="flex gap-1.5">
              <dt>{isStudentMode ? 'Opposite-pattern score:' : 'Dipole score:'}</dt>
              <dd className="text-ink-1 font-medium tnum">{dipoleVerdict.dipoleStrength}/100</dd>
            </div>
            <div className="flex gap-1.5">
              <dt>{isStudentMode ? 'Rate gap:' : 'Divergence:'}</dt>
              <dd className="text-ink-1 font-medium tnum">{dipoleVerdict.trendDivergence.toFixed(2)} cm/yr</dd>
            </div>
            <div className="flex gap-1.5">
              <dt>{isStudentMode ? 'Rank match:' : 'Spearman ρ:'}</dt>
              <dd className="text-ink-1 font-medium tnum">{dipoleVerdict.spearmanRho.toFixed(2)}</dd>
            </div>
          </dl>
        </div>

        {showClimateDriver && (
          <p className="px-5 py-2 border-b border-line bg-surface-1 text-caption text-ink-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>Shaded bands in the charts mark climate-driver phases:</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 rounded-sm opacity-60" style={{ backgroundColor: SERIES[3] }} aria-hidden="true" />
              El Niño (MEI above 0.5)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 rounded-sm opacity-60" style={{ backgroundColor: SERIES[2] }} aria-hidden="true" />
              La Niña (MEI below −0.5)
            </span>
          </p>
        )}

        {/* Body */}
        <div className="overflow-y-auto bg-surface-1">
          <div className="grid grid-cols-1 lg:grid-cols-3 lg:divide-x divide-line max-lg:divide-y">
            {regionPanel('A', regionA, trendA, COLOR_A, 'rawA', 'trendA')}

            {/* Centre: coupling */}
            <section aria-labelledby="dual-coupling" className="p-5 flex flex-col gap-4 min-w-0">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 id="dual-coupling" className="text-body font-semibold text-ink-1">How the two regions move together</h3>
                  <p className="text-caption text-ink-2 mt-0.5">
                    {isStudentMode
                      ? 'Up-and-down swings (long-term trend removed), Region A vs. Region B'
                      : 'Detrended anomalies, region A against region B'}
                  </p>
                </div>
                <span className="tag tnum">r(A,B) = {fmtR(rAB)}</span>
              </div>

              <div className="flex flex-col gap-1">
                <h4 className="text-label font-medium text-ink-1">
                  Anomaly, cm: x = {regionA.properties.basin_name}, y = {regionB.properties.basin_name}
                </h4>
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ top: 8, right: 8, left: -12, bottom: 2 }}>
                      <CartesianGrid strokeDasharray="2 2" stroke={CHART.grid} />
                      <XAxis type="number" dataKey="x" name="Region A (cm)" stroke={CHART.axis} tick={CHART.tick} domain={['auto', 'auto']} />
                      <YAxis type="number" dataKey="y" name="Region B (cm)" stroke={CHART.axis} tick={CHART.tick} domain={['auto', 'auto']} width={36} />
                      <ZAxis range={[22, 22]} />
                      <RechartsTooltip cursor={{ strokeDasharray: '3 3' }} {...CHART.tooltip} />

                      {activeHoverPoint && (
                        <>
                          <ReferenceLine x={activeHoverPoint.x} stroke={COLORS_CSS.ink2} strokeDasharray="2 2" strokeWidth={1} />
                          <ReferenceLine y={activeHoverPoint.y} stroke={COLORS_CSS.ink2} strokeDasharray="2 2" strokeWidth={1} />
                        </>
                      )}

                      <Scatter name="Epoch pair" data={scatterData} fill={COLORS_CSS.ink2} opacity={0.6} isAnimationActive={false} />

                      {activeHoverPoint && (
                        <Scatter name="Synchronized epoch" data={[activeHoverPoint]} fill={COLORS_CSS.ink1} shape="circle" isAnimationActive={false} />
                      )}

                      <Line type="linear" data={regressionLine} dataKey="y" stroke={COLORS_CSS.ink1} strokeWidth={1.5} dot={false} connectNulls={false} isAnimationActive={false} />
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Paired Newey-West HAC Difference-in-Slopes */}
              <div className="flex flex-col gap-2 border-t border-line pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-label font-semibold text-ink-1">
                    {isStudentMode ? 'Trend difference test' : 'Paired Newey–West HAC Difference-in-Slopes'}
                  </h4>
                  {hacComparison && hacComparison.nMatched >= 4 && (
                    <span className={hacComparison.significant ? 'tag' : 'tag tag-warn'}>
                      {hacComparison.significant ? 'Significant difference' : 'Not significant'}
                    </span>
                  )}
                </div>
                {!hacComparison ? (
                  <p className="text-caption text-ink-3 m-0">Loading monthly telemetry...</p>
                ) : hacComparison.nMatched < 4 ? (
                  <p className="text-caption text-ink-3 m-0">
                    {isStudentMode
                      ? `Not enough shared months (${hacComparison.nMatched}) for the trend difference test.`
                      : `Insufficient matched epochs (${hacComparison.nMatched}) for HAC test.`}
                  </p>
                ) : (
                  <>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-caption m-0">
                      <div>
                        <dt className="text-ink-3">{isStudentMode ? 'Rate gap (A − B)' : 'Δβ = β_A − β_B'}</dt>
                        <dd className="m-0 tnum font-semibold text-ink-1">{fmtSigned(hacComparison.deltaBeta, 3)} cm/yr</dd>
                      </div>
                      <div>
                        <dt className="text-ink-3">{isStudentMode ? 'Likely range (95%)' : '95% HAC CI'}</dt>
                        <dd className="m-0 tnum text-ink-1">
                          [{fmtSigned(hacComparison.ciLow, 3)}, {fmtSigned(hacComparison.ciHigh, 3)}]
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-3">{isStudentMode ? 'Test p-value' : 'HAC p-value'}</dt>
                        <dd className="m-0 tnum text-ink-1">
                          {hacComparison.pValue < 0.0001 ? '< 0.0001' : hacComparison.pValue.toFixed(4)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-3">{isStudentMode ? 'Shared months' : 'Matched epochs'}</dt>
                        <dd className="m-0 tnum text-ink-1">{hacComparison.nMatched}</dd>
                      </div>
                    </dl>
                    <p className="m-0 text-caption text-ink-2">
                      Is Region A changing significantly faster than Region B?{' '}
                      <strong className="text-ink-1 font-semibold">
                        {hacComparison.significant ? 'Yes' : 'No'} (
                        {isStudentMode ? '95% range excludes 0, adjusted for month-to-month persistence' : '95% HAC CI'}
                        )
                      </strong>
                    </p>
                  </>
                )}
              </div>

              {/* Shared driver correlation */}
              <div className="flex flex-col gap-3 border-t border-line pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-label font-semibold text-ink-1 flex items-center gap-1.5">
                    <Activity size={14} strokeWidth={1.75} className="text-ink-2" aria-hidden="true" />
                    Correlation shared with a climate driver
                  </h4>
                  <div className="seg" role="group" aria-label="Climate driver">
                    <button type="button" className="seg-item" aria-pressed={activeDriver === 'mei'} onClick={() => setActiveDriver('mei')}>
                      ENSO MEI
                    </button>
                    <button type="button" className="seg-item" aria-pressed={activeDriver === 'iod'} onClick={() => setActiveDriver('iod')}>
                      IOD DMI
                    </button>
                  </div>
                </div>

                <div
                  className="w-full bg-surface-2 rounded-full h-2 overflow-hidden"
                  role="meter"
                  aria-label="Share of the correlation that goes away when the driver is removed"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(attributionPct)}
                >
                  <div
                    className="h-full bg-ink-2 transition-all duration-500 rounded-full"
                    style={{ width: `${Math.min(100, Math.max(3, attributionPct))}%` }}
                  />
                </div>

                <dl className="grid grid-cols-3 gap-3 text-label">
                  <div>
                    <dt className="text-caption text-ink-3">
                      {isStudentMode ? 'Raw match' : 'Raw correlation'}
                    </dt>
                    <dd className="text-ink-1 font-medium tnum">r(A,B) = {fmtR(rAB)}</dd>
                  </div>
                  <div>
                    <dt className="text-caption text-ink-3">
                      {isStudentMode
                        ? `Match without ${activeDriver === 'mei' ? 'ENSO' : 'IOD'}`
                        : `Partial, without ${activeDriver.toUpperCase()}`}
                    </dt>
                    <dd className="text-ink-1 font-medium tnum">r(A,B·Z) = {fmtR(rAB_Z)}</dd>
                  </div>
                  <div>
                    <dt className="text-caption text-ink-3">Shared with driver</dt>
                    <dd className="text-ink-1 font-medium tnum">{attributionPct.toFixed(1)}%</dd>
                  </div>
                </dl>

                <p className="text-caption text-ink-2 tnum">
                  {isStudentMode ? (
                    <>
                      Timing lag check — Region A: <strong className="text-ink-1 font-medium">{lagResultA.optimalLag} mo</strong> (r = {fmtR(rAZ)}).{' '}
                      Region B: <strong className="text-ink-1 font-medium">{lagResultB.optimalLag} mo</strong> (r = {fmtR(rBZ)}).
                    </>
                  ) : (
                    <>
                      Lagged cross-correlation — Region A lag (τ_A): <strong className="text-ink-1 font-medium">{lagResultA.optimalLag} mo</strong> (r = {fmtR(rAZ)}).{' '}
                      Region B lag (τ_B): <strong className="text-ink-1 font-medium">{lagResultB.optimalLag} mo</strong> (r = {fmtR(rBZ)}).
                    </>
                  )}
                </p>
              </div>

              <div className="border-t border-line pt-4 flex flex-col gap-2 text-label text-ink-2">
                <p className="flex items-center gap-2 text-ink-1 font-medium">
                  <ShieldAlert size={14} strokeWidth={1.75} className="text-ink-2" aria-hidden="true" />
                  {oppositeSigns ? 'Opposing regional trends (opposite signs)' : 'Asymmetric rate gradient (same sign)'}
                </p>
                <p>
                  {oppositeSigns
                    ? `Opposite-sign trends: sign(β_A) ≠ sign(β_B) (r = ${rAB.toFixed(2)}). ${gradeDipoleCorrelation(rAB).sentence} Controlling for ${activeDriver === 'mei' ? 'ENSO' : 'IOD'} gives partial r = ${rAB_Z.toFixed(2)}, which removes ${attributionPct.toFixed(0)}% of the correlation (a statistical association, not a proven cause).`
                    : `Same-sign asymmetric rate gradient: both basins share trend sign, while multi-decadal rates diverge (Δβ = ${Math.abs(regionA.properties.theil_sen_slope - regionB.properties.theil_sen_slope).toFixed(2)} cm/yr), which may reflect orographic rain shadow or groundwater pumping (not tested here).`}
                </p>
                <p className="text-ink-3">{dipoleVerdict.description}</p>
              </div>
            </section>

            {regionPanel('B', regionB, trendB, COLOR_B, 'rawB', 'trendB')}
          </div>

          {/* Butterfly timeline */}
          <section aria-labelledby="dual-butterfly" className="p-5 border-t border-line flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 id="dual-butterfly" className="text-body font-semibold text-ink-1">
                  {isStudentMode
                    ? 'Standardised swings: Region A and Region B over time'
                    : 'Standardised anomaly, σ: region A and region B over time'}
                </h3>
                <p className="text-caption text-ink-2 mt-0.5">
                  {butterflyMode === 'mirrored' ? 'Region B is mirrored (plotted as −Z) so opposite swings overlap.' : 'Both regions plotted as they are.'}
                  {showClimateDriver && ' Shading marks El Niño (purple) and La Niña (green) phases.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {butterflyData.divergenceBands.length > 0 ? (
                  <span className="tag tnum">Divergence |ΔZ| &gt; 2σ in {butterflyData.divergenceBands.length} periods</span>
                ) : (
                  <span className="tag">Within 2σ everywhere</span>
                )}
                <div className="seg" role="group" aria-label="Timeline view">
                  <button type="button" className="seg-item" aria-pressed={butterflyMode === 'mirrored'} onClick={() => setButterflyMode('mirrored')}>
                    Mirrored (±Z)
                  </button>
                  <button type="button" className="seg-item" aria-pressed={butterflyMode === 'superimposed'} onClick={() => setButterflyMode('superimposed')}>
                    Superimposed
                  </button>
                </div>
              </div>
            </div>

            {/* Readout */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-caption text-ink-2 tnum">
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: COLOR_A }} aria-hidden="true" />
                Z_A ({regionA.properties.basin_name.slice(0, 16)}):{' '}
                <strong className="text-ink-1 font-medium">{hoverRecord && hoverRecord.zA !== null ? `${hoverRecord.zA.toFixed(2)}σ` : '--'}</strong>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: COLOR_B }} aria-hidden="true" />
                Z_B ({regionB.properties.basin_name.slice(0, 16)}):{' '}
                <strong className="text-ink-1 font-medium">{hoverRecord && hoverRecord.zB !== null ? `${hoverRecord.zB.toFixed(2)}σ` : '--'}</strong>
              </span>
              <span>
                Spread |ΔZ|:{' '}
                <strong className="text-ink-1 font-medium">{hoverRecord && hoverRecord.spread !== null ? `${hoverRecord.spread.toFixed(2)}σ` : '--'}</strong>
                {hoverRecord && hoverRecord.spread !== null && hoverRecord.spread > 2.0 ? ' (above 2σ)' : ''}
              </span>
              {hoveredDate && <span className="text-ink-3">Date: {hoveredDate}</span>}
            </div>

            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={butterflyData.data}
                  syncId="dual-compare-sync"
                  margin={{ top: 8, right: 12, left: -8, bottom: 2 }}
                  onMouseMove={(e) => {
                    if (e && e.activeLabel !== undefined && e.activeLabel !== null) {
                      setHoveredDate(String(e.activeLabel));
                    }
                  }}
                  onMouseLeave={() => setHoveredDate(null)}
                >
                  <CartesianGrid strokeDasharray="2 2" stroke={CHART.grid} vertical={false} />
                  <XAxis dataKey="date" stroke={CHART.axis} tick={CHART.tick} minTickGap={35} />
                  <YAxis stroke={CHART.axis} tick={CHART.tick} domain={butterflyMode === 'mirrored' ? [-3.8, 3.8] : [-3.2, 3.2]} width={36} />
                  <RechartsTooltip
                    content={({ active, payload, label }) => {
                      if (!active || !payload || !payload.length) return null;
                      const d = butterflyData.data.find((x) => x.date === label);
                      if (!d) return null;
                      const isDivergent = d.spread !== null && d.spread > 2.0;

                      return (
                        <div className="popover px-3 py-2 text-caption text-ink-1 tnum">
                          <div className="flex items-center justify-between gap-3 text-ink-2 pb-1 mb-1 border-b border-line">
                            <span className="font-medium text-ink-1">{label}</span>
                            {isDivergent && <span className="tag tag-warn">Above 2σ</span>}
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span>Z_A ({regionA.properties.basin_name.slice(0, 14)}):</span>
                            <span className="font-medium">{d.zA !== null ? `${d.zA.toFixed(2)}σ` : 'gap'}</span>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span>Z_B ({regionB.properties.basin_name.slice(0, 14)}):</span>
                            <span className="font-medium">{d.zB !== null ? `${d.zB.toFixed(2)}σ` : 'gap'}</span>
                          </div>
                          <div className="flex items-center justify-between gap-3 pt-1 mt-1 border-t border-line">
                            <span>Spread |Z_A − Z_B|:</span>
                            <span className="font-medium">{d.spread !== null ? `${d.spread.toFixed(2)}σ` : 'gap'}</span>
                          </div>
                          {showClimateDriver && (
                            <div className="text-ink-2 pt-1 flex justify-between gap-3">
                              <span>ENSO MEI: {d.mei !== null ? (d.mei > 0 ? `+${d.mei}` : d.mei) : 'n/a'}</span>
                              <span>IOD: {d.iod !== null ? (d.iod > 0 ? `+${d.iod}` : d.iod) : 'n/a'}</span>
                            </div>
                          )}
                        </div>
                      );
                    }}
                  />

                  {climateBands.map((band, idx) => (
                    <ReferenceArea
                      key={`clim-band-${idx}`}
                      x1={band.start}
                      x2={band.end}
                      fill={band.color}
                      fillOpacity={0.12}
                      strokeOpacity={0}
                    />
                  ))}

                  {butterflyData.divergenceBands.map((band, idx) => (
                    <ReferenceArea
                      key={`div-band-${idx}`}
                      x1={band.start}
                      x2={band.end}
                      fill={COLORS_CSS.ink3}
                      fillOpacity={0.18}
                      stroke={COLORS_CSS.ink2}
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                  ))}

                  <ReferenceLine y={0} stroke={COLORS_CSS.lineStrong} strokeWidth={1} strokeDasharray="4 2" />

                  {hoveredDate && <ReferenceLine x={hoveredDate} stroke={COLORS_CSS.ink2} strokeWidth={1} strokeDasharray="3 3" />}

                  {graceGapBounds && (
                    <ReferenceArea
                      x1={graceGapBounds.x1}
                      x2={graceGapBounds.x2}
                      fill={COLORS_CSS.ink3}
                      fillOpacity={0.14}
                      stroke={COLORS_CSS.ink3}
                      strokeOpacity={0.4}
                      strokeDasharray="3 3"
                    />
                  )}

                  {showClimateDriver && (
                    <Area
                      type="monotone"
                      dataKey={activeDriver === 'mei' ? 'mei' : 'iod'}
                      name={activeDriver === 'mei' ? 'ENSO MEI driver' : 'IOD DMI driver'}
                      stroke={SERIES[4]}
                      fill={SERIES[4]}
                      fillOpacity={0.1}
                      strokeWidth={1}
                      strokeDasharray="2 2"
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  )}

                  {butterflyMode === 'mirrored' ? (
                    <>
                      <Area
                        type="monotone"
                        dataKey="zA"
                        name={`Z_A (${regionA.properties.basin_name.slice(0, 12)})`}
                        stroke={COLOR_A}
                        fill={COLOR_A}
                        fillOpacity={0.2}
                        strokeWidth={2}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                      <Area
                        type="monotone"
                        dataKey="mirroredZB"
                        name={`-Z_B (${regionB.properties.basin_name.slice(0, 12)} mirrored)`}
                        stroke={COLOR_B}
                        fill={COLOR_B}
                        fillOpacity={0.2}
                        strokeWidth={2}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    </>
                  ) : (
                    <>
                      <Line
                        type="monotone"
                        dataKey="zA"
                        name={`Z_A (${regionA.properties.basin_name.slice(0, 12)})`}
                        stroke={COLOR_A}
                        strokeWidth={2}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="zB"
                        name={`Z_B (${regionB.properties.basin_name.slice(0, 12)})`}
                        stroke={COLOR_B}
                        strokeWidth={2}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    </>
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
