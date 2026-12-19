/**
 * NASA POWER REST API Client & 42-Year Temporal Trend Analyzer (1984–2025)
 * Evaluates T2M, PRECTOTCORR, GWETROOT, and ALLSKY_SFC_SW_DWN
 * Performs Theil-Sen Robust Slope, Naive MK vs Hamed-Rao Variance Inflation Correction,
 * Signal-to-Noise Ratio (SNR), and Time of Emergence (ToE).
 */

import {
  calculateTheilSenSlope,
  calculateMannKendallZ,
  calculateTimeOfEmergence,
  applyBenjaminiHochbergFDR,
} from './statistics';

export type ScientificVerdict = 'SIGNIFICANT_TREND' | 'RED_NOISE_ILLUSION' | 'INTERNAL_VARIABILITY';

export interface VariableTrend {
  variable: string;
  name: string;
  unit: string;
  theilSenRate: number;
  theilSenRateUnit: string;
  naiveP: number;
  hamedRaoPStar: number;
  effectiveSampleSize: number;
  snr: number;
  toeYear: number | null;
  verdict: ScientificVerdict;
  verdictDescription: string;
  zScore: number;
  rho1: number;
  sampleMonths: number;
  fdrQ?: number;
}

export interface SolarSpliceDiagnostic {
  pre2001MeanWm2: number | null;
  post2001MeanWm2: number | null;
  stepOffsetWm2: number | null;
  pre2001Slope: number | null;
  post2001Slope: number | null;
  fullSlope: number | null;
  pre2001Months: number;
  post2001Months: number;
  spliceWarning: boolean;
  reason: string;
}

export type VariableTrendResult = VariableTrend;

export interface NasaPowerFetchOptions {
  allowSyntheticFallback?: boolean;
  retryDelayMs?: number;
  bypassCache?: boolean;
  allBasins?: any[];
}

export class NasaPowerUnavailableError extends Error {
  public readonly lat: number;
  public readonly lon: number;
  public readonly causeDetail: string;

  constructor(lat: number, lon: number, causeDetail: string) {
    super(`NASA POWER unavailable at [${lat.toFixed(2)}, ${lon.toFixed(2)}]: ${causeDetail}`);
    this.name = 'NasaPowerUnavailableError';
    this.lat = lat;
    this.lon = lon;
    this.causeDetail = causeDetail;
  }
}

const NASA_POWER_CACHE_PREFIX = 'stratum4d_power_v2_';
const NASA_POWER_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const NASA_POWER_TIMEOUT_MS = 10000;
const NASA_POWER_MAX_RETRIES = 2;

function getCacheKey(lat: number, lon: number): string {
  const rLatRaw = Math.round(lat * 4) / 4;
  const rLonRaw = Math.round(lon * 4) / 4;
  const rLat = (rLatRaw === 0 ? 0 : rLatRaw).toFixed(2);
  const rLon = (rLonRaw === 0 ? 0 : rLonRaw).toFixed(2);
  return `${NASA_POWER_CACHE_PREFIX}${rLat}_${rLon}`;
}

function readCachedProbe(lat: number, lon: number): LiveProbeData | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const key = getCacheKey(lat, lon);
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { cachedAt?: string; data?: LiveProbeData };
    if (!parsed?.cachedAt || !parsed?.data || parsed.data.isFallback) return null;
    const ageMs = Date.now() - Date.parse(parsed.cachedAt);
    if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > NASA_POWER_CACHE_TTL_MS) {
      localStorage.removeItem(key);
      return null;
    }
    return {
      ...parsed.data,
      fromCache: true,
      cachedAt: parsed.cachedAt,
    };
  } catch {
    return null;
  }
}

function writeCachedProbe(lat: number, lon: number, data: LiveProbeData): string | undefined {
  if (data.isFallback) return undefined;
  const cachedAt = new Date().toISOString();
  try {
    if (typeof localStorage === 'undefined') return cachedAt;
    localStorage.setItem(getCacheKey(lat, lon), JSON.stringify({ cachedAt, data }));
  } catch {
    return cachedAt;
  }
  return cachedAt;
}

