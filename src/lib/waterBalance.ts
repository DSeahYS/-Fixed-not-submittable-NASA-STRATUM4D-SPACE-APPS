import { calculateTheilSenSlope, toDecimalYear } from './statistics';

const DAYS_PER_MONTH = 30.4375;
const MM_TO_CM = 0.1;
const LATENT_HEAT_MJ_PER_KG = 2.45;
const MIN_VALID_MONTHS = 24;

export interface WaterBalanceSeriesInput {
  dates?: string[];
  timestamps?: string[];
  raw?: (number | null | undefined)[];
  deseasonalized?: (number | null | undefined)[];
  tws?: (number | null | undefined)[];
  precip_anom?: (number | null | undefined)[];
  precip?: (number | null | undefined)[];
  evap_lis?: (number | null | undefined)[];
  evptrns?: (number | null | undefined)[];
  runoff?: (number | null | undefined)[];
  graceSlopeCiLow?: number;
  graceSlopeCiHigh?: number;
}

export type WaterBalanceAttribution =
  | 'quantified_overdraft_signal'
  | 'within_uncertainty'
  | 'insufficient_data';

export interface WaterBalanceResidualResult {
  dates: string[];
  cumulativeFluxCm: (number | null)[];
  residualSeriesCm: (number | null)[];
  graceSlopeCmYr: number;
  fluxSlopeCmYr: number;
  residualSlopeCmYr: number;
  sigmaFluxCmYr: number;
  graceCiHalfWidthCmYr: number;
  totalUncertaintyCmYr: number;
  exceedsUncertainty: boolean;
  attribution: WaterBalanceAttribution;
  nMonths: number;
  precipSource: 'precip' | 'precip_anom' | 'none';
  etSource: 'evap_lis' | 'evptrns' | 'none';
  runoffAvailable: boolean;
  notes: string[];
}

function countFinite(arr?: (number | null | undefined)[]): number {
  if (!arr) return 0;
  let count = 0;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (typeof v === 'number' && Number.isFinite(v)) count += 1;
  }
  return count;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function emptyResult(
  dates: string[],
  precipSource: 'precip' | 'precip_anom' | 'none',
  etSource: 'evap_lis' | 'evptrns' | 'none',
  runoffAvailable: boolean,
  nMonths: number,
  notes: string[]
): WaterBalanceResidualResult {
  return {
    dates,
    cumulativeFluxCm: dates.map(() => null),
    residualSeriesCm: dates.map(() => null),
    graceSlopeCmYr: 0,
    fluxSlopeCmYr: 0,
    residualSlopeCmYr: 0,
    sigmaFluxCmYr: 0,
    graceCiHalfWidthCmYr: 0,
    totalUncertaintyCmYr: 0,
    exceedsUncertainty: false,
    attribution: 'insufficient_data',
    nMonths,
    precipSource,
    etSource,
    runoffAvailable,
    notes,
  };
}

/**
 * Computes monthly water-balance residual: ΔS_residual = ΔS_GRACE - ∫(P - ET - Q)dt (cm).
 * - `precip`: NASA POWER PRECTOTCORR in mm/day -> * 30.4375 / 10 = cm/month.
 * - `precip_anom`: monthly precipitation anomaly in mm/month (pipeline/process_basins.py) -> / 10 = cm/month;
 *   ET and Q are mean-centered over overlapping months to match the zero-mean anomaly baseline.
 * - `evap_lis`: VEDA LIS total ET in mm/month -> / 10 = cm/month (preferred when >= 24 valid months).
 * - `evptrns`: NASA POWER energy flux in MJ/m²/day -> / 2.45 * 30.4375 / 10 = cm/month (λ = 2.45 MJ/kg).
 * - `runoff`: VEDA LIS runoff in mm/month -> / 10 = cm/month; left unobserved when < 24 valid months.
 */
