import type { BasinFeature } from '../components/Globe';
import type { LiveProbeData, SolarSpliceDiagnostic, VariableTrend } from './nasaPower';
import type { TrendRegimeBICResult } from './statistics';

export const CORE_NASA_DOIS = [
  '10.5067/TEMSC-3JC63 (GRACE/GRACE-FO JPL RL06.3 CRI)',
  '10.5067/TEMSC-3MC63 (GRACE/GRACE-FO CSR RL06.3)',
  '10.5067/QBZ6MG944HW0 (NASA POWER MERRA-2)',
  '10.5067/MODIS/MOD13Q1.061 (MODIS Terra Vegetation NDVI)',
] as const;

export interface VerdictCardInput {
  basin?: BasinFeature | null;
  basinId?: string;
  basinName?: string;
  continent?: string;
  areaSqkm?: number;
  centroid?: [number, number];
  slopeCmYr?: number;
  ciLow?: number;
  ciHigh?: number;
  pHamedRao?: number;
  qFdr?: number;
  rho1?: number;
  nStar?: number | null;
  snr?: number | null;
  breakpointYear?: number | null;
  toeYear?: number | null;
  consensus?: string;
  jplCsrAgreement?: string;
  csrSlopeCmYr?: number;
  jplCsrR?: number;
  bicRegime?: TrendRegimeBICResult | { bestModel: string; deltaBicVsNull?: number; stepYear?: number | null } | null;
  whatChanged?: string;
  whereText?: string;
  howMuchText?: string;
  significanceText?: string;
  dois?: string[];
  periodLabel?: string;
}

export interface ProbeVerdictCardInput {
  probe?: LiveProbeData;
  lat?: number;
  lon?: number;
  startYear?: number;
  endYear?: number;
  sampleYears?: number;
  isOcean?: boolean;
  isFallback?: boolean;
  fallbackReason?: string;
  plainEnglishTakeaway?: string;
  rankedVariables?: VariableTrend[];
  solarSpliceCheck?: SolarSpliceDiagnostic;
  locationLabel?: string;
}

export interface PythonColabInput {
  basin?: BasinFeature | null;
  basinId?: string;
  basinName?: string;
  baseUrl?: string;
  variable?: string;
  slopeCmYr?: number;
}

export interface EducatorWorksheetInput {
  basin?: BasinFeature | null;
  basinId?: string;
  basinName?: string;
  continent?: string;
  areaSqkm?: number;
  slopeCmYr?: number;
  ciLow?: number;
  ciHigh?: number;
  pHamedRao?: number;
  qFdr?: number;
  rho1?: number;
  nStar?: number | null;
  validMonths?: number;
  breakpointYear?: number | null;
  toeYear?: number | null;
  consensus?: string;
  bicRegime?: string;
  jplCsrAgreement?: string;
  causalAttribution?: string;
}

export function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (lines.length >= maxLines) break;
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) {
          current = '';
          break;
        }
        current = word.slice(0, maxChars);
      } else {
        lines.push(word.slice(0, maxChars));
        current = '';
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > 3 ? `${last.slice(0, Math.max(0, maxChars - 3))}...` : last;
  }
  return lines;
}

function renderWrappedTspans(
  text: string,
  x: number,
  y: number,
  lineHeight: number,
  maxChars: number,
  maxLines: number,
  fill: string,
  fontSize: number
): string {
  const lines = wrapText(text, maxChars, maxLines);
  return lines
    .map(
      (line, idx) =>
        `<text x="${x}" y="${y + idx * lineHeight}" fill="${fill}" font-size="${fontSize}" font-family="Inter, Segoe UI, Arial, sans-serif">${escapeXml(line)}</text>`
    )
    .join('\n  ');
}

function fmtNum(v: number | null | undefined, digits: number, fallback = 'N/A'): string {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : fallback;
}

function fmtP(p: number | null | undefined): string {
  if (typeof p !== 'number' || !Number.isFinite(p)) return 'N/A';
  if (p < 0.0001) return '< 0.0001';
  return p.toFixed(4);
}

