import { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  ShieldAlert,
  Cpu,
  AlertOctagon,
  Layers,
  GraduationCap,
  Minus,
  Activity,
  Satellite,
  Waves,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { BasinFeature } from './Globe';
import type { BasinTimeSeries } from '../lib/basinSeriesLoader';
import {
  calculatePearsonR,
  calculateSpearmanRho,
  studentTTwoTailedPValue,
} from '../lib/statistics';
import { computeWaterBalanceResidual } from '../lib/waterBalance';
import { fmtSigned } from '../lib/glossary';
import { CHART, COLORS_CSS } from '../theme/colors';

export interface NisarHotspotEntry {
  label: string;
  gunw_sample_count: number;
  sme2_sample_count: number;
  latest_gunw_time: string | null;
  granules: Array<{
    granule_name: string | null;
    start_time: string | null;
    stop_time: string | null;
    flight_direction: string | null;
    path_number: number | string | null;
    url: string | null;
  }>;
}

export interface SwotReachEntry {
  reach_id: string;
  label: string;
  n_observations: number;
  wse_min_m: number | null;
  wse_max_m: number | null;
  discharge_available: boolean;
  observations: Array<{
    date: string;
    wse_m: number;
    width_m: number | null;
    discharge_m3s: number | null;
  }>;
}

export interface TriangulationBadgesProps {
  basin: BasinFeature | null;
  isStudentMode?: boolean;
  series?: BasinTimeSeries | null;
  nisarHotspot?: NisarHotspotEntry | null;
  swotReach?: SwotReachEntry | null;
}

const SWOT_VC_VD_TS = Date.parse('2025-05-01T00:00:00Z');

interface SwotChartPoint {
  t: number;
  date: string;
  wse_m: number;
  width_m: number | null;
}

interface SwotTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: SwotChartPoint }>;
}

function SwotTooltip({ active, payload }: SwotTooltipProps) {
  const pt = active ? payload?.[0]?.payload : undefined;
  if (!pt) return null;
  return (
    <div style={CHART.tooltip.contentStyle} className="px-2.5 py-1.5 tnum">
      <div style={CHART.tooltip.labelStyle} className="text-micro font-medium">
        {pt.date}
      </div>
      <div style={CHART.tooltip.itemStyle} className="text-caption font-semibold">
        WSE: {pt.wse_m.toFixed(2)} m
      </div>
      {typeof pt.width_m === 'number' && Number.isFinite(pt.width_m) && (
        <div style={CHART.tooltip.labelStyle} className="text-micro">
          Width: {Math.round(pt.width_m).toLocaleString('en-US')} m
        </div>
      )}
    </div>
  );
}

function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

function formatSwotAxisMonth(value: number): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

type ProvenanceTag = 'Observed' | 'Reanalysis' | 'Modelled indicator' | 'Missing sensor';

const EMPTY_TRIANGULATION = {
  chi_hydro_evap_ratio: null as number | null,
  seasonal_lag_months: null as number | null,
  vegetation_resilience_score: null as number | null,
  buffer_collapsed: false,
  skeletal_storativity_s_sk: null as number | null,
  compaction_rate_mm_yr: null as number | null,
  irreversible_subsidence: false,
};

interface EvidenceStreamItem {
  id: string;
  title: string;
  source: string;
  status: 'Verified' | 'Diverges' | 'Split verdict' | 'Unavailable';
  provenance: ProvenanceTag;
  aligned: boolean;
}

interface SensorCorrelationRow {
  id: 'precip' | 'soil' | 'ndvi' | 'temp' | 'et' | 'runoff' | 'no2';
  label: string;
  source: string;
  provenance: ProvenanceTag;
  n: number;
  pearsonR: number | null;
  spearmanR: number | null;
  pValue: number | null;
}

function pairFinite(
  a: (number | null | undefined)[] | undefined,
  b: (number | null | undefined)[] | undefined
): { xs: number[]; ys: number[] } {
  if (!a || !b) return { xs: [], ys: [] };
  const len = Math.min(a.length, b.length);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < len; i++) {
    const xv = a[i];
    const yv = b[i];
    if (
      typeof xv === 'number' &&
      Number.isFinite(xv) &&
      typeof yv === 'number' &&
      Number.isFinite(yv)
    ) {
      xs.push(xv);
      ys.push(yv);
    }
  }
  return { xs, ys };
}

function pickBestPair(
  tws: (number | null | undefined)[],
  primary: (number | null | undefined)[] | undefined,
  fallback?: (number | null | undefined)[] | undefined
): { xs: number[]; ys: number[] } {
  const first = pairFinite(tws, primary);
  if (first.xs.length >= 6 || !fallback) return first;
  const second = pairFinite(tws, fallback);
  return second.xs.length > first.xs.length ? second : first;
}

function correlationPValue(r: number, n: number): number {
  if (n < 3) return 1;
  const clamped = Math.max(-1, Math.min(1, r));
  if (Math.abs(clamped) >= 0.9999999) return 0;
  const t = clamped * Math.sqrt((n - 2) / (1 - clamped * clamped));
  return studentTTwoTailedPValue(t, n - 2);
}

function formatP(p: number | null): string {
  if (p === null || !Number.isFinite(p)) return '—';
  return p < 0.001 ? '<0.001' : p.toFixed(3);
}

function provenanceTagClass(tag: ProvenanceTag): string {
  if (tag === 'Observed') return 'tag border-ok/50 text-ink-1';
  if (tag === 'Reanalysis') return 'tag border-accent/50 text-ink-1';
  if (tag === 'Modelled indicator') return 'tag tag-warn';
  return 'tag text-ink-3';
}

