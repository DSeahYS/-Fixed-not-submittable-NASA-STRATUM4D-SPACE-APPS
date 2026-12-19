/**
 * Client-Side Non-Parametric Statistics & Teleconnection Math for Stratum-4D
 */

export interface CustomDipoleVerdict {
  pearsonR: number;
  spearmanRho: number;
  trendDivergence: number;
  dipoleStrength: number;
  verdictType: 'strong_inverse' | 'moderate_inverse' | 'secular_divergence' | 'decoupled' | 'moderate_inphase' | 'strong_inphase';
  badgeTitle: string;
  badgeColor: string; // Tailwind color classes
  description: string;
}

/**
 * Calculates Pearson correlation coefficient r between two series
 */
export function calculatePearsonR(
  x: (number | null | undefined)[],
  y: (number | null | undefined)[]
): number {
  const n = Math.min(x.length, y.length);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < n; i++) {
    const xv = x[i];
    const yv = y[i];
    if (typeof xv === 'number' && Number.isFinite(xv) && typeof yv === 'number' && Number.isFinite(yv)) {
      xs.push(xv);
      ys.push(yv);
    }
  }
  const m = xs.length;
  if (m < 3) return 0;

  let sumX = 0, sumY = 0;
  for (let i = 0; i < m; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / m;
  const meanY = sumY / m;

  let num = 0, denX = 0, denY = 0;
  for (let i = 0; i < m; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }

  const denom = Math.sqrt(denX * denY);
  return denom === 0 ? 0 : num / denom;
}

/**
 * Calculates Spearman rank correlation coefficient rho between two series
 */
export function calculateSpearmanRho(
  x: (number | null | undefined)[],
  y: (number | null | undefined)[]
): number {
  const n = Math.min(x.length, y.length);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < n; i++) {
    const xv = x[i];
    const yv = y[i];
    if (typeof xv === 'number' && Number.isFinite(xv) && typeof yv === 'number' && Number.isFinite(yv)) {
      xs.push(xv);
      ys.push(yv);
    }
  }
  const m = xs.length;
  if (m < 3) return 0;

  const rankX = computeMidRanks(xs);
  const rankY = computeMidRanks(ys);
  return calculatePearsonR(rankX, rankY);
}

export type DipoleGrade = 'strong' | 'moderate' | 'weak';

/**
 * Grades how well a correlation supports an opposite-phase dipole. Only a negative r can support one:
 * strong at r <= -0.7, moderate from -0.7 to -0.4. A positive r means the two records move together,
 * which is the opposite of a dipole, so it is never graded above weak.
 */
export function gradeDipoleCorrelation(r: number): { grade: DipoleGrade; sentence: string } {
  const shown = `r = ${r < 0 ? '−' : '+'}${Math.abs(r).toFixed(2)}`;
  if (r <= -0.7) {
    return { grade: 'strong', sentence: `The two records move in opposite directions (${shown}): consistent with a regional dipole.` };
  }
  if (r <= -0.4) {
    return { grade: 'moderate', sentence: `The two records tend to move in opposite directions (${shown}): suggestive of a dipole, not conclusive.` };
  }
  if (r >= 0.4) {
    return { grade: 'weak', sentence: `The two records move together (${shown}), so this pair does not behave as a dipole in this record.` };
  }
  return { grade: 'weak', sentence: `Weak link (${shown}); a dipole is not supported by this record.` };
}

/**
 * Evaluates custom dipole pairing metrics and outputs an interactive verdict badge
 */
export function evaluateCustomDipole(
  seriesA: number[],
  seriesB: number[],
  slopeA: number,
  slopeB: number
): CustomDipoleVerdict {
  const r = calculatePearsonR(seriesA, seriesB);
  const rho = calculateSpearmanRho(seriesA, seriesB);
  const divergence = Math.abs(slopeA - slopeB);
  const hasOpposingSlopes = slopeA * slopeB < 0;

  // Dipole strength score (0-100) combining anti-phase correlation, opposing slopes, and rate divergence
  const invR = Math.max(0, -r);
  const divTerm = Math.min(1.0, divergence / 2.5);
  const opposingBonus = hasOpposingSlopes ? 25 : 0;
  const strength = Math.min(
    100,
    Math.max(0, Math.round(45 * invR + 45 * divTerm + opposingBonus))
  );

  if (hasOpposingSlopes) {
    return {
      pearsonR: parseFloat(r.toFixed(3)),
      spearmanRho: parseFloat(rho.toFixed(3)),
      trendDivergence: parseFloat(divergence.toFixed(3)),
      dipoleStrength: strength,
      verdictType: 'strong_inverse',
      badgeTitle: 'Opposite-sign trends (dipole candidate)',
      badgeColor: '',
      description: `Opposite-sign trends in the two basins (sign(β_A) ≠ sign(β_B), Δβ = ${divergence.toFixed(2)} cm/yr; r = ${r.toFixed(2)}). ${gradeDipoleCorrelation(r).sentence}`,
    };
  }

  return {
    pearsonR: parseFloat(r.toFixed(3)),
    spearmanRho: parseFloat(rho.toFixed(3)),
    trendDivergence: parseFloat(divergence.toFixed(3)),
    dipoleStrength: strength,
    verdictType: 'secular_divergence',
    badgeTitle: 'Same-sign trends at different rates',
    badgeColor: '',
    description: `Both regions trend the same way at different rates (Δβ = ${divergence.toFixed(2)} cm/yr; r = ${r.toFixed(2)}). A rate difference like this is not a dipole, and its cause is not tested here.`,
  };
}

export function toDecimalYear(ts: string | number): number {
  if (typeof ts === 'number') {
    return Number.isFinite(ts) ? ts : NaN;
  }
  if (typeof ts !== 'string') return NaN;
  const s = ts.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    const yr = Number(m[1]);
    const mo = Number(m[2]);
    const dy = Number(m[3]);
    return yr + (mo - 1) / 12 + (dy - 1) / 365.25;
  }
  m = s.match(/^(\d{4})-(\d{1,2})$/);
  if (m) {
    return Number(m[1]) + (Number(m[2]) - 1) / 12;
  }
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) {
    const yr = Number(m[1]);
    const mo = Number(m[2]);
    const dy = Number(m[3]);
    return yr + (mo - 1) / 12 + (dy - 1) / 365.25;
  }
  m = s.match(/^(\d{4})(\d{2})$/);
  if (m) {
    return Number(m[1]) + (Number(m[2]) - 1) / 12;
  }
  m = s.match(/^(\d{4})$/);
  if (m) {
    return Number(m[1]);
  }
  const num = Number(s);
  return Number.isFinite(num) ? num : NaN;
}

export function removeSeasonalCycleByMonth(
  dates: string[],
  values: (number | null | undefined)[]
): (number | null)[] {
  if (!dates || !values || !dates.length || !values.length) return [];
  const n = Math.min(dates.length, values.length);
  if (n === 0) return [];

  const monthSums = new Array<number>(12).fill(0);
  const monthCounts = new Array<number>(12).fill(0);
  let totalSum = 0;
  let totalCount = 0;

  for (let i = 0; i < n; i++) {
    const val = values[i];
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    totalSum += val;
    totalCount += 1;
    const parsed = parseCalendarMonth(dates[i]);
    if (parsed) {
      const m = parsed.month - 1;
      monthSums[m] += val;
      monthCounts[m] += 1;
    }
  }

  if (totalCount === 0) return new Array<null>(n).fill(null);

  const overallMean = totalSum / totalCount;
  const monthMeans = monthSums.map((sum, m) => (monthCounts[m] > 0 ? sum / monthCounts[m] : overallMean));

  return values.slice(0, n).map((val, i) => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return null;
    const parsed = parseCalendarMonth(dates[i]);
    const mMean = parsed ? monthMeans[parsed.month - 1] : overallMean;
    return parseFloat((val - mMean + overallMean).toFixed(6));
  });
}

function parseCalendarMonth(dateStr: string): { year: number; month: number } | null {
  const s = dateStr.trim();
  const dash = s.match(/^(\d{4})-(\d{1,2})/);
  if (dash) {
    const year = Number(dash[1]);
    const month = Number(dash[2]);
    if (month >= 1 && month <= 12) return { year, month };
  }
  const compact = s.match(/^(\d{4})(\d{2})/);
  if (compact) {
    const year = Number(compact[1]);
    const month = Number(compact[2]);
    if (month >= 1 && month <= 12) return { year, month };
  }
  return null;
}

function computeMidRanks(arr: number[]): number[] {
  const n = arr.length;
  const indexed = arr.map((v, i) => ({ v, i }));
  indexed.sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(n);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j < n - 1 && indexed[j + 1].v === indexed[j].v) j++;
    const rank = (i + j + 2) / 2;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].i] = rank;
    }
    i = j + 1;
  }
  return ranks;
}

function computeMannKendallVarS(values: number[]): number {
  const n = values.length;
  if (n < 2) return 1;
  const sorted = [...values].sort((a, b) => a - b);
  let tieCorrection = 0;
  let i = 0;
  while (i < n) {
    let j = i;
    while (j < n - 1 && sorted[j + 1] === sorted[j]) j++;
    const tp = j - i + 1;
    if (tp > 1) {
      tieCorrection += tp * (tp - 1) * (2 * tp + 5);
    }
    i = j + 1;
  }
  return Math.max(1e-6, (n * (n - 1) * (2 * n + 5) - tieCorrection) / 18.0);
}