export function buildVerdictCardSvg(input: VerdictCardInput): string {
  const p = input.basin?.properties;
  const basinName = input.basinName || p?.basin_name || 'Monitored Catchment';
  const basinId = input.basinId || p?.basin_id || 'STRATUM_BASIN';
  const continent = input.continent || p?.continent || 'Global';
  const areaSqkm = input.areaSqkm ?? p?.area_sqkm;
  const centroid = input.centroid ?? p?.centroid;

  const slope = input.slopeCmYr ?? p?.theil_sen_slope;
  const ciLow = input.ciLow ?? p?.theil_sen_ci_low;
  const ciHigh = input.ciHigh ?? p?.theil_sen_ci_high;
  const pHr = input.pHamedRao ?? p?.p_value_corrected ?? p?.p_value_raw;
  const qFdr = input.qFdr ?? p?.p_value_fdr;
  const rho1 = input.rho1 ?? p?.rho_1_autocorr;
  const nStar = input.nStar !== undefined ? input.nStar : p?.n_star;
  const snr = input.snr !== undefined ? input.snr : p?.signal_to_noise_ratio;
  const bpYear = input.breakpointYear !== undefined ? input.breakpointYear : p?.breakpoint_year;
  const toeYear = input.toeYear !== undefined ? input.toeYear : p?.time_of_emergence_year;
  const consensus =
    input.consensus ||
    p?.four_test_consensus?.consensus ||
    p?.test_consensus ||
    'NOT_EVALUATED';
  const jplCsrAgreement = input.jplCsrAgreement || p?.jpl_csr_agreement || 'NOT_EVALUATED';
  const csrSlope = input.csrSlopeCmYr ?? p?.csr_theil_sen_slope;
  const jplCsrR = input.jplCsrR ?? p?.jpl_csr_r;
  const periodLabel = input.periodLabel || '2002-04 to 2026-09';

  const bicModel = input.bicRegime?.bestModel || 'linear';
  const bicDelta = input.bicRegime?.deltaBicVsNull;
  const bicStepYear = input.bicRegime?.stepYear;

  const isSignificant = typeof qFdr === 'number' ? qFdr < 0.05 : Boolean(p?.significant);
  const isDrying = typeof slope === 'number' && slope < 0;
  const accentColor = !isSignificant ? '#94a3b8' : isDrying ? '#f97316' : '#38bdf8';
  const statusLabel = !isSignificant
    ? 'EQUILIBRIUM / NOT SIGNIFICANT'
    : isDrying
      ? 'SIGNIFICANT STORAGE LOSS'
      : 'SIGNIFICANT STORAGE GAIN';

  const slopeSign = typeof slope === 'number' && slope > 0 ? '+' : '';
  const annualGt =
    typeof slope === 'number' && typeof areaSqkm === 'number'
      ? (slope * 0.01 * areaSqkm * 1e6) / 1e9
      : null;

  const whatChanged =
    input.whatChanged ||
    (typeof slope === 'number'
      ? `GRACE/GRACE-FO LWE storage ${slope < -0.05 ? 'declined' : slope > 0.05 ? 'rose' : 'remained near equilibrium'} at ${slopeSign}${slope.toFixed(3)} cm/yr (${periodLabel}).${bpYear ? ` Pettitt shift near ${Math.round(bpYear)}.` : ''}`
      : 'Terrestrial water storage anomaly monitored across GRACE and GRACE-FO missions.');

  const whereText =
    input.whereText ||
    `${basinName} (${continent})${centroid ? ` centered at ${centroid[1].toFixed(2)} deg lat, ${centroid[0].toFixed(2)} deg lon` : ''}${areaSqkm ? `; catchment area ${Math.round(areaSqkm).toLocaleString()} km^2.` : '.'}`;

  const howMuchText =
    input.howMuchText ||
    `Theil-Sen median: ${slopeSign}${fmtNum(slope, 3)} cm/yr (95% CI [${fmtNum(ciLow, 3)}, ${fmtNum(ciHigh, 3)}]).${annualGt !== null ? ` Catchment flux approx ${annualGt >= 0 ? '+' : ''}${annualGt.toFixed(2)} Gt/yr.` : ''} SNR = ${fmtNum(snr, 2)}.`;

  const significanceText =
    input.significanceText ||
    `Hamed-Rao ${fmtP(pHr).startsWith('<') ? `p* ${fmtP(pHr)}` : `p* = ${fmtP(pHr)}`}, BH FDR ${fmtP(qFdr).startsWith('<') ? `q ${fmtP(qFdr)}` : `q = ${fmtP(qFdr)}`} (rho1 = ${fmtNum(rho1, 3)}, n* = ${nStar !== null && nStar !== undefined ? Math.round(nStar) : 'N/A'}).${toeYear ? ` ToE: ${Math.round(toeYear)}.` : ''}`;

  const dois = input.dois && input.dois.length > 0 ? input.dois : [...CORE_NASA_DOIS];
  const doiLine = dois.join('  |  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
  <rect width="1200" height="675" fill="#060b14"/>
  <rect x="20" y="20" width="1160" height="635" rx="14" fill="#0b1322" stroke="#1e293b" stroke-width="2"/>
  <rect x="20" y="20" width="1160" height="8" rx="4" fill="${accentColor}"/>

  <text x="44" y="64" fill="#38bdf8" font-size="13" font-weight="700" letter-spacing="2" font-family="Inter, Segoe UI, Arial, sans-serif">STRATUM-4D ARCHIVAL VERDICT CARD</text>
  <text x="44" y="96" fill="#f8fafc" font-size="28" font-weight="700" font-family="Inter, Segoe UI, Arial, sans-serif">${escapeXml(basinName)}</text>
  <text x="44" y="122" fill="#94a3b8" font-size="14" font-family="Inter, Segoe UI, Arial, sans-serif">ID: ${escapeXml(basinId)}  |  Region: ${escapeXml(continent)}  |  Area: ${escapeXml(areaSqkm ? `${Math.round(areaSqkm).toLocaleString()} km^2` : 'N/A')}</text>

  <rect x="850" y="46" width="304" height="40" rx="8" fill="#111c32" stroke="${accentColor}" stroke-width="1.5"/>
  <text x="1002" y="71" text-anchor="middle" fill="${accentColor}" font-size="13" font-weight="700" font-family="Inter, Segoe UI, Arial, sans-serif">${escapeXml(statusLabel)}</text>

  <line x1="44" y1="142" x2="1156" y2="142" stroke="#1e293b" stroke-width="1"/>

  <rect x="44" y="160" width="544" height="126" rx="10" fill="#101a2e" stroke="#1e293b"/>
  <text x="64" y="186" fill="#38bdf8" font-size="12" font-weight="700" letter-spacing="1.2" font-family="Inter, Segoe UI, Arial, sans-serif">1. WHAT CHANGED</text>
  ${renderWrappedTspans(whatChanged, 64, 212, 20, 62, 3, '#e2e8f0', 14)}

  <rect x="612" y="160" width="544" height="126" rx="10" fill="#101a2e" stroke="#1e293b"/>
  <text x="632" y="186" fill="#38bdf8" font-size="12" font-weight="700" letter-spacing="1.2" font-family="Inter, Segoe UI, Arial, sans-serif">2. WHERE IT IS CHANGING</text>
  ${renderWrappedTspans(whereText, 632, 212, 20, 62, 3, '#e2e8f0', 14)}

  <rect x="44" y="302" width="544" height="126" rx="10" fill="#101a2e" stroke="#1e293b"/>
  <text x="64" y="328" fill="#38bdf8" font-size="12" font-weight="700" letter-spacing="1.2" font-family="Inter, Segoe UI, Arial, sans-serif">3. HOW MUCH</text>
  ${renderWrappedTspans(howMuchText, 64, 354, 20, 62, 3, '#e2e8f0', 14)}

  <rect x="612" y="302" width="544" height="126" rx="10" fill="#101a2e" stroke="#1e293b"/>
  <text x="632" y="328" fill="#38bdf8" font-size="12" font-weight="700" letter-spacing="1.2" font-family="Inter, Segoe UI, Arial, sans-serif">4. IS IT SIGNIFICANT?</text>
  ${renderWrappedTspans(significanceText, 632, 354, 20, 62, 3, '#e2e8f0', 14)}

  <rect x="44" y="446" width="356" height="122" rx="10" fill="#0f172a" stroke="#334155"/>
  <text x="64" y="474" fill="#94a3b8" font-size="11" font-weight="700" letter-spacing="1.1" font-family="Inter, Segoe UI, Arial, sans-serif">4-TEST CONSENSUS</text>
  <text x="64" y="504" fill="#f8fafc" font-size="17" font-weight="700" font-family="Inter, Segoe UI, Arial, sans-serif">${escapeXml(consensus)}</text>
  <text x="64" y="532" fill="#cbd5e1" font-size="12" font-family="Inter, Segoe UI, Arial, sans-serif">MK Orig | Hamed-Rao MMK | Seasonal MK | OLS AR(1)</text>
  <text x="64" y="552" fill="#94a3b8" font-size="12" font-family="Inter, Segoe UI, Arial, sans-serif">FDR q = ${escapeXml(fmtP(qFdr))} | n* = ${escapeXml(nStar !== null && nStar !== undefined ? Math.round(nStar) : 'N/A')}</text>

  <rect x="422" y="446" width="356" height="122" rx="10" fill="#0f172a" stroke="#334155"/>
  <text x="442" y="474" fill="#94a3b8" font-size="11" font-weight="700" letter-spacing="1.1" font-family="Inter, Segoe UI, Arial, sans-serif">JPL VS CSR AGREEMENT</text>
  <text x="442" y="504" fill="${jplCsrAgreement === 'AGREE' ? '#10b981' : '#f59e0b'}" font-size="17" font-weight="700" font-family="Inter, Segoe UI, Arial, sans-serif">${escapeXml(jplCsrAgreement)}</text>
  <text x="442" y="532" fill="#cbd5e1" font-size="12" font-family="Inter, Segoe UI, Arial, sans-serif">JPL: ${escapeXml(fmtNum(slope, 3))} cm/yr  |  CSR: ${escapeXml(fmtNum(csrSlope, 3))} cm/yr</text>
  <text x="442" y="552" fill="#94a3b8" font-size="12" font-family="Inter, Segoe UI, Arial, sans-serif">Inter-product correlation r = ${escapeXml(fmtNum(jplCsrR, 3))}</text>

  <rect x="800" y="446" width="356" height="122" rx="10" fill="#0f172a" stroke="#334155"/>
  <text x="820" y="474" fill="#94a3b8" font-size="11" font-weight="700" letter-spacing="1.1" font-family="Inter, Segoe UI, Arial, sans-serif">BIC TREND REGIME</text>
  <text x="820" y="504" fill="#f8fafc" font-size="17" font-weight="700" font-family="Inter, Segoe UI, Arial, sans-serif">${escapeXml(bicModel.toUpperCase())}</text>
  <text x="820" y="532" fill="#cbd5e1" font-size="12" font-family="Inter, Segoe UI, Arial, sans-serif">Delta BIC vs null: ${escapeXml(bicDelta !== undefined ? bicDelta.toFixed(1) : 'N/A')}</text>
  <text x="820" y="552" fill="#94a3b8" font-size="12" font-family="Inter, Segoe UI, Arial, sans-serif">${escapeXml(bicStepYear ? `Step changepoint: ${bicStepYear}` : `Pettitt break: ${bpYear ? Math.round(bpYear) : 'None'}`)}</text>

  <rect x="44" y="584" width="1112" height="52" rx="8" fill="#09101d" stroke="#1e293b"/>
  <text x="64" y="605" fill="#64748b" font-size="11" font-weight="700" letter-spacing="1" font-family="Inter, Segoe UI, Arial, sans-serif">NASA PROVENANCE &amp; CITATION DOIS</text>
  ${renderWrappedTspans(doiLine, 64, 623, 15, 138, 1, '#94a3b8', 11)}
</svg>`;
}

export function buildProbeVerdictCardSvg(input: ProbeVerdictCardInput): string {
  const p = input.probe;
  const lat = input.lat ?? p?.lat ?? 0;
  const lon = input.lon ?? p?.lon ?? 0;
  const startYear = input.startYear ?? p?.startYear ?? 1984;
  const endYear = input.endYear ?? p?.endYear ?? 2025;
  const sampleYears = input.sampleYears ?? p?.sampleYears ?? (endYear - startYear + 1);
  const isOcean = input.isOcean ?? p?.isOcean ?? false;
  const isFallback = input.isFallback ?? p?.isFallback ?? false;
  const takeaway =
    input.plainEnglishTakeaway ??
    p?.plainEnglishTakeaway ??
    'NASA POWER 7-variable atmospheric and land-surface trend probe.';
  const ranked = input.rankedVariables ?? p?.rankedVariables ?? [];
  const splice = input.solarSpliceCheck ?? p?.solarSpliceCheck;
  const spliceActive = Boolean(splice?.spliceWarning);

  const locationTitle =
    input.locationLabel ||
    `Virtual Station Probe (${lat.toFixed(2)} deg, ${lon.toFixed(2)} deg)`;
  const modeBadge = isFallback
    ? 'NEAREST-BASIN BENCHMARK FALLBACK'
    : isOcean
      ? 'LIVE NASA POWER (MARINE / VPD)'
      : 'LIVE NASA POWER (TERRESTRIAL)';
  const accent = spliceActive ? '#f59e0b' : isFallback ? '#94a3b8' : '#38bdf8';

  const topRows = ranked.slice(0, 5);
  const rowsSvg = topRows
    .map((v, idx) => {
      const y = 300 + idx * 42;
      const sign = v.theilSenRate >= 0 ? '+' : '';
      const qVal = v.fdrQ !== undefined ? fmtP(v.fdrQ) : fmtP(v.hamedRaoPStar);
      const rowAccent = v.verdict === 'SIGNIFICANT_TREND' ? '#38bdf8' : '#94a3b8';
      return `<rect x="44" y="${y - 24}" width="1112" height="34" rx="6" fill="#0f172a" stroke="#1e293b"/>
  <text x="64" y="${y - 3}" fill="#f8fafc" font-size="13" font-weight="600" font-family="Inter, Segoe UI, Arial, sans-serif">${escapeXml(v.name)} (${escapeXml(v.variable)})</text>
  <text x="450" y="${y - 3}" fill="${rowAccent}" font-size="13" font-weight="700" font-family="Inter, Segoe UI, Arial, sans-serif">${escapeXml(`${sign}${v.theilSenRate} ${v.theilSenRateUnit}`)}</text>
  <text x="690" y="${y - 3}" fill="#cbd5e1" font-size="12" font-family="Inter, Segoe UI, Arial, sans-serif">p*=${escapeXml(fmtP(v.hamedRaoPStar))} | q=${escapeXml(qVal)} | n*=${escapeXml(v.effectiveSampleSize)}</text>
  <text x="1136" y="${y - 3}" text-anchor="end" fill="${rowAccent}" font-size="11" font-weight="700" font-family="Inter, Segoe UI, Arial, sans-serif">${escapeXml(v.verdict)}</text>`;
    })
    .join('\n  ');

  const spliceText = spliceActive && splice
    ? `SOLAR SPLICE CAVEAT (2001 GEWEX SRB -> CERES SYN1deg): ${splice.reason}`
    : 'Solar Homogeneity Check (ALLSKY_SFC_SW_DWN): No 2001 GEWEX SRB -> CERES step discontinuity flagged.';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
  <rect width="1200" height="675" fill="#060b14"/>
  <rect x="20" y="20" width="1160" height="635" rx="14" fill="#0b1322" stroke="#1e293b" stroke-width="2"/>
  <rect x="20" y="20" width="1160" height="8" rx="4" fill="${accent}"/>

  <text x="44" y="64" fill="#38bdf8" font-size="13" font-weight="700" letter-spacing="2" font-family="Inter, Segoe UI, Arial, sans-serif">STRATUM-4D VIRTUAL STATION PROBE VERDICT CARD</text>
  <text x="44" y="96" fill="#f8fafc" font-size="26" font-weight="700" font-family="Inter, Segoe UI, Arial, sans-serif">${escapeXml(locationTitle)}</text>
  <text x="44" y="122" fill="#94a3b8" font-size="14" font-family="Inter, Segoe UI, Arial, sans-serif">Window: ${escapeXml(`${startYear}-${endYear}`)} (${escapeXml(sampleYears)} yr)  |  Domain: ${escapeXml(isOcean ? 'Ocean' : 'Land')}</text>

  <rect x="820" y="46" width="334" height="40" rx="8" fill="#111c32" stroke="${accent}" stroke-width="1.5"/>
  <text x="987" y="71" text-anchor="middle" fill="${accent}" font-size="12" font-weight="700" font-family="Inter, Segoe UI, Arial, sans-serif">${escapeXml(modeBadge)}</text>

  <rect x="44" y="146" width="1112" height="96" rx="10" fill="#101a2e" stroke="#1e293b"/>
  <text x="64" y="172" fill="#38bdf8" font-size="12" font-weight="700" letter-spacing="1.2" font-family="Inter, Segoe UI, Arial, sans-serif">PROBE SYNTHESIS (BENJAMINI-HOCHBERG FDR ACROSS 7 VARIABLES)</text>
  ${renderWrappedTspans(takeaway, 64, 198, 20, 120, 2, '#e2e8f0', 14)}

  <text x="44" y="266" fill="#94a3b8" font-size="12" font-weight="700" letter-spacing="1.1" font-family="Inter, Segoe UI, Arial, sans-serif">RANKED METEOROLOGICAL &amp; SURFACE VARIABLES (THEIL-SEN + HAMED-RAO MMK)</text>
  ${rowsSvg}

  <rect x="44" y="508" width="1112" height="62" rx="8" fill="${spliceActive ? '#2a1808' : '#0f172a'}" stroke="${spliceActive ? '#f59e0b' : '#334155'}"/>
  ${renderWrappedTspans(spliceText, 64, 534, 18, 128, 2, spliceActive ? '#fcd34d' : '#94a3b8', 12)}

  <rect x="44" y="584" width="1112" height="52" rx="8" fill="#09101d" stroke="#1e293b"/>
  <text x="64" y="605" fill="#64748b" font-size="11" font-weight="700" letter-spacing="1" font-family="Inter, Segoe UI, Arial, sans-serif">NASA POWER PROVENANCE</text>
  <text x="64" y="623" fill="#94a3b8" font-size="11" font-family="Inter, Segoe UI, Arial, sans-serif">${escapeXml('NASA POWER MERRA-2 / GEWEX SRB / CERES SYN1deg (doi:10.5067/QBZ6MG944HW0)')}</text>
</svg>`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Renders a 1200x675 SVG string to a PNG canvas and downloads it,
 * falling back safely to downloading the raw SVG blob if canvas rendering fails.
 */
export async function downloadVerdictCardPng(
  svgString: string,
  filename: string = 'stratum4d-verdict-card.png'
): Promise<void> {
  const pngFilename = filename.endsWith('.png') ? filename : `${filename}.png`;
  const svgFilename = pngFilename.replace(/\.png$/i, '.svg');
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });

  if (typeof document === 'undefined' || typeof Image === 'undefined' || typeof URL === 'undefined') {
    return;
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 675;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      triggerBlobDownload(svgBlob, svgFilename);
      return;
    }

    const svgUrl = URL.createObjectURL(svgBlob);
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          ctx.drawImage(img, 0, 0, 1200, 675);
          if (typeof canvas.toBlob === 'function') {
            canvas.toBlob((pngBlob) => {
              URL.revokeObjectURL(svgUrl);
              if (pngBlob) {
                triggerBlobDownload(pngBlob, pngFilename);
              } else {
                triggerBlobDownload(svgBlob, svgFilename);
              }
              resolve();
            }, 'image/png');
          } else {
            URL.revokeObjectURL(svgUrl);
            triggerBlobDownload(svgBlob, svgFilename);
            resolve();
          }
        } catch {
          URL.revokeObjectURL(svgUrl);
          triggerBlobDownload(svgBlob, svgFilename);
          resolve();
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(svgUrl);
        triggerBlobDownload(svgBlob, svgFilename);
        resolve();
      };
      img.src = svgUrl;
    });
  } catch {
    triggerBlobDownload(svgBlob, svgFilename);
  }
}

