import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Download, FileText, LocateFixed, Minus, SplitSquareHorizontal } from 'lucide-react';
import type { BasinFeature } from './Globe';
import RegionTrendChart from './RegionTrendChart';
import { GLOSSARY, fmtInt, fmtNum, fmtQ, fmtSigned, term } from '../lib/glossary';
import type { BasinProps } from '../lib/glossary';
import type { BasinTimeSeries } from '../lib/basinSeriesLoader';
import type { ModelDiagnostics } from '../lib/sharedDataLoaders';
import { calculateWhiplashMetrics } from '../lib/statistics';
import {
  buildVerdictCardSvg,
  downloadVerdictCardPng,
  generatePythonColabSnippet,
  openEducatorLabWorksheet,
} from '../lib/exportArtifacts';
import { useI18n } from '../i18n/I18nContext';

export interface TripleCenterEntry {
  jpl_slope: number;
  csr_slope: number | null;
  gsfc_slope: number;
  gsfc_ci_low: number;
  gsfc_ci_high: number;
  gsfc_p_hr: number;
  gsfc_z_hr: number;
  gsfc_n_valid: number;
  ensemble_mean_slope: number;
  ensemble_std_cm_yr: number;
  ensemble_range_cm_yr: number;
  r_jpl_gsfc: number | null;
  r_csr_gsfc: number | null;
  triple_consensus: '3/3_AGREE' | '2/3_MAJORITY' | 'DIVERGE';
}

export interface AnswerPanelProps {
  /** The selected basin. */
  basin: BasinFeature;
  /** true = plain-language labels first; false = technical names first. */
  plain: boolean;
  /** Called when the user asks to fly the map to this basin. */
  onFlyTo?: () => void;
  /** Optional model diagnostics override (falls back to basin.properties.model_diagnostics). */
  modelDiagnostics?: ModelDiagnostics | null;
  /** Optional full time-series override (falls back to basin.properties.time_series). */
  series?: BasinTimeSeries | null;
  /** Optional triple-center (JPL + CSR + GSFC) gravimetry ensemble entry. */
  tripleCenter?: TripleCenterEntry | null;
}

function totalChange(ts: BasinTimeSeries | null | undefined): { delta: number; startYear: number | null } | null {
  const line = ts?.trend_line?.filter((v) => Number.isFinite(v));
  const first = ts?.dates?.[0] ?? ts?.timestamps?.[0];
  const year = first ? Number(first.slice(0, 4)) : NaN;
  if (line && line.length >= 2) {
    return { delta: line[line.length - 1] - line[0], startYear: Number.isFinite(year) ? year : null };
  }
  return null;
}

function fmtPValue(p: number | null | undefined): string {
  if (typeof p !== 'number' || !Number.isFinite(p)) return 'n/a';
  return p < 0.0001 ? '< 0.0001' : p.toFixed(4);
}

function readTestSig(obj: unknown): boolean | null {
  if (!obj || typeof obj !== 'object') return null;
  const rec = obj as { significant?: unknown; p?: unknown };
  if (typeof rec.significant === 'boolean') return rec.significant;
  if (typeof rec.p === 'number' && Number.isFinite(rec.p)) return rec.p < 0.05;
  return null;
}