function computeMannKendallS(values: number[]): number {
  const n = values.length;
  let s = 0;
  for (let k = 0; k < n - 1; k++) {
    for (let j = k + 1; j < n; j++) {
      const diff = values[j] - values[k];
      if (diff > 0) s += 1;
      else if (diff < 0) s -= 1;
    }
  }
  return s;
}

function extractValidTimedSeries(
  series: (number | null | undefined)[],
  monthsPerStep: number,
  timestamps?: (string | number)[]
): { times: number[]; values: number[] } {
  const points: Array<{ t: number; y: number }> = [];
  for (let i = 0; i < series.length; i++) {
    const y = series[i];
    if (typeof y !== 'number' || !Number.isFinite(y)) continue;
    const t =
      timestamps && i < timestamps.length
        ? toDecimalYear(timestamps[i])
        : (i * monthsPerStep) / 12.0;
    if (!Number.isFinite(t)) continue;
    points.push({ t, y });
  }
  if (timestamps && points.length > 1) {
    points.sort((a, b) => a.t - b.t);
  }
  return {
    times: points.map((p) => p.t),
    values: points.map((p) => p.y),
  };
}

function computeTheilSenRaw(
  times: number[],
  values: number[]
): { slope: number; intercept: number; ciLow: number; ciHigh: number } {
  const n = values.length;
  if (n < 3) return { slope: 0, intercept: 0, ciLow: 0, ciHigh: 0 };

  const slopes: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dt = times[j] - times[i];
      if (dt > 1e-6) {
        slopes.push((values[j] - values[i]) / dt);
      }
    }
  }

  if (slopes.length === 0) return { slope: 0, intercept: 0, ciLow: 0, ciHigh: 0 };

  slopes.sort((a, b) => a - b);
  const mid = Math.floor(slopes.length / 2);
  const medianSlope = slopes.length % 2 === 0 ? (slopes[mid - 1] + slopes[mid]) / 2 : slopes[mid];

  const intercepts = values.map((y, i) => y - medianSlope * times[i]);
  intercepts.sort((a, b) => a - b);
  const intMid = Math.floor(intercepts.length / 2);
  const medianIntercept =
    intercepts.length % 2 === 0 ? (intercepts[intMid - 1] + intercepts[intMid]) / 2 : intercepts[intMid];

  const varS = computeMannKendallVarS(values);
  const cAlpha = 1.95996 * Math.sqrt(varS);
  const nSlopes = slopes.length;
  const m1 = Math.max(0, Math.min(nSlopes - 1, Math.floor((nSlopes - cAlpha) / 2)));
  const m2 = Math.max(m1, Math.min(nSlopes - 1, Math.ceil((nSlopes + cAlpha) / 2) - 1));
  const ciLow = Math.min(medianSlope, slopes[m1]);
  const ciHigh = Math.max(medianSlope, slopes[m2]);

  return { slope: medianSlope, intercept: medianIntercept, ciLow, ciHigh };
}

/**
 * Calculates Theil-Sen Robust Median Slope over valid observations.
 * Returns slope in units/yr using decimal-year timestamps or (i * monthsPerStep) / 12.
 */
export function calculateTheilSenSlope(
  series: (number | null | undefined)[],
  monthsPerStep: number = 1,
  timestamps?: (string | number)[]
): { slope: number; intercept: number; ciLow: number; ciHigh: number } {
  const { times, values } = extractValidTimedSeries(series, monthsPerStep, timestamps);
  const raw = computeTheilSenRaw(times, values);
  return {
    slope: parseFloat(raw.slope.toFixed(4)),
    intercept: parseFloat(raw.intercept.toFixed(4)),
    ciLow: parseFloat(raw.ciLow.toFixed(4)),
    ciHigh: parseFloat(raw.ciHigh.toFixed(4)),
  };
}

/**
 * Mann-Kendall S and Z-score with Hamed-Rao (1998) variance correction on detrended residual ranks.
 * Passing `options.rho1 === 0` or `options.naive === true` forces the unadjusted Mann-Kendall test;
 * any other `options.rho1` value is ignored and rank autocorrelations across lags 1..min(12, n-2)
 * are estimated directly from Theil-Sen detrended residuals to match pipeline/stats_engine.py.
 */
export function calculateMannKendallZ(
  series: (number | null | undefined)[],
  options?: { rho1?: number; monthsPerStep?: number; naive?: boolean; timestamps?: (string | number)[] }
): { s: number; z: number; p: number; rho1: number; varS: number; varSStar: number; nStar: number } {
  const monthsPerStep = options?.monthsPerStep ?? 1;
  const { times, values } = extractValidTimedSeries(series, monthsPerStep, options?.timestamps);
  const n = values.length;
  if (n < 4) return { s: 0, z: 0, p: 1.0, rho1: 0, varS: 1, varSStar: 1, nStar: Math.max(1, n) };

  const s = computeMannKendallS(values);
  const varS = computeMannKendallVarS(values);

  if (options?.naive || options?.rho1 === 0) {
    let zNaive = 0;
    if (s > 0) zNaive = (s - 1) / Math.sqrt(varS);
    else if (s < 0) zNaive = (s + 1) / Math.sqrt(varS);
    const pNaive = 2 * (1 - normalCdf(Math.abs(zNaive)));
    return {
      s,
      z: parseFloat(zNaive.toFixed(2)),
      p: parseFloat(pNaive.toFixed(5)),
      rho1: 0,
      varS: parseFloat(varS.toFixed(2)),
      varSStar: parseFloat(varS.toFixed(2)),
      nStar: n,
    };
  }

  const sen = computeTheilSenRaw(times, values);
  const residuals = values.map((y, i) => y - sen.slope * times[i] - sen.intercept);

  const ranks = computeMidRanks(residuals);
  const meanRank = (n + 1) / 2;
  const rankDev = ranks.map((r) => r - meanRank);
  const rankVar = rankDev.reduce((acc, d) => acc + d * d, 0);

  const maxK = Math.min(12, n - 2);
  const critVal = 1.96 / Math.sqrt(n);
  let etaSum = 0;
  let rho1 = 0;

  if (rankVar > 1e-12 && maxK >= 1) {
    const den = rankVar / n;
    for (let k = 1; k <= maxK; k++) {
      let num = 0;
      for (let idx = 0; idx < n - k; idx++) {
        num += rankDev[idx] * rankDev[idx + k];
      }
      num /= n - k;
      const rhoK = den > 1e-12 ? num / den : 0;
      if (k === 1) {
        rho1 = rhoK;
      }

      if (Math.abs(rhoK) > critVal) {
        const weight = (n - k) * (n - k - 1) * (n - k - 2);
        etaSum += weight * rhoK;
      }
    }
  }

  const eta = 1 + (2 / (n * (n - 1) * (n - 2))) * etaSum;
  const varianceInflation = Math.max(1.0, eta);
  const varSStar = Math.max(1e-6, varS * varianceInflation);
  const nStar = Math.max(3, Math.min(n, Math.round(n / varianceInflation)));

  let z = 0;
  if (s > 0) {
    z = (s - 1) / Math.sqrt(varSStar);
  } else if (s < 0) {
    z = (s + 1) / Math.sqrt(varSStar);
  }

  const p = 2 * (1 - normalCdf(Math.abs(z)));

  return {
    s,
    z: parseFloat(z.toFixed(2)),
    p: parseFloat(p.toFixed(5)),
    rho1: parseFloat(rho1.toFixed(3)),
    varS: parseFloat(varS.toFixed(2)),
    varSStar: parseFloat(varSStar.toFixed(2)),
    nStar,
  };
}

export interface SeasonalMannKendallResult {
  s: number;
  z: number;
  p: number;
  seasonsUsed: number;
}

/**
 * Hirsch-Slack (1982) Seasonal Mann-Kendall test across the 12 calendar months.
 */
export function calculateSeasonalMannKendall(
  dates: string[],
  values: (number | null | undefined)[]
): SeasonalMannKendallResult {
  const byMonth = new Map<number, Array<{ t: number; y: number }>>();
  const len = Math.min(dates.length, values.length);

  for (let i = 0; i < len; i++) {
    const val = values[i];
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    const parsed = parseCalendarMonth(dates[i]);
    if (!parsed) continue;
    const t = toDecimalYear(dates[i]);
    if (!Number.isFinite(t)) continue;
    const bucket = byMonth.get(parsed.month);
    if (bucket) {
      bucket.push({ t, y: val });
    } else {
      byMonth.set(parsed.month, [{ t, y: val }]);
    }
  }

  let totalS = 0;
  let totalVarS = 0;
  let seasonsUsed = 0;

  for (const entries of byMonth.values()) {
    if (entries.length < 2) continue;
    entries.sort((a, b) => a.t - b.t);
    const ys = entries.map((e) => e.y);
    totalS += computeMannKendallS(ys);
    totalVarS += computeMannKendallVarS(ys);
    seasonsUsed += 1;
  }

  if (seasonsUsed === 0 || totalVarS <= 0) {
    return { s: 0, z: 0, p: 1.0, seasonsUsed };
  }

  let z = 0;
  if (totalS > 0) z = (totalS - 1) / Math.sqrt(totalVarS);
  else if (totalS < 0) z = (totalS + 1) / Math.sqrt(totalVarS);

  const p = 2 * (1 - normalCdf(Math.abs(z)));
  return {
    s: totalS,
    z: parseFloat(z.toFixed(2)),
    p: parseFloat(p.toFixed(5)),
    seasonsUsed,
  };
}

