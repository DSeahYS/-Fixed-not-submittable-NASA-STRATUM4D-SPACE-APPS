import { useMemo } from 'react';
import type { BasinFeature } from '../Globe';
import type { ModelDiagnostics } from '../../lib/sharedDataLoaders';
import { fmtSigned } from './shellUtils';
import Disclosure from './Disclosure';
import type { TripleCenterEntry } from '../AnswerPanel';
import {
  runFourTestConsensus,
  computeWindowSensitivityMatrix,
  type WindowSensitivityCell,
} from '../../lib/statistics';

export type { TripleCenterEntry };

export interface CausalAndCpEntry {
  causal_edges: Array<{
    from: string;
    to: string;
    f_stat: number;
    p_value: number;
    q_fdr: number;
    significant: boolean;
    n_obs: number;
    best_lag_months: number;
    std_beta: number;
    delta_r2: number;
  }>;
  multi_changepoints: {
    changepoints: Array<{
      date: string;
      year: number;
      mean_before_cm: number;
      mean_after_cm: number;
      shift_cm: number;
    }>;
    n_segments: number;
    method: string;
    n_valid: number;
    rho1?: number;
    n_eff?: number;
  };
}

export interface InspectorStatsProps {
  basin: BasinFeature;
  plain: boolean;
  tripleCenter?: TripleCenterEntry | null;
  causalAndCp?: CausalAndCpEntry | null;
}

interface Row {
  plain: string;
  tech: string;
  value: string;
  note?: string;
}

interface NormalizedTestRow {
  id: string;
  label: string;
  statText: string;
  p: number;
  significant: boolean;
}

const START_YEARS = [2002, 2005, 2008] as const;
const END_YEARS = [2020, 2023, 2026] as const;

function formatP(p: number): string {
  if (!Number.isFinite(p)) return 'n/a';
  return p < 0.0001 ? '< 0.0001' : p.toFixed(4);
}

function formatQ(q: number): string {
  if (!Number.isFinite(q)) return 'q = n/a';
  return q < 0.0001 ? 'q < 0.0001' : `q = ${q.toFixed(4)}`;
}

function formatCausalVar(name: string, plain: boolean): string {
  if (!plain) return name === 'tws' ? 'TWS' : name === 'ndvi' ? 'NDVI' : name;
  switch (name) {
    case 'ENSO_MEI':
      return 'El Niño (MEI)';
    case 'IOD_DMI':
      return 'Indian Ocean Dipole';
    case 'NAO':
      return 'North Atlantic Osc.';
    case 'precip':
      return 'Rainfall';
    case 'soil':
      return 'Soil moisture';
    case 'tws':
      return 'Water storage';
    case 'ndvi':
      return 'Greenness';
    default:
      return name;
  }
}

function fmtCorrOrNa(v: number | null | undefined): string {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(3) : 'n/a';
}

