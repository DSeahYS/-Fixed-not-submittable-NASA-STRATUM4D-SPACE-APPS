import { useState, useCallback, type FormEvent } from 'react';
import {
  Search,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Clock,
  MapPin,
  Loader2,
  Sparkles,
} from 'lucide-react';
import type { BasinFeature } from './Globe';
import {
  parseClimateClaim,
  type ParsedClimateClaim,
  type ClaimVariable,
} from '../lib/openrouter';
import {
  fitTrendRegimeBIC,
  calculateTheilSenSlope,
  calculateMannKendallZ,
  toDecimalYear,
  type TrendRegimeBICResult,
} from '../lib/statistics';
import {
  isSignificant,
  getVariableStat,
  fmtSigned,
  type ActiveVariable,
} from './shell/shellUtils';
import { loadMultiVarStats, type ModelDiagnostics } from '../lib/sharedDataLoaders';
import { hydrateBasinFeatureWithSeries } from '../lib/basinSeriesLoader';

export interface ClaimFactCheckerProps {
  allBasins: BasinFeature[];
  selectedBasin?: BasinFeature | null;
  onSelectBasin: (basin: BasinFeature) => void;
  plain?: boolean;
}

export type FactCheckVerdict =
  | 'SUPPORTED'
  | 'DISPUTED'
  | 'PARTIALLY SUPPORTED'
  | 'NEEDS LONGER RECORD';

interface SubsetStats {
  startYear: number;
  endYear: number;
  n: number;
  slope: number;
  pHamedRao: number;
  significant: boolean;
  bic: TrendRegimeBICResult | null;
}

interface FactCheckEvaluation {
  parsed: ParsedClimateClaim;
  matchedBasin: BasinFeature | null;
  usedSelectedFallback: boolean;
  verdict: FactCheckVerdict;
  bullets: string[];
  slopeText: string;
  qText: string;
  consensusText: string;
  regimeText: string;
  toeText: string;
  jplCsrText: string;
  subsetStats: SubsetStats | null;
}

const EXAMPLE_CLAIMS = [
  'California is permanently drying out',
  'Amazon water storage is collapsing',
  'West Antarctica ice loss is accelerating',
  'Rhine basin water trend is driven by an abrupt jump',
] as const;

const CLAIM_VAR_TO_ACTIVE: Record<ClaimVariable, ActiveVariable | null> = {
  tws: 'tws',
  t2m: 'temp',
  rain: 'precip',
  ndvi: 'ndvi',
  et: 'et',
  runoff: 'runoff',
  no2: 'no2',
  solar: null,
};

const CLAIM_VAR_LABELS: Record<ClaimVariable, string> = {
  tws: 'GRACE Terrestrial Water Storage (TWS)',
  t2m: '2m Air Temperature (NASA POWER)',
  rain: 'Precipitation (NASA POWER)',
  ndvi: 'Vegetation Greenness (MODIS NDVI)',
  et: 'Evapotranspiration (POWER / VEDA LIS)',
  runoff: 'Surface Runoff (NASA VEDA LIS)',
  no2: 'Tropospheric NO₂ (Aura OMI)',
  solar: 'Surface Shortwave Irradiance (GEWEX/CERES)',
};

function extractSeriesForVariable(
  basin: BasinFeature,
  variable: ClaimVariable
): { dates: string[]; values: (number | null)[] } | null {
  const ts = basin.properties.time_series;
  if (!ts) return null;
  const dates = ts.dates ?? ts.timestamps ?? [];
  if (!dates.length) return null;

  let values: (number | null)[] | undefined;
  switch (variable) {
    case 'tws':
      values = ts.deseasonalized ?? ts.raw;
      break;
    case 't2m':
      values = ts.t2m;
      break;
    case 'rain':
      values = ts.precip_anom;
      break;
    case 'ndvi':
      values = ts.modis_ndvi;
      break;
    case 'et':
      values = ts.evap_lis ?? ts.evptrns;
      break;
    case 'runoff':
      values = ts.runoff;
      break;
    case 'no2':
      values = ts.no2;
      break;
    case 'solar':
      values = undefined;
      break;
  }

  if (!Array.isArray(values) || values.length === 0) return null;
  return { dates, values };
}