export interface AR1OLSTTestResult {
  slope: number;
  intercept: number;
  rho1: number;
  nEff: number;
  se: number;
  t: number;
  p: number;
}

/**
 * OLS slope with AR(1) residual effective sample size and Bartlett-inflated SE (Santer et al. 2000).
 */
export function calculateAR1OLSTTest(
  years: number[],
  values: (number | null | undefined)[]
): AR1OLSTTestResult {
  const len = Math.min(years.length, values.length);
  const validPairs: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < len; i++) {
    const x = years[i];
    const y = values[i];
    if (typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y)) {
      validPairs.push({ x, y });
    }
  }

  const n = validPairs.length;
  if (n < 4) {
    return { slope: 0, intercept: 0, rho1: 0, nEff: Math.max(1, n), se: 0, t: 0, p: 1.0 };
  }

  const xs = validPairs.map((p) => p.x);
  const ys = validPairs.map((p) => p.y);
  const ols = calculateLinearRegressionTTest(xs, ys);

  const residuals = ys.map((y, i) => y - (ols.intercept + ols.slope * xs[i]));
  const meanRes = residuals.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const d = residuals[i] - meanRes;
    den += d * d;
    if (i > 0) {
      num += d * (residuals[i - 1] - meanRes);
    }
  }
  const rawRho1 = den > 1e-12 ? num / den : 0;
  const rho1 = Math.max(0, Math.min(0.95, Number.isFinite(rawRho1) ? rawRho1 : 0));

  const vif = (1 + rho1) / (1 - rho1);
  const nEff = Math.max(3, Math.min(n, Math.round(n / vif)));
  const se = ols.se * Math.sqrt(vif);
  const df = Math.max(1, nEff - 2);
  const t = se > 1e-12 ? ols.slope / se : 0;
  const p = se > 1e-12 ? studentTTwoTailedPValue(t, df) : 1.0;

  return {
    slope: parseFloat(ols.slope.toFixed(4)),
    intercept: parseFloat(ols.intercept.toFixed(4)),
    rho1: parseFloat(rho1.toFixed(3)),
    nEff,
    se: parseFloat(se.toFixed(5)),
    t: parseFloat(t.toFixed(3)),
    p: parseFloat(p.toFixed(5)),
  };
}

export type FourTestConsensusVerdict =
  | 'AGREE_SIGNIFICANT'
  | 'AGREE_NOT_SIGNIFICANT'
  | 'METHODS_DISAGREE';

export interface FourTestConsensusResult {
  mkOriginal: ReturnType<typeof calculateMannKendallZ>;
  mkHamedRao: ReturnType<typeof calculateMannKendallZ>;
  mkSeasonal: SeasonalMannKendallResult;
  olsAr1: AR1OLSTTestResult;
  consensus: FourTestConsensusVerdict;
  methodsDisagree: boolean;
}

export function runFourTestConsensus(
  dates: string[],
  values: (number | null | undefined)[]
): FourTestConsensusResult {
  const years = dates.map(toDecimalYear);
  const mkOriginal = calculateMannKendallZ(values, { naive: true, timestamps: dates });
  const mkHamedRao = calculateMannKendallZ(values, { timestamps: dates });
  const mkSeasonal = calculateSeasonalMannKendall(dates, values);
  const olsAr1 = calculateAR1OLSTTest(years, values);

  const sigs = [mkOriginal.p < 0.05, mkHamedRao.p < 0.05, mkSeasonal.p < 0.05, olsAr1.p < 0.05];
  const allSig = sigs.every(Boolean);
  const noneSig = sigs.every((s) => !s);
  const consensus: FourTestConsensusVerdict = allSig
    ? 'AGREE_SIGNIFICANT'
    : noneSig
      ? 'AGREE_NOT_SIGNIFICANT'
      : 'METHODS_DISAGREE';

  return {
    mkOriginal,
    mkHamedRao,
    mkSeasonal,
    olsAr1,
    consensus,
    methodsDisagree: consensus === 'METHODS_DISAGREE',
  };
}

export interface PettittResult {
  breakpointYear: number;
  pValue: number;
  isSignificantShift: boolean;
}

/**
 * Pettitt change-point test identifying the exact regime shift breakpoint.
 * Supports both (values, years) and (dates, values) call signatures.
 * When monthly/sub-annual sampling is present (>= 48 valid points spanning >= 6 calendar years
 * with multiple observations per year), aggregates into annual calendar-year means before testing
 * to avoid intra-annual autocorrelation false positives.
 */
export function detectPettittChangePoint(
  values: (number | null | undefined)[],
  years: number[]
): PettittResult;
export function detectPettittChangePoint(
  dates: string[],
  values: (number | null | undefined)[]
): PettittResult;
export function detectPettittChangePoint(
  arg1: (number | null | undefined)[] | string[],
  arg2: number[] | (number | null | undefined)[]
): PettittResult {
  const isDatesFirst = arg1.some((item) => typeof item === 'string');
  const rawValues: (number | null | undefined)[] = isDatesFirst
    ? (arg2 as (number | null | undefined)[])
    : (arg1 as (number | null | undefined)[]);
  const rawYears: number[] = isDatesFirst
    ? (arg1 as string[]).map(toDecimalYear)
    : (arg2 as number[]);

  const valid: Array<{ yr: number; calYear: number; val: number }> = [];
  const len = Math.min(rawValues.length, rawYears.length);
  for (let i = 0; i < len; i++) {
    const val = rawValues[i];
    const yr = rawYears[i];
    if (typeof val === 'number' && Number.isFinite(val) && typeof yr === 'number' && Number.isFinite(yr)) {
      valid.push({ yr, calYear: Math.floor(yr + 1e-9), val });
    }
  }

  if (valid.length < 4) {
    const fallbackYear = rawYears.find((y) => typeof y === 'number' && Number.isFinite(y));
    return {
      breakpointYear: fallbackYear !== undefined ? Math.round(fallbackYear) : 2002,
      pValue: 1.0,
      isSignificantShift: false,
    };
  }

  valid.sort((a, b) => a.yr - b.yr);

  const annualBuckets = new Map<number, { sum: number; count: number }>();
  for (const pt of valid) {
    const bucket = annualBuckets.get(pt.calYear);
    if (bucket) {
      bucket.sum += pt.val;
      bucket.count += 1;
    } else {
      annualBuckets.set(pt.calYear, { sum: pt.val, count: 1 });
    }
  }

  let testValues: number[];
  let testYears: number[];
  if (valid.length >= 48 && annualBuckets.size >= 6 && valid.length > annualBuckets.size) {
    const sortedYears = Array.from(annualBuckets.keys()).sort((a, b) => a - b);
    testYears = sortedYears;
    testValues = sortedYears.map((yr) => {
      const b = annualBuckets.get(yr)!;
      return b.sum / b.count;
    });
  } else {
    testYears = valid.map((p) => p.yr);
    testValues = valid.map((p) => p.val);
  }

  const n = testValues.length;
  if (n < 4) {
    return { breakpointYear: testYears[0] || 2002, pValue: 1.0, isSignificantShift: false };
  }

  let maxU = 0;
  let breakIdx = 0;
  for (let t = 0; t < n - 1; t++) {
    let sum = 0;
    for (let i = 0; i <= t; i++) {
      for (let j = t + 1; j < n; j++) {
        sum += Math.sign(testValues[i] - testValues[j]);
      }
    }
    const u = Math.abs(sum);
    if (u > maxU) {
      maxU = u;
      breakIdx = t;
    }
  }

  const pValue = 2 * Math.exp((-6 * maxU * maxU) / (Math.pow(n, 3) + Math.pow(n, 2)));
  return {
    breakpointYear: testYears[breakIdx] || 2002,
    pValue: Math.min(1.0, Math.max(0.0, parseFloat(pValue.toFixed(5)))),
    isSignificantShift: pValue < 0.05,
  };
}

export interface LaggedCorrelationResult {
  maxR: number;
  laggedR: number;
  optimalLag: number;
  optimalLagSteps: number;
  correlationByLag: number[];
}

/**
 * Lagged cross-correlation with climate oscillation index (ENSO, IOD, NAO)
 * Positive lag: index leads basin catchment by tau steps (optimalLag = optimalLagSteps * monthsPerStep).
 */