export function computeWaterBalanceResidual(
  series: WaterBalanceSeriesInput
): WaterBalanceResidualResult {
  const dates = series.dates ?? series.timestamps ?? [];
  const graceSeries = series.tws ?? series.raw ?? series.deseasonalized ?? [];
  const notes: string[] = [];

  const hasPrecipAbs = countFinite(series.precip) >= MIN_VALID_MONTHS;
  const hasPrecipAnom = countFinite(series.precip_anom) >= MIN_VALID_MONTHS;
  const precipSource: 'precip' | 'precip_anom' | 'none' = hasPrecipAbs
    ? 'precip'
    : hasPrecipAnom
      ? 'precip_anom'
      : 'none';

  const hasEvapLis = countFinite(series.evap_lis) >= MIN_VALID_MONTHS;
  const hasEvptrns = countFinite(series.evptrns) >= MIN_VALID_MONTHS;
  const etSource: 'evap_lis' | 'evptrns' | 'none' = hasEvapLis
    ? 'evap_lis'
    : hasEvptrns
      ? 'evptrns'
      : 'none';

  const runoffAvailable = countFinite(series.runoff) >= MIN_VALID_MONTHS;
  if (!runoffAvailable) {
    notes.push('Runoff Q unobserved (missing); residual uses P - ET atmospheric water balance.');
  }
  if (etSource === 'evptrns') {
    notes.push('ET converted from MJ/m²/day using latent heat of vaporization λ = 2.45 MJ/kg.');
  }
  if (precipSource === 'precip_anom') {
    notes.push(
      'Precipitation uses zero-mean precip_anom (mm/month from pipeline/process_basins.py); ET and Q are mean-centered over overlapping months.'
    );
  }
  if (precipSource === 'precip') {
    notes.push('Precipitation converted from NASA POWER PRECTOTCORR (mm/day) via * 30.4375 / 10.');
  }

  if (dates.length === 0 || graceSeries.length === 0 || precipSource === 'none' || etSource === 'none') {
    notes.push('Insufficient flux or GRACE coverage (< 24 valid months).');
    return emptyResult(dates, precipSource, etSource, runoffAvailable, 0, notes);
  }

  const pArr = precipSource === 'precip' ? series.precip! : series.precip_anom!;
  const etArr = etSource === 'evap_lis' ? series.evap_lis! : series.evptrns!;
  const qArr = runoffAvailable ? series.runoff! : null;

  const len = Math.min(
    dates.length,
    graceSeries.length,
    pArr.length,
    etArr.length,
    qArr ? qArr.length : Infinity
  );

  const valid: Array<{ idx: number; date: string; tws: number; pCm: number; etCm: number; qCm: number }> = [];
  for (let i = 0; i < len; i++) {
    const t = toDecimalYear(dates[i]);
    const g = graceSeries[i];
    const p = pArr[i];
    const et = etArr[i];
    const q = qArr ? qArr[i] : 0;
    if (!Number.isFinite(t) || !isFiniteNum(g) || !isFiniteNum(p) || !isFiniteNum(et) || !isFiniteNum(q)) {
      continue;
    }
    const pCm =
      precipSource === 'precip' ? p * DAYS_PER_MONTH * MM_TO_CM : p * MM_TO_CM;
    const etCm =
      etSource === 'evap_lis'
        ? et * MM_TO_CM
        : (et / LATENT_HEAT_MJ_PER_KG) * DAYS_PER_MONTH * MM_TO_CM;
    const qCm = qArr ? q * MM_TO_CM : 0;
    valid.push({ idx: i, date: dates[i], tws: g, pCm, etCm, qCm });
  }

  if (valid.length < MIN_VALID_MONTHS) {
    notes.push(`Only ${valid.length} overlapping valid months (< ${MIN_VALID_MONTHS} required).`);
    return emptyResult(dates, precipSource, etSource, runoffAvailable, valid.length, notes);
  }

  const meanEt =
    precipSource === 'precip_anom'
      ? valid.reduce((acc, row) => acc + row.etCm, 0) / valid.length
      : 0;
  const meanQ =
    precipSource === 'precip_anom' && runoffAvailable
      ? valid.reduce((acc, row) => acc + row.qCm, 0) / valid.length
      : 0;

  const cumulativeFluxCm: (number | null)[] = dates.map(() => null);
  const residualSeriesCm: (number | null)[] = dates.map(() => null);
  const alignedDates: string[] = [];
  const alignedGrace: number[] = [];
  const alignedCumFlux: number[] = [];
  const alignedResidual: number[] = [];
  const netFluxes: number[] = [];

  const tws0 = valid[0].tws;
  let runningFlux = 0;

  for (let k = 0; k < valid.length; k++) {
    const row = valid[k];
    const netCm = row.pCm - (row.etCm - meanEt) - (runoffAvailable ? row.qCm - meanQ : 0);
    netFluxes.push(netCm);
    runningFlux += netCm;
    const anchoredFlux = k === 0 ? 0 : runningFlux - netFluxes[0];
    const graceDelta = row.tws - tws0;
    const residual = graceDelta - anchoredFlux;

    const fVal = parseFloat(anchoredFlux.toFixed(4));
    const rVal = parseFloat(residual.toFixed(4));
    cumulativeFluxCm[row.idx] = fVal;
    residualSeriesCm[row.idx] = rVal;
    alignedDates.push(row.date);
    alignedGrace.push(graceDelta);
    alignedCumFlux.push(anchoredFlux);
    alignedResidual.push(residual);
  }

  const graceSen = calculateTheilSenSlope(alignedGrace, 1, alignedDates);
  const fluxSen = calculateTheilSenSlope(alignedCumFlux, 1, alignedDates);
  const residualSen = calculateTheilSenSlope(alignedResidual, 1, alignedDates);

  const rmsFluxCm = Math.sqrt(
    netFluxes.reduce((acc, v) => acc + v * v, 0) / netFluxes.length
  );
  const sigmaFluxCmYr = parseFloat(Math.max(0.25, 0.15 * rmsFluxCm).toFixed(4));
  const graceCiHalfWidthCmYr = parseFloat(
    (
      isFiniteNum(series.graceSlopeCiLow) && isFiniteNum(series.graceSlopeCiHigh)
        ? Math.abs(series.graceSlopeCiHigh - series.graceSlopeCiLow) / 2
        : Math.abs(graceSen.ciHigh - graceSen.ciLow) / 2
    ).toFixed(4)
  );
  const totalUncertaintyCmYr = parseFloat(
    Math.hypot(sigmaFluxCmYr, graceCiHalfWidthCmYr).toFixed(4)
  );

  const exceedsUncertainty = Math.abs(residualSen.slope) > totalUncertaintyCmYr;
  let attribution: WaterBalanceAttribution = 'within_uncertainty';
  if (residualSen.slope < -totalUncertaintyCmYr) {
    attribution = 'quantified_overdraft_signal';
  } else if (residualSen.slope > totalUncertaintyCmYr) {
    notes.push(
      'Positive water-balance residual exceeds uncertainty (storage rising faster than local surface fluxes explain).'
    );
  }

  return {
    dates,
    cumulativeFluxCm,
    residualSeriesCm,
    graceSlopeCmYr: graceSen.slope,
    fluxSlopeCmYr: fluxSen.slope,
    residualSlopeCmYr: residualSen.slope,
    sigmaFluxCmYr,
    graceCiHalfWidthCmYr,
    totalUncertaintyCmYr,
    exceedsUncertainty,
    attribution,
    nMonths: valid.length,
    precipSource,
    etSource,
    runoffAvailable,
    notes,
  };
}
