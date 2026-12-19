import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { X, Compass, ChevronRight } from 'lucide-react';
import { useModalDialog } from './shell/useModalDialog';
import type { BasinFeature } from './Globe';
import { fmtSigned } from './shell/shellUtils';
import { CHART, COLORS_CSS, SERIES } from '../theme/colors';

export interface CaseFile {
  id: string;
  caseNumber: string;
  title: string;
  subtitle: string;
  caseType: 'dipole' | 'aquifer' | 'cryosphere' | 'peatland' | 'audit';
  breakpointYear: number;
  regionAId: string;
  regionBId: string;
  cameraCenter: [number, number]; // [lon, lat]
  variable: string;
  unit: string;
  spatialBounds: string;
  rateA: string;
  rateB: string;
  significance: string;
  driverMechanism: string;
  description: string;
}

export interface CaseFilesModalProps {
  allBasins: BasinFeature[];
  onSelectCase: (caseItem: CaseFile) => void;
  onClose: () => void;
}

// oxlint-disable-next-line react/only-export-components
export const DETECTIVE_CASES: CaseFile[] = [
  {
    id: 'case-01',
    caseNumber: 'CASE 01',
    title: 'The Anthropogenic Irrigation Paradox',
    subtitle: 'California Central Valley vs. Great Basin Orographic Divide',
    caseType: 'aquifer',
    breakpointYear: 2012,
    regionAId: 'BASIN_CALIFORNIA_CV',
    regionBId: 'BASIN_GREAT_BASIN_EAST',
    cameraCenter: [-118.5, 38.5],
    variable: 'Terrestrial water storage (GRACE RL06.3) vs canopy greenness (MODIS MOD13Q1 v061 NDVI)',
    unit: 'cm/yr vs NDVI units/yr',
    spatialBounds: 'Sierra Nevada Divide (35°N–42°N, 122°W–114°W)',
    rateA: '−0.71 cm/yr TWS (GRACE RL06.3 CRI) vs MODIS MOD13Q1 v061 NDVI',
    rateB: '−0.50 cm/yr TWS (Great Basin)',
    significance: 'Central Valley MK Z = −3.47 (FDR q = 0.001); Great Basin East Z = −3.06 (FDR q = 0.004)',
    driverMechanism:
      'Comparing real NASA GRACE RL06.3 gravimetric water storage against real MODIS MOD13Q1 v061 satellite NDVI: irrigated agriculture sustains or increases canopy greenness by pumping fossil groundwater even as total subsurface aquifer storage drops sharply.',
    description:
      'Compares real MODIS MOD13Q1 v061 satellite NDVI canopy greenness against real GRACE RL06.3 gravimetric water storage depletion.',
  },
  {
    id: 'case-02',
    caseNumber: 'CASE 02',
    title: 'The South American Monsoon Dipole',
    subtitle: 'SACZ Moisture Deflection: Lower Amazon Tapajós vs. São Francisco Basin',
    caseType: 'dipole',
    breakpointYear: 2007,
    regionAId: 'BASIN_AMAZON_LOWER',
    regionBId: 'BASIN_SAO_FRANCISCO',
    cameraCenter: [-48.0, -8.5],
    variable: 'Terrestrial Water Storage Anomaly (Liquid Water Equivalent)',
    unit: 'cm/yr',
    spatialBounds: 'South American Monsoon System (0°S–20°S, 61°W–36°W)',
    rateA: '+0.09 cm/yr (Lower Amazon, METHODS_DISAGREE)',
    rateB: '−0.97 cm/yr (São Francisco drying)',
    significance: 'Amazon MK Z = +0.64 (Hamed-Rao p* = 0.520, FDR q = 0.561); São Francisco MK Z = −2.69 (FDR q = 0.011)',
    driverMechanism:
      'Hypothesis from the literature: Pacific Walker Cell and South Atlantic Convergence Zone (SACZ) shifts could modulate rain over the Lower Amazon while drying the eastern Brazilian Highlands. Over 2002–2026, Lower Amazon naive MK (p = 0.040) is rejected by Hamed-Rao (p* = 0.520, ρ₁ = 0.891).',
    description:
      'The two basins have opposite-sign slopes, with weak inter-basin correlation (r = −0.13 in the shipped data), illustrating a regional contrast rather than a locked dipole.',
  },
  {
    id: 'case-03',
    caseNumber: 'CASE 03',
    title: 'Gravitational Sea-Level Fingerprinting',
    subtitle: 'Cryospheric Ice Sheet Ablation vs. Barystatic Ocean Fingerprint',
    caseType: 'cryosphere',
    breakpointYear: 2013,
    regionAId: 'BASIN_WEST_ANTARCTICA',
    regionBId: 'BASIN_CASPIAN',
    cameraCenter: [-100.0, -75.0],
    variable: 'Cryospheric Gravimetric Mass Balance & Sea-Level Equivalent',
    unit: 'cm/yr (GRACE basin trend)',
    spatialBounds: 'Amundsen Sea Embayment (75°S, 105°W) & Global Oceans',
    rateA: '−20.67 cm/yr (West Antarctica JPL RL06.3 CRI)',
    rateB: '−5.69 cm/yr (Caspian basin JPL RL06.3 CRI)',
    significance: 'West Antarctica MK Z = −5.77 (FDR q < 0.001); Caspian MK Z = −4.95 (FDR q < 0.001)',
    driverMechanism:
      'Background physics (not modelled in this app): when a polar ice sheet loses mass, its gravitational pull on nearby ocean water weakens, so relative sea level falls near the sheet and rises faster far away.',
    description:
      'Illustrates gravitational sea-level fingerprints as background physics. This app shows only the GRACE basin trends, not sea-level fingerprints.',
  },
  {
    id: 'case-04',
    caseNumber: 'CASE 04',
    title: 'The Third Pole vs. Endorheic Desiccation Reversal',
    subtitle: 'Qinghai-Tibetan Plateau Alpine Equilibrium vs. Caspian Sea Drawdown',
    caseType: 'dipole',
    breakpointYear: 2013,
    regionAId: 'BASIN_TIBETAN_PLATEAU',
    regionBId: 'BASIN_CASPIAN',
    cameraCenter: [72.0, 38.0],
    variable: 'High-Altitude Cryospheric Balance vs. Endorheic Evaporative Loss',
    unit: 'cm/yr',
    spatialBounds: 'Eurasian Interior Corridor (30°N–47°N, 46°E–98°E)',
    rateA: '−0.18 cm/yr (Tibetan Plateau, small decline)',
    rateB: '−5.69 cm/yr (Caspian basin, large decline)',
    significance: 'Tibetan MK Z = −2.53 (FDR q = 0.017); Caspian MK Z = −4.95 (FDR q < 0.001)',
    driverMechanism:
      'Contrasts a small decline on the Tibetan Plateau with a large decline in the Caspian basin. Possible contributors to the Caspian loss (hypotheses, not tested here): upstream Volga impoundments and strong evaporation under rising temperatures.',
    description:
      'Compares a small and a large water-storage decline in two regions of Eurasia (shipped correlation r = +0.40).',
  },
  {
    id: 'case-05',
    caseNumber: 'CASE 05',
    title: 'The Himalayan Orographic Monsoon Dipole',
    subtitle: 'Indian Ocean Dipole (IOD) & Monsoon Track: Indus vs. Ganges-Brahmaputra',
    caseType: 'dipole',
    breakpointYear: 2016,
    regionAId: 'BASIN_INDUS',
    regionBId: 'BASIN_GANGES_BRAHMAPUTRA',
    cameraCenter: [78.0, 28.0],
    variable: 'Terrestrial Water Storage Anomaly (Liquid Water Equivalent)',
    unit: 'cm/yr',
    spatialBounds: 'Indo-Gangetic Basin Corridor (22°N–36°N, 67°E–95°E)',
    rateA: '−1.10 cm/yr (Indus drying)',
    rateB: '−1.33 cm/yr (Ganges-Brahmaputra drying)',
    significance: 'Indus MK Z = −4.60 (FDR q < 0.001); Ganges-Brahmaputra MK Z = −5.76 (FDR q < 0.001)',
    driverMechanism:
      'Both basins are drying significantly across 2002–2026. Groundwater pumping and monsoon variability are commonly cited contributors (hypotheses, not tested here); the two anomaly records are weakly anti-correlated (r = −0.25).',
    description:
      'Compares two severely drying basins in South Asia. Extraction and monsoon variability are possible contributors, but this app does not separate them.',
  },
  {
    id: 'case-06',
    caseNumber: 'CASE 06',
    title: 'The African Hydrological Seesaw',
    subtitle: 'ITCZ Meridional Shift: Sahel / Lake Chad vs. Congo Rainforest Basin',
    caseType: 'dipole',
    breakpointYear: 2016,
    regionAId: 'BASIN_SAHEL',
    regionBId: 'BASIN_CONGO',
    cameraCenter: [18.5, 4.5],
    variable: 'Tropical Meridional Water Mass Redistribution',
    unit: 'cm/yr',
    spatialBounds: 'Equatorial & Sub-Saharan African Corridor (12°S–18°N, 11°E–31°E)',
    rateA: '+0.22 cm/yr (Sahel wetting)',
    rateB: '+0.57 cm/yr (Congo wetting)',
    significance: 'Sahel MK Z = +3.90 (FDR q < 0.001); Congo MK Z = +3.27 (FDR q = 0.002)',
    driverMechanism:
      'Hypothesis (not tested here): changes in the Intertropical Convergence Zone (ITCZ) and the West African Monsoon could contribute to the rising water storage in both regions.',
    description:
      'Both basins are wetting in the shipped data, so this is a same-sign comparison, not a seesaw (shipped correlation r = +0.26).',
  },
  {
    id: 'case-07-sea-co-plume',
    caseNumber: 'CASE 07',
    title: '2015 Indonesian El Niño Peat-Fire & 5,500m CO Plume Crisis',
    subtitle: 'Indonesia (Sumatra & Kalimantan) → Malaysia & Singapore (Sep–Oct 2015)',
    caseType: 'peatland',
    breakpointYear: 2015,
    regionAId: 'BASIN_IOD_EAST',
    regionBId: 'BASIN_IOD_EAST',
    cameraCenter: [106.0, 0.5],
    variable: 'Subsurface Peat Drought (GRACE / POWER) vs Mid-Tropospheric CO (Aqua AIRS 500 hPa)',
    unit: 'ppbv CO at 500 hPa vs cm/yr',
    spatialBounds: 'Equatorial Southeast Asia (10°S–10°N, 95°E–120°E)',
    rateA: 'Peak Oct 13–15, 2015 (Aqua AIRS 500 hPa CO > 250 ppbv on 2015-10-14)',
    rateB: '2015 El Niño GRACE TWS & POWER precipitation anomalies (< 4 mm/day threshold)',
    significance: 'Observed 2015 El Niño crisis (Aqua AIRS 2015-10-14, NASA POWER & GRACE; Field et al. 2016, PNAS)',
    driverMechanism:
      'During the 2015 El Niño, NASA POWER precipitation deficits (< 4 mm/day) and GRACE terrestrial water storage anomalies exposed drained peatlands in Sumatra and Kalimantan to subsurface smoldering. Deep convection lofted carbon monoxide plumes observed by Aqua AIRS at 500 hPa (~5,500 m) on 2015-10-14 across Malaysia and Singapore (Field et al., 2016, PNAS, doi:10.1073/pnas.1524888113).',
    description:
      'Real 2015 Indonesian El Niño peat-fire and transboundary CO crisis combining Aqua AIRS 500 hPa CO imagery (2015-10-14), NASA POWER / GRACE 2015 drought anomalies, and Field et al. (2016) PNAS.',
  },
  {
    id: 'case-08-data-artifact',
    caseNumber: 'CASE 08',
    title: 'Data Artifact Detective: 2017–2018 GRACE Gap & SLR C20/C30 Replacements',
    subtitle: 'Methodological Audit: Polar Mascons (West Antarctica) & Global Gap Sensitivity',
    caseType: 'audit',
    breakpointYear: 2018,
    regionAId: 'BASIN_WEST_ANTARCTICA',
    regionBId: 'BASIN_CALIFORNIA_CV',
    cameraCenter: [-100.0, -75.0],
    variable: 'Gap-Preserving vs Interpolated Series & SLR-C20/C30 vs Mascon-C20/C30',
    unit: 'cm/yr, sample count n, p-value',
    spatialBounds: 'Global GRACE / GRACE-FO Archive & Polar Ice Sheets (West & East Antarctica)',
    rateA: 'SLR-C20/C30 −25.60 vs Mascon-C20/C30 −25.64 cm/yr (W. Antarctica)',
    rateB: '11-mo gap interpolation (n: 259 → 270; max |Δslope| 0.0158 cm/yr)',
    significance: 'Quantitative v3.0 audit loaded from /data/artifact_audit.json',
    driverMechanism:
      'Between GRACE (June 2017) and GRACE-FO (June 2018) lies an 11-month telemetry gap. Linearly bridging that gap fabricates synthetic observations, inflating sample size n (259 → 270) and shifting Mann-Kendall p-values (e.g., Lower Amazon naive p = 0.0403 → 0.0273 while Hamed-Rao stays non-significant p* = 0.5195 → 0.4805). Separately, replacing degree-2/3 spherical harmonics with SLR C20/C30 shifts polar slopes by +0.037 to +0.041 cm/yr (RMS 0.55–0.56 cm) vs. +0.006 to +0.009 cm/yr (RMS 0.15–0.20 cm) at mid-latitudes.',
    description:
      'Interactive v3.0 audit of 2017–2018 GRACE/GRACE-FO gap interpolation bias and SLR-C20/C30 vs. Mascon-C20/C30 degree-2/3 replacements across five benchmark basins.',
  },
];

