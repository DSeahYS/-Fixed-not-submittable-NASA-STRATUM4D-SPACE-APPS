import { describe, it, expect } from 'vitest';
import { computeWaterBalanceResidual } from './waterBalance';

function makeDates(startYear: number, count: number): string[] {
  const out: string[] = [];
  let y = startYear;
  let m = 1;
  for (let i = 0; i < count; i++) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

describe('computeWaterBalanceResidual', () => {
  it('closes water balance within uncertainty when GRACE matches P - ET - Q', () => {
    const dates = makeDates(2010, 60);
    // P = 3.0 mm/day = 9.13125 cm/mo, ET = 60 mm/mo = 6.0 cm/mo, Q = 31.3125 mm/mo = 3.13125 cm/mo -> net = 0
    const precip = dates.map(() => 3.0);
    const evap_lis = dates.map(() => 60.0);
    const runoff = dates.map(() => 31.3125);
    const raw = dates.map((_, i) => 0.01 * Math.sin(i));

    const res = computeWaterBalanceResidual({ dates, raw, precip, evap_lis, runoff });

    expect(res.nMonths).toBe(60);
    expect(res.precipSource).toBe('precip');
    expect(res.etSource).toBe('evap_lis');
    expect(res.runoffAvailable).toBe(true);
    expect(res.fluxSlopeCmYr).toBeCloseTo(0, 2);
    expect(res.residualSlopeCmYr).toBeCloseTo(0, 2);
    expect(res.exceedsUncertainty).toBe(false);
    expect(res.attribution).toBe('within_uncertainty');
  });

  it('flags quantified_overdraft_signal when GRACE falls faster than P - ET - Q beyond uncertainty', () => {
    const dates = makeDates(2010, 72);
    const precip = dates.map(() => 2.0);
    const evap_lis = dates.map(() => 40.0);
    const runoff = dates.map(() => 2.0 * 30.4375 - 40.0);
    const raw = dates.map((_, i) => -2.2 * (i / 12));

    const res = computeWaterBalanceResidual({
      dates,
      raw,
      precip,
      evap_lis,
      runoff,
      graceSlopeCiLow: -2.4,
      graceSlopeCiHigh: -2.0,
    });

    expect(res.fluxSlopeCmYr).toBeCloseTo(0, 2);
    expect(res.graceSlopeCmYr).toBeCloseTo(-2.2, 2);
    expect(res.residualSlopeCmYr).toBeCloseTo(-2.2, 2);
    expect(res.graceCiHalfWidthCmYr).toBeCloseTo(0.2, 3);
    expect(res.sigmaFluxCmYr).toBe(0.25);
    expect(res.exceedsUncertainty).toBe(true);
    expect(res.attribution).toBe('quantified_overdraft_signal');
  });

  it('falls back to evptrns with lambda = 2.45 MJ/kg and flags unobserved runoff explicitly', () => {
    const dates = makeDates(2012, 48);
    // 2.45 MJ/m2/day -> 1 mm/day = 30.4375 mm/mo = 3.04375 cm/mo
    const precip = dates.map(() => 1.0);
    const evptrns = dates.map(() => 2.45);
    const raw = dates.map(() => 0);

    const res = computeWaterBalanceResidual({ dates, raw, precip, evptrns });

    expect(res.etSource).toBe('evptrns');
    expect(res.runoffAvailable).toBe(false);
    expect(res.residualSlopeCmYr).toBeCloseTo(0, 2);
    expect(res.attribution).toBe('within_uncertainty');
    expect(res.notes.some((n) => n.includes('Runoff Q unobserved (missing)'))).toBe(true);
    expect(res.notes.some((n) => n.includes('2.45'))).toBe(true);
  });

  it('centers ET and Q when paired with zero-mean precip_anom in mm/month', () => {
    const dates = makeDates(2010, 60);
    const precip_anom = dates.map((_, i) => (i % 2 === 0 ? 10 : -10));
    const evap_lis = dates.map(() => 80);
    const runoff = dates.map(() => 20);
    const raw = dates.map((_, i) => -1.5 * (i / 12));

    const res = computeWaterBalanceResidual({ dates, raw, precip_anom, evap_lis, runoff });

    expect(res.precipSource).toBe('precip_anom');
    expect(res.fluxSlopeCmYr).toBeCloseTo(0, 1);
    expect(res.residualSlopeCmYr).toBeCloseTo(-1.5, 1);
    expect(res.attribution).toBe('quantified_overdraft_signal');
    expect(res.notes.some((n) => n.includes('mean-centered'))).toBe(true);
  });

  it('returns insufficient_data when fewer than 24 overlapping months exist', () => {
    const dates = makeDates(2020, 12);
    const res = computeWaterBalanceResidual({
      dates,
      raw: dates.map(() => 0),
      precip: dates.map(() => 2),
      evap_lis: dates.map(() => 30),
    });

    expect(res.attribution).toBe('insufficient_data');
    expect(res.exceedsUncertainty).toBe(false);
    expect(res.nMonths).toBe(0);
  });
});
