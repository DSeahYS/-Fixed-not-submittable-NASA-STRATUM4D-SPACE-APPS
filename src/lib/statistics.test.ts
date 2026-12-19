import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  calculateTheilSenSlope,
  calculateMannKendallZ,
  calculateSeasonalMannKendall,
  calculateAR1OLSTTest,
  calculateLinearRegressionTTest,
  runFourTestConsensus,
  detectPettittChangePoint,
  applyBenjaminiHochbergFDR,
  calculatePairedNeweyWestHAC,
  computeWindowSensitivityMatrix,
  computeLaggedCorrelation,
  isolateSecularTrend,
  calculateObservationHorizon,
  toDecimalYear,
  removeSeasonalCycleByMonth,
  fitTrendRegimeBIC,
  calculateQuantileSlope,
  calculateWhiplashMetrics,
} from './statistics';

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makeNormalRng(seed: number): () => number {
  const rand = makeRng(seed);
  return () => {
    const u1 = Math.max(1e-12, rand());
    const u2 = rand();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
}

function generateMonthlyDates(startYear: number, startMonth: number, count: number): string[] {
  const dates: string[] = [];
  let y = startYear;
  let m = startMonth;
  for (let i = 0; i < count; i++) {
    dates.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return dates;
}

describe('calculateTheilSenSlope', () => {
  it('recovers exact slope and intercept on uniform linear data', () => {
    const n = 60;
    const series = Array.from({ length: n }, (_, i) => 5.0 + 2.0 * (i / 12));
    const res = calculateTheilSenSlope(series, 1);

    expect(res.slope).toBeCloseTo(2.0, 3);
    expect(res.intercept).toBeCloseTo(5.0, 3);
    expect(res.ciLow).toBeLessThanOrEqual(res.slope);
    expect(res.ciHigh).toBeGreaterThanOrEqual(res.slope);
  });

  it('handles irregular timestamps accurately', () => {
    const timestamps = ['2002-04', '2002-07', '2003-01', '2004-06', '2006-12', '2009-03', '2012-08'];
    const trueSlope = -1.5;
    const trueIntercept = 3010.0;
    const values = timestamps.map((ts) => trueSlope * toDecimalYear(ts) + trueIntercept);

    const res = calculateTheilSenSlope(values, 1, timestamps);

    expect(res.slope).toBeCloseTo(trueSlope, 3);
    expect(res.intercept).toBeCloseTo(trueIntercept, 1);
    expect(res.ciLow).toBeCloseTo(trueSlope, 3);
    expect(res.ciHigh).toBeCloseTo(trueSlope, 3);
  });

  it('recovers exact slope across a simulated 11-month 2017-2018 GRACE gap without interpolation', () => {
    const dates = generateMonthlyDates(2002, 4, 240);
    const gapSet = new Set([
      '2017-07', '2017-08', '2017-09', '2017-10', '2017-11', '2017-12',
      '2018-01', '2018-02', '2018-03', '2018-04', '2018-05',
    ]);
    const trueSlope = -1.25;
    const values: (number | null | undefined)[] = dates.map((d, idx) => {
      if (gapSet.has(d)) return idx % 2 === 0 ? null : Number.NaN;
      if (d === '2012-06') return undefined;
      return 10.0 + trueSlope * (toDecimalYear(d) - 2002);
    });

    const res = calculateTheilSenSlope(values, 1, dates);

    expect(res.slope).toBeCloseTo(trueSlope, 3);
    expect(res.ciLow).toBeCloseTo(trueSlope, 3);
    expect(res.ciHigh).toBeCloseTo(trueSlope, 3);
  });

  it('returns zeroed result when fewer than 3 finite points are present', () => {
    const res = calculateTheilSenSlope([null, 1.2, Number.NaN, 2.4, undefined], 1);
    expect(res).toEqual({ slope: 0, intercept: 0, ciLow: 0, ciHigh: 0 });
  });
});

describe('calculateMannKendallZ', () => {
  it('inflates variance, reduces |z|, raises p, and reduces nStar under Hamed-Rao for AR(1) series', () => {
    const randn = makeNormalRng(42);
    const n = 120;
    const rho = 0.85;
    const series: number[] = [];
    let noise = 0;
    for (let i = 0; i < n; i++) {
      noise = rho * noise + randn();
      series.push(noise + 0.04 * i);
    }

    const naive = calculateMannKendallZ(series, { naive: true, monthsPerStep: 1 });
    const hamedRao = calculateMannKendallZ(series, { monthsPerStep: 1 });

    expect(naive.s).toBe(hamedRao.s);
    expect(naive.nStar).toBe(n);
    expect(hamedRao.rho1).toBeGreaterThan(0.5);
    expect(hamedRao.varSStar).toBeGreaterThan(naive.varS);
    expect(hamedRao.nStar).toBeLessThan(naive.nStar);
    expect(Math.abs(hamedRao.z)).toBeLessThan(Math.abs(naive.z));
    expect(hamedRao.p).toBeGreaterThan(naive.p);
  });
});

describe('calculateSeasonalMannKendall', () => {
  it('detects monotonic trend across 12 calendar months despite strong seasonal cycle', () => {
    const dates = generateMonthlyDates(2005, 1, 120);
    const values = dates.map((d, i) => {
      const month = (i % 12) + 1;
      const seasonal = 12.0 * Math.sin((2 * Math.PI * (month - 1)) / 12);
      const trend = 0.5 * (toDecimalYear(d) - 2005);
      return seasonal + trend;
    });

    const res = calculateSeasonalMannKendall(dates, values);

    expect(res.seasonsUsed).toBe(12);
    expect(res.s).toBeGreaterThan(0);
    expect(res.z).toBeGreaterThan(3);
    expect(res.p).toBeLessThan(0.001);
  });

  it('handles null-gapped series and reports seasonsUsed accurately', () => {
    const dates = generateMonthlyDates(2008, 1, 96);
    const values: (number | null)[] = dates.map((d, i) => {
      if (d.startsWith('2011-') && i % 12 < 11) return null;
      if (i % 12 === 6) return null; // Drop July completely -> 11 seasons used
      const month = (i % 12) + 1;
      return 8.0 * Math.cos((2 * Math.PI * month) / 12) - 0.6 * (toDecimalYear(d) - 2008);
    });

    const res = calculateSeasonalMannKendall(dates, values);

    expect(res.seasonsUsed).toBe(11);
    expect(res.s).toBeLessThan(0);
    expect(res.z).toBeLessThan(-3);
    expect(res.p).toBeLessThan(0.005);
  });
});

describe('calculateAR1OLSTTest', () => {
  it('reduces effective sample size and inflates standard error compared to uncorrelated OLS', () => {
    const randn = makeNormalRng(108);
    const n = 120;
    const years = Array.from({ length: n }, (_, i) => 2005 + i / 12);
    let err = 0;
    const values = years.map((y) => {
      err = 0.8 * err + 0.5 * randn();
      return 0.4 * (y - 2005) + err;
    });

    const ols = calculateLinearRegressionTTest(years, values);
    const ar1 = calculateAR1OLSTTest(years, values);

    expect(ar1.slope).toBeCloseTo(ols.slope, 3);
    expect(ar1.rho1).toBeGreaterThan(0.4);
    expect(ar1.nEff).toBeLessThan(n);
    expect(ar1.se).toBeGreaterThan(ols.se);
    expect(Math.abs(ar1.t)).toBeLessThan(Math.abs(ols.tStat));
    expect(ar1.p).toBeGreaterThan(ols.pValue);
  });
});

describe('runFourTestConsensus', () => {
  it('returns AGREE_SIGNIFICANT when all four tests reject the null', () => {
    const dates = generateMonthlyDates(2003, 1, 180);
    const values = dates.map((d, i) => {
      const m = i % 12;
      return 2.0 * Math.sin((2 * Math.PI * m) / 12) + 0.8 * (toDecimalYear(d) - 2003);
    });

    const res = runFourTestConsensus(dates, values);

    expect(res.consensus).toBe('AGREE_SIGNIFICANT');
    expect(res.methodsDisagree).toBe(false);
    expect(res.mkOriginal.p).toBeLessThan(0.05);
    expect(res.mkHamedRao.p).toBeLessThan(0.05);
    expect(res.mkSeasonal.p).toBeLessThan(0.05);
    expect(res.olsAr1.p).toBeLessThan(0.05);
  });

  it('returns AGREE_NOT_SIGNIFICANT on stationary zero-trend oscillations', () => {
    const randn = makeNormalRng(77);
    const dates = generateMonthlyDates(2010, 1, 96);
    const values = dates.map((_, i) => 4.0 * Math.sin((2 * Math.PI * (i % 12)) / 12) + 0.5 * randn());

    const res = runFourTestConsensus(dates, values);

    expect(res.consensus).toBe('AGREE_NOT_SIGNIFICANT');
    expect(res.methodsDisagree).toBe(false);
    expect(res.mkOriginal.p).toBeGreaterThanOrEqual(0.05);
    expect(res.mkHamedRao.p).toBeGreaterThanOrEqual(0.05);
    expect(res.mkSeasonal.p).toBeGreaterThanOrEqual(0.05);
    expect(res.olsAr1.p).toBeGreaterThanOrEqual(0.05);
  });

  it('returns METHODS_DISAGREE when naive and corrected/seasonal tests split', () => {
    const randn = makeNormalRng(19);
    const dates = generateMonthlyDates(2005, 1, 120);
    // Strong seasonality + very gentle linear drift: seasonal MK detects it across months,
    // while un-deseasonalized tests are masked by large seasonal variance.
    const values = dates.map((d, i) => {
      const seasonal = 25.0 * Math.sin((2 * Math.PI * (i % 12)) / 12);
      const gentleDrift = 0.08 * (toDecimalYear(d) - 2005);
      return seasonal + gentleDrift + 0.02 * randn();
    });

    const res = runFourTestConsensus(dates, values);

    expect(res.consensus).toBe('METHODS_DISAGREE');
    expect(res.methodsDisagree).toBe(true);
    const sigFlags = [res.mkOriginal.p < 0.05, res.mkHamedRao.p < 0.05, res.mkSeasonal.p < 0.05, res.olsAr1.p < 0.05];
    expect(sigFlags.some(Boolean)).toBe(true);
    expect(sigFlags.every(Boolean)).toBe(false);
  });
});

describe('detectPettittChangePoint', () => {
  it('recovers the exact step-change breakpoint year with p < 0.05', () => {
    const years = Array.from({ length: 20 }, (_, i) => 2002 + i);
    // Regime 1: 2002..2011 (10 points at 1.0); Regime 2: 2012..2021 (10 points at -8.0)
    // Max |U| occurs at t = 9 -> years[9] = 2011 (boundary before 2012 shift)
    const values = years.map((y) => (y <= 2011 ? 1.0 : -8.0));

    const res = detectPettittChangePoint(values, years);

    expect(res.breakpointYear).toBe(2011);
    expect(res.pValue).toBeLessThan(0.05);
    expect(res.isSignificantShift).toBe(true);
  });

  it('reports no significant shift on a flat constant series', () => {
    const years = Array.from({ length: 12 }, (_, i) => 2010 + i);
    const values = years.map(() => 3.5);

    const res = detectPettittChangePoint(values, years);

    expect(res.pValue).toBe(1);
    expect(res.isSignificantShift).toBe(false);
  });

  it('reduces false positives on high-AR(1) monthly noise via annual-mean aggregation while detecting real monthly shifts', () => {
    const dates = generateMonthlyDates(2002, 1, 240); // 20 years monthly
    // Test across 10 independent high-AR(1) stationary seeds (rho = 0.85, zero trend/shift)
    let annualFalsePositives = 0;
    for (let seed = 10; seed < 20; seed++) {
      const randn = makeNormalRng(seed);
      const noisy: number[] = [];
      let x = 0;
      for (let i = 0; i < dates.length; i++) {
        x = 0.85 * x + randn();
        noisy.push(x);
      }
      const res = detectPettittChangePoint(dates, noisy);
      if (res.pValue < 0.05) annualFalsePositives += 1;
    }
    expect(annualFalsePositives).toBeLessThanOrEqual(2);

    // Real regime shift in 2012 on monthly series is still detected accurately
    const randnShift = makeNormalRng(404);
    const shifted = dates.map((d) => {
      const yr = toDecimalYear(d);
      return (yr < 2012 ? 2.0 : -4.0) + 0.3 * randnShift();
    });
    const shiftRes = detectPettittChangePoint(dates, shifted);
    expect(shiftRes.breakpointYear).toBe(2011);
    expect(shiftRes.pValue).toBeLessThan(0.05);
    expect(shiftRes.isSignificantShift).toBe(true);
  });
});

describe('removeSeasonalCycleByMonth', () => {
  it('strips exact 12-month seasonal cycle while preserving nulls and overall mean', () => {
    const dates = generateMonthlyDates(2005, 1, 60);
    const raw: (number | null)[] = dates.map((_, i) => {
      if (i === 14 || i === 33) return null;
      const m = i % 12;
      return 12.0 + 8.0 * Math.sin((2 * Math.PI * m) / 12);
    });

    const deseas = removeSeasonalCycleByMonth(dates, raw);
    expect(deseas).toHaveLength(60);
    expect(deseas[14]).toBeNull();
    expect(deseas[33]).toBeNull();

    const valid = deseas.filter((v): v is number => v !== null);
    const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
    for (const v of valid) {
      expect(v).toBeCloseTo(mean, 2);
    }
  });
});

describe('fitTrendRegimeBIC', () => {
  it('distinguishes null, linear, step, and quadratic trajectories via BIC', () => {
    const dates = generateMonthlyDates(2002, 1, 240); // 20 years
    const randn = makeNormalRng(909);

    const stationary = dates.map(() => 0.8 * randn());
    const nullRes = fitTrendRegimeBIC(dates, stationary);
    expect(nullRes).not.toBeNull();
    expect(nullRes!.bestModel).toBe('null');

    const linear = dates.map((d) => 1.2 * (toDecimalYear(d) - 2002) + 0.1 * randn());
    const linearRes = fitTrendRegimeBIC(dates, linear);
    expect(linearRes).not.toBeNull();
    expect(linearRes!.bestModel).toBe('linear');
    expect(linearRes!.linearSlope).toBeCloseTo(1.2, 1);

    const step = dates.map((d) => (toDecimalYear(d) < 2012 ? 3.0 : -5.0) + 0.1 * randn());
    const stepRes = fitTrendRegimeBIC(dates, step);
    expect(stepRes).not.toBeNull();
    expect(stepRes!.bestModel).toBe('step');
    expect(stepRes!.stepYear).toBeGreaterThanOrEqual(2011);
    expect(stepRes!.stepYear).toBeLessThanOrEqual(2012);

    const quad = dates.map((d) => {
      const dt = toDecimalYear(d) - 2012;
      return 0.15 * dt * dt + 0.1 * randn();
    });
    const quadRes = fitTrendRegimeBIC(dates, quad);
    expect(quadRes).not.toBeNull();
    expect(quadRes!.bestModel).toBe('quadratic');
    expect(quadRes!.quadraticAcceleration).toBeGreaterThan(0.2);

    expect(fitTrendRegimeBIC(dates.slice(0, 5), [1, 2, 3, 4, 5])).toBeNull();
  });
});

describe('applyBenjaminiHochbergFDR', () => {
  it('enforces step-up monotonicity, clamps q <= 1, and supports both overloads', () => {
    const pValues = [0.25, 0.008, 0.041, 0.001, 0.039];
    const qValues = applyBenjaminiHochbergFDR(pValues);

    // Sorted order:
    // rank 1: 0.001 * 5/1 = 0.005
    // rank 2: 0.008 * 5/2 = 0.020
    // rank 3: 0.039 * 5/3 = 0.065 -> clamped down to rank 4's 0.05125
    // rank 4: 0.041 * 5/4 = 0.05125
    // rank 5: 0.250 * 5/5 = 0.250
    expect(qValues[3]).toBeCloseTo(0.005, 6);
    expect(qValues[1]).toBeCloseTo(0.02, 6);
    expect(qValues[4]).toBeCloseTo(0.05125, 6);
    expect(qValues[2]).toBeCloseTo(0.05125, 6);
    expect(qValues[0]).toBeCloseTo(0.25, 6);

    for (let i = 0; i < pValues.length; i++) {
      expect(qValues[i]).toBeGreaterThanOrEqual(pValues[i]);
      expect(qValues[i]).toBeLessThanOrEqual(1.0);
    }

    const sortedByP = pValues
      .map((p, idx) => ({ p, q: qValues[idx] }))
      .sort((a, b) => a.p - b.p);
    for (let i = 1; i < sortedByP.length; i++) {
      expect(sortedByP[i].q).toBeGreaterThanOrEqual(sortedByP[i - 1].q);
    }

    const flags = applyBenjaminiHochbergFDR(pValues, 0.05);
    expect(flags).toEqual([false, true, false, true, false]);
  });

  it('handles empty arrays cleanly', () => {
    expect(applyBenjaminiHochbergFDR([])).toEqual([]);
    expect(applyBenjaminiHochbergFDR([], 0.05)).toEqual([]);
  });
});

describe('calculatePairedNeweyWestHAC', () => {
  it('detects significant slope difference under AR(1) noise with valid 95% HAC CI', () => {
    const randn = makeNormalRng(314);
    const dates = generateMonthlyDates(2005, 1, 180);
    let eA = 0;
    let eB = 0;
    const valuesA = dates.map((d) => {
      eA = 0.7 * eA + 0.4 * randn();
      return 0.5 * (toDecimalYear(d) - 2005) + eA;
    });
    const valuesB = dates.map((d) => {
      eB = 0.7 * eB + 0.4 * randn();
      return -0.3 * (toDecimalYear(d) - 2005) + eB;
    });

    const res = calculatePairedNeweyWestHAC(dates, valuesA, dates, valuesB);

    expect(res.nMatched).toBe(180);
    expect(res.deltaBeta).toBeGreaterThan(0.6);
    expect(res.deltaBeta).toBeLessThan(1.0);
    expect(res.ciLow).toBeLessThan(res.deltaBeta);
    expect(res.ciHigh).toBeGreaterThan(res.deltaBeta);
    expect(res.ciLow).toBeGreaterThan(0);
    expect(res.pValue).toBeLessThan(0.05);
    expect(res.significant).toBe(true);
  });

  it('returns significant=false on an equal-slope control with AR(1) noise', () => {
    const randn = makeNormalRng(271);
    const dates = generateMonthlyDates(2005, 1, 180);
    let eA = 0;
    let eB = 0;
    const valuesA = dates.map((d) => {
      eA = 0.6 * eA + 0.5 * randn();
      return 0.25 * (toDecimalYear(d) - 2005) + eA;
    });
    const valuesB = dates.map((d) => {
      eB = 0.6 * eB + 0.5 * randn();
      return 0.25 * (toDecimalYear(d) - 2005) + eB;
    });

    const res = calculatePairedNeweyWestHAC(dates, valuesA, dates, valuesB);

    expect(res.nMatched).toBe(180);
    expect(res.significant).toBe(false);
    expect(res.pValue).toBeGreaterThanOrEqual(0.05);
    expect(res.ciLow).toBeLessThanOrEqual(0);
    expect(res.ciHigh).toBeGreaterThanOrEqual(0);
  });
});

describe('computeWindowSensitivityMatrix', () => {
  it('computes a 3x3 sensitivity matrix with accurate window slicing and n counts', () => {
    const dates = generateMonthlyDates(2002, 1, 25 * 12); // 2002-01..2026-12
    const values = dates.map((d) => {
      const yr = toDecimalYear(d);
      // Flat through 2007, then steep decline from 2008 onward
      return yr < 2008 ? 0.0 : -1.5 * (yr - 2008);
    });

    const matrix = computeWindowSensitivityMatrix(dates, values, [2002, 2005, 2008], [2020, 2023, 2026]);

    expect(matrix).toHaveLength(9);

    const cell2002To2020 = matrix.find((c) => c.startYear === 2002 && c.endYear === 2020)!;
    const cell2008To2026 = matrix.find((c) => c.startYear === 2008 && c.endYear === 2026)!;
    const cell2002To2026 = matrix.find((c) => c.startYear === 2002 && c.endYear === 2026)!;

    expect(cell2002To2020.n).toBe(19 * 12);
    expect(cell2008To2026.n).toBe(19 * 12);
    expect(cell2002To2026.n).toBe(25 * 12);

    expect(cell2008To2026.slope).toBeCloseTo(-1.5, 2);
    expect(cell2008To2026.slope).toBeLessThan(cell2002To2020.slope);
    expect(cell2008To2026.significant).toBe(true);
    expect(cell2008To2026.pHamedRao).toBeLessThan(0.05);
  });
});

describe('computeLaggedCorrelation, isolateSecularTrend, and calculateObservationHorizon', () => {
  it('recovers exact lag in months across an 11-month null gap without shifting', () => {
    const n = 120;
    const indexSeries = Array.from(
      { length: n },
      (_, t) => Math.sin((2 * Math.PI * t) / 19) + 0.5 * Math.cos((2 * Math.PI * t) / 31)
    );
    const basinSeries: (number | null)[] = Array.from({ length: n }, (_, t) => {
      if (t >= 55 && t <= 65) return null; // 11-month GRACE-like gap
      return t >= 3 ? 2.2 * indexSeries[t - 3] : 0;
    });

    const res = computeLaggedCorrelation(basinSeries, indexSeries, 12, 1);

    expect(res.optimalLagSteps).toBe(3);
    expect(res.optimalLag).toBe(3);
    expect(res.maxR).toBeGreaterThan(0.95);
  });

  it('preserves null entries across gaps and leading lag indices in isolateSecularTrend', () => {
    const n = 60;
    const indexValues: (number | null)[] = Array.from({ length: n }, (_, t) =>
      t === 20 ? null : Math.sin((2 * Math.PI * t) / 14)
    );
    const basinValues: (number | null)[] = Array.from({ length: n }, (_, t) => {
      if (t >= 30 && t <= 40) return null; // 11-month null gap
      if (t < 3 || indexValues[t - 3] === null) return 0.5;
      return 1.8 * (indexValues[t - 3] as number) + 0.02 * t;
    });

    const { cyclicalComponent, residualSeries } = isolateSecularTrend(basinValues, indexValues, 3);

    expect(cyclicalComponent).toHaveLength(n);
    expect(residualSeries).toHaveLength(n);

    // Leading t < lag must be null
    for (let t = 0; t < 3; t++) {
      expect(cyclicalComponent[t]).toBeNull();
      expect(residualSeries[t]).toBeNull();
    }

    // Basin gap t = 30..40 must stay null
    for (let t = 30; t <= 40; t++) {
      expect(cyclicalComponent[t]).toBeNull();
      expect(residualSeries[t]).toBeNull();
    }

    // Index gap at idxT = 20 -> t = 23 must be null
    expect(cyclicalComponent[23]).toBeNull();
    expect(residualSeries[23]).toBeNull();

    // Valid point outside gaps should be finite
    expect(typeof cyclicalComponent[15]).toBe('number');
    expect(typeof residualSeries[15]).toBe('number');
  });

  it('uses monthsPerStep = 1 and validSampleCount in calculateObservationHorizon instead of halving', () => {
    const monthly = calculateObservationHorizon(294, 2026, 0.25, 2.0, 0, true, 1);
    const bimonthly = calculateObservationHorizon(294, 2026, 0.25, 2.0, 0, true, 2);
    const explicitValid = calculateObservationHorizon(294, 2026, 0.25, 2.0, 0, true, 1, 260);
    const defaults = calculateObservationHorizon(Number.NaN, 0, 2.0, 0.5, 0, true, 1);

    expect(monthly.currentNStar).toBe(294);
    expect(bimonthly.currentNStar).toBe(147);
    expect(explicitValid.currentNStar).toBe(260);
    expect(defaults.currentMonths).toBe(294);
    expect(defaults.targetYear).toBe(2026);
  });
});

describe('Python stats_engine.py parity', () => {
  const dates = generateMonthlyDates(2005, 1, 120);

  const seriesA: (number | null)[] = [];
  let errA = 0;
  for (let i = 0; i < 120; i++) {
    errA = 0.88 * errA + 0.35 * Math.sin(i * 0.37) + 0.25 * Math.cos(i * 0.19);
    const seasonalA = 0.8 * Math.sin((2 * Math.PI * (i % 12)) / 12);
    seriesA.push(i >= 50 && i <= 60 ? null : 10.0 - 0.12 * (i / 12) + seasonalA + errA);
  }

  const seriesB: (number | null)[] = [];
  let errB = 0;
  for (let i = 0; i < 120; i++) {
    errB = 0.8 * errB + 0.4 * Math.cos(i * 0.41) - 0.25 * Math.sin(i * 0.23);
    const seasonalB = 0.7 * Math.cos((2 * Math.PI * (i % 12)) / 12);
    seriesB.push(i >= 52 && i <= 58 ? null : 4.0 + 0.08 * (i / 12) + seasonalB + errB);
  }

  it('matches theil_sen_elapsed on a 120-month gapped AR(1) sinusoidal series', () => {
    const res = calculateTheilSenSlope(seriesA, 1, dates);
    expect(res.slope).toBeCloseTo(-0.1762284877509121, 4);
    expect(res.intercept).toBeCloseTo(363.73088884378785, 4);
    expect(res.ciLow).toBeCloseTo(-0.26465611023572855, 4);
    expect(res.ciHigh).toBeCloseTo(-0.08599393642001107, 4);
  });

  it('matches mann_kendall_original (naive) on a 120-month gapped AR(1) sinusoidal series', () => {
    const res = calculateMannKendallZ(seriesA, { naive: true, monthsPerStep: 1, timestamps: dates });
    expect(res.s).toBe(-1396);
    expect(res.varS).toBeCloseTo(145842.0, 4);
    expect(res.z).toBeCloseTo(-3.6528589420688116, 2);
    expect(res.p).toBeCloseTo(0.0002593367093070387, 4);
    expect(res.nStar).toBe(109);
  });

  it('matches mann_kendall_hamed_rao on a 120-month gapped AR(1) sinusoidal series', () => {
    const res = calculateMannKendallZ(seriesA, { monthsPerStep: 1, timestamps: dates });
    expect(res.s).toBe(-1396);
    expect(res.varS).toBeCloseTo(145842.0, 4);
    expect(res.varSStar).toBeCloseTo(493583.98780116864, 2);
    expect(res.nStar).toBe(Math.round(32.20683489109401));
    expect(res.rho1).toBeCloseTo(0.9240179573512908, 3);
    expect(res.z).toBeCloseTo(-1.9856087427671936, 2);
    expect(res.p).toBeCloseTo(0.047076784929847036, 4);
  });

  it('matches mann_kendall_seasonal on a 120-month gapped AR(1) sinusoidal series', () => {
    const res = calculateSeasonalMannKendall(dates, seriesA);
    expect(res.s).toBe(-99);
    expect(res.z).toBeCloseTo(-2.906336146716907, 2);
    expect(res.p).toBeCloseTo(0.003656883662865934, 4);
    expect(res.seasonsUsed).toBe(12);
  });

  it('matches paired_newey_west_hac across two 120-month gapped series', () => {
    const res = calculatePairedNeweyWestHAC(dates, seriesA, dates, seriesB);
    expect(res.nMatched).toBe(109);
    expect(res.deltaBeta).toBeCloseTo(-0.27402697720913816, 4);
    expect(res.se).toBeCloseTo(0.09720588132264198, 4);
    expect(res.tStat).toBeCloseTo(-2.8190370117585632, 3);
    expect(res.pValue).toBeCloseTo(0.0057399678992831, 4);
    expect(res.ciLow).toBeCloseTo(-0.4667262998264154, 4);
    expect(res.ciHigh).toBeCloseTo(-0.08132765459186092, 4);
  });

  it('defaults monthsPerStep to 1 when omitted', () => {
    const n = 60;
    const series = Array.from({ length: n }, (_, i) => 2.0 + 1.5 * (i / 12));
    const senDefault = calculateTheilSenSlope(series);
    const senMonthly = calculateTheilSenSlope(series, 1);
    expect(senDefault).toEqual(senMonthly);
    expect(senDefault.slope).toBeCloseTo(1.5, 3);

    const mkDefault = calculateMannKendallZ(series);
    const mkMonthly = calculateMannKendallZ(series, { monthsPerStep: 1 });
    expect(mkDefault).toEqual(mkMonthly);
  });

  it('matches shared pipeline/fixtures/stats_parity_golden.json across real basins and synthetic cases', () => {
    interface GoldenCase {
      name: string;
      dates: string[];
      values: (number | null)[];
      expected: {
        theil_sen_elapsed: { slope: number; intercept: number; ci_low: number; ci_high: number };
        mann_kendall_original: { s: number; var_s: number; z: number; p: number };
        mann_kendall_hamed_rao: {
          s: number;
          var_s: number;
          var_s_star: number;
          n_star: number;
          rho1: number;
          z: number;
          p: number;
        };
        mann_kendall_seasonal: { s: number; z: number; p: number };
        ols_ar1_ttest: { slope: number; se: number; t: number; p: number; rho1: number; n_eff: number };
        pettitt_test: { breakpoint_year: number; p_value: number };
      };
    }

    const fixturePath = resolve(process.cwd(), 'pipeline/fixtures/stats_parity_golden.json');
    const fixture = JSON.parse(readFileSync(fixturePath, 'utf-8')) as {
      cases: GoldenCase[];
      benjamini_hochberg: { p_values: number[]; expected_q_values: number[] };
    };

    expect(fixture.cases.length).toBeGreaterThanOrEqual(5);

    for (const c of fixture.cases) {
      const years = c.dates.map(toDecimalYear);
      const sen = calculateTheilSenSlope(c.values, 1, c.dates);
      expect(sen.slope, `${c.name} sen.slope`).toBeCloseTo(c.expected.theil_sen_elapsed.slope, 3);
      expect(sen.ciLow, `${c.name} sen.ciLow`).toBeCloseTo(c.expected.theil_sen_elapsed.ci_low, 3);
      expect(sen.ciHigh, `${c.name} sen.ciHigh`).toBeCloseTo(c.expected.theil_sen_elapsed.ci_high, 3);

      const mkOrig = calculateMannKendallZ(c.values, { naive: true, timestamps: c.dates });
      expect(mkOrig.s, `${c.name} mkOrig.s`).toBe(c.expected.mann_kendall_original.s);
      expect(mkOrig.varS, `${c.name} mkOrig.varS`).toBeCloseTo(c.expected.mann_kendall_original.var_s, 1);
      expect(mkOrig.z, `${c.name} mkOrig.z`).toBeCloseTo(c.expected.mann_kendall_original.z, 2);
      expect(mkOrig.p, `${c.name} mkOrig.p`).toBeCloseTo(c.expected.mann_kendall_original.p, 3);

      const mkHr = calculateMannKendallZ(c.values, { timestamps: c.dates });
      expect(mkHr.s, `${c.name} mkHr.s`).toBe(c.expected.mann_kendall_hamed_rao.s);
      expect(mkHr.rho1, `${c.name} mkHr.rho1`).toBeCloseTo(c.expected.mann_kendall_hamed_rao.rho1, 2);
      expect(mkHr.varSStar, `${c.name} mkHr.varSStar`).toBeCloseTo(c.expected.mann_kendall_hamed_rao.var_s_star, 0);
      expect(Math.abs(mkHr.nStar - c.expected.mann_kendall_hamed_rao.n_star), `${c.name} mkHr.nStar`).toBeLessThanOrEqual(1);
      expect(mkHr.z, `${c.name} mkHr.z`).toBeCloseTo(c.expected.mann_kendall_hamed_rao.z, 2);
      expect(mkHr.p, `${c.name} mkHr.p`).toBeCloseTo(c.expected.mann_kendall_hamed_rao.p, 3);

      const mkSeas = calculateSeasonalMannKendall(c.dates, c.values);
      expect(mkSeas.s, `${c.name} mkSeas.s`).toBe(c.expected.mann_kendall_seasonal.s);
      expect(mkSeas.z, `${c.name} mkSeas.z`).toBeCloseTo(c.expected.mann_kendall_seasonal.z, 2);
      expect(mkSeas.p, `${c.name} mkSeas.p`).toBeCloseTo(c.expected.mann_kendall_seasonal.p, 3);

      const ols = calculateAR1OLSTTest(years, c.values);
      expect(ols.slope, `${c.name} ols.slope`).toBeCloseTo(c.expected.ols_ar1_ttest.slope, 3);
      expect(ols.rho1, `${c.name} ols.rho1`).toBeCloseTo(c.expected.ols_ar1_ttest.rho1, 2);
      expect(Math.abs(ols.nEff - c.expected.ols_ar1_ttest.n_eff), `${c.name} ols.nEff`).toBeLessThanOrEqual(1.5);
      expect(ols.se, `${c.name} ols.se`).toBeCloseTo(c.expected.ols_ar1_ttest.se, 3);
      expect(ols.p, `${c.name} ols.p`).toBeCloseTo(c.expected.ols_ar1_ttest.p, 2);

      const pettitt = detectPettittChangePoint(c.dates, c.values);
      expect(pettitt.breakpointYear, `${c.name} pettitt.bp`).toBe(c.expected.pettitt_test.breakpoint_year);
      expect(pettitt.pValue, `${c.name} pettitt.p`).toBeCloseTo(c.expected.pettitt_test.p_value, 3);
    }

    const qVals = applyBenjaminiHochbergFDR(fixture.benjamini_hochberg.p_values);
    expect(qVals.length).toBe(fixture.benjamini_hochberg.expected_q_values.length);
    for (let i = 0; i < qVals.length; i++) {
      expect(qVals[i]).toBeCloseTo(fixture.benjamini_hochberg.expected_q_values[i], 6);
    }
  });
});

describe('calculateQuantileSlope and calculateWhiplashMetrics', () => {
  it('returns zeroed slope and count when fewer than 6 finite pairs exist', () => {
    const res = calculateQuantileSlope([1, null, 2, Number.NaN, 3, 4, 5], [2001, 2002, 2003, 2004, 2005, 2006, 2007], 0.5);
    expect(res).toEqual({ slope: 0, intercept: 0, n: 5 });
  });

  it('captures diverging upper/lower tails on a heteroscedastic zero-median series', () => {
    const n = 240;
    const timestamps = Array.from({ length: n }, (_, i) => 2002 + i / 12);
    const values = timestamps.map((t, i) => {
      const dt = t - 2002;
      const spread = 0.25 + 0.15 * dt;
      // Symmetric 5-point cycle across {-1.5, -0.75, 0, +0.75, +1.5}
      const level = ((i % 5) - 2) * 0.75;
      return spread * level;
    });

    const q10 = calculateQuantileSlope(values, timestamps, 0.1);
    const q50 = calculateQuantileSlope(values, timestamps, 0.5);
    const q90 = calculateQuantileSlope(values, timestamps, 0.9);

    expect(q10.n).toBe(n);
    expect(q90.slope).toBeGreaterThan(0.15);
    expect(q10.slope).toBeLessThan(-0.15);
    expect(Math.abs(q50.slope)).toBeLessThan(0.03);
  });

  it('detects wet-season rising and dry-season falling trends in calculateWhiplashMetrics', () => {
    const dates = generateMonthlyDates(2002, 1, 240);
    const wetSet = new Set([1, 2, 3, 4]);
    const drySet = new Set([7, 8, 9, 10]);
    const values = dates.map((d) => {
      const year = toDecimalYear(d);
      const month = Number(d.slice(5, 7));
      const dt = year - 2002;
      if (wetSet.has(month)) return 10 + 0.35 * dt;
      if (drySet.has(month)) return -10 - 0.35 * dt;
      return 0;
    });

    const res = calculateWhiplashMetrics(values, dates);

    expect(res.wetMonths).toEqual([1, 2, 3, 4]);
    expect(res.dryMonths).toEqual([7, 8, 9, 10]);
    expect(res.wetSeasonSlope).not.toBeNull();
    expect(res.drySeasonSlope).not.toBeNull();
    expect(res.wetSeasonSlope!).toBeCloseTo(0.35, 2);
    expect(res.drySeasonSlope!).toBeCloseTo(-0.35, 2);
    expect(res.q90Slope).toBeGreaterThan(0.2);
    expect(res.q10Slope).toBeLessThan(-0.2);
    expect(res.spreadSlope).toBeCloseTo(res.q90Slope - res.q10Slope, 4);
    expect(res.isWhiplash).toBe(true);
    expect(res.label.toLowerCase()).toContain('divergence');
  });

  it('leaves seasonal slopes null when fewer than 12 observations exist per season subset', () => {
    const dates = generateMonthlyDates(2020, 1, 24);
    const values = dates.map((_, i) => Math.sin((2 * Math.PI * (i % 12)) / 12));
    const res = calculateWhiplashMetrics(values, dates);

    expect(res.wetSeasonSlope).toBeNull();
    expect(res.drySeasonSlope).toBeNull();
    expect(res.wetMonths).toHaveLength(4);
    expect(res.dryMonths).toHaveLength(4);
    expect(res.isWhiplash).toBe(false);
  });
});