export default function TriangulationBadges({
  basin,
  isStudentMode = false,
  series,
  nisarHotspot,
  swotReach,
}: TriangulationBadgesProps) {
  const props = basin?.properties;
  const tri = props?.triangulation ?? EMPTY_TRIANGULATION;
  const effectiveSeries = series ?? props?.time_series ?? null;

  const slope = props?.theil_sen_slope ?? 0;
  const isBufferCollapsed =
    tri.buffer_collapsed || (tri.seasonal_lag_months != null && tri.seasonal_lag_months <= 1.0);
  const rho1 = props?.rho_1_autocorr ?? null;

  const sensorCorrelations = useMemo<SensorCorrelationRow[]>(() => {
    const tws = effectiveSeries?.deseasonalized ?? effectiveSeries?.raw ?? [];
    const specs: Array<{
      id: SensorCorrelationRow['id'];
      label: string;
      source: string;
      baseProvenance: Exclude<ProvenanceTag, 'Missing sensor'>;
      primary: (number | null | undefined)[] | undefined;
      fallback?: (number | null | undefined)[] | undefined;
    }> = [
      {
        id: 'precip',
        label: 'Precipitation anomaly',
        source: 'NASA POWER PRECTOTCORR',
        baseProvenance: 'Reanalysis',
        primary: effectiveSeries?.precip_anom,
      },
      {
        id: 'soil',
        label: 'Soil moisture',
        source: 'NASA POWER GWETROOT / GWETPROF',
        baseProvenance: 'Reanalysis',
        primary: effectiveSeries?.soil_moisture,
        fallback: effectiveSeries?.gwetprof,
      },
      {
        id: 'ndvi',
        label: 'Canopy greenness (NDVI)',
        source: 'MODIS MOD13Q1 v061 · single centroid pixel (250 m MODIS / 3×3 0.05° VIIRS patch), not a basin-wide average',
        baseProvenance: 'Observed',
        primary: effectiveSeries?.modis_ndvi,
      },
      {
        id: 'temp',
        label: '2m air temperature',
        source: 'NASA POWER T2M',
        baseProvenance: 'Reanalysis',
        primary: effectiveSeries?.t2m,
      },
      {
        id: 'et',
        label: 'Evapotranspiration',
        source: 'NASA VEDA LIS / POWER EVPTRNS',
        baseProvenance: 'Reanalysis',
        primary: effectiveSeries?.evap_lis,
        fallback: effectiveSeries?.evptrns,
      },
      {
        id: 'runoff',
        label: 'Surface runoff',
        source: 'NASA VEDA LIS',
        baseProvenance: 'Reanalysis',
        primary: effectiveSeries?.runoff,
      },
      {
        id: 'no2',
        label: 'Tropospheric NO₂',
        source: 'NASA VEDA OMI/Aura',
        baseProvenance: 'Observed',
        primary: effectiveSeries?.no2,
      },
    ];

    return specs.map((spec) => {
      const { xs, ys } = pickBestPair(tws, spec.primary, spec.fallback);
      const n = xs.length;
      if (n < 6) {
        return {
          id: spec.id,
          label: spec.label,
          source: spec.source,
          provenance: 'Missing sensor',
          n,
          pearsonR: null,
          spearmanR: null,
          pValue: null,
        };
      }
      const pearsonR = calculatePearsonR(xs, ys);
      const spearmanR = calculateSpearmanRho(xs, ys);
      const pValue = correlationPValue(pearsonR, n);
      return {
        id: spec.id,
        label: spec.label,
        source: spec.source,
        provenance: spec.baseProvenance,
        n,
        pearsonR,
        spearmanR,
        pValue,
      };
    });
  }, [effectiveSeries]);

  const { evidenceStreams, alignedCount } = useMemo(() => {
    if (!props) return { evidenceStreams: [] as EvidenceStreamItem[], alignedCount: 0 };

    const corrById = new Map(sensorCorrelations.map((c) => [c.id, c]));
    const graceStatus: EvidenceStreamItem['status'] =
      props.jpl_csr_agreement === 'AGREE'
        ? 'Verified'
        : props.jpl_csr_agreement === 'DIVERGE'
          ? 'Diverges'
          : 'Unavailable';

    const consensus = props.test_consensus ?? props.four_test_consensus?.consensus;
    const consensusStatus: EvidenceStreamItem['status'] =
      consensus === 'AGREE_SIGNIFICANT' || consensus === 'AGREE_NOT_SIGNIFICANT'
        ? 'Verified'
        : consensus === 'METHODS_DISAGREE'
          ? 'Split verdict'
          : 'Unavailable';

    const hasPower = Boolean(
      props.var_stats?.precip ||
        props.var_stats?.temp ||
        (corrById.get('precip')?.n ?? 0) >= 6 ||
        (corrById.get('temp')?.n ?? 0) >= 6
    );
    const hasModis = Boolean(props.var_stats?.ndvi || (corrById.get('ndvi')?.n ?? 0) >= 6);
    const hasVeda = Boolean(
      props.var_stats?.runoff ||
        props.var_stats?.no2 ||
        (corrById.get('runoff')?.n ?? 0) >= 6 ||
        (corrById.get('no2')?.n ?? 0) >= 6
    );

    const streams: EvidenceStreamItem[] = [
      {
        id: 'grace',
        title: 'Dual GRACE Products',
        source: 'JPL RL06.3 CRI vs CSR RL06.3',
        status: graceStatus,
        provenance: graceStatus === 'Unavailable' ? 'Missing sensor' : 'Observed',
        aligned: graceStatus === 'Verified',
      },
      {
        id: 'consensus',
        title: '4-Test Consensus',
        source: 'Naive MK, Hamed-Rao, Seasonal MK, OLS-AR1',
        status: consensusStatus,
        provenance: consensusStatus === 'Unavailable' ? 'Missing sensor' : 'Observed',
        aligned: consensusStatus === 'Verified',
      },
      {
        id: 'power',
        title: 'NASA POWER Meteorology',
        source: 'PRECTOTCORR / T2M / GWETPROF',
        status: hasPower ? 'Verified' : 'Unavailable',
        provenance: hasPower ? 'Reanalysis' : 'Missing sensor',
        aligned: hasPower,
      },
      {
        id: 'modis',
        title: 'MODIS MOD13Q1 v061 Vegetation',
        source: 'Observed NDVI · single centroid pixel (250 m MODIS / 3×3 0.05° VIIRS patch), not a basin-wide average',
        status: hasModis ? 'Verified' : 'Unavailable',
        provenance: hasModis ? 'Observed' : 'Missing sensor',
        aligned: hasModis,
      },
      {
        id: 'veda',
        title: 'NASA VEDA Hydrology & Air',
        source: 'LIS Runoff / OMI NO₂',
        status: hasVeda ? 'Verified' : 'Unavailable',
        provenance: hasVeda
          ? (corrById.get('no2')?.n ?? 0) >= 6 || props.var_stats?.no2
            ? 'Observed'
            : 'Reanalysis'
          : 'Missing sensor',
        aligned: hasVeda,
      },
    ];

    return {
      evidenceStreams: streams,
      alignedCount: streams.filter((s) => s.aligned).length,
    };
  }, [props, sensorCorrelations]);

  const waterBalance = useMemo(() => {
    if (!effectiveSeries) return null;
    return computeWaterBalanceResidual({
      ...effectiveSeries,
      graceSlopeCiLow: props?.theil_sen_ci_low,
      graceSlopeCiHigh: props?.theil_sen_ci_high,
    });
  }, [effectiveSeries, props?.theil_sen_ci_low, props?.theil_sen_ci_high]);

  const decouplingReasons = useMemo(() => {
    if (!props) return [] as Array<{ text: string; provenance: ProvenanceTag }>;
    const reasons: Array<{ text: string; provenance: ProvenanceTag }> = [];

    const currentSlope = props.theil_sen_slope ?? 0;
    const isSigDecline =
      currentSlope < -0.25 &&
      (Boolean(props.significant) || (Number.isFinite(props.p_value_fdr) && props.p_value_fdr < 0.05));
    const rawAttribution = String(props.causal_attribution || '').toLowerCase();
    const attributionFlagsHuman =
      rawAttribution.includes('anthropogenic') ||
      rawAttribution.includes('pumping') ||
      rawAttribution.includes('overdraft');

    if (attributionFlagsHuman) {
      reasons.push({
        text: `Pipeline attribution classifies this basin as "${props.causal_attribution}".`,
        provenance: 'Modelled indicator',
      });
    }

    const extra = props as { precip_slope?: number | null; soil_slope?: number | null };
    const precipSlope = props.var_stats?.precip?.slope ?? extra.precip_slope ?? null;
    const precipSig = props.var_stats?.precip?.significant;
    const soilSlope = props.var_stats?.soil?.slope ?? extra.soil_slope ?? null;
    const soilSig = props.var_stats?.soil?.significant;

    const precipCorr = sensorCorrelations.find((c) => c.id === 'precip');
    const soilCorr = sensorCorrelations.find((c) => c.id === 'soil');

    if (isSigDecline) {
      if (precipSlope != null && Number.isFinite(precipSlope) && precipSlope >= 0) {
        reasons.push({
          text: `Significant TWS decline (${fmtSigned(currentSlope, 2)} cm/yr) despite non-declining precipitation (${fmtSigned(precipSlope, 3)} mm/mo/yr).`,
          provenance: 'Reanalysis',
        });
      } else if (precipSig === false && precipSlope != null && Number.isFinite(precipSlope) && precipSlope > -0.25) {
        reasons.push({
          text: `Significant TWS decline (${fmtSigned(currentSlope, 2)} cm/yr) with no statistically significant precipitation trend (${fmtSigned(precipSlope, 3)} mm/mo/yr).`,
          provenance: 'Reanalysis',
        });
      } else if (precipCorr && precipCorr.n >= 12 && precipCorr.pearsonR !== null && Math.abs(precipCorr.pearsonR) < 0.25) {
        reasons.push({
          text: `TWS anomaly is decoupled from precipitation (r = ${fmtSigned(precipCorr.pearsonR, 2)}, n = ${precipCorr.n}).`,
          provenance: 'Reanalysis',
        });
      }

      if (soilSlope != null && Number.isFinite(soilSlope) && soilSlope >= 0) {
        reasons.push({
          text: `Significant TWS decline occurs while root-zone soil wetness is non-declining (${fmtSigned(soilSlope, 4)} fraction/yr).`,
          provenance: 'Reanalysis',
        });
      } else if (soilSig === false && soilSlope != null && Number.isFinite(soilSlope) && soilSlope > -0.001) {
        reasons.push({
          text: `Significant TWS decline with no statistically significant soil-moisture trend (${fmtSigned(soilSlope, 4)} fraction/yr).`,
          provenance: 'Reanalysis',
        });
      } else if (soilCorr && soilCorr.n >= 12 && soilCorr.pearsonR !== null && Math.abs(soilCorr.pearsonR) < 0.25) {
        reasons.push({
          text: `TWS anomaly is decoupled from soil moisture (r = ${fmtSigned(soilCorr.pearsonR, 2)}, n = ${soilCorr.n}).`,
          provenance: 'Reanalysis',
        });
      }
    }

    const triangulation = props.triangulation ?? EMPTY_TRIANGULATION;
    if (currentSlope < -0.35) {
      if (triangulation.compaction_rate_mm_yr != null && triangulation.compaction_rate_mm_yr > 4.0) {
        reasons.push({
          text: isStudentMode
            ? `Modelled sinking indicator is ${triangulation.compaction_rate_mm_yr.toFixed(1)} mm/yr alongside steep storage loss (${fmtSigned(currentSlope, 2)} cm/yr).`
            : `Modelled compaction indicator is ${triangulation.compaction_rate_mm_yr.toFixed(1)} mm/yr alongside steep storage loss (${fmtSigned(currentSlope, 2)} cm/yr).`,
          provenance: 'Modelled indicator',
        });
      }
      if (triangulation.chi_hydro_evap_ratio != null && triangulation.chi_hydro_evap_ratio < 1.2) {
        reasons.push({
          text: isStudentMode
            ? `Rainfall vs. evaporation ratio = ${triangulation.chi_hydro_evap_ratio.toFixed(2)} (< 1.2) accompanies steep storage loss (${fmtSigned(currentSlope, 2)} cm/yr).`
            : `Evaporative deficit ratio χ_hydro = ${triangulation.chi_hydro_evap_ratio.toFixed(2)} (< 1.2) accompanies steep storage loss (${fmtSigned(currentSlope, 2)} cm/yr).`,
          provenance: 'Modelled indicator',
        });
      }
    }

    return reasons;
  }, [props, sensorCorrelations, isStudentMode]);

  const latestNisarGranule = (() => {
    if (!nisarHotspot?.granules?.length) return null;
    for (const g of nisarHotspot.granules) {
      const href = safeHttpUrl(g.url);
      if (href) return { granule: g, href };
    }
    return null;
  })();

  const swotSeries = useMemo(() => {
    if (!swotReach?.observations?.length) {
      return { points: [] as SwotChartPoint[], ticks: [] as number[], showTransition: false };
    }
    const points: SwotChartPoint[] = [];
    for (const obs of swotReach.observations) {
      const t = Date.parse(`${obs.date}T00:00:00Z`);
      if (Number.isFinite(t) && typeof obs.wse_m === 'number' && Number.isFinite(obs.wse_m)) {
        points.push({
          t,
          date: obs.date,
          wse_m: obs.wse_m,
          width_m: typeof obs.width_m === 'number' && Number.isFinite(obs.width_m) ? obs.width_m : null,
        });
      }
    }
    points.sort((a, b) => a.t - b.t);
    const tMin = points[0]?.t;
    const tMax = points[points.length - 1]?.t;
    const ticks =
      points.length >= 2 && Number.isFinite(tMin) && Number.isFinite(tMax) && tMax > tMin
        ? [0, 0.5, 1].map((frac) => Math.round(tMin + (tMax - tMin) * frac))
        : points.length === 1
          ? [tMin]
          : [];
    const showTransition =
      points.length > 0 && points[0].t <= SWOT_VC_VD_TS && points[points.length - 1].t >= SWOT_VC_VD_TS;
    return { points, ticks, showTransition };
  }, [swotReach]);

  if (!basin) return null;

  const availableCorrCount = sensorCorrelations.filter((c) => c.provenance !== 'Missing sensor').length;

  return (
    <div className="flex flex-col gap-4 text-ink-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 flex items-center gap-1.5 text-body font-semibold text-ink-1">
          <Cpu size={14} className="text-ink-3" aria-hidden="true" />
          Observed Evidence Checklist
        </h3>
        <div className="flex items-center gap-2 text-caption text-ink-3">
          {isStudentMode && (
            <span className="tag">
              <GraduationCap size={12} aria-hidden="true" /> Plain-language mode
            </span>
          )}
          <span className="tnum">{alignedCount} of 5 empirical streams available &amp; aligned</span>
        </div>
      </div>

      <section aria-label="Observed Evidence Checklist" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-label font-medium text-ink-1">
            <Layers size={14} className="text-ink-3" aria-hidden="true" />
            <span>Empirical data &amp; test streams</span>
          </div>
          <span className="tnum text-label font-semibold text-ink-1">
            {alignedCount} / 5 aligned
          </span>
        </div>

        {isStudentMode && (
          <p className="m-0 text-body text-ink-2">
            <strong className="font-semibold text-ink-1">Evidence checklist:</strong> tracks which independent NASA satellite products and statistical tests are available and agree for this basin. Agreement supports the finding without assigning an arbitrary point score.
          </p>
        )}

        <ul className="m-0 flex list-none flex-col divide-y divide-line border-t border-line p-0">
          {evidenceStreams.map((stream) => {
            const isWarn = stream.status === 'Diverges' || stream.status === 'Split verdict';
            return (
              <li key={stream.id} className="flex items-center justify-between gap-3 py-2 text-caption">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-ink-1">{stream.title}</span>
                    <span className={provenanceTagClass(stream.provenance)}>{stream.provenance}</span>
                  </div>
                  <div className="text-ink-3">{stream.source}</div>
                </div>
                <span
                  className={`shrink-0 ${
                    stream.aligned
                      ? 'tag border-ok/50 text-ink-1'
                      : isWarn
                        ? 'tag tag-warn'
                        : 'tag text-ink-3'
                  }`}
                >
                  {stream.aligned ? (
                    <CheckCircle2 size={11} className="text-ok" aria-hidden="true" />
                  ) : isWarn ? (
                    <AlertTriangle size={11} className="text-warn" aria-hidden="true" />
                  ) : (
                    <Minus size={11} className="text-ink-3" aria-hidden="true" />
                  )}
                  {stream.status}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-label="Cross-sensor TWS correlations" className="flex flex-col gap-2 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="m-0 flex items-center gap-1.5 text-label font-medium text-ink-1">
            <Activity size={14} className="text-ink-3" aria-hidden="true" />
            Cross-sensor correlations vs. TWS
          </h4>
          <span className="tnum text-caption text-ink-3">
            {availableCorrCount} / {sensorCorrelations.length} active
          </span>
        </div>

        <p className="m-0 text-caption text-ink-3">
          {isStudentMode
            ? 'Computed directly from overlapping monthly observations in this basin. Values near +1 move with water storage; values near −1 move opposite; near 0 means decoupled. Approximate p-values do not adjust for month-to-month persistence.'
            : 'Pairwise Pearson r, Spearman ρ, approximate two-sided t-test p-value (unadjusted for AR(1) persistence), and overlapping finite count n vs. deseasonalized TWS.'}
        </p>

        <div className="overflow-x-auto rounded border border-line bg-surface-1">
          <table className="w-full border-collapse text-caption">
            <thead>
              <tr className="border-b border-line text-left text-ink-3">
                <th className="px-2 py-1.5 font-medium">Sensor</th>
                <th className="px-2 py-1.5 text-right font-medium">r</th>
                <th className="px-2 py-1.5 text-right font-medium">&rho;</th>
                <th className="px-2 py-1.5 text-right font-medium">p~</th>
                <th className="px-2 py-1.5 text-right font-medium">n</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sensorCorrelations.map((row) => (
                <tr key={row.id}>
                  <td className="px-2 py-1.5 align-top">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="font-medium text-ink-1">{row.label}</span>
                      <span className={provenanceTagClass(row.provenance)}>{row.provenance}</span>
                    </div>
                    <div className="text-micro text-ink-3">{row.source}</div>
                  </td>
                  <td className="tnum px-2 py-1.5 text-right align-top text-ink-1">
                    {row.pearsonR !== null ? fmtSigned(row.pearsonR, 2) : '—'}
                  </td>
                  <td className="tnum px-2 py-1.5 text-right align-top text-ink-2">
                    {row.spearmanR !== null ? fmtSigned(row.spearmanR, 2) : '—'}
                  </td>
                  <td className="tnum px-2 py-1.5 text-right align-top text-ink-2">
                    {formatP(row.pValue)}
                  </td>
                  <td className="tnum px-2 py-1.5 text-right align-top text-ink-3">
                    {row.n}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {waterBalance && (
        <section
          aria-label={isStudentMode ? 'Water budget residual check' : 'Water-balance residual'}
          className={`flex flex-col gap-2 rounded-md border p-3 ${
            waterBalance.attribution === 'quantified_overdraft_signal'
              ? 'border-warn/40 bg-warn/10'
              : 'border-line bg-surface-1'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="m-0 text-label font-semibold text-ink-1">
              {isStudentMode
                ? 'Water budget residual check'
                : 'Water-Balance Residual (ΔS_GRACE − ∫(P − ET − Q)dt)'}
            </h4>
            <span
              className={
                waterBalance.attribution === 'quantified_overdraft_signal'
                  ? 'tag tag-warn'
                  : 'tag'
              }
            >
              {waterBalance.attribution === 'quantified_overdraft_signal'
                ? 'Overdraft signal beyond error'
                : waterBalance.attribution === 'within_uncertainty'
                  ? 'Within uncertainty'
                  : 'Insufficient data'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-1.5 text-caption sm:grid-cols-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-ink-3">GRACE slope</span>
              <span className="tnum font-medium text-ink-1">
                {waterBalance.attribution !== 'insufficient_data'
                  ? `${fmtSigned(waterBalance.graceSlopeCmYr, 2)} cm/yr`
                  : 'n/a'}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-ink-3">
                Flux slope (P &minus; ET{waterBalance.runoffAvailable ? ' − Q' : ''})
              </span>
              <span className="tnum font-medium text-ink-1">
                {waterBalance.attribution !== 'insufficient_data'
                  ? `${fmtSigned(waterBalance.fluxSlopeCmYr, 2)} cm/yr`
                  : 'n/a'}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 sm:col-span-2">
              <span className="text-ink-3">Residual &plusmn; total uncertainty</span>
              <span className="tnum font-semibold text-ink-1">
                {waterBalance.attribution !== 'insufficient_data'
                  ? `${fmtSigned(waterBalance.residualSlopeCmYr, 2)} ± ${waterBalance.totalUncertaintyCmYr.toFixed(2)} cm/yr`
                  : 'n/a'}
              </span>
            </div>
          </div>
          <div className="tnum flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line pt-1.5 text-micro text-ink-3">
            <span>{waterBalance.nMonths} mo</span>
            <span aria-hidden="true">&middot;</span>
            <span>P: {waterBalance.precipSource}</span>
            <span aria-hidden="true">&middot;</span>
            <span>ET: {waterBalance.etSource}</span>
            {!waterBalance.runoffAvailable && (
              <>
                <span aria-hidden="true">&middot;</span>
                <span className="text-warn">Runoff Q unobserved (missing)</span>
              </>
            )}
          </div>
          {isStudentMode && (
            <p className="m-0 text-caption text-ink-3">
              Compares observed satellite water storage against estimated rainfall minus evaporation
              {waterBalance.runoffAvailable ? ' and runoff' : ''}. A residual larger than the uncertainty band suggests unmeasured gains or losses (such as pumping or diversions), though reanalysis errors still apply.
            </p>
          )}
        </section>
      )}

      {decouplingReasons.length > 0 && (
        <section
          aria-label="Possible human-driven decline"
          className="flex flex-col gap-2 rounded-md border border-warn/40 bg-warn/10 p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="m-0 flex items-center gap-1.5 text-label font-semibold text-ink-1">
              <AlertOctagon size={14} className="shrink-0 text-warn" aria-hidden="true" />
              Data-driven decoupling / overdraft signal
            </h4>
            <span className="tag tag-warn">Possible overdraft</span>
          </div>
          <p className="m-0 text-caption text-ink-2">
            GRACE / GRACE-FO storage trend is{' '}
            <strong className="tnum font-semibold text-dry-3">{fmtSigned(slope, 2)} cm/yr</strong>.
            Flagged purely from the observed, reanalysis, and modelled signals listed below (no hardcoded basin list). Direct pumping is not measured by GRACE.
          </p>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-caption text-ink-1">
            {decouplingReasons.map((reason, idx) => (
              <li key={idx} className="flex flex-wrap items-start justify-between gap-2">
                <span className="min-w-0 flex-1">{reason.text}</span>
                <span className={provenanceTagClass(reason.provenance)}>{reason.provenance}</span>
              </li>
            ))}
          </ul>
          {isStudentMode && (
            <p className="m-0 text-caption text-ink-2">
              <strong className="font-semibold text-ink-1">Plain language:</strong> Water storage is dropping even though rainfall or soil moisture alone does not explain the loss. One hypothesis is groundwater pumping exceeding recharge; treat it as a hypothesis rather than a direct pumping measurement.
            </p>
          )}
        </section>
      )}

      {nisarHotspot && (
        <section
          aria-label="NISAR L-Band SAR Catalog (ASF DAAC)"
          className="flex flex-col gap-2 rounded-md border border-line bg-surface-1 p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="m-0 flex items-center gap-1.5 text-label font-semibold text-ink-1">
              <Satellite size={14} className="shrink-0 text-ink-3" aria-hidden="true" />
              NISAR L-Band SAR Catalog (ASF DAAC)
            </h4>
            <span className="tag tag-warn">Catalog only (not stacked InSAR)</span>
          </div>
          <div className="text-caption text-ink-2">{nisarHotspot.label}</div>
          <div className="grid grid-cols-3 gap-2 rounded border border-line bg-canvas px-2.5 py-2">
            <div className="flex flex-col min-w-0">
              <span className="text-micro text-ink-3">L2 GUNW</span>
              <span className="tnum text-label font-semibold text-ink-1">
                {nisarHotspot.gunw_sample_count}
              </span>
              <span className="text-micro text-ink-3">interferograms</span>
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-micro text-ink-3">L3 SME2</span>
              <span className="tnum text-label font-semibold text-ink-1">
                {nisarHotspot.sme2_sample_count}
              </span>
              <span className="text-micro text-ink-3">soil moisture</span>
            </div>
            <div
              className="flex flex-col min-w-0"
              title={nisarHotspot.latest_gunw_time ?? undefined}
            >
              <span className="text-micro text-ink-3">Latest GUNW</span>
              <span className="tnum text-caption font-semibold text-ink-1">
                {nisarHotspot.latest_gunw_time ? nisarHotspot.latest_gunw_time.slice(0, 10) : 'n/a'}
              </span>
              <span className="text-micro text-ink-3">UTC pass</span>
            </div>
          </div>
          {latestNisarGranule && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-caption">
              <a
                href={latestNisarGranule.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-w-0 items-center gap-1 font-medium text-accent hover:underline"
                title={latestNisarGranule.granule.granule_name ?? latestNisarGranule.href}
              >
                <span className="truncate">
                  {latestNisarGranule.granule.granule_name ?? 'Latest GUNW granule'}
                </span>
                <ExternalLink size={12} className="shrink-0" aria-hidden="true" />
              </a>
              {(latestNisarGranule.granule.path_number != null ||
                latestNisarGranule.granule.flight_direction) && (
                <span className="tnum text-micro text-ink-3 shrink-0">
                  {latestNisarGranule.granule.path_number != null
                    ? `Path ${latestNisarGranule.granule.path_number}`
                    : ''}
                  {latestNisarGranule.granule.path_number != null &&
                  latestNisarGranule.granule.flight_direction
                    ? ' · '
                    : ''}
                  {latestNisarGranule.granule.flight_direction ?? ''}
                </span>
              )}
            </div>
          )}
          <p className="m-0 text-micro text-ink-3">
            ASF DAAC catalog sample only; displacement time series require Earthdata download and InSAR stacking.
          </p>
        </section>
      )}

      {swotReach && (
        <section
          aria-label="SWOT Hydrocron River WSE"
          className="flex flex-col gap-2 rounded-md border border-line bg-surface-1 p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="m-0 flex items-center gap-1.5 text-label font-semibold text-ink-1">
              <Waves size={14} className="shrink-0 text-ink-3" aria-hidden="true" />
              SWOT Hydrocron River WSE
            </h4>
            <span className="tag border-ok/50 text-ink-1">Observed</span>
          </div>
          <div className="tnum flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-caption">
            <span className="font-medium text-ink-1">{swotReach.label}</span>
            <span className="text-micro text-ink-3">Reach {swotReach.reach_id}</span>
          </div>
          <div className="tnum flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-caption text-ink-2">
            <span>
              <strong className="font-medium text-ink-1">{swotReach.n_observations}</strong> obs
            </span>
            <span className="text-ink-3" aria-hidden="true">&middot;</span>
            <span>
              WSE{' '}
              <strong className="font-medium text-ink-1">
                {typeof swotReach.wse_min_m === 'number' && Number.isFinite(swotReach.wse_min_m)
                  ? swotReach.wse_min_m.toFixed(2)
                  : 'n/a'}
              </strong>{' '}
              to{' '}
              <strong className="font-medium text-ink-1">
                {typeof swotReach.wse_max_m === 'number' && Number.isFinite(swotReach.wse_max_m)
                  ? swotReach.wse_max_m.toFixed(2)
                  : 'n/a'}
              </strong>{' '}
              m
            </span>
            {!swotReach.discharge_available && (
              <>
                <span className="text-ink-3" aria-hidden="true">&middot;</span>
                <span className="text-micro text-ink-3">Discharge n/a</span>
              </>
            )}
          </div>
          {swotSeries.points.length > 0 && (
            <div className="h-[136px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={swotSeries.points}
                  margin={{ top: 18, right: 26, bottom: 2, left: 0 }}
                >
                  <CartesianGrid stroke={CHART.grid} strokeDasharray="2 2" vertical={false} />
                  <XAxis
                    dataKey="t"
                    type="number"
                    scale="time"
                    domain={['dataMin', 'dataMax']}
                    ticks={swotSeries.ticks}
                    interval={0}
                    tickLine={false}
                    height={22}
                    tick={CHART.tick}
                    stroke={CHART.axis}
                    tickFormatter={formatSwotAxisMonth}
                  />
                  <YAxis
                    tick={CHART.tick}
                    stroke={CHART.axis}
                    width={44}
                    domain={['auto', 'auto']}
                    tickFormatter={(v) => `${Number(v).toFixed(0)}m`}
                  />
                  <Tooltip content={<SwotTooltip />} />
                  {swotSeries.showTransition && (
                    <ReferenceLine
                      x={SWOT_VC_VD_TS}
                      stroke={COLORS_CSS.warn}
                      strokeDasharray="3 3"
                      label={{
                        value: 'vC→vD',
                        position: 'top',
                        fill: COLORS_CSS.warn,
                        fontSize: 11,
                      }}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="wse_m"
                    stroke={COLORS_CSS.accent}
                    strokeWidth={1.75}
                    dot={{ r: 1.5, fill: COLORS_CSS.accent, strokeWidth: 0 }}
                    activeDot={{ r: 3.5, fill: COLORS_CSS.accent }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className="m-0 text-micro text-ink-3">
            May 2025 marks the SWOT vC&rarr;vD KaRIn processing transition; check reprocessing tags before interpreting mid-2025 stage offsets as physical change.
          </p>
        </section>
      )}

      <section aria-label="Atmosphere and hydrology" className="flex flex-col gap-1 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <h4 className="m-0 text-label font-medium text-ink-2">Atmosphere and hydrology</h4>
            <span
              className={provenanceTagClass(
                tri.chi_hydro_evap_ratio != null ? 'Modelled indicator' : 'Missing sensor'
              )}
            >
              {tri.chi_hydro_evap_ratio != null ? 'Modelled indicator' : 'Missing sensor'}
            </span>
          </div>
          <span className="tnum text-label font-semibold text-ink-1">
            {isStudentMode ? 'Ratio = ' : 'χ_hydro = '}
            {tri.chi_hydro_evap_ratio != null
              ? fmtSigned(tri.chi_hydro_evap_ratio, 2)
              : 'n/a'}
          </span>
        </div>
        <div className="text-label font-semibold text-ink-1">
          {isStudentMode ? 'Rainfall vs. evaporation ratio' : 'Evaporative deficit ratio (χ_hydro)'}
        </div>
        <p className="m-0 text-caption text-ink-3">
          {isStudentMode ? (
            <>
              <strong className="font-semibold text-ink-2">Rainfall vs. evaporation ratio:</strong> whether water dries up faster than rainfall can recharge it.
            </>
          ) : (
            'Decouples transient heatwave atmospheric VPD from deep aquifer depletion anomalies.'
          )}
        </p>
      </section>

      <section aria-label="Hydrology and vegetation" className="flex flex-col gap-1 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <h4 className="m-0 text-label font-medium text-ink-2">Hydrology and vegetation</h4>
            <span
              className={provenanceTagClass(
                tri.seasonal_lag_months != null ? 'Observed' : 'Missing sensor'
              )}
            >
              {tri.seasonal_lag_months != null ? 'Observed' : 'Missing sensor'}
            </span>
          </div>
          <span className="tnum text-caption text-ink-3">
            Resilience: {tri.vegetation_resilience_score != null ? tri.vegetation_resilience_score.toFixed(3) : 'n/a'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-label font-semibold text-ink-1">
          {tri.seasonal_lag_months == null ? (
            <span className="text-ink-3">N/A (outside MODIS vegetation coverage)</span>
          ) : isBufferCollapsed ? (
            <>
              <AlertTriangle size={14} className="shrink-0 text-warn" aria-hidden="true" />
              <span className="tnum">Buffer collapsed (&tau; = {tri.seasonal_lag_months.toFixed(1)} months)</span>
            </>
          ) : (
            <>
              <CheckCircle2 size={14} className="shrink-0 text-ok" aria-hidden="true" />
              <span className="tnum">
                Resilient buffer (&tau; = {tri.seasonal_lag_months.toFixed(1)} months, resilience{' '}
                {tri.vegetation_resilience_score != null ? tri.vegetation_resilience_score.toFixed(2) : 'n/a'})
              </span>
            </>
          )}
        </div>
        <p className="m-0 text-caption text-ink-3">
          {isStudentMode ? (
            <>
              <strong className="font-semibold text-ink-2">Vegetation resilience:</strong>{' '}
              {isBufferCollapsed
                ? 'Plant buffer looks exhausted: observed MODIS MOD13Q1 v061 NDVI (single centroid pixel: 250 m MODIS / 3×3 0.05° VIIRS patch, not a basin-wide average) tracks rainfall closely instead of drawing on stored deep moisture.'
                : 'Healthy buffer: observed MODIS MOD13Q1 v061 NDVI (single centroid pixel: 250 m MODIS / 3×3 0.05° VIIRS patch, not a basin-wide average) stays green through dry spells, which is consistent with stored deep moisture.'}
            </>
          ) : isBufferCollapsed ? (
            'MODIS MOD13Q1 v061 NDVI (observed; single centroid pixel, 250 m MODIS / 3×3 0.05° VIIRS patch, not a basin-wide average) tracks rainfall loss closely; consistent with an exhausted root-zone storage buffer.'
          ) : (
            'MODIS MOD13Q1 v061 NDVI (observed; single centroid pixel, 250 m MODIS / 3×3 0.05° VIIRS patch, not a basin-wide average) stays high in dry spells; consistent with stored moisture sustaining canopy greenness.'
          )}
        </p>
      </section>

      <section aria-label="Extraction and ground compaction" className="flex flex-col gap-1 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="m-0 text-label font-medium text-ink-2">Extraction and ground compaction</h4>
          <span
            className={provenanceTagClass(
              tri.skeletal_storativity_s_sk != null ? 'Modelled indicator' : 'Missing sensor'
            )}
          >
            {tri.skeletal_storativity_s_sk != null ? 'Modelled indicator' : 'Missing sensor'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-label font-semibold text-ink-1">
          {tri.skeletal_storativity_s_sk == null ? (
            <span className="text-ink-3">N/A (cryosphere or unavailable)</span>
          ) : tri.irreversible_subsidence ? (
            <>
              <ShieldAlert size={14} className="shrink-0 text-warn" aria-hidden="true" />
              <span>Permanent compaction (modelled)</span>
            </>
          ) : (
            <span>Elastic rebound regime (modelled)</span>
          )}
        </div>
        <div className="tnum flex flex-wrap items-center gap-x-2 text-caption text-ink-2">
          <span>
            {isStudentMode ? 'Clay squeezability indicator' : 'S_sk*'} ={' '}
            {tri.skeletal_storativity_s_sk != null ? tri.skeletal_storativity_s_sk.toFixed(3) : 'N/A'}
          </span>
          <span className="text-ink-3" aria-hidden="true">&middot;</span>
          <span>
            {tri.compaction_rate_mm_yr != null
              ? isStudentMode
                ? `${tri.compaction_rate_mm_yr.toFixed(1)} mm/yr modelled sinking indicator (not measured InSAR)`
                : `${tri.compaction_rate_mm_yr.toFixed(1)} mm/yr compaction (modelled indicator, not InSAR)`
              : 'N/A (cryosphere or unavailable)'}
          </span>
        </div>
        {isStudentMode ? (
          <p className="m-0 text-caption text-ink-3">
            <strong className="font-semibold text-ink-2">Clay squeezability indicator (modelled sinking indicator):</strong> how spongy the underground aquifer is, and whether pumping causes permanent ground collapse.{' '}
            {tri.irreversible_subsidence
              ? 'The model suggests the pores have been crushed by overlying rock, which would mean irreversible ground collapse and permanent loss of storage.'
              : 'The model suggests the aquifer is elastic and should rebound when it refills.'}
          </p>
        ) : (
          tri.irreversible_subsidence && (
            <p className="m-0 text-caption text-ink-3">
              Modelled inelastic pore collapse beyond the preconsolidation head; would mean irreversible aquifer storage loss.
            </p>
          )
        )}
      </section>

      <section aria-label="Statistical corrections" className="flex flex-col gap-1.5 border-t border-line pt-4">
        <div className="flex items-center justify-between gap-2 text-label">
          <span className="flex items-center gap-1.5 font-medium text-ink-1">
            <CheckCircle2 size={14} className="text-ink-2" aria-hidden="true" />
            Hamed-Rao AR(1)-corrected (no pre-whitening)
          </span>
          <span className="tnum text-caption text-ink-2">
            &rho;_1 = {rho1 != null ? rho1.toFixed(3) : 'n/a'}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 text-caption text-ink-2">
          <span>4-test consensus &amp; Var*(S)</span>
          <span className="tnum text-ink-1">&alpha; = 0.05, FDR</span>
        </div>
        {isStudentMode && (
          <p className="m-0 text-caption text-ink-3">
            <strong className="font-semibold text-ink-2">Persistence filter (Hamed-Rao AR(1), no pre-whitening):</strong> normal climate cycles and month-to-month persistence can fake a 10-year trend. Adjusting the Mann-Kendall variance for autocorrelation reduces false positives without distorting the trend.
          </p>
        )}
      </section>
    </div>
  );
}
