export interface NumericVerificationResult {
  ok: boolean;
  totalChecked: number;
  verifiedCount: number;
  unverifiedNumbers: string[];
  provenanceChips: string[];
}

const HARMLESS_EXACT = new Set([0.05, 24, 2002, 2026]);

const NUMERIC_SCALAR_KEYS = [
  'theil_sen_slope',
  'theil_sen_ci_low',
  'theil_sen_ci_high',
  'csr_theil_sen_slope',
  'jpl_csr_slope_diff',
  'jpl_csr_r',
  'mann_kendall_z',
  'mann_kendall_s',
  'mann_kendall_var_s',
  'rho_1_autocorr',
  'n_star',
  'p_value_raw',
  'p_value_fdr',
  'p_value_corrected',
  'p_value_naive',
  'p_value_seasonal',
  'seasonal_mk_z',
  'p_value_ols_ar1',
  'ols_t',
  'breakpoint_year',
  'pettitt_p',
  'time_of_emergence_year',
  'area_sqkm',
  'area_km2',
  'confidence_pct',
  'signal_to_noise_ratio',
  'driver_lag_months',
  'driver_r',
  'dipole_r',
  'dipole_strength',
  'block_boot_ci_low',
  'block_boot_ci_high',
  'bootstrap_ci_low',
  'bootstrap_ci_high',
  'alluvial_clay_fraction',
] as const;

const TRIANGULATION_KEYS = [
  'chi_hydro_evap_ratio',
  'seasonal_lag_months',
  'vegetation_resilience_score',
  'skeletal_storativity_s_sk',
  'compaction_rate_mm_yr',
] as const;

function unwrapBasinProps(input: Record<string, unknown> | null | undefined): Record<string, unknown> {
  if (!input || typeof input !== 'object') return {};
  const nested = input.properties;
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
    return nested as Record<string, unknown>;
  }
  return input;
}

function addFinite(target: Set<number>, val: unknown): void {
  if (typeof val === 'number' && Number.isFinite(val)) {
    target.add(val);
  }
}

export function buildAllowedNumbersFromBasin(
  basinProps: Record<string, unknown> | null | undefined
): number[] {
  const p = unwrapBasinProps(basinProps);
  const out = new Set<number>();

  for (const key of NUMERIC_SCALAR_KEYS) {
    addFinite(out, p[key]);
  }

  const tri = p.triangulation;
  if (tri && typeof tri === 'object' && !Array.isArray(tri)) {
    const triRec = tri as Record<string, unknown>;
    for (const key of TRIANGULATION_KEYS) {
      addFinite(out, triRec[key]);
    }
  }

  const derivedSlopeKeys = [
    'theil_sen_slope',
    'theil_sen_ci_low',
    'theil_sen_ci_high',
    'csr_theil_sen_slope',
  ] as const;
  for (const key of derivedSlopeKeys) {
    const v = p[key];
    if (typeof v === 'number' && Number.isFinite(v)) {
      out.add(Math.abs(v));
      out.add(v * 10);
      out.add(Math.abs(v * 10));
      out.add(v * 24.5);
      out.add(Math.abs(v * 24.5));
    }
  }

  const slope = p.theil_sen_slope;
  const area = typeof p.area_sqkm === 'number' ? p.area_sqkm : p.area_km2;
  if (typeof slope === 'number' && Number.isFinite(slope) && typeof area === 'number' && Number.isFinite(area)) {
    const megaLiters = Math.round(Math.abs(slope) * 0.01 * area * 1e6 * 0.001);
    out.add(megaLiters);
  }

  const driverR = p.driver_r;
  if (typeof driverR === 'number' && Number.isFinite(driverR)) {
    out.add(Math.abs(driverR));
    out.add(driverR * driverR * 100);
    out.add(Math.round(driverR * driverR * 100));
  }

  return Array.from(out);
}