export default function AnswerPanel({
  basin,
  plain,
  onFlyTo,
  modelDiagnostics: propModelDiagnostics,
  series: propSeries,
  tripleCenter,
}: AnswerPanelProps) {
  const { t } = useI18n();
  const p = basin.properties as BasinProps & {
    model_diagnostics?: ModelDiagnostics;
    valid_months?: number;
  };
  const [copiedBasinId, setCopiedBasinId] = useState<string | null>(null);
  const [splitBasinId, setSplitBasinId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current != null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const copiedPython = copiedBasinId === p.basin_id;
  const splitAtBreakpoint = splitBasinId === p.basin_id;
  const effectiveModelDiagnostics = propModelDiagnostics ?? p.model_diagnostics ?? null;
  const effectiveSeries = propSeries ?? p.time_series ?? null;

  const whiplash = useMemo(() => {
    const dates = effectiveSeries?.dates ?? effectiveSeries?.timestamps ?? [];
    const values = effectiveSeries?.deseasonalized ?? effectiveSeries?.raw ?? [];
    if (dates.length < 24 || values.length < 24) return null;
    return calculateWhiplashMetrics(values, dates);
  }, [effectiveSeries]);

  const chartBasin = useMemo<BasinFeature>(() => {
    if (!propSeries || propSeries === p.time_series) return basin;
    return {
      ...basin,
      properties: {
        ...basin.properties,
        time_series: propSeries,
      },
    };
  }, [basin, p.time_series, propSeries]);

  const bicScores = [
    effectiveModelDiagnostics?.bic_null,
    effectiveModelDiagnostics?.bic_linear,
    effectiveModelDiagnostics?.bic_step,
    effectiveModelDiagnostics?.bic_quadratic,
  ].filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const deltaBicVsNull =
    typeof effectiveModelDiagnostics?.bic_null === 'number' && bicScores.length > 0
      ? effectiveModelDiagnostics.bic_null - Math.min(...bicScores)
      : undefined;

  const bpYearCandidate =
    effectiveModelDiagnostics?.pettitt_bp_year ??
    p.breakpoint_year ??
    effectiveModelDiagnostics?.step_year ??
    null;
  const breakpointYear =
    typeof bpYearCandidate === 'number' && Number.isFinite(bpYearCandidate)
      ? bpYearCandidate
      : null;

  const bicRegimeSummary = effectiveModelDiagnostics
    ? {
        bestModel: effectiveModelDiagnostics.regime_label || effectiveModelDiagnostics.best_model,
        deltaBicVsNull,
        stepYear: effectiveModelDiagnostics.step_year ?? effectiveModelDiagnostics.pettitt_bp_year ?? null,
      }
    : null;

  const handleDownloadVerdictPng = () => {
    const svg = buildVerdictCardSvg({
      basin: chartBasin,
      basinId: p.basin_id,
      basinName: p.basin_name,
      continent: p.continent,
      areaSqkm: p.area_sqkm,
      centroid: p.centroid,
      slopeCmYr: p.theil_sen_slope,
      ciLow: p.theil_sen_ci_low,
      ciHigh: p.theil_sen_ci_high,
      pHamedRao: p.p_value_corrected ?? p.p_value_raw,
      qFdr: p.p_value_fdr,
      rho1: p.rho_1_autocorr,
      nStar: p.n_star,
      snr: p.signal_to_noise_ratio,
      breakpointYear,
      toeYear: p.time_of_emergence_year,
      consensus: p.four_test_consensus?.consensus ?? p.test_consensus,
      jplCsrAgreement: p.jpl_csr_agreement,
      csrSlopeCmYr: p.csr_theil_sen_slope,
      jplCsrR: p.jpl_csr_r,
      bicRegime: bicRegimeSummary,
    });
    void downloadVerdictCardPng(svg, `stratum4d-${p.basin_id}-verdict.png`);
  };

  const handleCopyPython = async () => {
    const snippet = generatePythonColabSnippet({
      basin: chartBasin,
      basinId: p.basin_id,
      basinName: p.basin_name,
      slopeCmYr: p.theil_sen_slope,
    });
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(snippet);
      } else {
        const ta = document.createElement('textarea');
        ta.value = snippet;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedBasinId(p.basin_id);
      if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedBasinId(null), 2000);
    } catch {
      setCopiedBasinId(null);
    }
  };

  const handleOpenLabWorksheet = () => {
    openEducatorLabWorksheet({
      basin: chartBasin,
      basinId: p.basin_id,
      basinName: p.basin_name,
      continent: p.continent,
      areaSqkm: p.area_sqkm,
      slopeCmYr: p.theil_sen_slope,
      ciLow: p.theil_sen_ci_low,
      ciHigh: p.theil_sen_ci_high,
      pHamedRao: p.p_value_corrected ?? p.p_value_raw,
      qFdr: p.p_value_fdr,
      rho1: p.rho_1_autocorr,
      nStar: p.n_star,
      validMonths: p.valid_months ?? effectiveSeries?.dates?.length ?? effectiveSeries?.timestamps?.length,
      breakpointYear,
      toeYear: p.time_of_emergence_year,
      consensus: p.four_test_consensus?.consensus ?? p.test_consensus,
      bicRegime: bicRegimeSummary?.bestModel,
      jplCsrAgreement: p.jpl_csr_agreement,
      causalAttribution: p.causal_attribution,
    });
  };

  const slope = p.theil_sen_slope;
  const hasCi = Number.isFinite(p.theil_sen_ci_low) && Number.isFinite(p.theil_sen_ci_high);
  const q = p.p_value_fdr;
  const hasQ = Number.isFinite(q);
  const significant = hasQ && q < 0.05;
  const change = totalChange(effectiveSeries);
  const rounded = change ? Math.round(change.delta) : 0;
  const since = change?.startYear ? ` than in ${change.startYear}` : ' over the record';
  const changeText = !change
    ? null
    : plain
      ? rounded === 0
        ? `About the same${since}.`
        : `About ${fmtInt(Math.abs(rounded))} cm ${rounded < 0 ? 'lower' : 'higher'}${since}.`
      : `Trend line change: ${fmtSigned(change.delta, 0)} cm${change.startYear ? ` since ${change.startYear}` : ''}.`;

  const range = hasCi ? `${fmtNum(p.theil_sen_ci_low)} to ${fmtNum(p.theil_sen_ci_high)}` : null;

  const testParts = [
    Number.isFinite(p.mann_kendall_z) ? `Z = ${fmtNum(p.mann_kendall_z)}` : null,
    typeof p.n_star === 'number' && Number.isFinite(p.n_star) ? `n* = ${fmtNum(p.n_star)}` : null,
    hasQ ? `BH-FDR ${fmtQ(q)}` : null,
  ].filter(Boolean);

  const consensus = p.four_test_consensus?.consensus ?? p.test_consensus;
  const methodsDisagree = Boolean(p.four_test_consensus?.methods_disagree) || consensus === 'METHODS_DISAGREE';
  const consensusPill =
    consensus === 'AGREE_SIGNIFICANT'
      ? { label: t('answer.agreeSig'), cls: 'tag border-ok/50 text-ink-1', title: 'All four trend tests agree this trend is statistically significant (p < 0.05).' }
      : consensus === 'AGREE_NOT_SIGNIFICANT'
        ? { label: t('answer.agreeNs'), cls: 'tag', title: 'All four trend tests agree this trend is not statistically significant (p ≥ 0.05).' }
        : methodsDisagree
          ? { label: t('answer.methodsDisagree'), cls: 'tag tag-warn', title: 'The four trend tests reach different significance conclusions.' }
          : null;

  const fmtCenterSlope = (v: number | null): string =>
    typeof v === 'number' && Number.isFinite(v) ? `${fmtSigned(v, 2)} cm/yr` : 'n/a';

  const jplCsrPill = tripleCenter
    ? {
        label:
          tripleCenter.triple_consensus === '3/3_AGREE'
            ? '3/3 centers'
            : tripleCenter.triple_consensus === '2/3_MAJORITY'
              ? '2/3 centers'
              : 'Centers diverge',
        cls:
          tripleCenter.triple_consensus === '3/3_AGREE'
            ? 'tag border-ok/50 text-ink-1'
            : 'tag tag-warn',
        title: `Triple-center consensus (${tripleCenter.triple_consensus.replace('_', ' ')}): JPL RL06.3 ${fmtCenterSlope(tripleCenter.jpl_slope)}, CSR RL06.3 ${fmtCenterSlope(tripleCenter.csr_slope)}, GSFC RL06v2.0 ${fmtCenterSlope(tripleCenter.gsfc_slope)}.`,
      }
    : p.jpl_csr_agreement === 'AGREE'
      ? { label: t('answer.jplCsrAgree'), cls: 'tag border-ok/50 text-ink-1', title: 'JPL RL06.3 CRI and CSR RL06.3 mascons agree on the trend.' }
      : p.jpl_csr_agreement === 'DIVERGE'
        ? { label: t('answer.jplCsrDiverge'), cls: 'tag tag-warn', title: 'JPL RL06.3 CRI and CSR RL06.3 mascons disagree meaningfully on the slope.' }
        : null;

  const disagreementBreakdown = useMemo(() => {
    const four = p.four_test_consensus;
    if (!four) return { sigTests: [] as string[], nsTests: [] as string[] };
    const entries: Array<{ label: string; sig: boolean | null }> = [
      { label: plain ? 'Standard MK' : 'Naive MK', sig: readTestSig(four.mk_original) },
      { label: plain ? 'Persistence-adjusted MK' : 'Hamed–Rao MK', sig: readTestSig(four.mk_hamed_rao) },
      { label: 'Seasonal MK', sig: readTestSig(four.mk_seasonal) },
      { label: plain ? 'AR(1) linear trend' : 'OLS-AR(1)', sig: readTestSig(four.ols_ar1) },
    ];
    return {
      sigTests: entries.filter((e) => e.sig === true).map((e) => e.label),
      nsTests: entries.filter((e) => e.sig === false).map((e) => e.label),
    };
  }, [p.four_test_consensus, plain]);

  const rho1 = p.rho_1_autocorr ?? null;
  const highAutocorr = typeof rho1 === 'number' && Number.isFinite(rho1) && rho1 > 0.8;
  const pNaive =
    p.p_value_naive ??
    (typeof p.four_test_consensus?.mk_original?.p === 'number'
      ? p.four_test_consensus.mk_original.p
      : null);
  const pCorrected =
    p.p_value_corrected ??
    (typeof p.four_test_consensus?.mk_hamed_rao?.p === 'number'
      ? p.four_test_consensus.mk_hamed_rao.p
      : p.p_value_raw);
  const showDivergeBanner = p.jpl_csr_agreement === 'DIVERGE';
  const showAnyBanner = methodsDisagree || showDivergeBanner || highAutocorr;

  return (
    <section aria-label={t('answer.trendSummaryAria')} className="flex flex-col gap-4">
      <dl className="m-0 grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-3.5">
        <dt className="text-label/5 font-medium text-ink-2">{t('answer.what')}</dt>
        <dd className="m-0">
          <div className="text-body font-medium">{term(GLOSSARY.what, plain)}</div>
          <div className="text-caption text-ink-3">{term(GLOSSARY.whatNote, plain)}</div>
        </dd>

        <dt className="text-label/5 font-medium text-ink-2">{t('answer.where')}</dt>
        <dd className="m-0 flex flex-wrap items-baseline gap-x-2.5">
          <span className="text-body font-medium">
            {p.basin_name}
            {p.continent ? <span className="font-normal text-ink-2">, {p.continent}</span> : null}
          </span>
          {onFlyTo && (
            <button
              type="button"
              onClick={onFlyTo}
              aria-label={`${t('answer.flyTo')} ${p.basin_name}`}
              className="inline-flex min-h-6 items-center gap-1 rounded-sm text-label text-accent hover:underline"
            >
              <LocateFixed size={12} aria-hidden="true" />
              {t('answer.flyTo')}
            </button>
          )}
        </dd>

        <dt className="text-label/8 font-medium text-ink-2">{t('answer.howMuch')}</dt>
        <dd className="m-0">
          <div className="tnum text-display font-semibold">{Number.isFinite(slope) ? `${fmtSigned(slope)} cm/yr` : t('answer.noTrend')}</div>
          <div className="tnum text-caption text-ink-3">
            {range && `${term(GLOSSARY.rangeLabel, plain)} ${range}${plain ? '' : ' cm/yr'}.`}
            {range && changeText ? ' ' : ''}
            {changeText}
          </div>
          {(consensusPill || jplCsrPill) && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Headline reliability badges">
              {consensusPill && (
                <span className={consensusPill.cls} title={consensusPill.title}>
                  {consensusPill.label}
                </span>
              )}
              {jplCsrPill && (
                <span className={jplCsrPill.cls} title={jplCsrPill.title}>
                  {jplCsrPill.label}
                </span>
              )}
            </div>
          )}
        </dd>

        <dt className="text-label/6 font-medium text-ink-2">{t('answer.significant')}</dt>
        <dd className="m-0">
          {hasQ ? (
            <>
              <span className="inline-flex h-6 items-center gap-1.5 rounded border border-ink-3 px-2 text-label font-semibold text-ink-1">
                {significant ? <Check size={12} strokeWidth={1.75} aria-hidden="true" /> : <Minus size={12} strokeWidth={1.75} aria-hidden="true" />}
                {significant ? t('answer.yes') : t('answer.notYet')}
              </span>
              <div className="tnum mt-1 text-caption text-ink-3">
                {significant
                  ? `Unlikely to be chance (FDR ${fmtQ(q)}).`
                  : `This could still be chance (FDR ${fmtQ(q)}). A longer record may settle it.`}
              </div>
              {!plain && testParts.length > 0 && (
                <div className="tnum mt-1 text-caption text-ink-3">Mann-Kendall with Hamed-Rao correction, {testParts.join(', ')}.</div>
              )}
            </>
          ) : (
            <div className="text-caption text-ink-3">No significance test for this basin.</div>
          )}
        </dd>
      </dl>

      {showAnyBanner && (
        <div className="flex flex-col gap-2" aria-label="Caveats and method disagreements">
          {methodsDisagree && (
            <div role="note" className="flex items-start gap-2 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-caption text-ink-2">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
              <div>
                <strong className="font-semibold text-ink-1">
                  {t('answer.caveatTestsDisagree')}:{' '}
                </strong>
                {disagreementBreakdown.sigTests.length > 0 && disagreementBreakdown.nsTests.length > 0
                  ? `${disagreementBreakdown.sigTests.join(', ')} find a significant trend (p < 0.05), while ${disagreementBreakdown.nsTests.join(', ')} do not.`
                  : 'Different statistical tests reach different conclusions on whether this trend exceeds natural variability.'}
              </div>
            </div>
          )}

          {showDivergeBanner && (
            <div role="note" className="flex items-start gap-2 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-caption text-ink-2">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
              <div className="tnum">
                <strong className="font-semibold text-ink-1">
                  {t('answer.caveatCentersDiverge')}:{' '}
                </strong>
                JPL reports <strong>{fmtSigned(slope, 2)} cm/yr</strong> while CSR reports{' '}
                <strong>
                  {typeof p.csr_theil_sen_slope === 'number' && Number.isFinite(p.csr_theil_sen_slope)
                    ? `${fmtSigned(p.csr_theil_sen_slope, 2)} cm/yr`
                    : 'n/a'}
                </strong>
                {plain
                  ? '. Different processing choices shift the rate, so treat the exact number cautiously.'
                  : '. Processing-center differences alter the estimated slope; interpret magnitude with caution.'}
              </div>
            </div>
          )}

          {highAutocorr && rho1 !== null && (
            <div role="note" className="flex items-start gap-2 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-caption text-ink-2">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
              <div className="tnum">
                <strong className="font-semibold text-ink-1">
                  {t('answer.caveatHighAutocorr')}:{' '}
                </strong>
                &rho;₁ = <strong>{rho1.toFixed(3)}</strong>.{' '}
                {plain
                  ? `Because wet and dry months cluster together, a simple test can look overly sure (naive p ${fmtPValue(pNaive).startsWith('<') ? '' : '= '}${fmtPValue(pNaive)} vs. persistence-adjusted Hamed–Rao p* ${fmtPValue(pCorrected).startsWith('<') ? '' : '= '}${fmtPValue(pCorrected)}).`
                  : `Naive MK p ${fmtPValue(pNaive).startsWith('<') ? '' : '= '}${fmtPValue(pNaive)} vs. Hamed–Rao corrected p* ${fmtPValue(pCorrected).startsWith('<') ? '' : '= '}${fmtPValue(pCorrected)}.`}
                {pNaive !== null && pNaive < 0.05 && pCorrected >= 0.05
                  ? ' Accounting for persistence removes statistical significance.'
                  : ''}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="m-0 text-label font-medium text-ink-2">{term(GLOSSARY.chartTitle, plain)}</h3>
          {breakpointYear !== null && (
            <button
              type="button"
              aria-pressed={splitAtBreakpoint}
              aria-label={
                plain
                  ? `Split trend line at step change around ${Math.floor(breakpointYear)}`
                  : `Split trend line at breakpoint ${Math.floor(breakpointYear)}`
              }
              onClick={() => setSplitBasinId(splitAtBreakpoint ? null : p.basin_id)}
              className={`btn btn-sm ${splitAtBreakpoint ? 'btn-primary' : 'btn-secondary'}`}
            >
              <SplitSquareHorizontal size={13} aria-hidden="true" />
              <span>{splitAtBreakpoint ? t('answer.singleTrend') : t('answer.splitAtBreakpoint')}</span>
            </button>
          )}
        </div>
        <RegionTrendChart
          basin={chartBasin}
          plain={plain}
          height={190}
          splitAtBreakpoint={splitAtBreakpoint}
          breakpointYear={breakpointYear}
          modelDiagnostics={effectiveModelDiagnostics}
        />
      </div>

      {whiplash && whiplash.n >= 24 && (
        <div
          aria-label="Distribution and whiplash metrics"
          className="flex flex-col gap-2 rounded-md border border-line bg-surface-1 px-3 py-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-label font-medium text-ink-1">
              {plain ? 'Extremes & seasonal shifts' : 'Distribution & Whiplash'}
            </h3>
            <span className={whiplash.isWhiplash ? 'tag tag-warn' : 'tag'}>
              {whiplash.isWhiplash
                ? plain
                  ? 'Extremes diverging'
                  : 'Whiplash signal'
                : 'Consistent shift'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="flex flex-col">
              <span className="text-micro text-ink-3">
                {plain ? 'Drought tail' : 'Q10 (dry tail)'}
              </span>
              <span className="tnum text-label font-semibold text-ink-1">
                {fmtSigned(whiplash.q10Slope, 2)} cm/yr
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-micro text-ink-3">
                {plain ? 'Median' : 'Q50 (median)'}
              </span>
              <span className="tnum text-label font-semibold text-ink-1">
                {fmtSigned(whiplash.q50Slope, 2)} cm/yr
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-micro text-ink-3">
                {plain ? 'Flood tail' : 'Q90 (wet tail)'}
              </span>
              <span className="tnum text-label font-semibold text-ink-1">
                {fmtSigned(whiplash.q90Slope, 2)} cm/yr
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line pt-1.5 text-caption text-ink-2">
            <span className="tnum">
              Wet season:{' '}
              <strong className="font-medium text-ink-1">
                {whiplash.wetSeasonSlope !== null
                  ? `${fmtSigned(whiplash.wetSeasonSlope, 2)} cm/yr`
                  : 'n/a'}
              </strong>
            </span>
            <span className="tnum">
              Dry season:{' '}
              <strong className="font-medium text-ink-1">
                {whiplash.drySeasonSlope !== null
                  ? `${fmtSigned(whiplash.drySeasonSlope, 2)} cm/yr`
                  : 'n/a'}
              </strong>
            </span>
          </div>
          <p className="m-0 text-micro text-ink-3">
            {whiplash.label} (<span className="tnum">n = {whiplash.n}</span> months).
          </p>
        </div>
      )}

      <div
        aria-label={t('answer.reproducibleExports')}
        className="flex flex-col gap-1.5 border-t border-line pt-3"
      >
        <div className="text-caption font-medium text-ink-3">{t('answer.reproducibleExports')}</div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={handleDownloadVerdictPng}
            className="btn btn-secondary btn-sm flex-1 min-w-fit"
          >
            <Download size={13} aria-hidden="true" />
            <span>{t('answer.verdictCardPng')}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopyPython()}
            className="btn btn-secondary btn-sm flex-1 min-w-fit"
          >
            {copiedPython ? (
              <Check size={13} className="text-ok" aria-hidden="true" />
            ) : (
              <Copy size={13} aria-hidden="true" />
            )}
            <span>{copiedPython ? t('answer.copied') : t('answer.copyPython')}</span>
          </button>
          <button
            type="button"
            onClick={handleOpenLabWorksheet}
            className="btn btn-secondary btn-sm flex-1 min-w-fit"
          >
            <FileText size={13} aria-hidden="true" />
            <span>{t('answer.labWorksheet')}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