export function generatePythonColabSnippet(input: PythonColabInput): string {
  const p = input.basin?.properties;
  const basinId = input.basinId || p?.basin_id || 'BASIN_CALIFORNIA_CV';
  const basinName = input.basinName || p?.basin_name || basinId;
  const variable = input.variable || 'lwe_thickness';
  const baseUrl = (
    input.baseUrl ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://stratum-4d.vercel.app')
  ).replace(/\/+$/, '');
  const seriesUrl = `${baseUrl}/data/series/${basinId}.json`;

  return `# %% [markdown]
# Stratum-4D Reproducible Verification Notebook: ${basinName} (${basinId})
# Installs: !pip install -q requests numpy scipy pymannkendall

# %%
import math
import requests
import numpy as np
from scipy.stats import theilslopes
import pymannkendall as mk

BASIN_ID = "${basinId}"
SERIES_URL = "${seriesUrl}"

def to_decimal_year(date_str: str) -> float:
    parts = date_str.strip().split("-")
    year = int(parts[0])
    month = int(parts[1]) if len(parts) > 1 else 1
    day = int(parts[2]) if len(parts) > 2 else 1
    return year + (month - 1) / 12.0 + (day - 1) / 365.25

resp = requests.get(SERIES_URL, timeout=15)
resp.raise_for_status()
payload = resp.json()

dates = payload.get("timestamps") or payload.get("dates") or []
raw_values = payload.get("${variable}") or payload.get("grace_jpl") or payload.get("tws") or []

# Preserve missing observations (None / NaN) without synthetic gap interpolation
pairs = [
    (to_decimal_year(d), float(v))
    for d, v in zip(dates, raw_values)
    if v is not None and math.isfinite(float(v))
]
t = np.array([pt[0] for pt in pairs], dtype=float)
y = np.array([pt[1] for pt in pairs], dtype=float)

ts_res = theilslopes(y, t, alpha=0.95)
mk_orig = mk.original_test(y)
mk_hr = mk.hamed_rao_modification_test(y)

print(f"Basin: ${basinName} ({BASIN_ID}) | Valid months: {len(y)}")
print(f"Theil-Sen slope: {ts_res.slope:.4f} units/yr (95% CI [{ts_res.low_slope:.4f}, {ts_res.high_slope:.4f}])")
print(f"Original MK:     z={mk_orig.z:.3f}, p={mk_orig.p:.5f}, trend={mk_orig.trend}")
print(f"Hamed-Rao MMK:   z={mk_hr.z:.3f}, p*={mk_hr.p:.5f}, trend={mk_hr.trend}")
`;
}