interface GapAuditEntry {
  basinId: string;
  name: string;
  shortName: string;
  realN: number;
  interpN: number;
  realSlope: number;
  realCiLow: number | null;
  realCiHigh: number | null;
  interpSlope: number;
  interpCiLow: number | null;
  interpCiHigh: number | null;
  slopeDiff: number | null;
  nStarDiff: number | null;
  realPHr: number | null;
  interpPHr: number | null;
  realPOrig: number | null;
  interpPOrig: number | null;
}

interface SlrAuditEntry {
  basinId: string;
  name: string;
  shortName: string;
  slrSlope: number;
  slrCiLow: number | null;
  slrCiHigh: number | null;
  masconSlope: number;
  masconCiLow: number | null;
  masconCiHigh: number | null;
  slopeDiff: number | null;
  pairedHacDelta: number | null;
  pairedHacP: number | null;
  rmsCm: number | null;
}

const SHORT_BASIN_NAMES: Record<string, string> = {
  BASIN_CALIFORNIA_CV: 'C. Valley',
  BASIN_INDUS: 'Indus',
  BASIN_GANGES_BRAHMAPUTRA: 'Ganges-Br.',
  BASIN_AMAZON_LOWER: 'L. Amazon',
  BASIN_WEST_ANTARCTICA: 'W. Antarct.',
  BASIN_EAST_ANTARCTICA: 'E. Antarct.',
  BASIN_CASPIAN: 'Caspian',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readNum(obj: Record<string, unknown>, key: string): number | null {
  const v = obj[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function readStr(obj: Record<string, unknown>, key: string): string | null {
  const v = obj[key];
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function shortBasinLabel(basinId: string, fullName: string): string {
  return SHORT_BASIN_NAMES[basinId] ?? fullName.replace(/\s+Basin$/i, '').slice(0, 12);
}

function formatAuditP(p: number | null): string {
  if (p === null) return '—';
  if (p === 0 || p < 0.000001) return '<0.0001';
  if (p < 0.001) return p.toFixed(6);
  return p.toFixed(4);
}

function formatCi(low: number | null, high: number | null): string {
  if (low === null || high === null) return 'n/a';
  return `[${fmtSigned(low, 3)}, ${fmtSigned(high, 3)}]`;
}

function parseArtifactAudit(raw: unknown): {
  gapRows: GapAuditEntry[];
  slrRows: SlrAuditEntry[];
  headlineMetrics: Array<{ label: string; value: string }>;
} {
  if (!isRecord(raw)) {
    return { gapRows: [], slrRows: [], headlineMetrics: [] };
  }

  const gapAudit = Array.isArray(raw.gap_bias_audit) ? raw.gap_bias_audit.filter(isRecord) : [];
  const slrAudit = Array.isArray(raw.slr_c20_c30_audit) ? raw.slr_c20_c30_audit.filter(isRecord) : [];

  const gapRows: GapAuditEntry[] = [];
  for (const entry of gapAudit) {
    const basinId = readStr(entry, 'basin_id') ?? 'BASIN';
    const name = readStr(entry, 'name') ?? basinId;
    const real = isRecord(entry.real_gaps) ? entry.real_gaps : null;
    const interp = isRecord(entry.interpolated_2017_2018) ? entry.interpolated_2017_2018 : null;
    if (!real || !interp) continue;
    const realSlope = readNum(real, 'theil_sen_slope');
    const interpSlope = readNum(interp, 'theil_sen_slope');
    const realN = readNum(real, 'n');
    const interpN = readNum(interp, 'n');
    if (realSlope === null || interpSlope === null || realN === null || interpN === null) continue;
    gapRows.push({
      basinId,
      name,
      shortName: shortBasinLabel(basinId, name),
      realN,
      interpN,
      realSlope,
      realCiLow: readNum(real, 'ci_low'),
      realCiHigh: readNum(real, 'ci_high'),
      interpSlope,
      interpCiLow: readNum(interp, 'ci_low'),
      interpCiHigh: readNum(interp, 'ci_high'),
      slopeDiff: readNum(entry, 'slope_diff_cm_yr'),
      nStarDiff: readNum(entry, 'n_star_diff'),
      realPHr: readNum(real, 'p_hr'),
      interpPHr: readNum(interp, 'p_hr'),
      realPOrig: readNum(real, 'p_orig'),
      interpPOrig: readNum(interp, 'p_orig'),
    });
  }

  const slrRows: SlrAuditEntry[] = [];
  for (const entry of slrAudit) {
    const basinId = readStr(entry, 'basin_id') ?? 'BASIN';
    const name = readStr(entry, 'name') ?? basinId;
    const slrRec = isRecord(entry.csr_all_corrections) ? entry.csr_all_corrections : null;
    const masconRec = isRecord(entry.csr_mascon_c20_c30) ? entry.csr_mascon_c20_c30 : null;
    if (!slrRec || !masconRec) continue;
    const slrSlope = readNum(slrRec, 'theil_sen_slope');
    const masconSlope = readNum(masconRec, 'theil_sen_slope');
    if (slrSlope === null || masconSlope === null) continue;
    slrRows.push({
      basinId,
      name,
      shortName: shortBasinLabel(basinId, name),
      slrSlope,
      slrCiLow: readNum(slrRec, 'ci_low'),
      slrCiHigh: readNum(slrRec, 'ci_high'),
      masconSlope,
      masconCiLow: readNum(masconRec, 'ci_low'),
      masconCiHigh: readNum(masconRec, 'ci_high'),
      slopeDiff: readNum(entry, 'slope_diff_cm_yr'),
      pairedHacDelta: readNum(entry, 'paired_hac_delta_beta'),
      pairedHacP: readNum(entry, 'paired_hac_p'),
      rmsCm: readNum(entry, 'c20_c30_rms_cm'),
    });
  }

  const headlineMetrics: Array<{ label: string; value: string }> = [];
  if (gapRows.length > 0) {
    headlineMetrics.push({
      label: '11-mo gap n inflation',
      value: `${gapRows[0].realN} → ${gapRows[0].interpN}`,
    });
    const maxGap = gapRows.reduce<GapAuditEntry | null>(
      (best, row) =>
        row.slopeDiff !== null && (!best || Math.abs(row.slopeDiff) > Math.abs(best.slopeDiff ?? 0))
          ? row
          : best,
      null
    );
    if (maxGap && maxGap.slopeDiff !== null) {
      headlineMetrics.push({
        label: `Max gap Δslope (${maxGap.shortName})`,
        value: `${fmtSigned(maxGap.slopeDiff, 4)} cm/yr`,
      });
    }
  }
  if (slrRows.length > 0) {
    const polar = slrRows.find((r) => r.basinId === 'BASIN_WEST_ANTARCTICA') ?? slrRows[0];
    headlineMetrics.push({
      label: `${polar.shortName} SLR vs Mascon`,
      value: `${fmtSigned(polar.slrSlope, 2)} vs ${fmtSigned(polar.masconSlope, 2)} cm/yr`,
    });
    const maxSlr = slrRows.reduce<SlrAuditEntry | null>(
      (best, row) =>
        row.slopeDiff !== null && (!best || Math.abs(row.slopeDiff) > Math.abs(best.slopeDiff ?? 0))
          ? row
          : best,
      null
    );
    if (maxSlr && maxSlr.slopeDiff !== null) {
      headlineMetrics.push({
        label: 'Max C20/C30 Δslope',
        value: `${fmtSigned(maxSlr.slopeDiff, 4)} cm/yr`,
      });
    }
  }

  return { gapRows, slrRows, headlineMetrics };
}

interface GapTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: GapAuditEntry }>;
}

function GapBiasTooltip({ active, payload }: GapTooltipProps) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div style={CHART.tooltip.contentStyle} className="max-w-xs px-2.5 py-2 text-caption">
      <div className="font-semibold text-ink-1">{row.name}</div>
      <div className="tnum mt-1 text-ink-2">
        Gap-preserved: <span className="text-ink-1">{fmtSigned(row.realSlope, 4)} cm/yr</span>{' '}
        <span className="text-ink-3">{formatCi(row.realCiLow, row.realCiHigh)}</span>
      </div>
      <div className="tnum text-ink-2">
        Interpolated: <span className="text-ink-1">{fmtSigned(row.interpSlope, 4)} cm/yr</span>{' '}
        <span className="text-ink-3">{formatCi(row.interpCiLow, row.interpCiHigh)}</span>
      </div>
      <div className="tnum mt-1 border-t border-line pt-1 text-ink-2">
        Δslope: <span className="text-ink-1">{row.slopeDiff !== null ? `${fmtSigned(row.slopeDiff, 4)} cm/yr` : '—'}</span>
        {' · '}n: {row.realN} → {row.interpN}
      </div>
      <div className="tnum text-ink-3">
        p_HR: {formatAuditP(row.realPHr)} → {formatAuditP(row.interpPHr)}
        {row.nStarDiff !== null ? ` · Δn*: ${fmtSigned(row.nStarDiff, 2)}` : ''}
      </div>
    </div>
  );
}