export function computeLaggedCorrelation(
  basinSeries: (number | null | undefined)[],
  indexSeries: (number | null | undefined)[],
  maxLagSteps = 12,
  monthsPerStep = 1
): LaggedCorrelationResult {
  const n = Math.min(basinSeries.length, indexSeries.length);
  if (n < 12) {
    return { maxR: 0, laggedR: 0, optimalLag: 0, optimalLagSteps: 0, correlationByLag: [] };
  }

  const correlationByLag: number[] = [];
  let bestR = 0;
  let bestLagSteps = 0;

  for (let lag = 0; lag <= maxLagSteps; lag++) {
    const idxSlice: number[] = [];
    const bsnSlice: number[] = [];
    for (let t = lag; t < n; t++) {
      const bVal = basinSeries[t];
      const iVal = indexSeries[t - lag];
      if (
        typeof bVal === 'number' &&
        Number.isFinite(bVal) &&
        typeof iVal === 'number' &&
        Number.isFinite(iVal)
      ) {
        bsnSlice.push(bVal);
        idxSlice.push(iVal);
      }
    }
    if (bsnSlice.length < 12) {
      correlationByLag.push(0);
      continue;
    }
    const r = calculatePearsonR(bsnSlice, idxSlice);
    correlationByLag.push(parseFloat(r.toFixed(4)));

    if (Math.abs(r) > Math.abs(bestR)) {
      bestR = r;
      bestLagSteps = lag;
    }
  }

  return {
    maxR: parseFloat(bestR.toFixed(4)),
    laggedR: parseFloat(bestR.toFixed(4)),
    optimalLag: bestLagSteps * monthsPerStep,
    optimalLagSteps: bestLagSteps,
    correlationByLag,
  };
}

function normalCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const prob =
    d *
    t *
    (0.3193815 +
      t *
        (-0.3565638 +
          t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - prob : prob;
}

/**
 * Calculates Effective Sample Size n* given lag-1 autocorrelation rho1
 * Clamps rho1 in [0, 0.95] and n* in [3, n]
 */
export function calculateEffectiveSampleSize(n: number, rho1: number): number {
  if (n < 3) return Math.max(1, n);
  const rho1Clamped = Math.max(0, Math.min(0.95, isNaN(rho1) ? 0 : rho1));
  const varianceInflation = (1 + rho1Clamped) / (1 - rho1Clamped);
  const nStar = Math.max(3, Math.min(n, n / varianceInflation));
  return Math.round(nStar);
}

/**
 * Strips cyclical oscillations driven by a lagged climate index (e.g. ENSO, IOD)
 * Regresses basin values against the lagged index series and subtracts the cyclical component.
 */
export function isolateSecularTrend(
  basinValues: (number | null | undefined)[],
  indexValues: (number | null | undefined)[],
  optimalLag: number = 0
): { cyclicalComponent: (number | null)[]; residualSeries: (number | null)[] } {
  const n = Math.min(basinValues.length, indexValues.length);
  if (n === 0) {
    return { cyclicalComponent: [], residualSeries: [] };
  }
  const lag = Math.max(0, Math.floor(optimalLag));

  const xAligned: number[] = [];
  const yAligned: number[] = [];
  for (let t = lag; t < n; t++) {
    const xVal = indexValues[t - lag];
    const yVal = basinValues[t];
    if (
      typeof xVal === 'number' &&
      Number.isFinite(xVal) &&
      typeof yVal === 'number' &&
      Number.isFinite(yVal)
    ) {
      xAligned.push(xVal);
      yAligned.push(yVal);
    }
  }

  let beta = 0;
  let meanX = 0;
  if (xAligned.length > 2) {
    meanX = xAligned.reduce((a, b) => a + b, 0) / xAligned.length;
    const meanY = yAligned.reduce((a, b) => a + b, 0) / yAligned.length;
    let num = 0;
    let den = 0;
    for (let i = 0; i < xAligned.length; i++) {
      const dx = xAligned[i] - meanX;
      num += dx * (yAligned[i] - meanY);
      den += dx * dx;
    }
    beta = den > 1e-9 ? num / den : 0;
  }

  const cyclicalComponent: (number | null)[] = new Array(n);
  const residualSeries: (number | null)[] = new Array(n);

  for (let t = 0; t < n; t++) {
    const idxT = t - lag;
    const yVal = basinValues[t];
    const xVal = idxT >= 0 ? indexValues[idxT] : null;
    if (
      idxT < 0 ||
      typeof yVal !== 'number' ||
      !Number.isFinite(yVal) ||
      typeof xVal !== 'number' ||
      !Number.isFinite(xVal)
    ) {
      cyclicalComponent[t] = null;
      residualSeries[t] = null;
      continue;
    }
    const cyc = parseFloat((beta * (xVal - meanX)).toFixed(4));
    cyclicalComponent[t] = cyc;
    residualSeries[t] = parseFloat((yVal - cyc).toFixed(4));
  }

  return { cyclicalComponent, residualSeries };
}

/**
 * Benjamini-Hochberg False Discovery Rate (FDR) step-up adjustment.
 * Returns adjusted q-values when called without alpha, or boolean pass flags when alpha is provided.
 */
export function applyBenjaminiHochbergFDR(pValues: number[]): number[];
export function applyBenjaminiHochbergFDR(pValues: number[], alpha: number): boolean[];
export function applyBenjaminiHochbergFDR(pValues: number[], alpha?: number): number[] | boolean[] {
  const m = pValues.length;
  if (m === 0) return [];

  const indexed = pValues.map((p, i) => ({
    p: typeof p === 'number' && Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 1.0,
    i,
  }));
  indexed.sort((a, b) => a.p - b.p);

  const qValues = new Array<number>(m);
  let minQ = 1.0;
  for (let k = m - 1; k >= 0; k--) {
    const rank = k + 1;
    const rawQ = (indexed[k].p * m) / rank;
    minQ = Math.min(minQ, rawQ);
    qValues[indexed[k].i] = Math.min(1.0, minQ);
  }

  if (alpha !== undefined) {
    return qValues.map((q) => q <= alpha);
  }
  return qValues;
}

/**
 * Computes Time of Emergence (ToE):
 * The year when the cumulative secular trend signal permanently exceeds 2 * std of detrended residuals (SNR > 2.0).
 */
export function calculateTimeOfEmergence(
  values: number[],
  years: number[],
  slope: number
): number | null {
  const n = Math.min(values.length, years.length);
  if (n < 4 || Math.abs(slope) < 1e-5) return null;

  const startYear = years[0];
  const endYear = years[n - 1];
  const totalSpan = endYear - startYear;
  if (totalSpan <= 0) return null;

  // Compute detrended residuals: values[i] - (meanVal + slope * dt)
  const meanVal = values.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const meanT = (startYear + endYear) / 2;

  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const t = years[i] - meanT;
    const expected = meanVal + slope * t;
    const res = values[i] - expected;
    sumSq += res * res;
  }
  const stdRes = Math.sqrt(sumSq / n);
  if (stdRes < 1e-6) return Math.round(startYear);

  const noiseThreshold = 2.0 * stdRes; // 2 * std of residuals (SNR > 2.0)
  const absSlope = Math.abs(slope);

  // Check historical record step-by-step
  for (let i = 0; i < n; i++) {
    const elapsed = Math.max(0, years[i] - startYear);
    const signal = absSlope * elapsed;
    if (signal >= noiseThreshold) {
      let permanent = true;
      for (let j = i; j < n; j++) {
        if (absSlope * Math.max(0, years[j] - startYear) < noiseThreshold) {
          permanent = false;
          break;
        }
      }
      if (permanent) {
        return Math.round(years[i]);
      }
    }
  }

  // If not yet emerged within historical observation, calculate forward projection year
  const yearsNeeded = noiseThreshold / absSlope;
  const projectedYear = Math.round(startYear + yearsNeeded);
  if (projectedYear <= 2050) {
    return projectedYear;
  }

  return null;
}

export interface RigorousTrendResult {
  theilSenSlope: number; // rate per year
  pRaw: number; // naive p-value (uncorrected Mann-Kendall / OLS)
  pCorrected: number; // Hamed-Rao AR(1) corrected p-value (p*)
  rho1: number; // lag-1 autocorrelation
  nStar: number; // effective sample size N_eff
  varianceInflation: number;
  snr: number; // |slope| * duration / std(residuals)
  timeOfEmergence: number | null; // year when signal permanently exceeds 2*noise
  breakpointYear: number; // Pettitt regime shift year
  pettittP: number;
  verdict: 'SIGNIFICANT_TREND' | 'RED_NOISE_ILLUSION' | 'INTERNAL_VARIABILITY';
}

/**
 * Conducts full planetary rigorous trend analysis:
 * 1. Theil-Sen robust slope (rate per year)
 * 2. Naive Mann-Kendall p-value (pRaw)
 * 3. Detrended residuals, lag-1 autocorrelation (rho1), variance inflation, and Hamed-Rao corrected p-value (pCorrected)
 * 4. Signal-to-Noise Ratio (SNR)
 * 5. Time of Emergence (ToE)
 * 6. Pettitt Change-Point Test
 * 7. Verdict classification
 */