function computeSubsetWindowStats(
  basin: BasinFeature,
  variable: ClaimVariable,
  startYear: number | null,
  endYear: number | null
): SubsetStats | null {
  const series = extractSeriesForVariable(basin, variable);
  if (!series) return null;

  const minBound = startYear ?? -Infinity;
  const maxBound = endYear ?? Infinity;
  const subDates: string[] = [];
  const subValues: (number | null)[] = [];
  const validYears: number[] = [];

  const len = Math.min(series.dates.length, series.values.length);
  for (let i = 0; i < len; i++) {
    const val = series.values[i];
    const decYr = toDecimalYear(series.dates[i]);
    if (!Number.isFinite(decYr)) continue;
    const calYr = Math.floor(decYr + 1e-9);
    if (calYr >= minBound && calYr <= maxBound) {
      subDates.push(series.dates[i]);
      subValues.push(val);
      if (typeof val === 'number' && Number.isFinite(val)) {
        validYears.push(calYr);
      }
    }
  }

  if (validYears.length < 4) return null;

  const sen = calculateTheilSenSlope(subValues, 1, subDates);
  const mk = calculateMannKendallZ(subValues, { timestamps: subDates });
  const bic = fitTrendRegimeBIC(subDates, subValues);

  return {
    startYear: startYear ?? Math.min(...validYears),
    endYear: endYear ?? Math.max(...validYears),
    n: validYears.length,
    slope: sen.slope,
    pHamedRao: mk.p,
    significant: mk.p < 0.05,
    bic,
  };
}

function formatP(p: number | null | undefined): string {
  if (typeof p !== 'number' || !Number.isFinite(p)) return 'n/a';
  return p < 0.0001 ? '< 0.0001' : p.toFixed(4);
}

function verdictStyle(verdict: FactCheckVerdict): {
  badgeClass: string;
  Icon: typeof ShieldCheck;
  description: string;
} {
  switch (verdict) {
    case 'SUPPORTED':
      return {
        badgeClass: 'border-ok/60 bg-ok/10 text-ok',
        Icon: ShieldCheck,
        description: 'Observed multi-test statistics and regime diagnostics align with the claim.',
      };
    case 'DISPUTED':
      return {
        badgeClass: 'border-danger/60 bg-danger/10 text-danger',
        Icon: ShieldAlert,
        description: 'Empirical satellite trend or statistical significance contradicts the claim.',
      };
    case 'PARTIALLY SUPPORTED':
      return {
        badgeClass: 'border-warn/60 bg-warn/10 text-warn',
        Icon: AlertTriangle,
        description: 'Directional trend or shift is present, but trajectory shape or consensus disagrees with part of the claim.',
      };
    case 'NEEDS LONGER RECORD':
      return {
        badgeClass: 'border-line-strong bg-surface-2 text-ink-1',
        Icon: Clock,
        description: 'Signal matches directionally, but autocorrelation-adjusted FDR or record length is inconclusive.',
      };
  }
}

