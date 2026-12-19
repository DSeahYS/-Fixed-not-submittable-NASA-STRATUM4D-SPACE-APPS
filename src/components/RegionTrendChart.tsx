import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { BasinFeature } from './Globe';
import { getArtifactsForRange } from '../lib/artifactRegistry';
import { GLOSSARY, MINUS, fmtSigned, term } from '../lib/glossary';
import type { BasinProps } from '../lib/glossary';
import { calculateTheilSenSlope } from '../lib/statistics';
import { CHART, COLORS } from '../theme/colors';

export interface RegionTrendChartModelDiagnostics {
  pettitt_bp_year?: number | null;
  pettitt_p?: number | null;
  best_model?: string | null;
  step_year?: number | null;
  pre_slope?: number | null;
  post_slope?: number | null;
  regime_label?: string | null;
}

export interface RegionTrendChartProps {
  /** The basin whose water-storage series is drawn. */
  basin: BasinFeature;
  /** true = plain-language captions; false = technical captions. */
  plain: boolean;
  /** Chart height in px. Width always follows the container. */
  height?: number;
  /** When true, plots median-anchored pre-break and post-break trend segments. */
  splitAtBreakpoint?: boolean;
  /** Optional breakpoint year override (falls back to modelDiagnostics or basin property). */
  breakpointYear?: number | null;
  /** Optional regime/model diagnostics payload supplying pre_slope / post_slope / step_year. */
  modelDiagnostics?: RegionTrendChartModelDiagnostics | null;
}

interface ChartPoint {
  x: number;
  date: string;
  month: string;
  value: number | null;
  trend: number | null;
  ciBand: [number, number] | null;
  preTrend: number | null;
  postTrend: number | null;
}

interface SplitSummary {
  labelYear: number;
  bpX: number;
  preSlope: number;
  postSlope: number;
  deltaSlope: number;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** GRACE ended in June 2017 and GRACE-FO began in June 2018; no data between July 2017 and May 2018. */
const GAP_START = 2017 + 6 / 12;
const GAP_END = 2018 + 5 / 12;
const SONIFICATION_DURATION_SEC = 3.5;
const SONIFICATION_MIN_HZ = 200;
const SONIFICATION_MAX_HZ = 620;

type AudioContextCtor = new () => AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & { webkitAudioContext?: AudioContextCtor };
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

function decimalYear(d: string): number {
  const m = /^(\d{4})-(\d{2})/.exec(d);
  return m ? Number(m[1]) + (Number(m[2]) - 1) / 12 : NaN;
}

function monthLabel(d: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(d);
  return m ? `${MONTHS[Number(m[2]) - 1] ?? ''} ${m[1]}` : d;
}

function isFiniteNum(v: number | null | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function tickLabel(v: number): string {
  if (v === 0) return '0';
  return v > 0 ? `+${v}` : `${MINUS}${Math.abs(v)}`;
}

function words(v: number): string {
  const r = Math.round(v);
  return r < 0 ? `minus ${Math.abs(r)} cm` : `plus ${r} cm`;
}

function slopeColor(slope: number, muted = false): string {
  if (slope < 0) return muted ? COLORS.dry2 : COLORS.dry3;
  return muted ? COLORS.wet2 : COLORS.wet3;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: ChartPoint }>;
  splitLabelYear?: number | null;
}

function TrendTooltip({ active, payload, splitLabelYear }: CustomTooltipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div style={CHART.tooltip.contentStyle} className="px-2.5 py-1.5 shadow-sm">
      <div className="text-ink-2">{point.month}</div>
      <div className="tnum text-ink-1">
        {point.value !== null ? `${fmtSigned(point.value, 1)} cm` : 'No value (mission gap)'}
      </div>
      {point.trend !== null && (
        <div className="tnum text-ink-2">Trend {fmtSigned(point.trend, 1)} cm</div>
      )}
      {point.preTrend !== null && splitLabelYear != null && (
        <div className="tnum text-ink-2">Pre-{splitLabelYear} {fmtSigned(point.preTrend, 1)} cm</div>
      )}
      {point.postTrend !== null && splitLabelYear != null && (
        <div className="tnum text-ink-2">Post-{splitLabelYear} {fmtSigned(point.postTrend, 1)} cm</div>
      )}
    </div>
  );
}