export function analyzeEarthTrend(
  rawYears: number[],
  rawValues: (number | null | undefined)[]
): RigorousTrendResult {
  const pairs: Array<{ y: number; v: number }> = [];
  const rawLen = Math.min(rawYears.length, rawValues.length);
  for (let i = 0; i < rawLen; i++) {
    const yr = rawYears[i];
    const val = rawValues[i];
    if (typeof yr === 'number' && Number.isFinite(yr) && typeof val === 'number' && Number.isFinite(val)) {
      pairs.push({ y: yr, v: val });
    }
  }
  const years = pairs.map((p) => p.y);
  const values = pairs.map((p) => p.v);
  const n = values.length;
  if (n < 3) {
    return {
      theilSenSlope: 0,
      pRaw: 1.0,
      pCorrected: 1.0,
      rho1: 0,
      nStar: Math.max(1, n),
      varianceInflation: 1.0,
      snr: 0,
      timeOfEmergence: null,
      breakpointYear: years[0] || 2002,
      pettittP: 1.0,
      verdict: 'INTERNAL_VARIABILITY',
    };
  }

  const startYear = years[0];
  const endYear = years[n - 1];
  const totalSpan = Math.abs(endYear - startYear);
  const avgDt = totalSpan > 0 && n > 1 ? totalSpan / (n - 1) : 1;
  const isMonthIndices = startYear < 1000 && Math.abs(avgDt - 1) < 0.2;
  const scaleMultiplier = isMonthIndices ? 12.0 : 1.0;

  const slopes: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dt = years[j] - years[i];
      if (Math.abs(dt) > 1e-6) {
        slopes.push(((values[j] - values[i]) / dt) * scaleMultiplier);
      }
    }
  }

  let theilSenSlope = 0;
  if (slopes.length > 0) {
    slopes.sort((a, b) => a - b);
    const mid = Math.floor(slopes.length / 2);
    theilSenSlope = slopes.length % 2 === 0
      ? (slopes[mid - 1] + slopes[mid]) / 2
      : slopes[mid];
  }

  const timestampsForMk = isMonthIndices ? undefined : years;
  const mkNaive = calculateMannKendallZ(values, { naive: true, timestamps: timestampsForMk });
  const mkCorrected = calculateMannKendallZ(values, { timestamps: timestampsForMk });

  const pRaw = mkNaive.p;
  const pCorrected = mkCorrected.p;
  const rho1 = mkCorrected.rho1;
  const nStar = mkCorrected.nStar;
  const varianceInflation = mkCorrected.varSStar / (mkCorrected.varS || 1);

  // 3. Detrended residuals for SNR calculation
  const meanVal = values.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const meanYear = (startYear + endYear) / 2;

  let den = 0;
  for (let i = 0; i < n; i++) {
    const t = years[i] - meanYear;
    const dev = values[i] - (meanVal + theilSenSlope * t);
    den += dev * dev;
  }

  // 4. Calculate SNR = |slope| * duration / std(residuals)
  const stdRes = Math.sqrt(den / n);
  const duration = totalSpan > 0 ? totalSpan : (n > 1 ? n - 1 : 1);
  const snr = stdRes > 1e-6 ? (Math.abs(theilSenSlope) * duration) / stdRes : 0;

  // 5. Calculate Time of Emergence (ToE)
  const timeOfEmergence = calculateTimeOfEmergence(values, years, theilSenSlope);

  // 6. Pettitt regime shift test
  const pettitt = detectPettittChangePoint(values, years);
  const breakpointYear = pettitt.breakpointYear;
  const pettittP = pettitt.pValue;

  // 7. Determine 3-state verdict
  let verdict: 'SIGNIFICANT_TREND' | 'RED_NOISE_ILLUSION' | 'INTERNAL_VARIABILITY';
  if (pCorrected < 0.05) {
    verdict = 'SIGNIFICANT_TREND';
  } else if (pRaw < 0.05 && pCorrected >= 0.05) {
    verdict = 'RED_NOISE_ILLUSION';
  } else {
    verdict = 'INTERNAL_VARIABILITY';
  }

  return {
    theilSenSlope: parseFloat(theilSenSlope.toFixed(4)),
    pRaw,
    pCorrected,
    rho1: parseFloat(rho1.toFixed(3)),
    nStar,
    varianceInflation: parseFloat(varianceInflation.toFixed(3)),
    snr: parseFloat(snr.toFixed(2)),
    timeOfEmergence,
    breakpointYear,
    pettittP,
    verdict,
  };
}

/**
 * Calculates first-order partial correlation coefficient between X and Y controlling for Z:
 * r_XY.Z = (rXY - rXZ * rYZ) / sqrt((1 - rXZ^2) * (1 - rYZ^2))
 */
export function calculatePartialCorrelation(rXY: number, rXZ: number, rYZ: number): number {
  const term1 = 1 - rXZ * rXZ;
  const term2 = 1 - rYZ * rYZ;
  if (term1 <= 0 || term2 <= 0) return 0;
  const denom = Math.sqrt(term1 * term2);
  if (denom < 1e-6 || isNaN(denom)) return 0;
  const num = rXY - rXZ * rYZ;
  const rPartial = num / denom;
  const clamped = Math.max(-1, Math.min(1, isNaN(rPartial) ? 0 : rPartial));
  return parseFloat(clamped.toFixed(4));
}

/**
 * Calculates causal attribution percentage:
 * If |rXY| < 0.05, return 0.
 * Otherwise: max(0, min(100, round((1 - |rPartial| / |rXY|) * 100)))
 */
export function calculateAttributionPercentage(rXY: number, rPartial: number): number {
  if (Math.abs(rXY) < 0.05 || isNaN(rXY) || isNaN(rPartial)) {
    return 0;
  }
  const fraction = Math.abs(rPartial) / Math.abs(rXY);
  const attribution = (1 - fraction) * 100;
  return Math.max(0, Math.min(100, Math.round(attribution)));
}

export interface LinearRegressionTTestResult {
  slope: number;
  intercept: number;
  r: number;
  r2: number;
  se: number;
  tStat: number;
  pValue: number;
  df: number;
  sigmaResidual: number;
}

export interface ObservationHorizonResult {
  currentMonths: number;
  currentYears: number;
  requiredMonths: number;
  requiredYears: number;
  additionalMonths: number;
  additionalYears: number;
  targetYear: number;
  currentNStar: number;
  requiredNStar: number;
  isDetectable: boolean;
}

/**
 * Natural logarithm of the Gamma function via Lanczos approximation (g=7, n=9)
 */
function logGamma(z: number): number {
  const p = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109583654525,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  z -= 1;
  let x = p[0];
  for (let i = 1; i < p.length; i++) {
    x += p[i] / (z + i);
  }
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

/**
 * Continued fraction evaluation for the incomplete beta function (Lentz's method)
 */
function betacf(a: number, b: number, x: number): number {
  const MAXIT = 100;
  const EPS = 3.0e-7;
  const FPMIN = 1.0e-30;

  const qab = a + b;
  const qap = a + 1.0;
  const qam = a - 1.0;
  let c = 1.0;
  let d = 1.0 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1.0 / d;
  let h = d;

  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1.0 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1.0 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1.0 / d;
    h *= d * c;

    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1.0 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1.0 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1.0 / d;
    const del = d * c;
    h *= del;

    if (Math.abs(del - 1.0) <= EPS) break;
  }
  return h;
}

/**
 * Regularized Incomplete Beta Function I_x(a, b)
 */
export function regularizedIncompleteBeta(a: number, b: number, x: number): number {
  if (x < 0 || x > 1 || isNaN(x)) {
    return NaN;
  }
  if (x === 0) return 0;
  if (x === 1) return 1;

  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) +
    a * Math.log(x) +
    b * Math.log(1.0 - x)
  );

  if (x < (a + 1.0) / (a + b + 2.0)) {
    return (bt * betacf(a, b, x)) / a;
  } else {
    return 1.0 - (bt * betacf(b, a, 1.0 - x)) / b;
  }
}

/**
 * Two-tailed p-value for Student's t-distribution.
 * Uses regularizedIncompleteBeta for exact computation, and normalCdf for df >= 120.
 */
export function studentTTwoTailedPValue(t: number, df: number): number {
  if (isNaN(t) || isNaN(df) || df <= 0) return 1.0;
  const absT = Math.abs(t);
  if (absT === 0) return 1.0;

  if (df >= 120) {
    // Large-sample asymptotic normal limit (df >= 120)
    const p = 2 * (1 - normalCdf(absT));
    return Math.max(0, Math.min(1.0, isNaN(p) ? 1.0 : p));
  }

  // Exact Student-t: I_x(df/2, 1/2) with x = df / (df + t^2)
  const x = df / (df + absT * absT);
  const p = regularizedIncompleteBeta(df / 2.0, 0.5, x);
  return Math.max(0, Math.min(1.0, isNaN(p) ? 1.0 : p));
}

/**
 * Ordinary Least Squares linear regression with two-tailed t-test for slope significance
 */
export function calculateLinearRegressionTTest(x: number[], y: number[]): LinearRegressionTTestResult {
  const n = Math.min(x.length, y.length);
  if (n < 3) {
    return {
      slope: 0,
      intercept: n > 0 ? y[0] : 0,
      r: 0,
      r2: 0,
      se: 0,
      tStat: 0,
      pValue: 1.0,
      df: Math.max(1, n - 2),
      sigmaResidual: 0,
    };
  }

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += x[i];
    sumY += y[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - meanX;
    const dy = y[i] - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  if (sxx < 1e-12) {
    return {
      slope: 0,
      intercept: meanY,
      r: 0,
      r2: 0,
      se: 0,
      tStat: 0,
      pValue: 1.0,
      df: n - 2,
      sigmaResidual: 0,
    };
  }

  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;

  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    const pred = intercept + slope * x[i];
    const res = y[i] - pred;
    ssRes += res * res;
  }

  const df = n - 2;
  const residualVariance = ssRes / df;
  const sigmaResidual = Math.sqrt(Math.max(0, residualVariance));
  const se = sigmaResidual / Math.sqrt(sxx);

  const tStat = se > 1e-12 ? slope / se : 0;
  const pValue = se > 1e-12 ? studentTTwoTailedPValue(tStat, df) : 1.0;

  const rRaw = (sxx > 1e-12 && syy > 1e-12) ? sxy / Math.sqrt(sxx * syy) : 0;
  const r = Math.max(-1.0, Math.min(1.0, isNaN(rRaw) ? 0 : rRaw));
  const r2 = r * r;

  return {
    slope,
    intercept,
    r,
    r2,
    se,
    tStat,
    pValue,
    df,
    sigmaResidual,
  };
}