export default function ClaimFactChecker({
  allBasins,
  selectedBasin = null,
  onSelectBasin,
  plain = false,
}: ClaimFactCheckerProps) {
  const [claimInput, setClaimInput] = useState<string>(EXAMPLE_CLAIMS[0]);
  const [isChecking, setIsChecking] = useState<boolean>(false);
  const [evaluation, setEvaluation] = useState<FactCheckEvaluation | null>(null);

  const runFactCheck = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      setIsChecking(true);
      try {
        const [parsed, multiVar] = await Promise.all([
          parseClimateClaim(text, allBasins),
          loadMultiVarStats(),
        ]);

        let matchedBasin: BasinFeature | null = null;
        let usedSelectedFallback = false;

        if (parsed.basinId) {
          matchedBasin =
            allBasins.find((b) => b.properties.basin_id === parsed.basinId) ?? null;
        }
        if (!matchedBasin && selectedBasin) {
          matchedBasin = selectedBasin;
          usedSelectedFallback = true;
        }

        if (!matchedBasin) {
          setEvaluation({
            parsed,
            matchedBasin: null,
            usedSelectedFallback: false,
            verdict: 'NEEDS LONGER RECORD',
            bullets: [
              'No basin or region name matched in the claim, and no basin is currently selected on the map.',
              'Try mentioning a catchment (e.g., California Central Valley, Amazon, West Antarctica, Rhine, Indus, Danube) or select a basin first.',
            ],
            slopeText: 'n/a',
            qText: 'n/a',
            consensusText: 'n/a',
            regimeText: 'n/a',
            toeText: 'n/a',
            jplCsrText: 'n/a',
            subsetStats: null,
          });
          return;
        }

        const hydratedBasin = matchedBasin.properties.time_series
          ? matchedBasin
          : await hydrateBasinFeatureWithSeries(matchedBasin);

        const p = hydratedBasin.properties;
        const propDiag = (p as Record<string, unknown>).model_diagnostics as
          | ModelDiagnostics
          | undefined;
        const diag: ModelDiagnostics | undefined =
          propDiag ?? multiVar?.model_diagnostics?.[p.basin_id];

        const activeVar = CLAIM_VAR_TO_ACTIVE[parsed.variable];
        const isTws = parsed.variable === 'tws';
        const resolvedVarStat = activeVar ? getVariableStat(hydratedBasin, activeVar) : null;
        const rawVarEntry = activeVar && !isTws ? p.var_stats?.[activeVar] ?? null : null;

        const hasTimeWindow = parsed.startYear !== null || parsed.endYear !== null;
        const fullSeries = extractSeriesForVariable(hydratedBasin, parsed.variable);
        const fullBic =
          isTws && fullSeries
            ? fitTrendRegimeBIC(fullSeries.dates, fullSeries.values)
            : null;
        const subsetStats = hasTimeWindow
          ? computeSubsetWindowStats(
              hydratedBasin,
              parsed.variable,
              parsed.startYear,
              parsed.endYear
            )
          : null;

        const fullConsensus =
          (isTws
            ? p.four_test_consensus?.consensus ?? p.test_consensus
            : rawVarEntry?.consensus) ??
          (isSignificant(hydratedBasin) ? 'AGREE_SIGNIFICANT' : 'AGREE_NOT_SIGNIFICANT');

        const fullSlope = resolvedVarStat?.available ? resolvedVarStat.slope : p.theil_sen_slope;
        const fullUnit = resolvedVarStat?.unit ?? 'cm/yr';
        const fullQ = resolvedVarStat?.available ? resolvedVarStat.p : p.p_value_fdr;
        const fullSig = resolvedVarStat?.available
          ? resolvedVarStat.significant
          : isSignificant(hydratedBasin);

        const effectiveSlope = subsetStats ? subsetStats.slope : fullSlope;
        const effectiveQ = subsetStats ? subsetStats.pHamedRao : fullQ;
        const effectiveSig = subsetStats ? subsetStats.significant : fullSig;

        const bestModel =
          subsetStats?.bic?.bestModel ?? diag?.best_model ?? fullBic?.bestModel ?? 'linear';
        const stepYear =
          subsetStats?.bic?.stepYear ?? diag?.step_year ?? fullBic?.stepYear ?? p.breakpoint_year ?? null;
        const quadAccel =
          diag?.quadratic_accel_cm_yr2 ??
          subsetStats?.bic?.quadraticAcceleration ??
          fullBic?.quadraticAcceleration ??
          null;
        const postSlope = diag?.post_slope ?? undefined;
        const pettittSig = Boolean(
          p.is_significant_shift ?? (typeof p.pettitt_p === 'number' && p.pettitt_p < 0.05)
        );
        const toeYear = p.time_of_emergence_year ?? null;
        const jplCsrAgreement = p.jpl_csr_agreement ?? null;

        const isAcceleratingClaim = /\b(accelerat|faster|speeding up|intensif)/i.test(text);
        const isPermanentClaim = /\b(permanent|irreversible|monotonic|continuous|never recover)/i.test(
          text
        );
        const isAbruptClaim =
          parsed.direction === 'abrupt_shift' ||
          /\b(abrupt|jump|sudden|step change|regime shift)/i.test(text);

        let expectedSign: -1 | 1 | 0 = 0;
        if (
          parsed.direction === 'drying' ||
          parsed.direction === 'cooling' ||
          parsed.direction === 'browning'
        ) {
          expectedSign = -1;
        } else if (
          parsed.direction === 'wetting' ||
          parsed.direction === 'warming' ||
          parsed.direction === 'greening'
        ) {
          expectedSign = 1;
        }

        const signMatches =
          expectedSign === 0
            ? true
            : expectedSign < 0
              ? effectiveSlope < -0.01
              : effectiveSlope > 0.01;

        let verdict: FactCheckVerdict;
        const bullets: string[] = [];

        if (parsed.variable === 'solar' || (resolvedVarStat && !resolvedVarStat.available)) {
          verdict = 'NEEDS LONGER RECORD';
          bullets.push(
            `${CLAIM_VAR_LABELS[parsed.variable]} is not pre-computed in this basin summary; inspect the Virtual Station Probe for coordinate-level NASA POWER series.`
          );
        } else if (isAbruptClaim) {
          if (bestModel === 'step' && (pettittSig || effectiveSig)) {
            verdict = 'SUPPORTED';
            bullets.push(
              `Schwarz BIC favors an abrupt step shift${stepYear ? ` near ${Math.round(stepYear)}` : ''} over linear and null models.`
            );
          } else if (pettittSig && bestModel !== 'step') {
            verdict = 'PARTIALLY SUPPORTED';
            bullets.push(
              `Pettitt change-point test flags a shift near ${p.breakpoint_year ?? 'mid-record'} (p = ${formatP(p.pettitt_p)}), but Schwarz BIC favors a ${bestModel} trajectory over an abrupt step.`
            );
          } else {
            verdict = effectiveSig ? 'DISPUTED' : 'NEEDS LONGER RECORD';
            bullets.push(
              `Neither Schwarz BIC (${bestModel}) nor Pettitt change-point testing supports an abrupt step jump.`
            );
          }
        } else if (isAcceleratingClaim) {
          const accelMatches =
            typeof quadAccel === 'number' &&
            Number.isFinite(quadAccel) &&
            (expectedSign === 0 ? Math.abs(quadAccel) > 0.01 : quadAccel * expectedSign > 0);

          if (signMatches && effectiveSig && bestModel === 'quadratic' && accelMatches) {
            verdict = 'SUPPORTED';
            bullets.push(
              `BIC selects a quadratic accelerating model (${fmtSigned(quadAccel!, 4)} ${fullUnit}/yr) alongside a significant net slope of ${fmtSigned(effectiveSlope, 2)} ${fullUnit}.`
            );
          } else if (signMatches && effectiveSig) {
            verdict = 'PARTIALLY SUPPORTED';
            bullets.push(
              `Net trend (${fmtSigned(effectiveSlope, 2)} ${fullUnit}) is statistically significant, but BIC favors a ${bestModel} regime rather than sustained quadratic acceleration.`
            );
          } else if (signMatches && !effectiveSig) {
            verdict = 'NEEDS LONGER RECORD';
          } else {
            verdict = 'DISPUTED';
          }
        } else if (parsed.direction === null) {
          verdict = effectiveSig ? 'PARTIALLY SUPPORTED' : 'NEEDS LONGER RECORD';
          bullets.push(
            `No explicit directional verb was parsed; observed ${CLAIM_VAR_LABELS[parsed.variable]} rate is ${fmtSigned(effectiveSlope, 3)} ${fullUnit} (q = ${formatP(effectiveQ)}).`
          );
        } else if (!signMatches) {
          verdict = 'DISPUTED';
          bullets.push(
            `Claim alleges ${parsed.direction}, whereas observed ${CLAIM_VAR_LABELS[parsed.variable]} slope is ${fmtSigned(effectiveSlope, 3)} ${fullUnit} (${effectiveSig ? 'significant in the opposite direction' : `not statistically significant, q = ${formatP(effectiveQ)}`}).`
          );
        } else if (effectiveSig) {
          const hasCaveat =
            (!subsetStats && fullConsensus === 'METHODS_DISAGREE') ||
            (isTws && jplCsrAgreement === 'DIVERGE');
          verdict = hasCaveat ? 'PARTIALLY SUPPORTED' : 'SUPPORTED';

          if (isPermanentClaim && bestModel === 'step') {
            const postText =
              typeof postSlope === 'number' && Number.isFinite(postSlope)
                ? ` (post-step slope ${fmtSigned(postSlope, 2)} ${fullUnit})`
                : '';
            bullets.push(
              `Net ${parsed.direction} is significant at ${fmtSigned(effectiveSlope, 2)} ${fullUnit}, though BIC identifies a step regime shift near ${stepYear ? Math.round(stepYear) : p.breakpoint_year ?? 'mid-record'}${postText} rather than uniform permanent loss.`
            );
          }
        } else {
          verdict = 'NEEDS LONGER RECORD';
          bullets.push(
            `Observed slope (${fmtSigned(effectiveSlope, 3)} ${fullUnit}) points toward ${parsed.direction}, but does not clear autocorrelation-adjusted FDR significance (q = ${formatP(effectiveQ)}).`
          );
        }

        if (usedSelectedFallback) {
          bullets.push(
            `No region was named in the text; evaluated against currently selected basin (${p.basin_name}).`
          );
        }

        if (subsetStats) {
          bullets.push(
            `Subset window ${subsetStats.startYear}–${subsetStats.endYear} (n = ${subsetStats.n}): Theil-Sen ${fmtSigned(subsetStats.slope, 3)} ${fullUnit}, Hamed-Rao p* = ${formatP(subsetStats.pHamedRao)} (${subsetStats.significant ? 'significant' : 'not significant'}).`
          );
        } else if (hasTimeWindow) {
          bullets.push(
            `Requested window (${parsed.startYear ?? 'start'}–${parsed.endYear ?? 'end'}) lacked loaded monthly series for ${parsed.variable}; evaluated full 2002–2026 record.`
          );
        }

        if (isTws && jplCsrAgreement) {
          bullets.push(
            `Cross-product check: JPL RL06.3 CRI (${fmtSigned(p.theil_sen_slope, 2)} cm/yr) vs CSR RL06.3 (${typeof p.csr_theil_sen_slope === 'number' ? fmtSigned(p.csr_theil_sen_slope, 2) : 'n/a'} cm/yr) -> ${jplCsrAgreement}.`
          );
        }

        if (fullConsensus === 'METHODS_DISAGREE') {
          bullets.push(
            `4-test consensus flags METHODS_DISAGREE (uncorrected Mann-Kendall and autocorrelation-corrected Hamed-Rao / AR(1)-OLS diverge).`
          );
        } else {
          bullets.push(
            `4-test consensus: ${fullConsensus} (FDR q = ${formatP(fullQ)}, ρ₁ = ${typeof p.rho_1_autocorr === 'number' ? p.rho_1_autocorr.toFixed(2) : 'n/a'}, n* = ${p.n_star ?? 'n/a'}).`
          );
        }

        if (toeYear) {
          bullets.push(`Time of Emergence (SNR > 2): ${Math.round(toeYear)}.`);
        } else {
          bullets.push('Time of Emergence (SNR > 2): not yet emerged above internal variability.');
        }

        setEvaluation({
          parsed,
          matchedBasin: hydratedBasin,
          usedSelectedFallback,
          verdict,
          bullets,
          slopeText: `${fmtSigned(effectiveSlope, 3)} ${fullUnit}`,
          qText: formatP(effectiveQ),
          consensusText: fullConsensus,
          regimeText:
            bestModel === 'step' && stepYear
              ? `step (~${Math.round(stepYear)})`
              : bestModel === 'quadratic' && typeof quadAccel === 'number'
                ? `quadratic (${fmtSigned(quadAccel, 3)}/yr²)`
                : bestModel,
          toeText: toeYear ? `${Math.round(toeYear)}` : 'Not emerged',
          jplCsrText: jplCsrAgreement ?? 'n/a',
          subsetStats,
        });
      } finally {
        setIsChecking(false);
      }
    },
    [allBasins, selectedBasin]
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runFactCheck(claimInput);
  };

  const badgeMeta = evaluation ? verdictStyle(evaluation.verdict) : null;

  return (
    <section
      aria-label="Climate Claim Fact-Checker"
      className="flex flex-col gap-3 rounded-md border border-line bg-surface-1 p-3 text-label text-ink-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Sparkles size={14} className="shrink-0 text-accent" aria-hidden="true" />
          <h3 className="m-0 text-body font-semibold text-ink-1">Claim Fact-Checker</h3>
        </div>
        <span className="text-micro text-ink-3">{plain ? 'Trend Pattern' : 'GRACE + Multi-Sensor'}</span>
      </div>

      {/* Clickable example claim chips */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Example climate claims">
        {EXAMPLE_CLAIMS.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => {
              setClaimInput(chip);
              void runFactCheck(chip);
            }}
            className="chip text-caption"
            aria-pressed={claimInput === chip}
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Free-text claim form */}
      <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="claim-fact-checker-input" className="sr-only">
          Enter a climate or water-storage claim to fact-check
        </label>
        <input
          id="claim-fact-checker-input"
          type="text"
          value={claimInput}
          onChange={(e) => setClaimInput(e.target.value)}
          placeholder="e.g. Indus groundwater is depleting since 2005..."
          className="field min-w-0 flex-1"
        />
        <button
          type="submit"
          disabled={isChecking || !claimInput.trim()}
          className="btn btn-secondary btn-sm h-9 shrink-0 px-3"
        >
          {isChecking ? (
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
          ) : (
            <Search size={14} aria-hidden="true" />
          )}
          <span>Fact-Check Claim</span>
        </button>
      </form>

      {/* Evaluation output */}
      {evaluation && badgeMeta && (
        <div className="flex flex-col gap-3 rounded-md border border-line bg-surface-2 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-caption font-semibold ${badgeMeta.badgeClass}`}
                >
                  <badgeMeta.Icon size={13} aria-hidden="true" />
                  <span>{evaluation.verdict}</span>
                </span>
                {evaluation.matchedBasin && (
                  <span className="text-label font-semibold text-ink-1">
                    {evaluation.matchedBasin.properties.basin_name}
                  </span>
                )}
              </div>
              <p className="m-0 mt-1 text-caption text-ink-3">{badgeMeta.description}</p>
            </div>

            {evaluation.matchedBasin && (
              <button
                type="button"
                onClick={() => onSelectBasin(evaluation.matchedBasin!)}
                className="btn btn-secondary btn-sm shrink-0"
              >
                <MapPin size={13} aria-hidden="true" />
                <span>Inspect basin on map</span>
              </button>
            )}
          </div>

          {/* Parsed tokens summary */}
          <div className="flex flex-wrap items-center gap-1.5 text-micro text-ink-3">
            <span className="tag">Variable: {evaluation.parsed.variable.toUpperCase()}</span>
            <span className="tag">
              Direction: {evaluation.parsed.direction ?? 'unspecified'}
            </span>
            {(evaluation.parsed.startYear || evaluation.parsed.endYear) && (
              <span className="tag tnum">
                Window: {evaluation.parsed.startYear ?? '2002'}–{evaluation.parsed.endYear ?? '2026'}
              </span>
            )}
            <span className="tag">
              Parser: {evaluation.parsed.usedFallback ? 'deterministic' : 'AI + verified'}
            </span>
          </div>

          {/* Key metrics grid */}
          {evaluation.matchedBasin && (
            <dl className="m-0 grid grid-cols-2 gap-2 border-y border-line py-2 text-caption sm:grid-cols-3">
              <div>
                <dt className="text-ink-3">Slope</dt>
                <dd className="tnum m-0 font-semibold text-ink-1">{evaluation.slopeText}</dd>
              </div>
              <div>
                <dt className="text-ink-3">{evaluation.subsetStats ? 'Subset p*' : 'FDR q-value'}</dt>
                <dd className="tnum m-0 font-semibold text-ink-1">{evaluation.qText}</dd>
              </div>
              <div>
                <dt className="text-ink-3">Consensus</dt>
                <dd className="tnum m-0 font-semibold text-ink-1">{evaluation.consensusText}</dd>
              </div>
              <div>
                <dt className="text-ink-3">{plain ? 'Trend pattern' : 'BIC Regime'}</dt>
                <dd className="tnum m-0 font-semibold text-ink-1">{evaluation.regimeText}</dd>
              </div>
              <div>
                <dt className="text-ink-3">Time of Emergence</dt>
                <dd className="tnum m-0 font-semibold text-ink-1">{evaluation.toeText}</dd>
              </div>
              <div>
                <dt className="text-ink-3">JPL vs CSR</dt>
                <dd className="tnum m-0 font-semibold text-ink-1">{evaluation.jplCsrText}</dd>
              </div>
            </dl>
          )}

          {/* Explanation bullets */}
          <ul className="m-0 flex list-disc flex-col gap-1 pl-4 text-caption text-ink-2">
            {evaluation.bullets.map((bullet, idx) => (
              <li key={idx}>{bullet}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
