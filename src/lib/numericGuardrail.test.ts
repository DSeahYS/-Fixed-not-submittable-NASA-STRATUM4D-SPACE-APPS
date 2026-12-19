import { describe, it, expect } from 'vitest';
import {
  buildAllowedNumbersFromBasin,
  buildProvenanceChips,
  verifyNumericClaims,
} from './numericGuardrail';

describe('numericGuardrail', () => {
  const sampleBasinProps = {
    basin_id: 'BASIN_CALIFORNIA_CV',
    basin_name: 'California Central Valley Basin',
    source_dataset: 'GRACE JPL RL06.3 CRI',
    area_sqkm: 150000,
    theil_sen_slope: -0.71,
    theil_sen_ci_low: -0.89,
    theil_sen_ci_high: -0.53,
    csr_theil_sen_slope: -0.68,
    mann_kendall_z: -3.91,
    rho_1_autocorr: 0.812,
    n_star: 38,
    p_value_corrected: 0.0011,
    p_value_fdr: 0.0011,
    breakpoint_year: 2012,
    optimal_driver: 'ENSO',
    driver_r: -0.45,
  };

  it('passes exact payload numbers and ignores harmless prose boilerplate', () => {
    const allowed = buildAllowedNumbersFromBasin(sampleBasinProps);
    const prose = [
      '1. Summary across 2002-2026 (24 years): storage declined at -0.71 cm/yr (95% CI [-0.89, -0.53]).',
      '2. Using our 4-test framework at α = 0.05 with 12-month cycle control, p* = 0.0011 and breakpoint occurred in 2012.',
      'Context: 250 m NDVI, 500 hPa CO plumes, 10^15 kg mass scale, decadal rate -7.10 cm/dec.',
    ].join('\n');

    const result = verifyNumericClaims(prose, allowed);
    expect(result.ok).toBe(true);
    expect(result.unverifiedNumbers).toEqual([]);
    expect(result.verifiedCount).toBeGreaterThanOrEqual(5);
    expect(result.totalChecked).toBe(result.verifiedCount);
  });

  it('catches a hallucinated slope while verifying real numbers in the same summary', () => {
    const allowed = buildAllowedNumbersFromBasin(sampleBasinProps);
    const prose = 'Storage declined at -3.42 cm/yr with p* = 0.0011 and breakpoint 2012.';

    const result = verifyNumericClaims(prose, allowed);
    expect(result.ok).toBe(false);
    expect(result.unverifiedNumbers).toContain('-3.42');
    expect(result.verifiedCount).toBe(2);
    expect(result.totalChecked).toBe(3);
  });

  it('catches hallucinated years and small p-values tightly', () => {
    const allowed = buildAllowedNumbersFromBasin(sampleBasinProps);
    const result = verifyNumericClaims('A regime shift hit in 2019 with p = 0.041.', allowed);

    expect(result.ok).toBe(false);
    expect(result.unverifiedNumbers).toEqual(['2019', '0.041']);
  });

  it('builds derived allowed values and provenance chips from BasinFeature or flat props', () => {
    const allowed = buildAllowedNumbersFromBasin({ properties: sampleBasinProps });
    expect(allowed).toContain(-0.71);
    expect(allowed).toContain(0.71);
    expect(allowed.some((n) => Math.abs(n - 7.1) < 1e-6)).toBe(true);
    expect(allowed.some((n) => Math.abs(n - 0.71 * 24.5) < 1e-6)).toBe(true);

    const chips = buildProvenanceChips({ properties: sampleBasinProps });
    expect(chips).toContain('GRACE JPL RL06.3 CRI');
    expect(chips).toContain('CSR RL06.3');
    expect(chips).toContain('β=-0.71 cm/yr');
    expect(chips).toContain('q=0.0011');
    expect(chips).toContain('n*=38');
    expect(chips).toContain('BP=2012');
    expect(chips).toContain('Driver=ENSO');
  });
});