export function clearNasaPowerCache(lat?: number, lon?: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (typeof lat === 'number' && Number.isFinite(lat) && typeof lon === 'number' && Number.isFinite(lon)) {
      localStorage.removeItem(getCacheKey(lat, lon));
      return;
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(NASA_POWER_CACHE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    return;
  }
}

export interface LiveProbeData {
  lat: number;
  lon: number;
  sampleYears: number;
  startYear: number;
  endYear: number;
  t2m: VariableTrend;
  prectotcorr: VariableTrend;
  gwetroot: VariableTrend;
  allsky: VariableTrend;
  rh2m: VariableTrend;
  ws10m: VariableTrend;
  evptrns: VariableTrend;
  ts?: VariableTrendResult;
  rankedVariables: VariableTrend[];
  plainEnglishTakeaway: string;
  marineEvap?: VariableTrend;
  solarSpliceCheck?: SolarSpliceDiagnostic;
  isOcean?: boolean;
  isFallback: boolean;
  fallbackReason?: string;
  fromCache?: boolean;
  cachedAt?: string;
}

export type MonthlyEntry = { date: string; value: number | null };

function parseEntryYearMonth(dateStr: string): { year: number; month: number } | null {
  const s = dateStr.trim();
  const dash = s.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
  if (dash) {
    const year = Number(dash[1]);
    const month = Number(dash[2]);
    if (month >= 1 && month <= 12) return { year, month };
  }
  const compact = s.match(/^(\d{4})(\d{2})$/);
  if (compact) {
    const year = Number(compact[1]);
    const month = Number(compact[2]);
    if (month >= 1 && month <= 12) return { year, month };
  }
  return null;
}

export function deseasonalizeMonthlyEntries(
  entries: MonthlyEntry[]
): Array<{ date: string; year: number; value: number | null }> {
  const monthSums = new Float64Array(12);
  const monthCounts = new Uint32Array(12);
  const parsedList: Array<{ date: string; year: number; monthIdx: number; value: number | null }> = [];

  for (const entry of entries) {
    const ym = parseEntryYearMonth(entry.date);
    if (!ym) continue;
    const monthIdx = ym.month - 1;
    const decYear = ym.year + monthIdx / 12;
    const val = typeof entry.value === 'number' && Number.isFinite(entry.value) ? entry.value : null;
    if (val !== null) {
      monthSums[monthIdx] += val;
      monthCounts[monthIdx] += 1;
    }
    parsedList.push({ date: entry.date, year: decYear, monthIdx, value: val });
  }

  const monthMeans = new Float64Array(12);
  for (let m = 0; m < 12; m++) {
    monthMeans[m] = monthCounts[m] > 0 ? monthSums[m] / monthCounts[m] : 0;
  }

  return parsedList.map((item) => ({
    date: item.date,
    year: item.year,
    value: item.value !== null ? item.value - monthMeans[item.monthIdx] : null,
  }));
}

/**
 * Detects the 2001 GEWEX SRB -> CERES SYN1deg instrument splice in NASA POWER
 * ALLSKY_SFC_SW_DWN monthly irradiance records.
 */
export function computeSolarSpliceCheck(series: MonthlyEntry[]): SolarSpliceDiagnostic {
  const preRaw: number[] = [];
  const postRaw: number[] = [];

  for (const entry of series) {
    if (typeof entry.value !== 'number' || !Number.isFinite(entry.value)) continue;
    const ym = parseEntryYearMonth(entry.date);
    if (!ym) continue;
    if (ym.year < 2001) {
      preRaw.push(entry.value);
    } else {
      postRaw.push(entry.value);
    }
  }

  const pre2001Months = preRaw.length;
  const post2001Months = postRaw.length;

  const pre2001MeanWm2 =
    pre2001Months > 0
      ? parseFloat((preRaw.reduce((a, b) => a + b, 0) / pre2001Months).toFixed(2))
      : null;
  const post2001MeanWm2 =
    post2001Months > 0
      ? parseFloat((postRaw.reduce((a, b) => a + b, 0) / post2001Months).toFixed(2))
      : null;
  const stepOffsetWm2 =
    pre2001MeanWm2 !== null && post2001MeanWm2 !== null
      ? parseFloat((post2001MeanWm2 - pre2001MeanWm2).toFixed(2))
      : null;

  const deseasonalized = deseasonalizeMonthlyEntries(series)
    .filter(
      (e): e is { date: string; year: number; value: number } =>
        typeof e.value === 'number' && Number.isFinite(e.value) && Number.isFinite(e.year)
    )
    .sort((a, b) => a.year - b.year);

  const preDeseas = deseasonalized.filter((e) => e.year < 2001);
  const postDeseas = deseasonalized.filter((e) => e.year >= 2001);

  const calcDecadeSlope = (pts: Array<{ year: number; value: number }>): number | null => {
    if (pts.length < 12) return null;
    const sen = calculateTheilSenSlope(
      pts.map((p) => p.value),
      1,
      pts.map((p) => p.year)
    );
    return parseFloat((sen.slope * 10).toFixed(3));
  };

  const pre2001Slope = calcDecadeSlope(preDeseas);
  const post2001Slope = calcDecadeSlope(postDeseas);
  const fullSlope = calcDecadeSlope(deseasonalized);

  let spliceWarning = false;
  let reason = 'No 2001 GEWEX SRB -> CERES SYN1deg discontinuity detected.';

  if (pre2001Months >= 24 && post2001Months >= 24) {
    const stepFlag = stepOffsetWm2 !== null && Math.abs(stepOffsetWm2) > 4.0;
    const slopeDivergence =
      pre2001Slope !== null && post2001Slope !== null && fullSlope !== null
        ? Math.max(Math.abs(pre2001Slope - fullSlope), Math.abs(post2001Slope - fullSlope))
        : 0;
    const slopeFlag = slopeDivergence > 2.5;

    if (stepFlag || slopeFlag) {
      spliceWarning = true;
      const parts: string[] = [];
      if (stepFlag && stepOffsetWm2 !== null) {
        parts.push(
          `mean step offset ${stepOffsetWm2 >= 0 ? '+' : ''}${stepOffsetWm2.toFixed(2)} W/m² across 2001`
        );
      }
      if (slopeFlag && pre2001Slope !== null && post2001Slope !== null && fullSlope !== null) {
        parts.push(
          `pre-2001 (${pre2001Slope.toFixed(2)}) and post-2001 (${post2001Slope.toFixed(2)}) slopes diverge from full-record slope (${fullSlope.toFixed(2)} W/m²/dec)`
        );
      }
      reason = `Potential 2001 GEWEX SRB -> CERES SYN1deg product splice: ${parts.join('; ')}.`;
    }
  } else {
    reason = 'Insufficient pre-2001 or post-2001 coverage (< 24 months each) to evaluate 2001 product splice.';
  }

  return {
    pre2001MeanWm2,
    post2001MeanWm2,
    stepOffsetWm2,
    pre2001Slope,
    post2001Slope,
    fullSlope,
    pre2001Months,
    post2001Months,
    spliceWarning,
    reason,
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

export function deseasonalizeMonthlySeries(values: number[]): number[] {
  const n = values.length;
  const monthSums = new Float64Array(12);
  const monthCounts = new Uint32Array(12);
  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const m = i % 12;
    monthSums[m] += v;
    monthCounts[m] += 1;
  }
  const monthMeans = new Float64Array(12);
  for (let m = 0; m < 12; m++) {
    monthMeans[m] = monthCounts[m] > 0 ? monthSums[m] / monthCounts[m] : 0;
  }
  return values.map((v, i) => (typeof v === 'number' && Number.isFinite(v) ? v - monthMeans[i % 12] : NaN));
}

export function analyzeVariableTrend(
  input: MonthlyEntry[] | number[],
  variable: string,
  name: string,
  unit: string,
  rateMultiplier: number,
  rateUnit: string
): VariableTrend {
  const isEntryArray =
    input.length > 0 && typeof input[0] === 'object' && input[0] !== null;

  let validPairs: Array<{ year: number; val: number }>;
  if (isEntryArray) {
    const deseasonalized = deseasonalizeMonthlyEntries(input as MonthlyEntry[]);
    validPairs = deseasonalized
      .filter(
        (e): e is { date: string; year: number; value: number } =>
          typeof e.value === 'number' && Number.isFinite(e.value) && Number.isFinite(e.year)
      )
      .map((e) => ({ year: e.year, val: e.value }));
    validPairs.sort((a, b) => a.year - b.year);
  } else {
    const anomalies = deseasonalizeMonthlySeries(input as number[]);
    validPairs = anomalies
      .map((val, i) => ({ year: 1984 + i / 12, val }))
      .filter((p) => Number.isFinite(p.val));
  }

  const n = validPairs.length;
  if (n < 12) {
    return {
      variable,
      name,
      unit,
      theilSenRate: 0,
      theilSenRateUnit: rateUnit,
      naiveP: 1.0,
      hamedRaoPStar: 1.0,
      effectiveSampleSize: n,
      snr: 0,
      toeYear: null,
      verdict: 'INTERNAL_VARIABILITY',
      verdictDescription: 'Insufficient temporal observations.',
      zScore: 0,
      rho1: 0,
      sampleMonths: n,
    };
  }

  const validYears = validPairs.map((p) => p.year);
  const validVals = validPairs.map((p) => p.val);

  // 2. Theil-Sen Robust Median Slope on deseasonalized anomalies
  const sen = calculateTheilSenSlope(validVals, 1, validYears);
  const theilSenRate = parseFloat((sen.slope * rateMultiplier).toFixed(2));

  // 3. Detrended residuals using meanYear and sen.slope * (validYears[i] - meanYear)
  const meanVal = validVals.reduce((a, b) => a + b, 0) / n;
  const meanYear = validYears.reduce((a, b) => a + b, 0) / n;
  let sumResSq = 0;
  for (let i = 0; i < n; i++) {
    const fitted = meanVal + sen.slope * (validYears[i] - meanYear);
    const res = validVals[i] - fitted;
    sumResSq += res * res;
  }
  const stdRes = Math.sqrt(sumResSq / n);
  const spanYears = Math.max(n / 12.0, validYears[n - 1] - validYears[0]);
  const totalChange = Math.abs(sen.slope * spanYears);
  const snr = stdRes > 1e-6 ? parseFloat((totalChange / stdRes).toFixed(2)) : 0;

  // 4. Hamed-Rao Autocorrelation-Corrected Mann-Kendall Test
  const hrResult = calculateMannKendallZ(validVals, {
    monthsPerStep: 1,
    timestamps: validYears,
  });
  const hamedRaoPStar = hrResult.p;
  const zScore = hrResult.z;
  const rho1 = hrResult.rho1;
  const effectiveSampleSize = hrResult.nStar;

  // 6. Naive Mann-Kendall test without AR(1) variance inflation
  const varSNaive = hrResult.varS;
  let zNaive = 0;
  if (hrResult.s > 0) zNaive = (hrResult.s - 1) / Math.sqrt(varSNaive);
  else if (hrResult.s < 0) zNaive = (hrResult.s + 1) / Math.sqrt(varSNaive);
  const naiveP = parseFloat((2 * (1 - normalCdf(Math.abs(zNaive)))).toFixed(5));

  // 7. Time of Emergence (ToE) - annual rate passed because validYears is in decimal years
  const toeYear = calculateTimeOfEmergence(validVals, validYears, sen.slope);

  // 8. Scientific Verdict Determination
  let verdict: ScientificVerdict = 'INTERNAL_VARIABILITY';
  let verdictDescription = 'No significant trend';

  if (hamedRaoPStar < 0.05) {
    verdict = 'SIGNIFICANT_TREND';
    verdictDescription = 'Significant trend (Hamed-Rao corrected p* < 0.05)';
  } else if (naiveP < 0.05 && hamedRaoPStar >= 0.05) {
    verdict = 'RED_NOISE_ILLUSION';
    verdictDescription = 'Autocorrelation warning: the uncorrected test gives p < 0.05, but the trend is not significant after the Hamed-Rao correction';
  } else {
    verdict = 'INTERNAL_VARIABILITY';
    verdictDescription = 'No significant trend; the changes are within natural variability';
  }

  return {
    variable,
    name,
    unit,
    theilSenRate,
    theilSenRateUnit: rateUnit,
    naiveP,
    hamedRaoPStar,
    effectiveSampleSize,
    snr,
    toeYear,
    verdict,
    verdictDescription,
    zScore,
    rho1,
    sampleMonths: validVals.length,
  };
}

/**
 * Calculates Great-Circle distance in km via Haversine formula
 */
function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return 6371.0088 * c;
}

/**
 * Generates physically consistent synthetic climatology for fallback
 * Optionally anchored to nearest empirical basin dynamics
 */
function finalizeSevenVariableProbe(trends: VariableTrend[]): {
  rankedVariables: VariableTrend[];
  plainEnglishTakeaway: string;
} {
  const pValues = trends.map((t) => t.hamedRaoPStar);
  const qValues = applyBenjaminiHochbergFDR(pValues);
  trends.forEach((t, idx) => {
    t.fdrQ = parseFloat(qValues[idx].toFixed(5));
  });

  const rankedVariables = [...trends].sort((a, b) => {
    const aSig = (a.fdrQ ?? 1) < 0.05 ? 0 : 1;
    const bSig = (b.fdrQ ?? 1) < 0.05 ? 0 : 1;
    if (aSig !== bSig) return aSig - bSig;
    return Math.abs(b.zScore) - Math.abs(a.zScore);
  });

  const sigVars = rankedVariables.filter((v) => (v.fdrQ ?? 1) < 0.05);
  let plainEnglishTakeaway: string;
  if (sigVars.length === 0) {
    const top = rankedVariables[0];
    plainEnglishTakeaway = `Across 1984–2025, none of the 7 atmospheric/land variables show a statistically significant trend after FDR correction (strongest signal: ${top.name}, q = ${(top.fdrQ ?? 1).toFixed(3)}).`;
  } else {
    const lead = sigVars[0];
    const dir = lead.theilSenRate >= 0 ? 'increasing' : 'decreasing';
    const sign = lead.theilSenRate >= 0 ? '+' : '';
    const qText = (lead.fdrQ ?? 0) < 0.001 ? '<0.001' : (lead.fdrQ ?? 0).toFixed(3);
    plainEnglishTakeaway = `Across 1984–2025, ${sigVars.length} of 7 variables shifted significantly after FDR correction, led by ${dir} ${lead.name} (${sign}${lead.theilSenRate} ${lead.theilSenRateUnit}, q = ${qText}).`;
  }

  return { rankedVariables, plainEnglishTakeaway };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateFallbackSeries(
  lat: number,
  lon: number,
  nearestBasin?: any
): {
  t2m: number[];
  precip: number[];
  soil: number[];
  rh2m: number[];
  ws10m: number[];
  allsky: number[];
  evptrns: number[];
} {
  const qLat = Math.round((lat + 90) * 100);
  const qLon = Math.round((lon + 180) * 100);
  const seed = ((qLat * 73856093) ^ (qLon * 19349663)) >>> 0;
  const rand = mulberry32(seed);

  const months = 504; // Jan 1984 to Dec 2025 (42 years * 12 months)
  const t2m: number[] = new Array(months);
  const precip: number[] = new Array(months);
  const soil: number[] = new Array(months);
  const rh2m: number[] = new Array(months);
  const ws10m: number[] = new Array(months);
  const allsky: number[] = new Array(months);
  const evptrns: number[] = new Array(months);

  const basinSlope = nearestBasin?.properties?.theil_sen_slope ?? 0;
  const baseTemp = 28 - Math.abs(lat) * 0.55;
  const tempWarmingDecade = 0.28 + (lat > 40 ? 0.22 : 0.08);
  const seasonalAmp = Math.max(2, Math.abs(lat) * 0.35);

  let ar1Temp = 0;
  let ar1Precip = 0;

  for (let m = 0; m < months; m++) {
    const yrFrac = m / 12;
    const monthOfYr = m % 12;
    const season = Math.sin(((monthOfYr - 3) / 12) * Math.PI * 2);

    ar1Temp = 0.65 * ar1Temp + (rand() - 0.5) * 1.2;
    t2m[m] = baseTemp + (tempWarmingDecade * yrFrac) / 10 + season * seasonalAmp + ar1Temp;

    ar1Precip = 0.45 * ar1Precip + (rand() - 0.5) * 1.5;
    const precipTrendEffect = basinSlope * yrFrac * 0.05;
    const baseP = Math.max(0.2, 2.5 + Math.cos(lat * 0.05) * 2.0 + season * 1.2 + ar1Precip + precipTrendEffect);
    precip[m] = baseP;

    const soilBase = 0.45 + (basinSlope < -0.5 ? -0.08 : basinSlope > 0.5 ? 0.08 : 0);
    const s = Math.max(0.05, Math.min(0.95, soilBase + (baseP - 2.5) * 0.12 - (yrFrac * 0.02) / 10));
    soil[m] = s;

    rh2m[m] = Math.max(15, Math.min(98, 65 - (t2m[m] - baseTemp) * 0.8 + (baseP - 2.5) * 3.5));
    ws10m[m] = Math.max(0.5, 3.8 + Math.sin(lat * 0.06) * 1.5 + season * 0.7 + (rand() - 0.5) * 0.6);

    const sunFlux = Math.max(60, 210 * Math.cos((lat * Math.PI) / 180) + season * 45);
    allsky[m] = sunFlux;

    evptrns[m] = Math.max(0.2, (sunFlux / 25) * s * (1 + (t2m[m] - baseTemp) * 0.03));
  }

  return { t2m, precip, soil, rh2m, ws10m, allsky, evptrns };
}

/**
 * Builds deterministic fallback LiveProbeData using nearest-basin benchmark
 */
export function generateBenchmarkFallback(
  lat: number,
  lon: number,
  allBasins?: any[],
  fallbackReason?: string
): LiveProbeData {
  let nearestBasin: any = null;
  let minDistance = Infinity;

  if (allBasins && Array.isArray(allBasins) && allBasins.length > 0) {
    for (const b of allBasins) {
      const c = b?.properties?.centroid;
      if (c && typeof c[0] === 'number' && typeof c[1] === 'number') {
        const dist = haversineDistanceKm(lat, lon, c[1], c[0]);
        if (dist < minDistance) {
          minDistance = dist;
          nearestBasin = b;
        }
      }
    }
  }

  const isOcean = !nearestBasin || minDistance > 350;
  const fallback = generateFallbackSeries(lat, lon, nearestBasin);

  let gwetrootTrend: VariableTrend;
  let marineEvapTrend: VariableTrend | undefined;

  if (!isOcean) {
    gwetrootTrend = analyzeVariableTrend(fallback.soil, 'GWETROOT', 'Root Soil Wetness', 'fraction', 10.0, '/decade');
  } else {
    const marineEvapSeries = fallback.t2m.map((t, idx) => {
      const es = 0.61078 * Math.exp((17.27 * t) / (t + 237.3));
      const vpd = es * (1 - 0.78);
      const solarFlux = fallback.allsky[idx] ?? 180;
      const pRate = fallback.precip[idx] ?? 2.5;
      const evapDemand = Math.max(0.1, vpd * 3.4 + (solarFlux / 150) * 0.45 - pRate * 0.04);
      return parseFloat(evapDemand.toFixed(3));
    });
    marineEvapTrend = analyzeVariableTrend(
      marineEvapSeries,
      'EVAP_MARINE',
      'Marine Evaporative Demand (VPD)',
      'mm/day',
      10.0,
      '(mm/day)/decade'
    );
    gwetrootTrend = marineEvapTrend;
  }

  const t2m = analyzeVariableTrend(fallback.t2m, 'T2M', 'Temperature', '°C', 10.0, '°C/decade');
  const prectotcorr = analyzeVariableTrend(fallback.precip, 'PRECTOTCORR', 'Precipitation', 'mm/day', 10.0, '(mm/day)/decade');
  const rh2m = analyzeVariableTrend(fallback.rh2m, 'RH2M', 'Relative Humidity', '%', 10.0, '%/decade');
  const ws10m = analyzeVariableTrend(fallback.ws10m, 'WS10M', '10m Wind Speed', 'm/s', 10.0, '(m/s)/decade');
  const allsky = analyzeVariableTrend(fallback.allsky, 'ALLSKY_SFC_SW_DWN', 'Solar Insolation', 'W/m²', 10.0, 'W/m²/decade');
  const evptrns = analyzeVariableTrend(fallback.evptrns, 'EVPTRNS', 'Evapotranspiration Flux', 'MJ/m²/day', 10.0, '(MJ/m²/day)/decade');
  const tsSeries = fallback.t2m.map((v, idx) => v + (isOcean ? 0.35 : 0.65) + 0.15 * Math.sin((idx / 12) * Math.PI * 2));
  const ts = analyzeVariableTrend(tsSeries, 'TS', 'Earth Skin Temp (SST proxy)', '°C', 10.0, '°C/decade');

  const { rankedVariables, plainEnglishTakeaway } = finalizeSevenVariableProbe([
    t2m,
    prectotcorr,
    gwetrootTrend,
    rh2m,
    ws10m,
    allsky,
    evptrns,
  ]);

  return {
    lat,
    lon,
    sampleYears: 42,
    startYear: 1984,
    endYear: 2025,
    t2m,
    prectotcorr,
    gwetroot: gwetrootTrend,
    allsky,
    rh2m,
    ws10m,
    evptrns,
    ts,
    rankedVariables,
    plainEnglishTakeaway,
    marineEvap: marineEvapTrend,
    isOcean,
    isFallback: true,
    fallbackReason: fallbackReason ?? 'NASA POWER live telemetry unavailable; showing nearest-basin benchmark',
  };
}

/**
 * Fetches 42-year monthly time series from NASA POWER API (1984–2025) including TS skin temp,
 * with 10s timeout, exponential backoff retries on 429/5xx/network errors, and 7-day localStorage cache.
 * Throws NasaPowerUnavailableError unless `options.allowSyntheticFallback` is explicitly true.
 */
export async function fetchNasaPowerPointWithFallback(
  lat: number,
  lon: number,
  options?: NasaPowerFetchOptions
): Promise<LiveProbeData> {
  const allowSyntheticFallback = options?.allowSyntheticFallback ?? false;
  const retryDelayMs = options?.retryDelayMs ?? 400;
  const bypassCache = options?.bypassCache ?? false;

  if (!bypassCache) {
    const cached = readCachedProbe(lat, lon);
    if (cached) return cached;
  }

  const endpoint = `https://power.larc.nasa.gov/api/temporal/monthly/point?parameters=T2M,PRECTOTCORR,GWETROOT,RH2M,WS10M,ALLSKY_SFC_SW_DWN,EVPTRNS,TS&community=AG&longitude=${lon.toFixed(4)}&latitude=${lat.toFixed(4)}&start=1984&end=2025&format=JSON`;

  let lastReason = 'Unknown NASA POWER error';
  for (let attempt = 0; attempt <= NASA_POWER_MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), NASA_POWER_TIMEOUT_MS);
    let retryable = false;

    try {
      const res = await fetch(endpoint, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (res.status === 429) {
        lastReason = 'NASA POWER API rate limit (HTTP 429)';
        retryable = true;
      } else if (res.status >= 500) {
        lastReason = `NASA POWER API server error (HTTP ${res.status})`;
        retryable = true;
      } else if (!res.ok) {
        lastReason = `HTTP ${res.status}`;
        retryable = false;
      } else {
        const data = await res.json();
        const params = data?.properties?.parameter;
        if (!params) throw new Error('Malformed parameters in NASA response');

        const t2mObj = params.T2M || {};
        const precipObj = params.PRECTOTCORR || {};
        const soilObj = params.GWETROOT || {};
        const rhObj = params.RH2M || {};
        const wsObj = params.WS10M || {};
        const allskyObj = params.ALLSKY_SFC_SW_DWN || {};
        const evpObj = params.EVPTRNS || {};
        const tsObj = params.TS || {};

        const sortedMonths = Object.keys(t2mObj)
          .filter((m) => /^\d{6}$/.test(m) && !m.endsWith('13'))
          .filter((m) => {
            const mo = Number(m.slice(4, 6));
            return mo >= 1 && mo <= 12;
          })
          .sort();

        const t2mEntries: MonthlyEntry[] = [];
        const precipEntries: MonthlyEntry[] = [];
        const soilEntries: MonthlyEntry[] = [];
        const rhEntries: MonthlyEntry[] = [];
        const wsEntries: MonthlyEntry[] = [];
        const allskyEntries: MonthlyEntry[] = [];
        const evpEntries: MonthlyEntry[] = [];
        const tsEntries: MonthlyEntry[] = [];

        let validT2mCount = 0;
        let validSoilCount = 0;
        let validTsCount = 0;

        for (const m of sortedMonths) {
          const t = t2mObj[m];
          const p = precipObj[m];
          const s = soilObj[m];
          const rh = rhObj[m];
          const ws = wsObj[m];
          const a = allskyObj[m];
          const evp = evpObj[m];
          const tsRaw = tsObj[m];

          const tVal = typeof t === 'number' && Number.isFinite(t) && t !== -999 && t > -90 && t < 100 ? t : null;
          const pVal = typeof p === 'number' && Number.isFinite(p) && p !== -999 && p >= 0 && p < 1000 ? p : null;
          const sVal = typeof s === 'number' && Number.isFinite(s) && s !== -999 && s >= 0 && s <= 1.0 ? s : null;
          const rhVal = typeof rh === 'number' && Number.isFinite(rh) && rh !== -999 && rh >= 0 && rh <= 100 ? rh : null;
          const wsVal = typeof ws === 'number' && Number.isFinite(ws) && ws !== -999 && ws >= 0 && ws < 150 ? ws : null;
          const aVal = typeof a === 'number' && Number.isFinite(a) && a !== -999 && a >= 0 && a < 1500 ? a : null;
          const evpVal = typeof evp === 'number' && Number.isFinite(evp) && evp !== -999 && evp >= 0 && evp < 500 ? evp : null;
          const tsVal = typeof tsRaw === 'number' && Number.isFinite(tsRaw) && tsRaw !== -999 && tsRaw > -90 && tsRaw < 100 ? tsRaw : null;

          if (tVal !== null) validT2mCount++;
          if (sVal !== null) validSoilCount++;
          if (tsVal !== null) validTsCount++;

          t2mEntries.push({ date: m, value: tVal });
          precipEntries.push({ date: m, value: pVal });
          soilEntries.push({ date: m, value: sVal });
          rhEntries.push({ date: m, value: rhVal });
          wsEntries.push({ date: m, value: wsVal });
          allskyEntries.push({ date: m, value: aVal });
          evpEntries.push({ date: m, value: evpVal });
          tsEntries.push({ date: m, value: tsVal });
        }

        if (validT2mCount < 24) throw new Error('Insufficient temporal observations');

        const isOcean = validSoilCount < 24;
        let gwetrootTrend: VariableTrend;
        let marineEvapTrend: VariableTrend | undefined;

        if (!isOcean) {
          gwetrootTrend = analyzeVariableTrend(soilEntries, 'GWETROOT', 'Root Soil Wetness', 'fraction', 10.0, '/decade');
        } else {
          const marineEvapEntries: MonthlyEntry[] = sortedMonths.map((date, idx) => {
            const t = t2mEntries[idx].value;
            if (t === null) {
              return { date, value: null };
            }
            const es = 0.61078 * Math.exp((17.27 * t) / (t + 237.3));
            const rhVal = rhEntries[idx].value;
            const rhFrac = rhVal !== null ? rhVal / 100 : 0.78;
            const vpd = es * (1 - rhFrac);
            const solarFlux = allskyEntries[idx].value ?? 180;
            const pRate = precipEntries[idx].value ?? 2.5;
            const evapDemand = Math.max(0.1, vpd * 3.4 + (solarFlux / 150) * 0.45 - pRate * 0.04);
            return { date, value: parseFloat(evapDemand.toFixed(3)) };
          });

          marineEvapTrend = analyzeVariableTrend(
            marineEvapEntries,
            'EVAP_MARINE',
            'Marine Evaporative Demand (VPD)',
            'mm/day',
            10.0,
            '(mm/day)/decade'
          );
          gwetrootTrend = marineEvapTrend;
        }

        const t2m = analyzeVariableTrend(t2mEntries, 'T2M', 'Temperature', '°C', 10.0, '°C/decade');
        const prectotcorr = analyzeVariableTrend(precipEntries, 'PRECTOTCORR', 'Precipitation', 'mm/day', 10.0, '(mm/day)/decade');
        const rh2m = analyzeVariableTrend(rhEntries, 'RH2M', 'Relative Humidity', '%', 10.0, '%/decade');
        const ws10m = analyzeVariableTrend(wsEntries, 'WS10M', '10m Wind Speed', 'm/s', 10.0, '(m/s)/decade');
        const allsky = analyzeVariableTrend(allskyEntries, 'ALLSKY_SFC_SW_DWN', 'Solar Insolation', 'W/m²', 10.0, 'W/m²/decade');
        const evptrns = analyzeVariableTrend(evpEntries, 'EVPTRNS', 'Evapotranspiration Flux', 'MJ/m²/day', 10.0, '(MJ/m²/day)/decade');
        const tsTrend = validTsCount >= 12
          ? analyzeVariableTrend(tsEntries, 'TS', 'Earth Skin Temp (SST proxy)', '°C', 10.0, '°C/decade')
          : undefined;

        const { rankedVariables, plainEnglishTakeaway } = finalizeSevenVariableProbe([
          t2m,
          prectotcorr,
          gwetrootTrend,
          rh2m,
          ws10m,
          allsky,
          evptrns,
        ]);

        const solarSpliceCheck = computeSolarSpliceCheck(allskyEntries);

        const startYear = Number(sortedMonths[0].slice(0, 4)) || 1984;
        const endYear = Number(sortedMonths[sortedMonths.length - 1].slice(0, 4)) || 2025;

        const liveResult: LiveProbeData = {
          lat,
          lon,
          sampleYears: Math.round(validT2mCount / 12),
          startYear,
          endYear,
          t2m,
          prectotcorr,
          gwetroot: gwetrootTrend,
          allsky,
          rh2m,
          ws10m,
          evptrns,
          ...(tsTrend ? { ts: tsTrend } : {}),
          rankedVariables,
          plainEnglishTakeaway,
          marineEvap: marineEvapTrend,
          solarSpliceCheck,
          isOcean,
          isFallback: false,
          fromCache: false,
        };
        const cachedAt = writeCachedProbe(lat, lon, liveResult);
        if (cachedAt) liveResult.cachedAt = cachedAt;
        return liveResult;
      }
    } catch (err: any) {
      clearTimeout(timeoutId);
      const isAbort = err?.name === 'AbortError';
      const msg = String(err?.message || err);
      lastReason = isAbort
        ? `NASA POWER API ${NASA_POWER_TIMEOUT_MS}ms timeout`
        : `NASA POWER API error (${msg})`;
      retryable = isAbort || !/Malformed parameters|Insufficient temporal observations/.test(msg);
    }

    if (!retryable || attempt === NASA_POWER_MAX_RETRIES) {
      break;
    }
    const delay = retryDelayMs * Math.pow(2, attempt);
    if (delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  if (allowSyntheticFallback) {
    return generateBenchmarkFallback(lat, lon, options?.allBasins, lastReason);
  }
  throw new NasaPowerUnavailableError(lat, lon, lastReason);
}

/**
 * Fetches 42-year monthly time series from NASA POWER API (1984–2025).
 */
export async function fetchLiveNasaTimeSeries(
  lat: number,
  lon: number,
  options?: NasaPowerFetchOptions
): Promise<LiveProbeData> {
  return fetchNasaPowerPointWithFallback(lat, lon, options);
}