/**
 * Calculates observation horizon (required observation period for trend detection at p < 0.05).
 * Grounded in Weatherhead et al. (1998) trend detection theory in serially correlated time series:
 *   t = |beta| / SE(beta), with SE(beta) proportional to T^(-3/2) * sqrt((1+rho1)/(1-rho1)).
 */
export function calculateObservationHorizon(
  currentMonths: number,
  currentYear: number,
  beta: number,
  sigmaResidual: number,
  rho1: number = 0,
  isAnnualBeta: boolean = true,
  monthsPerStep: number = 1,
  validSampleCount?: number
): ObservationHorizonResult {
  const safeMonths = Math.max(12, isNaN(currentMonths) ? 294 : currentMonths);
  const safeYear = isNaN(currentYear) || currentYear < 1900 ? 2026 : currentYear;
  const currentYears = safeMonths / 12.0;

  const annualBeta = isAnnualBeta ? beta : beta * 12.0;
  const absBeta = Math.abs(annualBeta);
  const sigma = Math.max(1e-4, isNaN(sigmaResidual) ? 2.5 : sigmaResidual);

  const rhoClamped = Math.max(0, Math.min(0.95, isNaN(rho1) ? 0 : rho1));
  const vif = (1 + rhoClamped) / (1 - rhoClamped);

  const step = Math.max(0.25, Number.isFinite(monthsPerStep) ? monthsPerStep : 1);
  const currentN = Math.max(
    3,
    validSampleCount !== undefined && Number.isFinite(validSampleCount)
      ? Math.round(validSampleCount)
      : Math.round(safeMonths / step)
  );
  const currentNStar = calculateEffectiveSampleSize(currentN, rhoClamped);

  // Discrete time spread over safeMonths (in years)
  const dt = currentYears / currentN;
  const sxx = ((currentN * (currentN * currentN - 1)) / 12) * dt * dt;
  const seBeta = (sigma / Math.sqrt(Math.max(1e-6, sxx))) * Math.sqrt(vif);

  const tCurr = seBeta > 1e-12 ? absBeta / seBeta : 0;
  const tTarget = 1.95996; // Critical t for two-tailed p = 0.05

  if (tCurr >= tTarget && absBeta > 1e-4) {
    return {
      currentMonths: safeMonths,
      currentYears: parseFloat(currentYears.toFixed(1)),
      requiredMonths: safeMonths,
      requiredYears: parseFloat(currentYears.toFixed(1)),
      additionalMonths: 0,
      additionalYears: 0,
      targetYear: Math.round(safeYear),
      currentNStar,
      requiredNStar: currentNStar,
      isDetectable: true,
    };
  }

  // To reach tTarget from tCurr: (T_req / T_curr)^(3/2) = tTarget / tCurr
  // T_req = T_curr * (tTarget / max(0.02, tCurr))^(2/3)
  const safeTCurr = Math.max(0.05, tCurr);
  const durationExpansionRatio = Math.min(10.0, Math.pow(tTarget / safeTCurr, 2.0 / 3.0));

  const requiredMonths = Math.round(safeMonths * durationExpansionRatio);
  const additionalMonths = Math.max(0, requiredMonths - safeMonths);
  const additionalYears = parseFloat((additionalMonths / 12.0).toFixed(1));
  const targetYear = parseFloat((safeYear + additionalYears).toFixed(1));
  const requiredNStar = Math.max(currentNStar, Math.round(currentNStar * durationExpansionRatio));

  return {
    currentMonths: safeMonths,
    currentYears: parseFloat(currentYears.toFixed(1)),
    requiredMonths,
    requiredYears: parseFloat((requiredMonths / 12.0).toFixed(1)),
    additionalMonths,
    additionalYears,
    targetYear,
    currentNStar,
    requiredNStar,
    isDetectable: false,
  };
}

export interface FormattedDecadalTrend {
  decadalSlopeText: string;
  annualSlopeText: string;
  ci95Text: string;
  significanceBadge: string;
}

export function formatDecadalTrend(
  slopePerYear: number,
  unit: string,
  pValue: number,
  qValue?: number,
  ciLowPerYear?: number,
  ciHighPerYear?: number
): FormattedDecadalTrend {
  const decadal = slopePerYear * 10;
  const sign = decadal >= 0 ? '+' : '';
  const precision = Math.abs(decadal) < 0.1 ? 4 : Math.abs(decadal) < 1 ? 3 : 2;

  const decadalSlopeText = `${sign}${decadal.toFixed(precision)} ${unit}/decade`;
  const annualSlopeText = `(${sign}${slopePerYear.toFixed(precision + 1)} ${unit}/yr)`;

  let ci95Text = '95% CI: Sen non-parametric';
  if (ciLowPerYear !== undefined && ciHighPerYear !== undefined) {
    const lowDec = (ciLowPerYear * 10).toFixed(precision);
    const highDec = (ciHighPerYear * 10).toFixed(precision);
    ci95Text = `95% CI [${lowDec}, ${highDec}] ${unit}/dec`;
  }

  const effectiveP = qValue ?? pValue;
  const pText = pValue < 0.001 ? 'p < 0.001' : `p = ${pValue.toFixed(3)}`;
  const qText = qValue !== undefined ? ` (FDR q = ${qValue.toFixed(3)})` : '';
  const significanceBadge = `${pText}${qText}, ${effectiveP < 0.05 ? 'significant' : 'not significant'}`;

  return { decadalSlopeText, annualSlopeText, ci95Text, significanceBadge };
}