export function buildProvenanceChips(
  basinProps: Record<string, unknown> | null | undefined
): string[] {
  const p = unwrapBasinProps(basinProps);
  const chips: string[] = [];

  const dataset = typeof p.source_dataset === 'string' && p.source_dataset.trim()
    ? p.source_dataset.trim()
    : 'GRACE JPL RL06.3 CRI';
  chips.push(dataset);

  if (typeof p.csr_theil_sen_slope === 'number' && Number.isFinite(p.csr_theil_sen_slope)) {
    chips.push('CSR RL06.3');
  }
  if (typeof p.theil_sen_slope === 'number' && Number.isFinite(p.theil_sen_slope)) {
    const s = p.theil_sen_slope;
    chips.push(`β=${s > 0 ? '+' : ''}${s.toFixed(2)} cm/yr`);
  }
  if (typeof p.p_value_fdr === 'number' && Number.isFinite(p.p_value_fdr)) {
    const q = p.p_value_fdr;
    chips.push(q < 0.001 ? 'q<0.001' : `q=${q.toFixed(4)}`);
  }
  if (typeof p.n_star === 'number' && Number.isFinite(p.n_star)) {
    chips.push(`n*=${Math.round(p.n_star)}`);
  }
  if (typeof p.breakpoint_year === 'number' && Number.isFinite(p.breakpoint_year)) {
    chips.push(`BP=${Math.round(p.breakpoint_year)}`);
  }
  if (typeof p.optimal_driver === 'string' && p.optimal_driver.trim()) {
    chips.push(`Driver=${p.optimal_driver.trim()}`);
  }

  return chips;
}

function scrubIgnoredTokens(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bdoi:\s*\S+/gi, ' ')
    .replace(/^\s*\d+\.\s+/gm, ' ')
    .replace(/\b(?:GRACE-FO|RL06\.3|MOD13Q1|VNP13C2|v061|SYN1deg|Stratum-4D|NO2|CO2|T2M|WS10M|RH2M|PM2\.5)\b/gi, ' ')
    .replace(/\b\d+\s*\^\s*-?\d+\b/g, ' ')
    .replace(/\b4-test\b/gi, ' ')
    .replace(/\b12-month\b/gi, ' ')
    .replace(/\b95%/g, ' ')
    .replace(/\b250\s*m\b/gi, ' ')
    .replace(/\b500\s*hPa\b/gi, ' ')
    .replace(/et\s+al\.\s*\(\d{4}\)/gi, ' ')
    .replace(/(?<=\d)[-–—](?=\d)/g, ' ');
}

function matchesAllowed(
  value: number,
  allowedNumbers: number[],
  toleranceRel: number,
  toleranceAbs: number
): boolean {
  const isYear = Number.isInteger(value) && value >= 1980 && value <= 2035;
  for (let i = 0; i < allowedNumbers.length; i++) {
    const a = allowedNumbers[i];
    if (!Number.isFinite(a)) continue;
    const diff = Math.abs(value - a);
    if (isYear) {
      if (diff < 0.5) return true;
      continue;
    }
    const maxMag = Math.max(Math.abs(value), Math.abs(a));
    const effectiveAbs = maxMag < 0.1 ? Math.min(toleranceAbs, 0.001) : toleranceAbs;
    if (diff <= Math.max(effectiveAbs, toleranceRel * maxMag)) {
      return true;
    }
  }
  return false;
}

export function verifyNumericClaims(
  text: string,
  allowedNumbers: number[],
  toleranceRel = 0.02,
  toleranceAbs = 0.02
): NumericVerificationResult {
  const cleaned = scrubIgnoredTokens(text);
  const pattern = /(?<![A-Za-z0-9_])([+-−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?![A-Za-z0-9_])/g;
  const unverifiedNumbers: string[] = [];
  let totalChecked = 0;
  let verifiedCount = 0;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(cleaned)) !== null) {
    const token = match[1];
    const normalized = token.replace(/−/g, '-').replace(/,/g, '');
    const value = Number(normalized);
    if (!Number.isFinite(value)) continue;

    if (HARMLESS_EXACT.has(value)) continue;
    if (Number.isInteger(value) && Math.abs(value) <= 12) continue;

    const isYear = Number.isInteger(value) && value >= 1980 && value <= 2035;
    const isDecimal = token.includes('.');
    if (!isDecimal && !isYear && Math.abs(value) < 100) continue;

    totalChecked += 1;
    if (matchesAllowed(value, allowedNumbers, toleranceRel, toleranceAbs)) {
      verifiedCount += 1;
    } else if (!unverifiedNumbers.includes(token)) {
      unverifiedNumbers.push(token);
    }
  }

  return {
    ok: unverifiedNumbers.length === 0,
    totalChecked,
    verifiedCount,
    unverifiedNumbers,
    provenanceChips: [],
  };
}