/** The full statistics for one region, plain label first (or technical first in Technical mode). */
export default function InspectorStats({
  basin,
  plain,
  tripleCenter,
  causalAndCp,
}: InspectorStatsProps) {
  const p = basin.properties;
  const ts = p.time_series;
  const na = 'not available';
  const testConsensus = p.test_consensus;
  const modelDiagnostics = (p as { model_diagnostics?: ModelDiagnostics }).model_diagnostics;

  const hasBlockBoot =
    typeof p.block_boot_ci_low === 'number' &&
    Number.isFinite(p.block_boot_ci_low) &&
    typeof p.block_boot_ci_high === 'number' &&
    Number.isFinite(p.block_boot_ci_high);

  const hasCsr =
    typeof p.csr_theil_sen_slope === 'number' && Number.isFinite(p.csr_theil_sen_slope);

  const seriesInputs = useMemo(() => {
    const dates = ts?.dates ?? ts?.timestamps ?? [];
    const values = ts?.deseasonalized ?? ts?.raw ?? [];
    return { dates, values };
  }, [ts]);

  const consensusData = useMemo(() => {
    const pre = p.four_test_consensus;
    if (pre) {
      const readStat = (obj: any, key: 'z' | 't', prefix: string) => {
        const val = obj?.[key];
        return typeof val === 'number' && Number.isFinite(val) ? `${prefix} = ${fmtSigned(val, 2)}` : `${prefix} = n/a`;
      };
      const readP = (obj: any) => (typeof obj?.p === 'number' && Number.isFinite(obj.p) ? obj.p : 1);
      const rows: NormalizedTestRow[] = [
        {
          id: 'mk_original',
          label: plain ? 'Standard Mann-Kendall' : 'Original MK',
          statText: readStat(pre.mk_original, 'z', 'Z'),
          p: readP(pre.mk_original),
          significant: readP(pre.mk_original) < 0.05,
        },
        {
          id: 'mk_hamed_rao',
          label: plain ? 'Autocorrelation-adjusted MK' : 'Hamed–Rao MK',
          statText: readStat(pre.mk_hamed_rao, 'z', 'Z*'),
          p: readP(pre.mk_hamed_rao),
          significant: readP(pre.mk_hamed_rao) < 0.05,
        },
        {
          id: 'mk_seasonal',
          label: plain ? 'Seasonal Mann-Kendall' : 'Seasonal MK',
          statText: readStat(pre.mk_seasonal, 'z', 'Z_s'),
          p: readP(pre.mk_seasonal),
          significant: readP(pre.mk_seasonal) < 0.05,
        },
        {
          id: 'ols_ar1',
          label: plain ? 'AR(1) linear trend' : 'OLS AR(1)',
          statText: readStat(pre.ols_ar1, 't', 't'),
          p: readP(pre.ols_ar1),
          significant: readP(pre.ols_ar1) < 0.05,
        },
      ];
      return {
        rows,
        consensus: pre.consensus,
        methodsDisagree: Boolean(pre.methods_disagree),
      };
    }

    if (seriesInputs.dates.length >= 6 && seriesInputs.values.length >= 6) {
      const live = runFourTestConsensus(seriesInputs.dates, seriesInputs.values);
      const rows: NormalizedTestRow[] = [
        {
          id: 'mk_original',
          label: plain ? 'Standard Mann-Kendall' : 'Original MK',
          statText: `Z = ${fmtSigned(live.mkOriginal.z, 2)}`,
          p: live.mkOriginal.p,
          significant: live.mkOriginal.p < 0.05,
        },
        {
          id: 'mk_hamed_rao',
          label: plain ? 'Autocorrelation-adjusted MK' : 'Hamed–Rao MK',
          statText: `Z* = ${fmtSigned(live.mkHamedRao.z, 2)}`,
          p: live.mkHamedRao.p,
          significant: live.mkHamedRao.p < 0.05,
        },
        {
          id: 'mk_seasonal',
          label: plain ? 'Seasonal Mann-Kendall' : 'Seasonal MK',
          statText: `Z_s = ${fmtSigned(live.mkSeasonal.z, 2)}`,
          p: live.mkSeasonal.p,
          significant: live.mkSeasonal.p < 0.05,
        },
        {
          id: 'ols_ar1',
          label: plain ? 'AR(1) linear trend' : 'OLS AR(1)',
          statText: `t = ${fmtSigned(live.olsAr1.t, 2)}`,
          p: live.olsAr1.p,
          significant: live.olsAr1.p < 0.05,
        },
      ];
      return {
        rows,
        consensus: live.consensus,
        methodsDisagree: live.methodsDisagree,
      };
    }

    return null;
  }, [p.four_test_consensus, seriesInputs, plain]);

  const sensitivityCells = useMemo(() => {
    if (seriesInputs.dates.length < 6 || seriesInputs.values.length < 6) return null;
    return computeWindowSensitivityMatrix(
      seriesInputs.dates,
      seriesInputs.values,
      [...START_YEARS],
      [...END_YEARS]
    );
  }, [seriesInputs]);

  const disagreementSummary = useMemo(() => {
    if (testConsensus !== 'METHODS_DISAGREE') return null;
    const findRow = (id: string) => consensusData?.rows.find((r) => r.id === id);
    const pNaive = findRow('mk_original')?.p ?? p.p_value_naive ?? p.p_value_raw;
    const pHr = findRow('mk_hamed_rao')?.p ?? p.p_value_corrected ?? NaN;
    const pSeas = findRow('mk_seasonal')?.p ?? p.p_value_seasonal ?? NaN;
    const pAr1 = findRow('ols_ar1')?.p ?? p.p_value_ols_ar1 ?? NaN;
    const rho1 =
      p.rho_1_autocorr ??
      modelDiagnostics?.rho1 ??
      (p.four_test_consensus?.ols_ar1?.rho1 as number | undefined) ??
      null;
    const nStar =
      p.n_star ??
      (p.four_test_consensus?.mk_hamed_rao?.n_star as number | undefined) ??
      null;

    const naiveSig = Number.isFinite(pNaive) && pNaive < 0.05;
    const hrSig = Number.isFinite(pHr) && pHr < 0.05;
    const seasSig = Number.isFinite(pSeas) && pSeas < 0.05;
    const ar1Sig = Number.isFinite(pAr1) && pAr1 < 0.05;

    const drivers: string[] = [];
    if (naiveSig && (!hrSig || !ar1Sig) && rho1 != null && rho1 >= 0.45) {
      drivers.push(
        plain
          ? `Month-to-month memory (${rho1.toFixed(2)}${nStar != null ? `, ${nStar.toFixed(1)} independent months` : ''}) inflates the basic test so it flags a trend while persistence-adjusted tests withhold significance.`
          : `Red-noise persistence (ρ₁ = ${rho1.toFixed(2)}${nStar != null ? `, n* = ${nStar.toFixed(1)}` : ''}) inflates Naive MK variance so Naive MK rejects the null while Hamed–Rao / OLS-AR1 withhold significance.`
      );
    }
    if (seasSig !== hrSig || seasSig !== ar1Sig) {
      drivers.push(
        `Strong seasonality splits Seasonal MK (p = ${formatP(pSeas)}) from deseasonalized / AR(1)-adjusted tests.`
      );
    }
    if (ar1Sig !== hrSig && !(naiveSig && (!hrSig || !ar1Sig) && rho1 != null && rho1 >= 0.45)) {
      drivers.push(
        `Sparse outliers or non-linear steps separate parametric OLS-AR1 (p = ${formatP(pAr1)}) from rank-based Hamed–Rao MK (p* = ${formatP(pHr)}).`
      );
    }
    if (drivers.length === 0) {
      drivers.push(
        plain
          ? `Borderline p-values across rank-based and persistence-adjusted tests flipped the 5% significance call${rho1 != null ? ` (month-to-month memory = ${rho1.toFixed(2)})` : ''}.`
          : `Borderline p-values across rank-based and parametric AR(1) specifications flipped the α = 0.05 verdict${rho1 != null ? ` (ρ₁ = ${rho1.toFixed(2)})` : ''}.`
      );
    }

    return {
      pNaive,
      pHr,
      pSeas,
      pAr1,
      rho1,
      drivers,
    };
  }, [testConsensus, consensusData, p, modelDiagnostics, plain]);

  const regimeDisplay = useMemo(() => {
    if (!modelDiagnostics) return null;
    const labelMap: Record<string, string> = {
      abrupt_step: 'Abrupt step shift',
      accelerating_trend: 'Accelerating trend',
      steady_trend: 'Steady linear trend',
      stable_or_noisy: 'Stable or noisy (null)',
    };
    const key = modelDiagnostics.regime_label || modelDiagnostics.best_model;
    return {
      ...modelDiagnostics,
      regimeText: labelMap[key] ?? key,
    };
  }, [modelDiagnostics]);

  const sigCausalEdges = useMemo(() => {
    if (!causalAndCp?.causal_edges) return [];
    return causalAndCp.causal_edges
      .filter((e) => e.significant)
      .sort((a, b) => a.q_fdr - b.q_fdr || b.delta_r2 - a.delta_r2);
  }, [causalAndCp]);

  const cellLookup = useMemo(() => {
    const map = new Map<string, WindowSensitivityCell>();
    if (!sensitivityCells) return map;
    for (const c of sensitivityCells) {
      map.set(`${c.startYear}-${c.endYear}`, c);
    }
    return map;
  }, [sensitivityCells]);

  const rows: Row[] = [
    { plain: 'Trend (JPL RL06.3 CRI)', tech: 'Theil-Sen slope (JPL RL06.3)', value: `${fmtSigned(p.theil_sen_slope, 3)} cm/yr` },
    {
      plain: 'Likely range (Sen 95% CI)',
      tech: "Sen's 95% confidence interval",
      value: `${fmtSigned(p.theil_sen_ci_low, 3)} to ${fmtSigned(p.theil_sen_ci_high, 3)} cm/yr`,
    },
    {
      plain: 'Autocorrelation-safe range (95% CI)',
      tech: 'Moving-block bootstrap 95% CI',
      value: hasBlockBoot
        ? `${fmtSigned(p.block_boot_ci_low as number, 3)} to ${fmtSigned(p.block_boot_ci_high as number, 3)} cm/yr`
        : na,
      note: hasBlockBoot ? 'Preserves multi-month temporal dependence' : undefined,
    },
    {
      plain: 'Significance test (lower is stronger)',
      tech: 'FDR q (Benjamini-Hochberg)',
      value: p.p_value_fdr.toFixed(4),
      note: p.p_value_fdr < 0.05 ? 'Below 0.05: significant' : '0.05 or above: not significant',
    },
    {
      plain: 'Trend test score',
      tech: 'Mann-Kendall Z (Hamed-Rao)',
      value: p.mann_kendall_z.toFixed(2),
      note: '|Z| of 1.96 or more is the usual 5% threshold before correction',
    },
    {
      plain: 'Independent months',
      tech: 'Effective n* and lag-1 autocorrelation ρ₁',
      value:
        p.n_star != null
          ? plain
            ? `${p.n_star.toFixed(1)}${p.rho_1_autocorr != null ? ` (month-to-month memory: ${p.rho_1_autocorr.toFixed(2)})` : ''}`
            : `n* = ${p.n_star.toFixed(1)}${p.rho_1_autocorr != null ? `, ρ₁ = ${p.rho_1_autocorr.toFixed(2)}` : ''}`
          : na,
    },
    {
      plain: 'Year of the step change',
      tech: 'Pettitt change point',
      value: p.breakpoint_year != null ? String(p.breakpoint_year) : na,
      note: p.pettitt_p != null ? `Pettitt p = ${p.pettitt_p.toFixed(3)}` : undefined,
    },
    {
      plain: 'Signal to noise',
      tech: 'SNR',
      value: p.signal_to_noise_ratio != null ? p.signal_to_noise_ratio.toFixed(2) : na,
    },
    {
      plain: 'Year the trend stood out',
      tech: 'Time of emergence',
      value: p.time_of_emergence_year != null ? String(Math.round(p.time_of_emergence_year)) : na,
    },
    { plain: 'Region area', tech: 'Catchment area', value: `${Math.round(p.area_sqkm).toLocaleString('en-US')} km²` },
  ];

  return (
    <div className="flex flex-col gap-4">
      <dl className="m-0 grid grid-cols-2 gap-x-4">
        {rows.map((r) => (
          <div key={r.tech} className="py-2 border-b border-line min-w-0">
            <dt className="text-label text-ink-2">{plain ? r.plain : r.tech}</dt>
            <dd className="m-0">
              <div className="text-body font-medium text-ink-1 tnum break-words">{r.value}</div>
              <div className="text-caption text-ink-3">{plain ? r.tech : r.plain}</div>
              {r.note && <div className="text-caption text-ink-3">{r.note}</div>}
            </dd>
          </div>
        ))}
      </dl>

      {/* Triple-center (JPL + CSR + GSFC) or legacy dual-center cross-product comparison */}
      {tripleCenter ? (
        <section
          aria-label={plain ? 'Three-center satellite check' : 'Triple-Center Gravimetry Ensemble (JPL + CSR + GSFC)'}
          className="border-t border-line pt-3 flex flex-col gap-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="m-0 text-label font-semibold text-ink-1">
              {plain ? 'Three-center satellite check' : 'Triple-Center Gravimetry Ensemble (JPL + CSR + GSFC)'}
            </h4>
            <span
              className={
                tripleCenter.triple_consensus === '3/3_AGREE'
                  ? 'tag border-ok/50 text-ink-1 shrink-0'
                  : 'tag tag-warn shrink-0'
              }
            >
              {tripleCenter.triple_consensus === '3/3_AGREE'
                ? '3/3 AGREE'
                : tripleCenter.triple_consensus === '2/3_MAJORITY'
                  ? '2/3 MAJORITY'
                  : 'DIVERGE'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <div className="rounded border border-line bg-surface-1 px-2 py-1.5 min-w-0">
              <div className="text-micro text-ink-3">JPL RL06.3</div>
              <div className="tnum text-caption font-medium text-ink-1">
                {Number.isFinite(tripleCenter.jpl_slope) ? fmtSigned(tripleCenter.jpl_slope, 3) : 'n/a'}
              </div>
              <div className="text-micro text-ink-3">cm/yr</div>
            </div>
            <div className="rounded border border-line bg-surface-1 px-2 py-1.5 min-w-0">
              <div className="text-micro text-ink-3">CSR RL06.3</div>
              <div className="tnum text-caption font-medium text-ink-1">
                {typeof tripleCenter.csr_slope === 'number' && Number.isFinite(tripleCenter.csr_slope)
                  ? fmtSigned(tripleCenter.csr_slope, 3)
                  : 'n/a'}
              </div>
              <div className="text-micro text-ink-3">cm/yr</div>
            </div>
            <div
              className="rounded border border-line bg-surface-1 px-2 py-1.5 min-w-0"
              title={`GSFC 95% CI: ${fmtSigned(tripleCenter.gsfc_ci_low, 3)} to ${fmtSigned(tripleCenter.gsfc_ci_high, 3)} cm/yr (n = ${tripleCenter.gsfc_n_valid})`}
            >
              <div className="text-micro text-ink-3">GSFC RL06v2.0</div>
              <div className="tnum text-caption font-medium text-ink-1">
                {Number.isFinite(tripleCenter.gsfc_slope) ? fmtSigned(tripleCenter.gsfc_slope, 3) : 'n/a'}
              </div>
              <div className="text-micro text-ink-3">cm/yr</div>
            </div>
          </div>
          <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-1.5 text-caption">
            <div>
              <dt className="text-ink-3">{plain ? 'Average ± spread' : 'Ensemble mean ± SD'}</dt>
              <dd className="m-0 tnum font-medium text-ink-1">
                {fmtSigned(tripleCenter.ensemble_mean_slope, 3)} ± {tripleCenter.ensemble_std_cm_yr.toFixed(3)} cm/yr
              </dd>
            </div>
            <div>
              <dt className="text-ink-3">Range</dt>
              <dd className="m-0 tnum text-ink-2">{tripleCenter.ensemble_range_cm_yr.toFixed(3)} cm/yr</dd>
            </div>
            <div>
              <dt className="text-ink-3">r(JPL, GSFC)</dt>
              <dd className="m-0 tnum text-ink-2">{fmtCorrOrNa(tripleCenter.r_jpl_gsfc)}</dd>
            </div>
            <div>
              <dt className="text-ink-3">r(CSR, GSFC)</dt>
              <dd className="m-0 tnum text-ink-2">{fmtCorrOrNa(tripleCenter.r_csr_gsfc)}</dd>
            </div>
          </dl>
        </section>
      ) : (
        <section aria-label="JPL vs CSR cross-product check" className="border-t border-line pt-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="m-0 text-label font-semibold text-ink-1">
              {plain ? 'Independent gravity center check (JPL vs CSR)' : 'GRACE JPL RL06.3 vs. CSR RL06.3'}
            </h4>
            {p.jpl_csr_agreement && (
              <span className={p.jpl_csr_agreement === 'DIVERGE' ? 'tag tag-warn shrink-0' : 'tag shrink-0'}>
                {p.jpl_csr_agreement}
              </span>
            )}
          </div>
          {hasCsr ? (
            <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-1.5 text-caption">
              <div>
                <dt className="text-ink-3">JPL RL06.3 CRI</dt>
                <dd className="m-0 tnum font-medium text-ink-1">{fmtSigned(p.theil_sen_slope, 3)} cm/yr</dd>
              </div>
              <div>
                <dt className="text-ink-3">CSR RL06.3</dt>
                <dd className="m-0 tnum font-medium text-ink-1">{fmtSigned(p.csr_theil_sen_slope as number, 3)} cm/yr</dd>
              </div>
              <div>
                <dt className="text-ink-3">Slope difference (JPL − CSR)</dt>
                <dd className="m-0 tnum text-ink-2">
                  {typeof p.jpl_csr_slope_diff === 'number' ? `${fmtSigned(p.jpl_csr_slope_diff, 3)} cm/yr` : na}
                </dd>
              </div>
              <div>
                <dt className="text-ink-3">Series correlation r(JPL, CSR)</dt>
                <dd className="m-0 tnum text-ink-2">
                  {typeof p.jpl_csr_r === 'number' ? p.jpl_csr_r.toFixed(3) : na}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="m-0 text-caption text-ink-3">CSR RL06.3 comparison metrics not included for this basin.</p>
          )}
        </section>
      )}

      {/* 4-Test Consensus Matrix */}
      <section aria-label="4-test trend consensus" className="border-t border-line pt-3 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h4 className="m-0 text-label font-semibold text-ink-1">
            {plain ? 'Four-method trend check' : '4-Test Consensus Matrix'}
          </h4>
          {consensusData && (
            <span className={consensusData.methodsDisagree ? 'tag tag-warn shrink-0' : 'tag shrink-0'}>
              {consensusData.methodsDisagree
                ? 'Methods disagree'
                : consensusData.consensus === 'AGREE_SIGNIFICANT'
                  ? '4/4 significant'
                  : '4/4 not significant'}
            </span>
          )}
        </div>

        {consensusData ? (
          <div className="grid grid-cols-1 gap-1.5">
            {consensusData.rows.map((row) => {
              const pStr = formatP(row.p);
              return (
                <div
                  key={row.id}
                  className="rounded border border-line bg-surface-1 px-2.5 py-1.5 flex flex-col gap-0.5 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-caption font-medium text-ink-1">{row.label}</span>
                    <span className={`text-micro shrink-0 whitespace-nowrap ${row.significant ? 'text-ink-1 font-semibold' : 'text-ink-3'}`}>
                      {row.significant ? 'p < 0.05' : 'n.s.'}
                    </span>
                  </div>
                  <div className="tnum text-caption text-ink-2 flex items-center justify-between gap-2 whitespace-nowrap">
                    <span>{row.statText}</span>
                    <span className="text-ink-3">{pStr.startsWith('<') ? `p ${pStr}` : `p = ${pStr}`}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="m-0 text-caption text-ink-3">
            {ts === undefined ? 'Loading monthly telemetry...' : 'Insufficient monthly data for 4-test consensus.'}
          </p>
        )}

        {disagreementSummary && (
          <div
            role="note"
            aria-label="Why the 4 methods disagree"
            className="rounded border border-warn/40 bg-surface-2 px-3 py-2.5 flex flex-col gap-1.5"
          >
            <div className="text-label font-semibold text-ink-1">Why do the 4 methods disagree?</div>
            <div className="tnum text-caption text-ink-2">
              Naive MK {formatP(disagreementSummary.pNaive).startsWith('<') ? `p ${formatP(disagreementSummary.pNaive)}` : `p = ${formatP(disagreementSummary.pNaive)}`} &middot; Hamed–Rao {formatP(disagreementSummary.pHr).startsWith('<') ? `p* ${formatP(disagreementSummary.pHr)}` : `p* = ${formatP(disagreementSummary.pHr)}`} &middot; Seasonal MK {formatP(disagreementSummary.pSeas).startsWith('<') ? `p ${formatP(disagreementSummary.pSeas)}` : `p = ${formatP(disagreementSummary.pSeas)}`} &middot; OLS-AR1 {formatP(disagreementSummary.pAr1).startsWith('<') ? `p ${formatP(disagreementSummary.pAr1)}` : `p = ${formatP(disagreementSummary.pAr1)}`}
              {disagreementSummary.rho1 != null
                ? plain
                  ? ` · month-to-month memory = ${disagreementSummary.rho1.toFixed(2)}`
                  : ` · ρ₁ = ${disagreementSummary.rho1.toFixed(2)}`
                : ''}
            </div>
            {disagreementSummary.drivers.map((msg, idx) => (
              <p key={idx} className="m-0 text-caption text-ink-3 leading-snug">
                {msg}
              </p>
            ))}
          </div>
        )}
      </section>

      {/* Trend Regime (BIC) */}
      <section aria-label={plain ? 'Trend pattern check' : 'Trend Regime (BIC)'} className="border-t border-line pt-3 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h4 className="m-0 text-label font-semibold text-ink-1">
            {plain ? 'Trend pattern check' : 'Trend Regime (BIC)'}
          </h4>
          {regimeDisplay && (
            <span className="tag shrink-0">
              {plain ? regimeDisplay.regimeText : (regimeDisplay.regime_label || regimeDisplay.best_model)}
            </span>
          )}
        </div>
        {regimeDisplay ? (
          <>
            <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-1.5 text-caption">
              <div>
                <dt className="text-ink-3">{plain ? 'Best-fitting pattern' : 'Best model / regime'}</dt>
                <dd className="m-0 font-medium text-ink-1">
                  {plain
                    ? regimeDisplay.regimeText
                    : (
                        <>
                          {regimeDisplay.best_model}
                          {regimeDisplay.regime_label ? ` (${regimeDisplay.regimeText})` : ''}
                        </>
                      )}
                </dd>
              </div>
              <div>
                <dt className="text-ink-3">{plain ? 'Estimated shift year' : 'Step year (BIC)'}</dt>
                <dd className="m-0 tnum text-ink-2">
                  {regimeDisplay.step_year != null ? regimeDisplay.step_year.toFixed(2) : na}
                </dd>
              </div>
              <div>
                <dt className="text-ink-3">{plain ? 'Step vs. straight-line fit' : '\u0394BIC (step vs linear)'}</dt>
                <dd className="m-0 tnum text-ink-2">
                  {typeof regimeDisplay.delta_bic_step_vs_linear === 'number'
                    ? fmtSigned(regimeDisplay.delta_bic_step_vs_linear, 2)
                    : na}
                </dd>
              </div>
              <div>
                <dt className="text-ink-3">{plain ? 'Curve vs. straight-line fit' : '\u0394BIC (quad vs linear)'}</dt>
                <dd className="m-0 tnum text-ink-2">
                  {typeof regimeDisplay.delta_bic_quad_vs_linear === 'number'
                    ? fmtSigned(regimeDisplay.delta_bic_quad_vs_linear, 2)
                    : na}
                </dd>
              </div>
              <div>
                <dt className="text-ink-3">{plain ? 'Change in pace' : 'Quadratic accel.'}</dt>
                <dd className="m-0 tnum text-ink-2">
                  {typeof regimeDisplay.quadratic_accel_cm_yr2 === 'number'
                    ? `${fmtSigned(regimeDisplay.quadratic_accel_cm_yr2, 4)} cm/yr²`
                    : na}
                </dd>
              </div>
              {(typeof regimeDisplay.pre_slope === 'number' || typeof regimeDisplay.post_slope === 'number') && (
                <div>
                  <dt className="text-ink-3">{plain ? 'Slope before \u2192 after' : 'Pre \u2192 post slope'}</dt>
                  <dd className="m-0 tnum text-ink-1 font-medium">
                    {typeof regimeDisplay.pre_slope === 'number' ? fmtSigned(regimeDisplay.pre_slope, 3) : 'n/a'}
                    {' \u2192 '}
                    {typeof regimeDisplay.post_slope === 'number' ? fmtSigned(regimeDisplay.post_slope, 3) : 'n/a'} cm/yr
                  </dd>
                </div>
              )}
              {(regimeDisplay.pettitt_bp_year != null || regimeDisplay.pettitt_p != null) && (
                <div className="col-span-2">
                  <dt className="text-ink-3">{plain ? 'Annual shift check' : 'Annual-mean Pettitt shift'}</dt>
                  <dd className="m-0 tnum text-ink-2">
                    {plain ? (
                      <>
                        Annual shift check: year {regimeDisplay.pettitt_bp_year ?? 'n/a'}, p ={' '}
                        {typeof regimeDisplay.pettitt_p === 'number' ? formatP(regimeDisplay.pettitt_p) : 'n/a'}
                      </>
                    ) : (
                      <>
                        pettitt_bp_year = {regimeDisplay.pettitt_bp_year ?? 'n/a'}, pettitt_p ={' '}
                        {typeof regimeDisplay.pettitt_p === 'number' ? formatP(regimeDisplay.pettitt_p) : 'n/a'}
                      </>
                    )}
                  </dd>
                </div>
              )}
            </dl>
            <p className="m-0 text-caption text-ink-3">
              {plain ? (
                'Computed on yearly averages so month-to-month weather memory does not create false alarms.'
              ) : (
                <>
                  Note: <code className="text-ink-2">pettitt_p</code> and <code className="text-ink-2">pettitt_bp_year</code> are computed on annual calendar-year means to avoid AR(1) false positives.
                </>
              )}
            </p>
          </>
        ) : (
          <p className="m-0 text-caption text-ink-3">
            {plain
              ? 'Trend pattern diagnostics not yet loaded for this basin.'
              : 'BIC trend regime diagnostics not yet loaded for this basin.'}
          </p>
        )}
      </section>

      {/* Granger Causal Links & Multi-Changepoints (DP AR(1)-BIC) */}
      {causalAndCp && (
        <>
          <section
            aria-label={plain ? 'Lag-resolved climate links' : 'Granger Causal Links (BH-FDR q < 0.05)'}
            className="border-t border-line pt-3 flex flex-col gap-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="m-0 text-label font-semibold text-ink-1">
                {plain ? 'Lag-resolved climate links' : 'Granger Causal Links (BH-FDR q < 0.05)'}
              </h4>
              <span className="tag tnum shrink-0">
                {sigCausalEdges.length} / {causalAndCp.causal_edges.length}
              </span>
            </div>
            {sigCausalEdges.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {sigCausalEdges.map((edge) => (
                  <div
                    key={`${edge.from}-${edge.to}-${edge.best_lag_months}`}
                    className="rounded border border-line bg-surface-1 px-2.5 py-1.5 flex flex-col gap-0.5 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-caption font-medium text-ink-1">
                        {formatCausalVar(edge.from, plain)} &rarr; {formatCausalVar(edge.to, plain)}
                      </span>
                      <span className="text-micro text-ink-3 tnum shrink-0 whitespace-nowrap">
                        lag {edge.best_lag_months} mo
                      </span>
                    </div>
                    <div className="tnum text-caption text-ink-2 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span>&beta; = {fmtSigned(edge.std_beta, 3)}</span>
                      <span>&Delta;R&sup2; = {edge.delta_r2.toFixed(3)}</span>
                      <span className="text-ink-3">{formatQ(edge.q_fdr)}</span>
                      {!plain && <span className="text-ink-3">n = {edge.n_obs}</span>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="m-0 text-caption text-ink-3">
                {plain
                  ? 'No lagged climate links met the false-discovery threshold for this basin.'
                  : `No edges pass BH-FDR q < 0.05 (${causalAndCp.causal_edges.length} tested).`}
              </p>
            )}
            <p className="m-0 text-caption italic text-ink-3">
              Tests lagged predictive precedence, not randomized causation.
            </p>
          </section>

          <section
            aria-label={plain ? 'Shift timeline check' : 'Multi-Changepoints (DP AR(1)-BIC)'}
            className="border-t border-line pt-3 flex flex-col gap-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="m-0 text-label font-semibold text-ink-1">
                {plain ? 'Shift timeline check' : 'Multi-Changepoints (DP AR(1)-BIC)'}
              </h4>
              <span className="tag tnum shrink-0">
                {causalAndCp.multi_changepoints.n_segments}{' '}
                {causalAndCp.multi_changepoints.n_segments === 1 ? 'segment' : 'segments'}
              </span>
            </div>
            <div className="tnum flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-caption text-ink-2">
              <span>
                {plain ? 'Segments' : 'n_segments'} ={' '}
                <strong className="font-medium text-ink-1">{causalAndCp.multi_changepoints.n_segments}</strong>
              </span>
              {typeof causalAndCp.multi_changepoints.n_eff === 'number' &&
                Number.isFinite(causalAndCp.multi_changepoints.n_eff) && (
                  <span>
                    {plain ? 'Independent months' : 'n_eff'} ={' '}
                    <strong className="font-medium text-ink-1">
                      {causalAndCp.multi_changepoints.n_eff.toFixed(1)}
                    </strong>
                  </span>
                )}
              {!plain &&
                typeof causalAndCp.multi_changepoints.rho1 === 'number' &&
                Number.isFinite(causalAndCp.multi_changepoints.rho1) && (
                  <span className="text-ink-3">
                    &rho;₁ = {causalAndCp.multi_changepoints.rho1.toFixed(2)}
                  </span>
                )}
            </div>
            {causalAndCp.multi_changepoints.changepoints.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {causalAndCp.multi_changepoints.changepoints.map((cp) => (
                  <span
                    key={`${cp.date}-${cp.shift_cm}`}
                    className="tag tnum text-ink-1"
                    title={`Mean shifted from ${fmtSigned(cp.mean_before_cm, 2)} to ${fmtSigned(cp.mean_after_cm, 2)} cm`}
                  >
                    {cp.date}: {fmtSigned(cp.shift_cm, 1)} cm
                  </span>
                ))}
              </div>
            ) : (
              <p className="m-0 text-caption text-ink-3">
                {plain
                  ? 'No abrupt average-level shifts detected.'
                  : 'No abrupt mean shifts detected under AR(1)-BIC penalty.'}
              </p>
            )}
          </section>
        </>
      )}

      {/* Start/End-Year Window Sensitivity Matrix */}
      <Disclosure
        title={plain ? 'Start & end year sensitivity' : 'Window Sensitivity Matrix'}
        meta="2002–2026"
        id="window-sensitivity"
      >
        {sensitivityCells ? (
          <div className="flex flex-col gap-2">
            <p className="m-0 text-caption text-ink-3">
              Theil-Sen slope (cm/yr) and Hamed–Rao significance across 9 start/end year windows.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-caption tnum">
                <thead>
                  <tr className="border-b border-line text-ink-3">
                    <th scope="col" className="py-1 pr-2 text-left font-medium">Start \ End</th>
                    {END_YEARS.map((ey) => (
                      <th key={ey} scope="col" className="py-1 px-1.5 text-right font-medium">{ey}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {START_YEARS.map((sy) => (
                    <tr key={sy}>
                      <th scope="row" className="py-1.5 pr-2 text-left font-medium text-ink-2">{sy}</th>
                      {END_YEARS.map((ey) => {
                        const cell = cellLookup.get(`${sy}-${ey}`);
                        if (!cell || cell.n < 4) {
                          return <td key={ey} className="py-1.5 px-1.5 text-right text-ink-3">n/a</td>;
                        }
                        const tone = !cell.significant
                          ? 'text-ink-3'
                          : cell.slope < 0
                            ? 'text-dry-3 font-medium'
                            : 'text-wet-3 font-medium';
                        return (
                          <td
                            key={ey}
                            className={`py-1.5 px-1.5 text-right ${tone}`}
                            title={`n = ${cell.n}, Hamed-Rao p* = ${formatP(cell.pHamedRao)}`}
                          >
                            <div>{fmtSigned(cell.slope, 2)}</div>
                            <div className="text-micro text-ink-3">{cell.significant ? 'p*<0.05' : 'n.s.'}</div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p className="m-0 text-caption text-ink-3">
            {ts === undefined ? 'Loading monthly telemetry...' : 'Insufficient time series data for window sensitivity.'}
          </p>
        )}
      </Disclosure>
    </div>
  );
}