function studentTCritical95(df: number): number {
  if (df >= 120) return 1.95996;
  let lo = 1.95996;
  let hi = 13.0;
  for (let iter = 0; iter < 32; iter++) {
    const mid = (lo + hi) / 2;
    if (studentTTwoTailedPValue(mid, df) > 0.05) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

export interface PairedNeweyWestHACResult {
  deltaBeta: number;
  se: number;
  tStat: number;
  pValue: number;
  ciLow: number;
  ciHigh: number;
  significant: boolean;
  nMatched: number;
}

/**
 * Paired trend-difference test using Newey-West HAC covariance on D_t = yA - yB.
 */
export function calculatePairedNeweyWestHAC(
  datesA: string[],
  valuesA: (number | null | undefined)[],
  datesB: string[],
  valuesB: (number | null | undefined)[]
): PairedNeweyWestHACResult {
  const mapB = new Map<string, number>();
  const lenB = Math.min(datesB.length, valuesB.length);
  for (let i = 0; i < lenB; i++) {
    const v = valuesB[i];
    if (typeof v === 'number' && Number.isFinite(v)) {
      mapB.set(datesB[i].trim(), v);
    }
  }

  const matched: Array<{ t: number; diff: number }> = [];
  const lenA = Math.min(datesA.length, valuesA.length);
  for (let i = 0; i < lenA; i++) {
    const yA = valuesA[i];
    if (typeof yA !== 'number' || !Number.isFinite(yA)) continue;
    const key = datesA[i].trim();
    const yB = mapB.get(key);
    if (yB === undefined) continue;
    const t = toDecimalYear(key);
    if (!Number.isFinite(t)) continue;
    matched.push({ t, diff: yA - yB });
  }

  matched.sort((a, b) => a.t - b.t);
  const nMatched = matched.length;
  if (nMatched < 4) {
    return {
      deltaBeta: 0,
      se: 0,
      tStat: 0,
      pValue: 1.0,
      ciLow: 0,
      ciHigh: 0,
      significant: false,
      nMatched,
    };
  }

  const t0 = matched[0].t;
  const xs = matched.map((m) => m.t - t0);
  const ds = matched.map((m) => m.diff);

  const meanX = xs.reduce((a, b) => a + b, 0) / nMatched;
  const meanD = ds.reduce((a, b) => a + b, 0) / nMatched;

  let sxx = 0;
  let sxd = 0;
  for (let i = 0; i < nMatched; i++) {
    const dx = xs[i] - meanX;
    sxx += dx * dx;
    sxd += dx * (ds[i] - meanD);
  }

  if (sxx < 1e-12) {
    return {
      deltaBeta: 0,
      se: 0,
      tStat: 0,
      pValue: 1.0,
      ciLow: 0,
      ciHigh: 0,
      significant: false,
      nMatched,
    };
  }

  const deltaBeta = sxd / sxx;
  const intercept = meanD - deltaBeta * meanX;
  const scores = new Float64Array(nMatched);
  for (let i = 0; i < nMatched; i++) {
    const e = ds[i] - (intercept + deltaBeta * xs[i]);
    scores[i] = (xs[i] - meanX) * e;
  }

  const L = Math.max(1, Math.min(nMatched - 1, Math.floor(4 * Math.pow(nMatched / 100, 2 / 9))));
  let s22 = 0;
  for (let i = 0; i < nMatched; i++) {
    s22 += scores[i] * scores[i];
  }
  for (let l = 1; l <= L; l++) {
    const weight = 1 - l / (L + 1);
    let gammaL = 0;
    for (let i = l; i < nMatched; i++) {
      gammaL += scores[i] * scores[i - l];
    }
    s22 += 2 * weight * gammaL;
  }

  const df = Math.max(1, nMatched - 2);
  const dofAdj = nMatched / df;
  const varBeta = (dofAdj * Math.max(0, s22)) / (sxx * sxx);
  const se = Math.sqrt(varBeta);
  const tStat = se > 1e-12 ? deltaBeta / se : 0;
  const pValue = se > 1e-12 ? studentTTwoTailedPValue(tStat, df) : 1.0;
  const tCrit = studentTCritical95(df);
  const ciLow = deltaBeta - tCrit * se;
  const ciHigh = deltaBeta + tCrit * se;

  return {
    deltaBeta: parseFloat(deltaBeta.toFixed(4)),
    se: parseFloat(se.toFixed(5)),
    tStat: parseFloat(tStat.toFixed(3)),
    pValue: parseFloat(pValue.toFixed(5)),
    ciLow: parseFloat(ciLow.toFixed(4)),
    ciHigh: parseFloat(ciHigh.toFixed(4)),
    significant: pValue < 0.05,
    nMatched,
  };
}

export interface WindowSensitivityCell {
  startYear: number;
  endYear: number;
  n: number;
  slope: number;
  pHamedRao: number;
  significant: boolean;
}

export function computeWindowSensitivityMatrix(
  dates: string[],
  values: (number | null | undefined)[],
  startYears: number[] = [2002, 2005, 2008],
  endYears: number[] = [2020, 2023, 2026]
): WindowSensitivityCell[] {
  const results: WindowSensitivityCell[] = [];
  const len = Math.min(dates.length, values.length);

  for (const startYear of startYears) {
    for (const endYear of endYears) {
      if (endYear <= startYear) continue;
      const subDates: string[] = [];
      const subValues: number[] = [];
      for (let i = 0; i < len; i++) {
        const v = values[i];
        if (typeof v !== 'number' || !Number.isFinite(v)) continue;
        const yr = toDecimalYear(dates[i]);
        if (!Number.isFinite(yr)) continue;
        const calYear = Math.floor(yr + 1e-9);
        if (calYear >= startYear && calYear <= endYear) {
          subDates.push(dates[i]);
          subValues.push(v);
        }
      }

      if (subValues.length < 4) {
        results.push({
          startYear,
          endYear,
          n: subValues.length,
          slope: 0,
          pHamedRao: 1.0,
          significant: false,
        });
        continue;
      }

      const sen = calculateTheilSenSlope(subValues, 1, subDates);
      const mk = calculateMannKendallZ(subValues, { timestamps: subDates });
      results.push({
        startYear,
        endYear,
        n: subValues.length,
        slope: sen.slope,
        pHamedRao: mk.p,
        significant: mk.p < 0.05,
      });
    }
  }

  return results;
}

export type TrendRegimeModel = 'null' | 'linear' | 'step' | 'quadratic';

export interface TrendRegimeBICResult {
  bestModel: TrendRegimeModel;
  bicScores: Record<TrendRegimeModel, number>;
  deltaBicVsNull: number;
  deltaBicSecondBest: number;
  stepYear: number | null;
  stepMagnitude: number;
  linearSlope: number;
  quadraticAcceleration: number;
  n: number;
  interpretation: string;
}

function solveLinear3x3(a: number[][], b: number[]): [number, number, number] | null {
  const m = [
    [a[0][0], a[0][1], a[0][2], b[0]],
    [a[1][0], a[1][1], a[1][2], b[1]],
    [a[2][0], a[2][1], a[2][2], b[2]],
  ];

  for (let col = 0; col < 3; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(m[col][col]);
    for (let row = col + 1; row < 3; row++) {
      const cand = Math.abs(m[row][col]);
      if (cand > maxAbs) {
        maxAbs = cand;
        pivotRow = row;
      }
    }
    if (maxAbs < 1e-12) return null;
    if (pivotRow !== col) {
      const tmp = m[col];
      m[col] = m[pivotRow];
      m[pivotRow] = tmp;
    }

    const pivot = m[col][col];
    for (let j = col; j < 4; j++) {
      m[col][j] /= pivot;
    }
    for (let row = 0; row < 3; row++) {
      if (row === col) continue;
      const factor = m[row][col];
      for (let j = col; j < 4; j++) {
        m[row][j] -= factor * m[col][j];
      }
    }
  }

  return [m[0][3], m[1][3], m[2][3]];
}

/**
 * Compares four competing Gaussian trend-regime models via Schwarz BIC:
 *   null (k=2), linear (k=3), single step changepoint (k=4), quadratic (k=4).
 */
export function fitTrendRegimeBIC(
  dates: string[],
  values: (number | null | undefined)[]
): TrendRegimeBICResult | null {
  const pairs: Array<{ t: number; y: number }> = [];
  const len = Math.min(dates.length, values.length);
  for (let i = 0; i < len; i++) {
    const v = values[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const t = toDecimalYear(dates[i]);
    if (!Number.isFinite(t)) continue;
    pairs.push({ t, y: v });
  }

  const n = pairs.length;
  if (n < 8) return null;
  pairs.sort((a, b) => a.t - b.t);

  const ts = pairs.map((p) => p.t);
  const ys = pairs.map((p) => p.y);
  const tMean = ts.reduce((acc, v) => acc + v, 0) / n;
  const yMean = ys.reduce((acc, v) => acc + v, 0) / n;
  const xs = ts.map((t) => t - tMean);

  let s0 = n;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  let s4 = 0;
  let t0 = 0;
  let t1 = 0;
  let t2 = 0;
  let rssNull = 0;

  for (let i = 0; i < n; i++) {
    const x = xs[i];
    const x2 = x * x;
    const y = ys[i];
    s1 += x;
    s2 += x2;
    s3 += x2 * x;
    s4 += x2 * x2;
    t0 += y;
    t1 += x * y;
    t2 += x2 * y;
    const dy = y - yMean;
    rssNull += dy * dy;
  }

  const linearSlope = s2 > 1e-12 ? t1 / s2 : 0;
  const linearIntercept = yMean;
  let rssLinear = 0;
  for (let i = 0; i < n; i++) {
    const res = ys[i] - (linearIntercept + linearSlope * xs[i]);
    rssLinear += res * res;
  }
  rssLinear = Math.min(rssNull, rssLinear);

  const prefY = new Float64Array(n + 1);
  const prefY2 = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    prefY[i + 1] = prefY[i] + ys[i];
    prefY2[i + 1] = prefY2[i] + ys[i] * ys[i];
  }

  const minSeg = Math.max(2, Math.floor(n * 0.15));
  let bestStepRss = rssNull;
  let bestSplit = Math.floor(n / 2) - 1;
  let bestStepMagnitude = 0;

  for (let split = minSeg - 1; split <= n - 1 - minSeg; split++) {
    const nL = split + 1;
    const nR = n - nL;
    const sumL = prefY[nL];
    const sumR = prefY[n] - sumL;
    const sseL = Math.max(0, prefY2[nL] - (sumL * sumL) / nL);
    const sseR = Math.max(0, prefY2[n] - prefY2[nL] - (sumR * sumR) / nR);
    const sse = sseL + sseR;
    if (sse < bestStepRss) {
      bestStepRss = sse;
      bestSplit = split;
      bestStepMagnitude = sumR / nR - sumL / nL;
    }
  }
  const stepYear = Math.round(ts[bestSplit]);

  let rssQuadratic = rssLinear;
  let quadraticAcceleration = 0;
  const quadCoeffs = solveLinear3x3(
    [
      [s0, s1, s2],
      [s1, s2, s3],
      [s2, s3, s4],
    ],
    [t0, t1, t2]
  );
  if (quadCoeffs) {
    const [b0, b1, b2] = quadCoeffs;
    let sseQ = 0;
    for (let i = 0; i < n; i++) {
      const pred = b0 + b1 * xs[i] + b2 * xs[i] * xs[i];
      const res = ys[i] - pred;
      sseQ += res * res;
    }
    if (sseQ <= rssLinear + 1e-9) {
      rssQuadratic = Math.max(0, Math.min(rssLinear, sseQ));
      quadraticAcceleration = 2 * b2;
    }
  }

  const logN = Math.log(n);
  const bic = (rss: number, k: number): number =>
    n * Math.log(Math.max(rss / n, 1e-12)) + k * logN;

  const bicScores: Record<TrendRegimeModel, number> = {
    null: parseFloat(bic(rssNull, 2).toFixed(3)),
    linear: parseFloat(bic(rssLinear, 3).toFixed(3)),
    step: parseFloat(bic(bestStepRss, 4).toFixed(3)),
    quadratic: parseFloat(bic(rssQuadratic, 4).toFixed(3)),
  };

  const ranked = (Object.entries(bicScores) as Array<[TrendRegimeModel, number]>).sort(
    (a, b) => a[1] - b[1]
  );
  const bestModel = ranked[0][0];
  const minBic = ranked[0][1];
  const secondBestBic = ranked[1][1];
  const deltaBicVsNull = parseFloat((bicScores.null - minBic).toFixed(3));
  const deltaBicSecondBest = parseFloat((secondBestBic - minBic).toFixed(3));

  let interpretation: string;
  if (bestModel === 'null') {
    interpretation = `Stationary null model favored by BIC (no trend/shift outperforms noise by ΔBIC >= 0).`;
  } else if (bestModel === 'step') {
    interpretation = `Abrupt step regime shift around ${stepYear} favored by BIC (ΔBIC vs null = ${deltaBicVsNull.toFixed(1)}, margin = ${deltaBicSecondBest.toFixed(1)}).`;
  } else if (bestModel === 'quadratic') {
    interpretation = `Accelerating/decelerating quadratic trajectory favored by BIC (accel = ${quadraticAcceleration.toFixed(4)}/yr², ΔBIC vs null = ${deltaBicVsNull.toFixed(1)}).`;
  } else {
    interpretation = `Steady linear trend favored by BIC (slope = ${linearSlope.toFixed(4)}/yr, ΔBIC vs null = ${deltaBicVsNull.toFixed(1)}).`;
  }

  return {
    bestModel,
    bicScores,
    deltaBicVsNull,
    deltaBicSecondBest,
    stepYear: bestModel === 'step' ? stepYear : null,
    stepMagnitude: parseFloat(bestStepMagnitude.toFixed(4)),
    linearSlope: parseFloat(linearSlope.toFixed(4)),
    quadraticAcceleration: parseFloat(quadraticAcceleration.toFixed(5)),
    n,
    interpretation,
  };
}

export interface QuantileSlopeResult {
  slope: number;
  intercept: number;
  n: number;
}

function solveLinear2x2(
  a00: number,
  a01: number,
  a11: number,
  b0: number,
  b1: number
): [number, number] | null {
  const det = a00 * a11 - a01 * a01;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  return [(a11 * b0 - a01 * b1) / det, (a00 * b1 - a01 * b0) / det];
}

export function calculateQuantileSlope(
  values: (number | null | undefined)[],
  timestamps: number[],
  tau: number
): QuantileSlopeResult {
  const len = Math.min(values.length, timestamps.length);
  const xsRaw: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < len; i++) {
    const y = values[i];
    const t = timestamps[i];
    if (typeof y === 'number' && Number.isFinite(y) && typeof t === 'number' && Number.isFinite(t)) {
      xsRaw.push(t);
      ys.push(y);
    }
  }

  const n = ys.length;
  if (n < 6) return { slope: 0, intercept: 0, n };

  const q = Number.isFinite(tau) ? Math.max(0.001, Math.min(0.999, tau)) : 0.5;
  const tMean = xsRaw.reduce((acc, v) => acc + v, 0) / n;
  const yMean = ys.reduce((acc, v) => acc + v, 0) / n;
  const xs = xsRaw.map((t) => t - tMean);

  let sxx = 0;
  let sxy = 0;
  let maxAbsX = 0;
  for (let i = 0; i < n; i++) {
    const x = xs[i];
    sxx += x * x;
    sxy += x * (ys[i] - yMean);
    const ax = Math.abs(x);
    if (ax > maxAbsX) maxAbsX = ax;
  }
  if (sxx < 1e-12) {
    return { slope: 0, intercept: parseFloat(yMean.toFixed(4)), n };
  }

  let slope = sxy / sxx;
  let intercept = yMean;

  let rss = 0;
  for (let i = 0; i < n; i++) {
    const r = ys[i] - (intercept + slope * xs[i]);
    rss += r * r;
  }
  const scale = Math.sqrt(rss / n);
  if (scale < 1e-10) {
    return {
      slope: parseFloat(slope.toFixed(4)),
      intercept: parseFloat((intercept - slope * tMean).toFixed(4)),
      n,
    };
  }

  const epsStart = Math.max(1e-6, 0.05 * scale);
  const epsEnd = Math.max(1e-6, 1e-4 * scale);
  const maxIter = 80;
  const tol = 1e-7 * Math.max(1, scale);

  for (let iter = 0; iter < maxIter; iter++) {
    const frac = Math.min(1, iter / 30);
    const eps = epsStart * Math.pow(epsEnd / epsStart, frac);

    let w00 = 0;
    let w01 = 0;
    let w11 = 0;
    let rhs0 = 0;
    let rhs1 = 0;

    for (let i = 0; i < n; i++) {
      const r = ys[i] - (intercept + slope * xs[i]);
      const asym = r >= 0 ? q : 1 - q;
      const w = asym / Math.max(Math.abs(r), eps);
      const x = xs[i];
      const wx = w * x;
      w00 += w;
      w01 += wx;
      w11 += wx * x;
      rhs0 += w * ys[i];
      rhs1 += wx * ys[i];
    }

    const solved = solveLinear2x2(w00, w01, w11, rhs0, rhs1);
    if (!solved) break;
    const [nextIntercept, nextSlope] = solved;
    const step = Math.abs(nextIntercept - intercept) + Math.abs(nextSlope - slope) * maxAbsX;
    intercept = nextIntercept;
    slope = nextSlope;
    if (iter >= 30 && step < tol) break;
  }

  return {
    slope: parseFloat(slope.toFixed(4)),
    intercept: parseFloat((intercept - slope * tMean).toFixed(4)),
    n,
  };
}

export interface WhiplashMetrics {
  q10Slope: number;
  q50Slope: number;
  q90Slope: number;
  spreadSlope: number;
  wetSeasonSlope: number | null;
  drySeasonSlope: number | null;
  wetMonths: number[];
  dryMonths: number[];
  isWhiplash: boolean;
  label: string;
  n: number;
}

export function calculateWhiplashMetrics(
  values: (number | null | undefined)[],
  dates: string[],
  timestamps?: number[]
): WhiplashMetrics {
  const len = Math.min(values.length, dates.length, timestamps ? timestamps.length : Infinity);
  const ts = timestamps ?? dates.slice(0, len).map(toDecimalYear);

  const q10 = calculateQuantileSlope(values.slice(0, len), ts.slice(0, len), 0.1);
  const q50 = calculateQuantileSlope(values.slice(0, len), ts.slice(0, len), 0.5);
  const q90 = calculateQuantileSlope(values.slice(0, len), ts.slice(0, len), 0.9);
  const spreadSlope = parseFloat((q90.slope - q10.slope).toFixed(4));

  const monthSums = new Float64Array(12);
  const monthCounts = new Int32Array(12);
  const parsedEntries: Array<{ month: number; date: string; value: number }> = [];

  for (let i = 0; i < len; i++) {
    const val = values[i];
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    const parsed = parseCalendarMonth(dates[i]);
    if (!parsed) continue;
    monthSums[parsed.month - 1] += val;
    monthCounts[parsed.month - 1] += 1;
    parsedEntries.push({ month: parsed.month, date: dates[i], value: val });
  }

  const rankedMonths: Array<{ month: number; mean: number }> = [];
  for (let m = 0; m < 12; m++) {
    if (monthCounts[m] > 0) {
      rankedMonths.push({ month: m + 1, mean: monthSums[m] / monthCounts[m] });
    }
  }
  rankedMonths.sort((a, b) => b.mean - a.mean);

  const seasonCount = Math.min(4, Math.floor(rankedMonths.length / 2));
  const wetMonths = rankedMonths
    .slice(0, seasonCount)
    .map((m) => m.month)
    .sort((a, b) => a - b);
  const dryMonths = rankedMonths
    .slice(rankedMonths.length - seasonCount)
    .map((m) => m.month)
    .sort((a, b) => a - b);

  const wetSet = new Set(wetMonths);
  const drySet = new Set(dryMonths);
  const wetDates: string[] = [];
  const wetValues: number[] = [];
  const dryDates: string[] = [];
  const dryValues: number[] = [];

  for (const entry of parsedEntries) {
    if (wetSet.has(entry.month)) {
      wetDates.push(entry.date);
      wetValues.push(entry.value);
    } else if (drySet.has(entry.month)) {
      dryDates.push(entry.date);
      dryValues.push(entry.value);
    }
  }

  const wetSeasonSlope = wetValues.length >= 12 ? calculateTheilSenSlope(wetValues, 1, wetDates).slope : null;
  const drySeasonSlope = dryValues.length >= 12 ? calculateTheilSenSlope(dryValues, 1, dryDates).slope : null;

  const tailDiverges = q90.slope > 0.05 && q10.slope < -0.05;
  const seasonDiverges =
    wetSeasonSlope !== null && drySeasonSlope !== null && wetSeasonSlope > 0.1 && drySeasonSlope < -0.1;
  const isWhiplash = tailDiverges || seasonDiverges;

  let label: string;
  if (q50.n < 6) {
    label = 'Insufficient data for distributional/seasonal divergence';
  } else if (tailDiverges && seasonDiverges) {
    label = 'Distributional & seasonal divergence (extremes and wet/dry seasons separating)';
  } else if (tailDiverges) {
    label = 'Distributional divergence (upper and lower quantiles separating)';
  } else if (seasonDiverges) {
    label = 'Seasonal divergence (wet-season rising while dry-season falls)';
  } else {
    label = 'No opposing distributional or seasonal divergence detected';
  }

  return {
    q10Slope: q10.slope,
    q50Slope: q50.slope,
    q90Slope: q90.slope,
    spreadSlope,
    wetSeasonSlope,
    drySeasonSlope,
    wetMonths,
    dryMonths,
    isWhiplash,
    label,
    n: q50.n,
  };
}