export default function RegionTrendChart({
  basin,
  plain,
  height = 160,
  splitAtBreakpoint = false,
  breakpointYear,
  modelDiagnostics,
}: RegionTrendChartProps) {
  const p = basin.properties as BasinProps;
  const ts = p.time_series;
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [playingBasinId, setPlayingBasinId] = useState<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const oscRef = useRef<OscillatorNode | null>(null);
  const stopTimerRef = useRef<number | null>(null);
  const audioSupported = getAudioContextCtor() !== null;

  const stopAudioNodes = useCallback(() => {
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    const osc = oscRef.current;
    oscRef.current = null;
    if (osc) {
      osc.onended = null;
      try {
        osc.stop();
      } catch {
        // Already stopped.
      }
      try {
        osc.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx) {
      void ctx.close().catch(() => undefined);
    }
  }, []);

  useEffect(() => () => stopAudioNodes(), [stopAudioNodes]);
  useEffect(() => {
    stopAudioNodes();
  }, [p.basin_id, stopAudioNodes]);

  useLayoutEffect(() => {
    if (!containerEl) return;
    const measure = () => setWidth(Math.floor(containerEl.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(containerEl);
    return () => ro.disconnect();
  }, [containerEl]);

  const diagPreSlope = modelDiagnostics?.pre_slope;
  const diagPostSlope = modelDiagnostics?.post_slope;
  const diagPettittYear = modelDiagnostics?.pettitt_bp_year;
  const diagStepYear = modelDiagnostics?.step_year;

  const effectiveBpYear = useMemo(() => {
    const candidate =
      breakpointYear ?? diagPettittYear ?? p.breakpoint_year ?? diagStepYear ?? null;
    return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null;
  }, [breakpointYear, diagPettittYear, diagStepYear, p.breakpoint_year]);

  const model = useMemo(() => {
    const dates = ts?.dates ?? ts?.timestamps ?? [];
    const series = ts?.deseasonalized ?? ts?.raw ?? [];
    const n = Math.min(dates.length, series.length);
    if (n < 2) return null;

    const xs = dates.slice(0, n).map(decimalYear);
    const finiteXs = xs.filter(Number.isFinite);
    if (finiteXs.length < 2) return null;

    const xMin = Math.min(...finiteXs);
    const xMax = Math.max(...finiteXs);
    const trend = ts?.trend_line?.slice(0, n);
    const lo = ts?.conf_lower?.slice(0, n);
    const hi = ts?.conf_upper?.slice(0, n);

    let split: SplitSummary | null = null;
    let preMedT = 0;
    let preMedY = 0;
    let postMedT = 0;
    let postMedY = 0;
    let bpCutoff = NaN;

    if (splitAtBreakpoint && effectiveBpYear !== null) {
      const isIntegerYear = Math.abs(effectiveBpYear - Math.round(effectiveBpYear)) < 1e-6;
      bpCutoff = isIntegerYear ? effectiveBpYear + 0.5 : effectiveBpYear;

      if (bpCutoff > xMin && bpCutoff < xMax) {
        const preXs: number[] = [];
        const preYs: number[] = [];
        const postXs: number[] = [];
        const postYs: number[] = [];

        for (let i = 0; i < n; i++) {
          const x = xs[i];
          const y = series[i];
          if (!Number.isFinite(x) || !isFiniteNum(y)) continue;
          if (x < bpCutoff) {
            preXs.push(x);
            preYs.push(y);
          } else {
            postXs.push(x);
            postYs.push(y);
          }
        }

        if (preXs.length >= 6 && postXs.length >= 6) {
          const preSlope = isFiniteNum(diagPreSlope)
            ? diagPreSlope
            : calculateTheilSenSlope(preYs, 1, preXs).slope;
          const postSlope = isFiniteNum(diagPostSlope)
            ? diagPostSlope
            : calculateTheilSenSlope(postYs, 1, postXs).slope;
          preMedT = median(preXs);
          preMedY = median(preYs);
          postMedT = median(postXs);
          postMedY = median(postYs);
          split = {
            labelYear: Math.floor(effectiveBpYear),
            bpX: bpCutoff,
            preSlope,
            postSlope,
            deltaSlope: postSlope - preSlope,
          };
        }
      }
    }

    const data: ChartPoint[] = [];
    for (let i = 0; i < n; i++) {
      const x = xs[i];
      if (!Number.isFinite(x)) continue;
      const val = isFiniteNum(series[i]) ? series[i] : null;
      const tr = trend && isFiniteNum(trend[i]) ? trend[i] : null;
      const loV = lo && isFiniteNum(lo[i]) ? lo[i] : null;
      const hiV = hi && isFiniteNum(hi[i]) ? hi[i] : null;
      const preTrend =
        split && x < bpCutoff ? preMedY + split.preSlope * (x - preMedT) : null;
      const postTrend =
        split && x >= bpCutoff ? postMedY + split.postSlope * (x - postMedT) : null;

      data.push({
        x,
        date: dates[i],
        month: monthLabel(dates[i]),
        value: val,
        trend: tr,
        ciBand: loV !== null && hiV !== null ? [loV, hiV] : null,
        preTrend,
        postTrend,
      });
    }

    const hasBand = data.some((d) => d.ciBand !== null);
    const hasTrend = data.some((d) => d.trend !== null);
    const validVals = data.map((d) => d.value).filter((v): v is number => v !== null);
    const firstTrend = data.find((d) => d.trend !== null)?.trend;
    const lastTrend = [...data].reverse().find((d) => d.trend !== null)?.trend;

    const yearTicks: number[] = [];
    const span = xMax - xMin;
    const yearStep = span >= 20 ? 5 : span >= 10 ? 4 : 2;
    for (let y = Math.ceil(xMin / yearStep) * yearStep; y <= xMax; y += yearStep) {
      yearTicks.push(y);
    }

    return {
      data,
      xMin,
      xMax,
      yearTicks,
      hasBand,
      hasTrend,
      startLevel: firstTrend ?? validVals[0] ?? 0,
      endLevel: lastTrend ?? validVals[validVals.length - 1] ?? 0,
      split,
    };
  }, [ts, splitAtBreakpoint, effectiveBpYear, diagPreSlope, diagPostSlope]);

  const artifacts = useMemo(() => {
    if (!model) return [];
    let startYm: string | undefined;
    let endYm: string | undefined;
    for (const pt of model.data) {
      const ym = pt.date.trim().slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(ym)) continue;
      if (startYm === undefined || ym < startYm) startYm = ym;
      if (endYm === undefined || ym > endYm) endYm = ym;
    }
    return getArtifactsForRange(['GRACE', 'MODIS_NDVI'], startYm, endYm);
  }, [model]);

  const sonificationBounds = useMemo(() => {
    if (!model) return { count: 0, min: 0, max: 0 };
    let count = 0;
    let min = Infinity;
    let max = -Infinity;
    for (const pt of model.data) {
      if (pt.value === null) continue;
      count += 1;
      if (pt.value < min) min = pt.value;
      if (pt.value > max) max = pt.value;
    }
    return { count, min: count > 0 ? min : 0, max: count > 0 ? max : 0 };
  }, [model]);

  const isPlaying = playingBasinId === p.basin_id;
  const canSonify = audioSupported && sonificationBounds.count >= 2;

  const handleToggleSonification = useCallback(() => {
    if (isPlaying) {
      stopAudioNodes();
      setPlayingBasinId(null);
      return;
    }
    const AudioCtor = getAudioContextCtor();
    if (!AudioCtor || !model || sonificationBounds.count < 2) return;

    stopAudioNodes();
    try {
      const ctx = new AudioCtor();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.connect(gain);
      gain.connect(ctx.destination);

      const now = ctx.currentTime + 0.02;
      const points = model.data;
      const step = SONIFICATION_DURATION_SEC / points.length;
      const span = sonificationBounds.max - sonificationBounds.min;
      const ramp = Math.min(0.008, step * 0.4);
      let inTone = false;

      gain.gain.setValueAtTime(0, now);
      for (let i = 0; i < points.length; i++) {
        const t = now + i * step;
        const val = points[i].value;
        if (val === null) {
          if (inTone) {
            gain.gain.linearRampToValueAtTime(0, t + Math.min(0.004, step * 0.4));
            inTone = false;
          } else {
            gain.gain.setValueAtTime(0, t);
          }
          continue;
        }
        const freq =
          span > 0
            ? SONIFICATION_MIN_HZ + ((val - sonificationBounds.min) / span) * (SONIFICATION_MAX_HZ - SONIFICATION_MIN_HZ)
            : (SONIFICATION_MIN_HZ + SONIFICATION_MAX_HZ) / 2;
        if (!inTone) {
          osc.frequency.setValueAtTime(freq, t);
          gain.gain.setValueAtTime(0, t);
          gain.gain.linearRampToValueAtTime(0.08, t + ramp);
          inTone = true;
        } else {
          osc.frequency.linearRampToValueAtTime(freq, t);
        }
      }

      const endAt = now + SONIFICATION_DURATION_SEC;
      gain.gain.linearRampToValueAtTime(0, endAt + 0.03);
      audioCtxRef.current = ctx;
      oscRef.current = osc;
      setPlayingBasinId(p.basin_id);

      osc.onended = () => {
        if (oscRef.current === osc) {
          stopAudioNodes();
          setPlayingBasinId(null);
        }
      };

      osc.start(now);
      osc.stop(endAt + 0.05);
      stopTimerRef.current = window.setTimeout(() => {
        if (oscRef.current === osc) {
          stopAudioNodes();
          setPlayingBasinId(null);
        }
      }, Math.ceil((SONIFICATION_DURATION_SEC + 0.12) * 1000));
    } catch {
      stopAudioNodes();
      setPlayingBasinId(null);
    }
  }, [isPlaying, model, p.basin_id, sonificationBounds, stopAudioNodes]);

  if (ts === undefined) {
    return (
      <div
        className="flex items-center justify-center rounded border border-line text-caption text-ink-3"
        style={{ height }}
      >
        Loading monthly telemetry...
      </div>
    );
  }

  if (!model) {
    return (
      <div
        className="flex items-center justify-center rounded border border-line text-caption text-ink-3"
        style={{ height }}
      >
        No time series for this basin.
      </div>
    );
  }

  const { data, xMin, xMax, yearTicks, hasBand, hasTrend, startLevel, endLevel, split } = model;
  const overallColor = slopeColor(p.theil_sen_slope);
  const hueBg = p.theil_sen_slope < 0 ? 'bg-dry-3' : 'bg-wet-3';

  const bpLineX =
    effectiveBpYear !== null
      ? Math.abs(effectiveBpYear - Math.round(effectiveBpYear)) < 1e-6
        ? effectiveBpYear + 0.5
        : effectiveBpYear
      : null;
  const showBp = bpLineX !== null && bpLineX >= xMin && bpLineX <= xMax;
  const bpDisplayYear = effectiveBpYear !== null ? Math.floor(effectiveBpYear) : null;
  const bpText = bpDisplayYear !== null ? `${term(GLOSSARY.stepChange, plain)}, ${bpDisplayYear}` : '';

  const showGap = GAP_START < xMax && GAP_END > xMin;

  const ariaLabel =
    `Water storage in ${p.basin_name} ${endLevel < startLevel ? 'fell' : 'rose'} from about ${words(startLevel)} in ${Math.round(xMin)} ` +
    `to about ${words(endLevel)} in ${Math.round(xMax)}` +
    (bpDisplayYear !== null ? `, with a ${plain ? 'step change' : 'Pettitt break'} around ${bpDisplayYear}.` : '.') +
    (split
      ? ` Split trend: Pre-${split.labelYear} ${fmtSigned(split.preSlope, 2)} cm/yr, Post-${split.labelYear} ${fmtSigned(split.postSlope, 2)} cm/yr.`
      : '');

  const preColor = split ? slopeColor(split.preSlope, true) : COLORS.ink2;
  const postColor = split ? slopeColor(split.postSlope, false) : overallColor;
  const preSwatch = split && split.preSlope < 0 ? 'border-dry-2' : 'border-wet-2';
  const postSwatch = split && split.postSlope < 0 ? 'bg-dry-3' : 'bg-wet-3';

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={setContainerEl}
        role="img"
        aria-label={ariaLabel}
        className="w-full"
        style={{ height }}
      >
        {width > 0 && (
          <ComposedChart width={width} height={height} data={data} margin={{ top: 26, right: 12, left: 6, bottom: 4 }}>
              <CartesianGrid stroke="var(--color-line)" strokeDasharray="2 2" vertical={false} />
              <XAxis
                dataKey="x"
                type="number"
                domain={[xMin, xMax]}
                ticks={yearTicks}
                tickFormatter={(v: number) => String(Math.round(v))}
                tick={{ fontSize: 11, fill: 'var(--color-ink-3)' }}
                axisLine={{ stroke: 'var(--color-line-strong)' }}
                tickLine={{ stroke: 'var(--color-line-strong)' }}
              />
              <YAxis
                width={42}
                tickFormatter={tickLabel}
                tick={{ fontSize: 11, fill: 'var(--color-ink-3)' }}
                axisLine={{ stroke: 'var(--color-line-strong)' }}
                tickLine={false}
                label={{
                  value: 'cm',
                  position: 'insideTopLeft',
                  offset: 0,
                  dx: 2,
                  dy: -20,
                  fill: 'var(--color-ink-3)',
                  fontSize: 11,
                }}
              />
              {showGap && (
                <ReferenceArea
                  x1={Math.max(GAP_START, xMin)}
                  x2={Math.min(GAP_END, xMax)}
                  fill="var(--color-surface-2)"
                  fillOpacity={0.75}
                  stroke="var(--color-line)"
                  strokeDasharray="2 2"
                />
              )}
              <ReferenceLine y={0} stroke="var(--color-line-strong)" strokeWidth={1} />
              {showBp && bpLineX !== null && (
                <ReferenceLine
                  x={bpLineX}
                  stroke="var(--color-ink-1)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                  label={{
                    value: bpText,
                    position: 'top',
                    offset: 6,
                    fill: 'var(--color-ink-2)',
                    fontSize: 11,
                  }}
                />
              )}
              <Tooltip
                content={<TrendTooltip splitLabelYear={split?.labelYear ?? null} />}
                cursor={{ stroke: 'var(--color-ink-3)', strokeWidth: 1 }}
              />
              {hasBand && (
                <Area
                  type="monotone"
                  dataKey="ciBand"
                  stroke="none"
                  fill={overallColor}
                  fillOpacity={0.22}
                  isAnimationActive={false}
                  connectNulls={false}
                />
              )}
              <Line
                type="linear"
                dataKey="value"
                name="Observed"
                stroke="var(--color-ink-2)"
                strokeWidth={1.25}
                dot={false}
                activeDot={{ r: 3, fill: 'var(--color-ink-1)', stroke: 'none' }}
                isAnimationActive={false}
                connectNulls={false}
              />
              {hasTrend && (
                <Line
                  type="linear"
                  dataKey="trend"
                  name="Overall trend"
                  stroke={overallColor}
                  strokeWidth={split ? 1.25 : 2}
                  strokeOpacity={split ? 0.45 : 1}
                  strokeDasharray={split ? '4 4' : undefined}
                  dot={false}
                  activeDot={{ r: 3, fill: overallColor, stroke: 'none' }}
                  isAnimationActive={false}
                  connectNulls={false}
                />
              )}
              {split && (
                <Line
                  type="linear"
                  dataKey="preTrend"
                  name={`Pre-${split.labelYear} trend`}
                  stroke={preColor}
                  strokeWidth={2.25}
                  strokeDasharray="5 3"
                  dot={false}
                  activeDot={{ r: 3, fill: preColor, stroke: 'none' }}
                  isAnimationActive={false}
                  connectNulls={false}
                />
              )}
              {split && (
                <Line
                  type="linear"
                  dataKey="postTrend"
                  name={`Post-${split.labelYear} trend`}
                  stroke={postColor}
                  strokeWidth={2.25}
                  dot={false}
                  activeDot={{ r: 3, fill: postColor, stroke: 'none' }}
                  isAnimationActive={false}
                  connectNulls={false}
                />
              )}
            </ComposedChart>
        )}
      </div>

      {split && (
        <div
          role="status"
          className="tnum rounded border border-line bg-surface-1 px-2.5 py-1.5 text-caption text-ink-1"
        >
          Pre-{split.labelYear}: <strong>{fmtSigned(split.preSlope, 2)} cm/yr</strong>
          <span className="text-ink-3" aria-hidden="true"> &middot; </span>
          Post-{split.labelYear}: <strong>{fmtSigned(split.postSlope, 2)} cm/yr</strong>
          <span className="text-ink-3" aria-hidden="true"> &middot; </span>
          &Delta; = <strong>{fmtSigned(split.deltaSlope, 2)} cm/yr</strong>
        </div>
      )}

      {splitAtBreakpoint && !split && (
        <div className="text-caption text-ink-3">
          {plain
            ? 'Split view needs a step-change year inside the record with at least 6 months on each side.'
            : 'Split trend unavailable: requires a breakpoint inside the series range with ≥ 6 finite points per segment.'}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <ul className="m-0 flex list-none flex-wrap gap-x-3.5 gap-y-1 p-0 text-caption text-ink-3">
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={`h-0.5 w-3.5 ${hueBg} ${split ? 'opacity-50' : ''}`} />
            {split ? 'Full-record trend' : 'Trend'}
          </li>
          {split && (
            <>
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className={`w-3.5 border-t-2 border-dashed ${preSwatch}`} />
                Pre-{split.labelYear}
              </li>
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className={`h-0.5 w-3.5 ${postSwatch}`} />
                Post-{split.labelYear}
              </li>
            </>
          )}
          {hasBand && (
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className={`h-2 w-3.5 opacity-25 ${hueBg}`} />
              Likely range
            </li>
          )}
          {showBp && (
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="w-3.5 border-t border-dashed border-ink-1" />
              {term(GLOSSARY.stepChange, plain)}
            </li>
          )}
          {showGap && (
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 border border-line bg-surface-2" />
              {term(GLOSSARY.gap, plain)}
            </li>
          )}
        </ul>
        <button
          type="button"
          onClick={handleToggleSonification}
          disabled={!canSonify}
          aria-pressed={isPlaying}
          title={
            !audioSupported
              ? 'Web Audio is unavailable in this browser'
              : sonificationBounds.count < 2
                ? 'Need at least two observed months to play audio'
                : 'Play monthly storage anomalies as a tone sweep (200–620 Hz; silence marks gaps)'
          }
          className="btn btn-secondary btn-sm shrink-0"
        >
          {isPlaying ? (
            <Square size={12} aria-hidden="true" />
          ) : (
            <Volume2 size={13} aria-hidden="true" />
          )}
          <span>{isPlaying ? 'Stop' : 'Listen to trend'}</span>
        </button>
      </div>

      {artifacts.length > 0 && (
        <details className="rounded border border-line bg-surface-1 px-2.5 py-1.5 text-caption text-ink-2">
          <summary className="cursor-pointer select-none font-medium text-ink-1">
            Mission artifact notes ({artifacts.length})
          </summary>
          <ul className="m-0 mt-2 flex list-none flex-col gap-2 border-t border-line pt-2 p-0">
            {artifacts.map((artifact) => (
              <li key={artifact.id} className="flex flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-ink-1">{artifact.shortLabel}</span>
                  <span className="tnum text-micro text-ink-3">
                    {artifact.startYm} – {artifact.endYm}
                  </span>
                  <span className={artifact.severity === 'critical' ? 'tag tag-warn' : 'tag'}>
                    {artifact.severity}
                  </span>
                </div>
                <p className="m-0 text-ink-2">{artifact.summary}</p>
                <p className="m-0 text-micro text-ink-3">
                  Mitigation: {artifact.mitigation}
                  {artifact.doi && (
                    <>
                      {' '}
                      <a
                        href={`https://doi.org/${artifact.doi}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-accent hover:underline"
                      >
                        doi:{artifact.doi}
                      </a>
                    </>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}

      <details className="rounded border border-line bg-surface-1 px-2.5 py-1.5 text-caption text-ink-2">
        <summary className="cursor-pointer select-none font-medium text-ink-1">
          Accessible data table
        </summary>
        <div className="mt-2 max-h-56 overflow-y-auto rounded border border-line bg-canvas">
          <table className="w-full border-collapse text-caption">
            <caption className="sr-only">
              Monthly water storage anomaly and trend values for {p.basin_name}
            </caption>
            <thead className="sticky top-0 border-b border-line bg-surface-2 text-left text-ink-2">
              <tr>
                <th scope="col" className="px-2 py-1 font-medium">Month</th>
                <th scope="col" className="px-2 py-1 text-right font-medium">Anomaly (cm)</th>
                <th scope="col" className="px-2 py-1 text-right font-medium">Trend (cm)</th>
                <th scope="col" className="px-2 py-1 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.map((pt) => (
                <tr key={pt.date}>
                  <td className="px-2 py-1 text-ink-1">{pt.month}</td>
                  <td className="tnum px-2 py-1 text-right text-ink-1">
                    {pt.value !== null ? fmtSigned(pt.value, 2) : '—'}
                  </td>
                  <td className="tnum px-2 py-1 text-right text-ink-2">
                    {pt.trend !== null ? fmtSigned(pt.trend, 2) : '—'}
                  </td>
                  <td className="px-2 py-1 text-ink-3">
                    {pt.value !== null ? 'Observed' : 'Mission gap'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