export function buildEducatorLabWorksheetHtml(input: EducatorWorksheetInput): string {
  const p = input.basin?.properties;
  const basinName = input.basinName || p?.basin_name || 'California Central Valley Basin';
  const basinId = input.basinId || p?.basin_id || 'BASIN_CALIFORNIA_CV';
  const continent = input.continent || p?.continent || 'North America';
  const areaSqkm = input.areaSqkm ?? p?.area_sqkm ?? 142000;
  const slope = input.slopeCmYr ?? p?.theil_sen_slope ?? 0;
  const ciLow = input.ciLow ?? p?.theil_sen_ci_low;
  const ciHigh = input.ciHigh ?? p?.theil_sen_ci_high;
  const pHr = input.pHamedRao ?? p?.p_value_corrected ?? p?.p_value_raw;
  const qFdr = input.qFdr ?? p?.p_value_fdr;
  const rho1 = input.rho1 ?? p?.rho_1_autocorr;
  const nStar = input.nStar !== undefined ? input.nStar : p?.n_star;
  const validMonths =
    input.validMonths ??
    (typeof (p as Record<string, unknown> | undefined)?.valid_months === 'number'
      ? ((p as Record<string, unknown>).valid_months as number)
      : p?.time_series?.timestamps?.length ?? 259);
  const bpYear = input.breakpointYear !== undefined ? input.breakpointYear : p?.breakpoint_year;
  const toeYear = input.toeYear !== undefined ? input.toeYear : p?.time_of_emergence_year;
  const consensus = input.consensus || p?.four_test_consensus?.consensus || p?.test_consensus || 'N/A';
  const bicRegime = input.bicRegime || 'linear';
  const jplCsrAgreement = input.jplCsrAgreement || p?.jpl_csr_agreement || 'N/A';
  const causalAttribution =
    input.causalAttribution || p?.causal_attribution || 'Evaluate precipitation, soil moisture, and pumping hypotheses.';

  const annualGt = (slope * 0.01 * areaSqkm * 1e6) / 1e9;
  const sigAnswer =
    typeof qFdr === 'number' && qFdr < 0.05
      ? `Yes — FDR-adjusted ${fmtP(qFdr).startsWith('<') ? `q ${fmtP(qFdr)}` : `q = ${fmtP(qFdr)}`} (< 0.05) and Hamed-Rao ${fmtP(pHr).startsWith('<') ? `p* ${fmtP(pHr)}` : `p* = ${fmtP(pHr)}`} remain significant even after correcting for lag-1 autocorrelation (rho1 = ${fmtNum(rho1, 3)}, n* = ${nStar ?? 'N/A'}).`
      : `No — after autocorrelation correction (${fmtP(pHr).startsWith('<') ? `p* ${fmtP(pHr)}` : `p* = ${fmtP(pHr)}`}, FDR ${fmtP(qFdr).startsWith('<') ? `q ${fmtP(qFdr)}` : `q = ${fmtP(qFdr)}`}, n* = ${nStar ?? 'N/A'}), the trend does not pass the alpha = 0.05 threshold.`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Stratum-4D Educator Lab Worksheet — ${escapeHtml(basinName)}</title>
  <style>
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 36px auto; max-width: 860px; line-height: 1.5; }
    h1 { font-size: 22px; margin-bottom: 4px; color: #0b1322; }
    .subtitle { color: #475569; font-size: 13px; margin-bottom: 20px; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0 24px; font-size: 13px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
    th { background: #f1f5f9; font-weight: 600; }
    .question { margin-bottom: 18px; padding: 12px 14px; border: 1px solid #e2e8f0; border-radius: 6px; }
    .question h3 { margin: 0 0 6px; font-size: 14px; }
    .blank { height: 42px; border-bottom: 1px dashed #94a3b8; margin-top: 8px; }
    details { margin-top: 26px; padding: 14px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; }
    summary { font-weight: 700; cursor: pointer; color: #0369a1; }
    @media print { body { margin: 18px; } details { page-break-inside: avoid; } }
  </style>
</head>
<body>
  <h1>Stratum-4D Earth System Trend Detective — Lab Worksheet</h1>
  <div class="subtitle">Basin: <strong>${escapeHtml(basinName)}</strong> (${escapeHtml(basinId)}) · ${escapeHtml(continent)} · NASA GRACE / GRACE-FO &amp; Multi-Sensor Telemetry</div>

  <table>
    <thead>
      <tr>
        <th>Metric</th>
        <th>Observed Value</th>
        <th>Metric</th>
        <th>Observed Value</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>Catchment Area</td>
        <td>${escapeHtml(Math.round(areaSqkm).toLocaleString())} km&sup2;</td>
        <td>Theil-Sen Slope (95% CI)</td>
        <td>${escapeHtml(`${slope >= 0 ? '+' : ''}${slope.toFixed(3)} cm/yr [${fmtNum(ciLow, 3)}, ${fmtNum(ciHigh, 3)}]`)}</td>
      </tr>
      <tr>
        <td>Valid Monthly Observations (N)</td>
        <td>${escapeHtml(validMonths)}</td>
        <td>Effective Sample Size (n*) &amp; &rho;&#8321;</td>
        <td>n* = ${escapeHtml(nStar !== null && nStar !== undefined ? Math.round(nStar) : 'N/A')} (&rho;&#8321; = ${escapeHtml(fmtNum(rho1, 3))})</td>
      </tr>
      <tr>
        <td>Hamed-Rao p* / BH FDR q</td>
        <td>p* = ${escapeHtml(fmtP(pHr))} / q = ${escapeHtml(fmtP(qFdr))}</td>
        <td>4-Test Consensus</td>
        <td>${escapeHtml(consensus)}</td>
      </tr>
      <tr>
        <td>Pettitt Breakpoint / ToE</td>
        <td>Break: ${escapeHtml(bpYear ?? 'None')} / ToE: ${escapeHtml(toeYear ?? 'Not emerged')}</td>
        <td>BIC Regime / JPL vs CSR</td>
        <td>${escapeHtml(bicRegime)} / ${escapeHtml(jplCsrAgreement)}</td>
      </tr>
    </tbody>
  </table>

  <div class="question">
    <h3>Question 1 — Mass Rate &amp; Physical Volume</h3>
    <div>Using the Theil-Sen slope (${escapeHtml(slope.toFixed(3))} cm/yr) and catchment area (${escapeHtml(Math.round(areaSqkm).toLocaleString())} km&sup2;), estimate the annual water mass change in gigatonnes per year (1 Gt = 10&sup9; m&sup3; of water).</div>
    <div class="blank"></div>
  </div>

  <div class="question">
    <h3>Question 2 — Autocorrelation &amp; the Red-Noise Illusion</h3>
    <div>Why is the effective sample size n* (${escapeHtml(nStar !== null && nStar !== undefined ? Math.round(nStar) : 'N/A')}) smaller than the raw number of valid months N (${escapeHtml(validMonths)})? What statistical risk occurs if we ignore &rho;&#8321; = ${escapeHtml(fmtNum(rho1, 3))}?</div>
    <div class="blank"></div>
  </div>

  <div class="question">
    <h3>Question 3 — Gradual Drift vs. Abrupt Regime Shift</h3>
    <div>Compare the Pettitt change-point year (${escapeHtml(bpYear ?? 'None')}) with the BIC best-fitting trajectory (${escapeHtml(bicRegime)}). Does the basin exhibit steady secular drift or an abrupt shift?</div>
    <div class="blank"></div>
  </div>

  <div class="question">
    <h3>Question 4 — Multi-Sensor Hypothesis Formulation</h3>
    <div>Inspect precipitation, root-zone soil wetness, NDVI, and JPL vs CSR agreement (${escapeHtml(jplCsrAgreement)}). Propose one falsifiable physical hypothesis explaining the observed storage trend without conflating correlation with causation.</div>
    <div class="blank"></div>
  </div>

  <details>
    <summary>Teacher Answer Key (Click to Expand / Collapse)</summary>
    <ol>
      <li><strong>Volume Calculation:</strong> ${escapeHtml(slope.toFixed(3))} cm/yr &times; 0.01 m/cm &times; ${escapeHtml(Math.round(areaSqkm).toLocaleString())} &times; 10&#8310; m&sup2; &asymp; <strong>${escapeHtml(annualGt >= 0 ? '+' : '')}${escapeHtml(annualGt.toFixed(2))} Gt/yr</strong>.</li>
      <li><strong>Autocorrelation Control:</strong> Hydrologic storage integrates monthly anomalies, creating high lag-1 persistence (&rho;&#8321; = ${escapeHtml(fmtNum(rho1, 3))}). Adjacent months are not independent, inflating naive Mann-Kendall Z-scores. Hamed-Rao variance inflation yields n* = ${escapeHtml(nStar !== null && nStar !== undefined ? Math.round(nStar) : 'N/A')}. ${escapeHtml(sigAnswer)}</li>
      <li><strong>Regime Diagnostics:</strong> 4-test consensus is <strong>${escapeHtml(consensus)}</strong>; BIC regime model is <strong>${escapeHtml(bicRegime)}</strong>; Pettitt breakpoint is <strong>${escapeHtml(bpYear ?? 'None')}</strong>.</li>
      <li><strong>Attribution Note:</strong> Domain classification notes: <em>${escapeHtml(causalAttribution)}</em>. Students should distinguish direct extraction, meteorological drought, and interannual climate oscillations (ENSO/IOD).</li>
    </ol>
  </details>
</body>
</html>`;
}

export function openEducatorLabWorksheet(input: EducatorWorksheetInput): string {
  const html = buildEducatorLabWorksheetHtml(input);
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    const win = window.open('', '_blank');
    if (win && win.document) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      return html;
    }
  }
  const basinId = input.basinId || input.basin?.properties?.basin_id || 'basin';
  if (typeof Blob !== 'undefined') {
    triggerBlobDownload(
      new Blob([html], { type: 'text/html;charset=utf-8' }),
      `stratum4d-lab-${basinId}.html`
    );
  }
  return html;
}