interface SlrTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: SlrAuditEntry }>;
}

function SlrSlopeTooltip({ active, payload }: SlrTooltipProps) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div style={CHART.tooltip.contentStyle} className="max-w-xs px-2.5 py-2 text-caption">
      <div className="font-semibold text-ink-1">{row.name}</div>
      <div className="tnum mt-1 text-ink-2">
        SLR C20/C30: <span className="text-ink-1">{fmtSigned(row.slrSlope, 4)} cm/yr</span>{' '}
        <span className="text-ink-3">{formatCi(row.slrCiLow, row.slrCiHigh)}</span>
      </div>
      <div className="tnum text-ink-2">
        Mascon C20/C30: <span className="text-ink-1">{fmtSigned(row.masconSlope, 4)} cm/yr</span>{' '}
        <span className="text-ink-3">{formatCi(row.masconCiLow, row.masconCiHigh)}</span>
      </div>
      <div className="tnum mt-1 border-t border-line pt-1 text-ink-2">
        Δslope: <span className="text-ink-1">{row.slopeDiff !== null ? `${fmtSigned(row.slopeDiff, 4)} cm/yr` : '—'}</span>
        {row.pairedHacDelta !== null ? ` · HAC Δβ: ${fmtSigned(row.pairedHacDelta, 4)}` : ''}
      </div>
      <div className="tnum text-ink-3">
        HAC p: {formatAuditP(row.pairedHacP)} · RMS: {row.rmsCm !== null ? `${row.rmsCm.toFixed(3)} cm` : '—'}
      </div>
    </div>
  );
}

function SlrRmsTooltip({ active, payload }: SlrTooltipProps) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div style={CHART.tooltip.contentStyle} className="px-2.5 py-2 text-caption">
      <div className="font-semibold text-ink-1">{row.name}</div>
      <div className="tnum mt-0.5 text-ink-2">
        C20/C30 RMS: <span className="text-ink-1">{row.rmsCm !== null ? `${row.rmsCm.toFixed(3)} cm` : '—'}</span>
      </div>
    </div>
  );
}

export default function CaseFilesModal({
  allBasins,
  onSelectCase,
  onClose,
}: CaseFilesModalProps) {
  const dialog = useModalDialog<HTMLDivElement>(onClose);
  const [artifactAudit, setArtifactAudit] = useState<unknown>(null);
  const [auditStatus, setAuditStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');

  useEffect(() => {
    let cancelled = false;
    fetch('/data/artifact_audit.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data) {
          setArtifactAudit(data);
          setAuditStatus('ready');
        } else {
          setAuditStatus('unavailable');
        }
      })
      .catch(() => {
        if (!cancelled) setAuditStatus('unavailable');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const parsedAudit = useMemo(() => parseArtifactAudit(artifactAudit), [artifactAudit]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 backdrop-blur-sm p-4 sm:p-6" onClick={onClose}>
      <div
        {...dialog.props}
        aria-labelledby="case-studies-title"
        onClick={(e) => e.stopPropagation()}
        className="popover w-full max-w-4xl flex flex-col max-h-[88vh] overflow-hidden outline-none"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-line flex items-start justify-between gap-4">
          <div>
            <h2 id="case-studies-title" className="text-title text-ink-1 font-semibold">
              Case studies
            </h2>
            <p className="text-label text-ink-2 mt-1">
              <span className="tnum">{allBasins.length}</span> regions, <span className="tnum">{DETECTIVE_CASES.length}</span> curated cases. Each walks through the four questions: what is changing, where, how much, and is it significant.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close case studies"
            className="btn btn-ghost btn-sm shrink-0 w-7 px-0"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        {/* Case list */}
        <div className="overflow-y-auto bg-surface-1 px-5">
          {DETECTIVE_CASES.map((caseItem) => {
            const basinA = allBasins.find(
              (b) => b.properties.basin_id === caseItem.regionAId || b.id === caseItem.regionAId
            );
            const basinB = allBasins.find(
              (b) => b.properties.basin_id === caseItem.regionBId || b.id === caseItem.regionBId
            );

            // Dynamic resolution from allBasins, falling back to static strings
            const dynamicRate = (() => {
              if (caseItem.id === 'case-07-sea-co-plume') {
                return `${caseItem.rateA} vs. ${caseItem.rateB}`;
              }
              if (caseItem.id === 'case-08-data-artifact') {
                const polar = parsedAudit.slrRows.find((r) => r.basinId === 'BASIN_WEST_ANTARCTICA');
                const gap0 = parsedAudit.gapRows[0];
                if (polar && gap0) {
                  return `SLR ${fmtSigned(polar.slrSlope, 2)} vs Mascon ${fmtSigned(polar.masconSlope, 2)} cm/yr · n: ${gap0.realN} → ${gap0.interpN}`;
                }
                return `${caseItem.rateA} vs. ${caseItem.rateB}`;
              }
              if (basinA && basinB) {
                const sA = `${fmtSigned(basinA.properties.theil_sen_slope)} cm/yr`;
                const sB = `${fmtSigned(basinB.properties.theil_sen_slope)} cm/yr`;
                if (caseItem.id === 'case-01') {
                  return `${sA} TWS (GRACE) vs. ${sB}`;
                }
                return `${sA} vs. ${sB}`;
              }
              return `${caseItem.rateA} vs. ${caseItem.rateB}`;
            })();

            const dynamicSignificance = (() => {
              if (caseItem.id === 'case-07-sea-co-plume') {
                return caseItem.significance;
              }
              if (caseItem.id === 'case-08-data-artifact') {
                const amazon = parsedAudit.gapRows.find((r) => r.basinId === 'BASIN_AMAZON_LOWER');
                if (amazon) {
                  return `Amazon naive p = ${formatAuditP(amazon.realPOrig)} → ${formatAuditP(amazon.interpPOrig)}; Hamed-Rao p* = ${formatAuditP(amazon.realPHr)} → ${formatAuditP(amazon.interpPHr)}`;
                }
                return caseItem.significance;
              }
              if (basinA && basinB) {
                const zA = basinA.properties.mann_kendall_z !== undefined ? fmtSigned(basinA.properties.mann_kendall_z) : null;
                const zB = basinB.properties.mann_kendall_z !== undefined ? fmtSigned(basinB.properties.mann_kendall_z) : null;
                const qA = basinA.properties.p_value_fdr !== undefined
                  ? (basinA.properties.p_value_fdr < 0.001 ? 'FDR q < 0.001' : `FDR q = ${basinA.properties.p_value_fdr.toFixed(3)}`)
                  : null;
                const qB = basinB.properties.p_value_fdr !== undefined
                  ? (basinB.properties.p_value_fdr < 0.001 ? 'FDR q < 0.001' : `FDR q = ${basinB.properties.p_value_fdr.toFixed(3)}`)
                  : null;
                const liveDipoleR = basinA.properties.dipole_r ?? basinB.properties.dipole_r;
                const rText = typeof liveDipoleR === 'number' && Number.isFinite(liveDipoleR)
                  ? ` · r = ${fmtSigned(liveDipoleR, 2)}`
                  : '';
                if (zA !== null && zB !== null) {
                  return `MK Z = ${zA} (${qA || 'n/a'}) / ${zB} (${qB || 'n/a'})${rText}`;
                }
              }
              return caseItem.significance;
            })();

            const isCase07 = caseItem.id === 'case-07-sea-co-plume';
            const isCase08 = caseItem.id === 'case-08-data-artifact';

            return (
              <section
                key={caseItem.id}
                aria-label={`${caseItem.caseNumber}: ${caseItem.title}`}
                className="py-5 border-t border-line first:border-t-0 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-caption text-ink-3 mb-1">
                      <span className="tnum">{caseItem.caseNumber}</span>
                      <span className="tag">{caseItem.caseType}</span>
                      <span className="tag tnum">
                        {isCase07
                          ? `Event year ${caseItem.breakpointYear}`
                          : isCase08
                            ? `Audit gap 2017–${caseItem.breakpointYear}`
                            : `Breakpoint ${basinA?.properties.breakpoint_year ?? caseItem.breakpointYear}`}
                      </span>
                    </div>
                    <h3 className="text-body font-semibold text-ink-1">{caseItem.title}</h3>
                    <p className="text-label text-ink-2 mt-0.5">{caseItem.subtitle}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectCase(caseItem)}
                    className="btn btn-secondary btn-sm shrink-0"
                  >
                    <Compass size={14} strokeWidth={1.75} />
                    <span>Investigate case</span>
                    <ChevronRight size={14} strokeWidth={1.75} />
                  </button>
                </div>

                {/* The four questions */}
                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-3 text-label">
                  <div>
                    <dt className="text-caption text-ink-3">What is changing?</dt>
                    <dd className="text-ink-1 mt-0.5">{caseItem.variable}</dd>
                  </div>
                  <div>
                    <dt className="text-caption text-ink-3">Where?</dt>
                    <dd className="text-ink-1 mt-0.5">{caseItem.spatialBounds}</dd>
                  </div>
                  <div>
                    <dt className="text-caption text-ink-3">How much?</dt>
                    <dd className="text-ink-1 mt-0.5 tnum">{dynamicRate}</dd>
                  </div>
                  <div>
                    <dt className="text-caption text-ink-3">Is it significant?</dt>
                    <dd className="text-ink-1 mt-0.5 tnum">{dynamicSignificance}</dd>
                  </div>
                </dl>

                {isCase08 && (
                  <div className="rounded-md border border-line bg-canvas p-3 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-caption font-semibold text-ink-1">
                        Empirical Artifact Audit (/data/artifact_audit.json)
                      </span>
                      <span className="tag">
                        {auditStatus === 'loading'
                          ? 'Loading audit...'
                          : auditStatus === 'ready'
                            ? 'Observed audit loaded'
                            : 'Audit JSON unavailable'}
                      </span>
                    </div>
                    {auditStatus === 'ready' && (parsedAudit.gapRows.length > 0 || parsedAudit.slrRows.length > 0) ? (
                      <>
                        {parsedAudit.headlineMetrics.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                            {parsedAudit.headlineMetrics.map((m) => (
                              <div key={m.label} className="rounded border border-line bg-surface-1 px-2.5 py-1.5">
                                <div className="text-micro text-ink-3">{m.label}</div>
                                <div className="text-caption font-semibold text-ink-1 tnum mt-0.5">{m.value}</div>
                              </div>
                            ))}
                          </div>
                        )}

                        {parsedAudit.gapRows.length > 0 && (
                          <div className="rounded border border-line bg-surface-1 p-2.5">
                            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                              <h4 className="m-0 text-caption font-semibold text-ink-1">
                                1. Gap-Preserved vs. Linearly Interpolated Slopes (cm/yr)
                              </h4>
                              <span className="text-micro text-ink-3">
                                Hover bars for 95% CIs, Δslope, n inflation &amp; p_HR
                              </span>
                            </div>
                            <div className="h-52 w-full">
                              <ResponsiveContainer width="100%" height={208}>
                                <BarChart data={parsedAudit.gapRows} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                                  <CartesianGrid stroke={CHART.grid} strokeDasharray="2 2" vertical={false} />
                                  <XAxis dataKey="shortName" tick={CHART.tick} axisLine={{ stroke: CHART.axis }} tickLine={false} />
                                  <YAxis tick={CHART.tick} axisLine={{ stroke: CHART.axis }} tickLine={false} width={44} />
                                  <ReferenceLine y={0} stroke={COLORS_CSS.lineStrong} />
                                  <Tooltip content={<GapBiasTooltip />} cursor={{ fill: COLORS_CSS.surface2, fillOpacity: 0.5 }} />
                                  <Legend wrapperStyle={{ fontSize: 11, color: COLORS_CSS.ink2 }} />
                                  <Bar dataKey="realSlope" name="Gap-preserved" fill={SERIES[0]} minPointSize={4} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                                  <Bar dataKey="interpSlope" name="Interpolated (2017–2018)" fill={SERIES[1]} minPointSize={4} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          </div>
                        )}

                        {parsedAudit.slrRows.length > 0 && (
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                            <div className="rounded border border-line bg-surface-1 p-2.5">
                              <div className="mb-1.5">
                                <h4 className="m-0 text-caption font-semibold text-ink-1">
                                  2a. SLR C20/C30 vs. Mascon C20/C30 (cm/yr)
                                </h4>
                                <span className="text-micro text-ink-3">Degree-2/3 harmonic swap across 5 basins</span>
                              </div>
                              <div className="h-52 w-full">
                                <ResponsiveContainer width="100%" height={208}>
                                  <BarChart data={parsedAudit.slrRows} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                                    <CartesianGrid stroke={CHART.grid} strokeDasharray="2 2" vertical={false} />
                                    <XAxis dataKey="shortName" tick={CHART.tick} axisLine={{ stroke: CHART.axis }} tickLine={false} />
                                    <YAxis tick={CHART.tick} axisLine={{ stroke: CHART.axis }} tickLine={false} width={44} />
                                    <ReferenceLine y={0} stroke={COLORS_CSS.lineStrong} />
                                    <Tooltip content={<SlrSlopeTooltip />} cursor={{ fill: COLORS_CSS.surface2, fillOpacity: 0.5 }} />
                                    <Legend wrapperStyle={{ fontSize: 11, color: COLORS_CSS.ink2 }} />
                                    <Bar dataKey="slrSlope" name="SLR C20/C30" fill={SERIES[0]} minPointSize={4} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                                    <Bar dataKey="masconSlope" name="Mascon C20/C30" fill={SERIES[2]} minPointSize={4} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                                  </BarChart>
                                </ResponsiveContainer>
                              </div>
                            </div>

                            <div className="rounded border border-line bg-surface-1 p-2.5">
                              <div className="mb-1.5">
                                <h4 className="m-0 text-caption font-semibold text-ink-1">
                                  2b. C20/C30 RMS Difference (cm)
                                </h4>
                                <span className="text-micro text-ink-3">Polar basins show ~3× larger degree-2/3 sensitivity</span>
                              </div>
                              <div className="h-52 w-full">
                                <ResponsiveContainer width="100%" height={208}>
                                  <BarChart data={parsedAudit.slrRows} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                                    <CartesianGrid stroke={CHART.grid} strokeDasharray="2 2" vertical={false} />
                                    <XAxis dataKey="shortName" tick={CHART.tick} axisLine={{ stroke: CHART.axis }} tickLine={false} />
                                    <YAxis tick={CHART.tick} axisLine={{ stroke: CHART.axis }} tickLine={false} width={40} />
                                    <Tooltip content={<SlrRmsTooltip />} cursor={{ fill: COLORS_CSS.surface2, fillOpacity: 0.5 }} />
                                    <Bar dataKey="rmsCm" name="RMS (cm)" minPointSize={3} radius={[2, 2, 0, 0]} isAnimationActive={false}>
                                      {parsedAudit.slrRows.map((entry) => (
                                        <Cell
                                          key={entry.basinId}
                                          fill={(entry.rmsCm ?? 0) >= 0.4 ? COLORS_CSS.warn : SERIES[3]}
                                        />
                                      ))}
                                    </Bar>
                                  </BarChart>
                                </ResponsiveContainer>
                              </div>
                            </div>
                          </div>
                        )}

                        <div className="overflow-x-auto rounded border border-line bg-surface-1">
                          <table aria-label="Case 08 exact artifact audit summary" className="w-full border-collapse text-caption">
                            <thead>
                              <tr className="border-b border-line text-left text-ink-3">
                                <th className="px-2.5 py-1.5 font-medium">Audit &amp; basin</th>
                                <th className="px-2 py-1.5 text-right font-medium">Primary</th>
                                <th className="px-2 py-1.5 text-right font-medium">Comparison</th>
                                <th className="px-2 py-1.5 text-right font-medium">&Delta;slope</th>
                                <th className="px-2.5 py-1.5 text-right font-medium">Diagnostic</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-line">
                              {parsedAudit.gapRows.map((row) => (
                                <tr key={`gap-${row.basinId}`}>
                                  <td className="px-2.5 py-1.5 text-ink-1">Gap · {row.name}</td>
                                  <td className="tnum px-2 py-1.5 text-right text-ink-1">{fmtSigned(row.realSlope, 4)}</td>
                                  <td className="tnum px-2 py-1.5 text-right text-ink-2">{fmtSigned(row.interpSlope, 4)}</td>
                                  <td className="tnum px-2 py-1.5 text-right text-ink-1">
                                    {row.slopeDiff !== null ? fmtSigned(row.slopeDiff, 4) : '—'}
                                  </td>
                                  <td className="tnum px-2.5 py-1.5 text-right text-ink-3">
                                    n {row.realN}→{row.interpN} · p_HR {formatAuditP(row.realPHr)}→{formatAuditP(row.interpPHr)}
                                  </td>
                                </tr>
                              ))}
                              {parsedAudit.slrRows.map((row) => (
                                <tr key={`slr-${row.basinId}`}>
                                  <td className="px-2.5 py-1.5 text-ink-1">C20/C30 · {row.name}</td>
                                  <td className="tnum px-2 py-1.5 text-right text-ink-1">{fmtSigned(row.slrSlope, 4)}</td>
                                  <td className="tnum px-2 py-1.5 text-right text-ink-2">{fmtSigned(row.masconSlope, 4)}</td>
                                  <td className="tnum px-2 py-1.5 text-right text-ink-1">
                                    {row.slopeDiff !== null ? fmtSigned(row.slopeDiff, 4) : '—'}
                                  </td>
                                  <td className="tnum px-2.5 py-1.5 text-right text-ink-3">
                                    RMS {row.rmsCm !== null ? `${row.rmsCm.toFixed(3)} cm` : '—'} · HAC p {formatAuditP(row.pairedHacP)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    ) : (
                      <p className="m-0 text-caption text-ink-3">
                        Audits 11-month gap interpolation (n inflation and p-value shifts) and SLR-C20/C30 vs Mascon-C20/C30 polar slope shifts (cm/yr).
                      </p>
                    )}
                  </div>
                )}

                {/* Driver mechanism */}
                <p className="text-label text-ink-2 border-t border-line pt-3">
                  <span className="text-ink-1 font-medium">Driver: </span>
                  {caseItem.driverMechanism}
                </p>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
