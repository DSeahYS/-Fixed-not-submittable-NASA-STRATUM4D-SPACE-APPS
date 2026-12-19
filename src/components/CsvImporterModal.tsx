import { useState, useMemo, useRef, useEffect, type DragEvent, type ChangeEvent } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ReferenceLine,
} from 'recharts';
import {
  X,
  Upload,
  FileSpreadsheet,
  AlertTriangle,
  ShieldCheck,
  Activity,
  Sparkles,
  Download,
} from 'lucide-react';
import { useModalDialog } from './shell/useModalDialog';
import type { BasinFeature } from './Globe';
import { loadBasinSeries, type BasinTimeSeries } from '../lib/basinSeriesLoader';
import { inspectCsvText, parseCsvTimeSeries, type DetectedCsvFormat } from '../lib/csvParser';
import {
  calculateTheilSenSlope,
  runFourTestConsensus,
  detectPettittChangePoint,
  calculateObservationHorizon,
  calculateLinearRegressionTTest,
  computeWindowSensitivityMatrix,
  removeSeasonalCycleByMonth,
  calculatePearsonR,
  calculatePairedNeweyWestHAC,
  toDecimalYear,
  formatDecadalTrend,
} from '../lib/statistics';
import { CHART, COLORS, SERIES } from '../theme/colors';

export interface CsvImporterModalProps {
  onClose: () => void;
  isStudentMode?: boolean;
  allBasins?: BasinFeature[];
}

type BasinCompareVar = 'tws' | 'precip' | 'soil' | 'ndvi' | 'temp' | 'et';

const BASIN_VAR_OPTIONS: Array<{ key: BasinCompareVar; label: string; plainLabel: string; unit: string }> = [
  { key: 'tws', label: 'TWS (GRACE RL06.3)', plainLabel: 'Water storage (GRACE)', unit: 'cm' },
  { key: 'precip', label: 'Precipitation anomaly', plainLabel: 'Rainfall difference', unit: 'mm/d' },
  { key: 'soil', label: 'Soil moisture', plainLabel: 'Root-zone soil moisture', unit: 'frac' },
  { key: 'ndvi', label: 'MODIS NDVI', plainLabel: 'Plant greenness (NDVI)', unit: 'NDVI' },
  { key: 'temp', label: 'T2M Temperature', plainLabel: 'Air temperature', unit: '°C' },
  { key: 'et', label: 'Evapotranspiration (ET)', plainLabel: 'Evapotranspiration (ET)', unit: 'mm/d' },
];

function getRawBasinVarArray(ts: BasinTimeSeries, key: BasinCompareVar): (number | null)[] {
  switch (key) {
    case 'tws':
      return ts.raw ?? ts.deseasonalized ?? [];
    case 'precip':
      return ts.precip_anom ?? [];
    case 'soil':
      return ts.soil_moisture ?? ts.gwetprof ?? [];
    case 'ndvi':
      return ts.modis_ndvi ?? [];
    case 'temp':
      return ts.t2m ?? [];
    case 'et':
      return ts.evap_lis ?? ts.evptrns ?? [];
  }
}

function hasFiniteValues(arr: (number | null | undefined)[] | undefined): boolean {
  if (!arr) return false;
  return arr.some((v) => typeof v === 'number' && Number.isFinite(v));
}

function getBasinDisplayName(basin: BasinFeature): string {
  return basin.properties.basin_name ?? basin.properties.name ?? basin.properties.basin_id;
}

const FORMAT_LABELS: Record<DetectedCsvFormat, string> = {
  NASA_POWER: 'NASA POWER',
  GIOVANNI: 'Giovanni',
  APPEEARS: 'AppEEARS',
  CUAHSI_HYDROCLIENT: 'CUAHSI HydroClient',
  NOAA_PSL: 'NOAA PSL',
  GENERIC_TSV: 'Generic TSV',
  GENERIC_CSV: 'Generic CSV',
};

function buildSampleNasaPowerCsv(): string {
  const lines = [
    '-BEGIN HEADER-',
    'NASA/POWER CERES/MERRA2 Native Resolution Monthly and Annual',
    'Location: Latitude 36.7500 Longitude -119.7500 (California Central Valley)',
    'Parameters: T2M (C), PRECTOTCORR (mm/day), GWETROOT (fraction)',
    '-END HEADER-',
    'YEAR,MO,T2M,PRECTOTCORR,GWETROOT',
  ];

  // Deterministic 2002-2025 monthly telemetry with realistic warming, drying, and 2 missing (-999) cells
  for (let yr = 2002; yr <= 2025; yr++) {
    const t = yr - 2002;
    for (let mo = 1; mo <= 12; mo++) {
      const seasonPhase = ((mo - 1) / 12) * Math.PI * 2;
      const oscillation = Math.sin(((yr - 2002) * 12 + mo) * 0.19) * 0.45;
      const temp =
        yr === 2017 && mo === 8
          ? -999
          : +(17.2 + 0.048 * t + 9.2 * Math.sin(seasonPhase - 1.7) + oscillation).toFixed(2);
      const precip =
        yr === 2018 && mo === 1
          ? -999
          : +Math.max(0.02, 1.45 - 0.014 * t + 1.25 * Math.cos(seasonPhase) + oscillation * 0.35).toFixed(2);
      const soil = +Math.max(
        0.12,
        Math.min(0.85, 0.46 - 0.0038 * t + 0.14 * Math.cos(seasonPhase - 0.4) + oscillation * 0.02)
      ).toFixed(3);
      lines.push(`${yr},${mo},${temp},${precip},${soil}`);
    }
  }

  return lines.join('\n');
}

const SAMPLE_NASA_POWER_CSV = buildSampleNasaPowerCsv();

function fmtP(p: number): string {
  return p < 0.001 ? '< 0.001' : p.toFixed(3);
}

function fmtPLabel(label: string, p: number): string {
  const s = fmtP(p);
  return s.startsWith('<') ? `${label} ${s}` : `${label} = ${s}`;
}

function deriveSensitivityWindows(validYears: number[]): { startYears: number[]; endYears: number[] } {
  if (validYears.length < 4) {
    return { startYears: [2002, 2005, 2008], endYears: [2020, 2023, 2026] };
  }
  const minY = Math.floor(Math.min(...validYears));
  const maxY = Math.floor(Math.max(...validYears));
  if (minY <= 2003 && maxY >= 2023) {
    return { startYears: [2002, 2005, 2008], endYears: [2020, 2023, 2026] };
  }
  const span = Math.max(4, maxY - minY);
  const s1 = minY;
  const s2 = Math.min(maxY - 2, minY + Math.max(1, Math.round(span * 0.15)));
  const s3 = Math.min(maxY - 1, minY + Math.max(2, Math.round(span * 0.3)));
  const e1 = Math.max(s3 + 1, maxY - Math.max(2, Math.round(span * 0.25)));
  const e2 = Math.max(e1 + 1, maxY - Math.max(1, Math.round(span * 0.1)));
  const e3 = Math.max(e2 + 1, maxY);
  return {
    startYears: Array.from(new Set([s1, s2, s3])).slice(0, 3),
    endYears: Array.from(new Set([e1, e2, e3])).slice(0, 3),
  };
}

export default function CsvImporterModal({
  onClose,
  isStudentMode = false,
  allBasins = [],
}: CsvImporterModalProps) {
  const dialog = useModalDialog<HTMLDivElement>(onClose);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [rawText, setRawText] = useState<string>('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [selectedColumn, setSelectedColumn] = useState<string>('');
  const [unitLabel, setUnitLabel] = useState<string>('');
  const [stripSeasonality, setStripSeasonality] = useState<boolean>(true);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [compareBasinId, setCompareBasinId] = useState<string>('');
  const [compareVar, setCompareVar] = useState<BasinCompareVar>('tws');
  const [loadedBasinState, setLoadedBasinState] = useState<{ id: string; series: BasinTimeSeries | null } | null>(null);

  const sortedBasins = useMemo(
    () => [...allBasins].sort((a, b) => getBasinDisplayName(a).localeCompare(getBasinDisplayName(b))),
    [allBasins]
  );

  const selectedBasin = useMemo(
    () => (compareBasinId ? allBasins.find((b) => b.properties.basin_id === compareBasinId) ?? null : null),
    [allBasins, compareBasinId]
  );

  const inlineBasinSeries = useMemo<BasinTimeSeries | null>(() => {
    const ts = selectedBasin?.properties.time_series;
    if (ts && (ts.dates?.length || ts.timestamps?.length)) return ts;
    return null;
  }, [selectedBasin]);

  useEffect(() => {
    if (!compareBasinId || inlineBasinSeries) return;
    let cancelled = false;
    loadBasinSeries(compareBasinId).then((series) => {
      if (!cancelled) {
        setLoadedBasinState({ id: compareBasinId, series });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [compareBasinId, inlineBasinSeries]);

  const activeBasinSeries = inlineBasinSeries ?? (loadedBasinState?.id === compareBasinId ? loadedBasinState.series : null);
  const isLoadingBasin = Boolean(compareBasinId && !inlineBasinSeries && loadedBasinState?.id !== compareBasinId);

  const availableBasinVars = useMemo(() => {
    if (!activeBasinSeries) return BASIN_VAR_OPTIONS.filter((o) => o.key === 'tws');
    const available = BASIN_VAR_OPTIONS.filter((o) => hasFiniteValues(getRawBasinVarArray(activeBasinSeries, o.key)));
    return available.length > 0 ? available : BASIN_VAR_OPTIONS.filter((o) => o.key === 'tws');
  }, [activeBasinSeries]);

  const effectiveCompareVar: BasinCompareVar = availableBasinVars.some((o) => o.key === compareVar)
    ? compareVar
    : availableBasinVars[0]?.key ?? 'tws';

  const table = useMemo(() => (rawText.trim() ? inspectCsvText(rawText) : null), [rawText]);

  const activeColumn = useMemo(() => {
    if (!table || table.numericColumns.length === 0) return '';
    const match = table.numericColumns.find((c) => c.name === selectedColumn);
    return match ? match.name : table.numericColumns[0].name;
  }, [table, selectedColumn]);

  const parsedSeries = useMemo(() => {
    if (!rawText.trim() || !activeColumn) return null;
    return parseCsvTimeSeries(rawText, activeColumn);
  }, [rawText, activeColumn]);

  const analysis = useMemo(() => {
    if (!parsedSeries || parsedSeries.dates.length < 4) return null;

    const deseasonalizedValues = removeSeasonalCycleByMonth(
      parsedSeries.dates,
      parsedSeries.values
    );
    const activeValues = stripSeasonality ? deseasonalizedValues : parsedSeries.values;
    const comparisonValues = stripSeasonality ? parsedSeries.values : deseasonalizedValues;

    const validPairs: Array<{ date: string; year: number; value: number }> = [];
    for (let i = 0; i < parsedSeries.dates.length; i++) {
      const v = activeValues[i];
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      const yr = toDecimalYear(parsedSeries.dates[i]);
      if (!Number.isFinite(yr)) continue;
      validPairs.push({ date: parsedSeries.dates[i], year: yr, value: v });
    }

    if (validPairs.length < 4) return null;

    validPairs.sort((a, b) => a.year - b.year);
    const validYears = validPairs.map((p) => p.year);
    const validValues = validPairs.map((p) => p.value);

    const sen = calculateTheilSenSlope(activeValues, 1, parsedSeries.dates);
    const consensus = runFourTestConsensus(parsedSeries.dates, activeValues);

    const comparisonSen = calculateTheilSenSlope(comparisonValues, 1, parsedSeries.dates);
    const comparisonConsensus = runFourTestConsensus(parsedSeries.dates, comparisonValues);

    // Downsample Pettitt if series exceeds 1,200 points so UI stays instantaneous
    const pettittStride = validValues.length > 1200 ? Math.ceil(validValues.length / 1200) : 1;
    const pettittVals =
      pettittStride > 1 ? validValues.filter((_, idx) => idx % pettittStride === 0) : validValues;
    const pettittYrs =
      pettittStride > 1 ? validYears.filter((_, idx) => idx % pettittStride === 0) : validYears;
    const pettitt = detectPettittChangePoint(pettittVals, pettittYrs);

    const ols = calculateLinearRegressionTTest(validYears, validValues);
    const minYr = validYears[0];
    const maxYr = validYears[validYears.length - 1];
    const spanMonths = Math.max(12, Math.round((maxYr - minYr) * 12));
    const horizon = calculateObservationHorizon(
      spanMonths,
      Math.round(maxYr),
      sen.slope,
      ols.sigmaResidual,
      consensus.mkHamedRao.rho1,
      true
    );

    const windows = deriveSensitivityWindows(validYears);
    const sensitivityCells = computeWindowSensitivityMatrix(
      parsedSeries.dates,
      activeValues,
      windows.startYears,
      windows.endYears
    );

    const chartData = parsedSeries.dates
      .map((date, idx) => {
        const decYr = toDecimalYear(date);
        const raw = activeValues[idx];
        const trend = Number.isFinite(decYr)
          ? parseFloat((sen.intercept + sen.slope * decYr).toFixed(4))
          : null;
        return {
          date,
          decYr,
          raw,
          trend,
        };
      })
      .filter((pt) => Number.isFinite(pt.decYr))
      .sort((a, b) => a.decYr - b.decYr);

    const formatted = formatDecadalTrend(
      sen.slope,
      unitLabel.trim() || 'units',
      consensus.mkHamedRao.p,
      undefined,
      sen.ciLow,
      sen.ciHigh
    );

    return {
      validCount: validValues.length,
      stripSeasonality,
      activeValues,
      sen,
      consensus,
      comparisonSen,
      comparisonConsensus,
      pettitt,
      horizon,
      windows,
      sensitivityCells,
      chartData,
      formatted,
      breakpointDate:
        validPairs.find((p) => p.year >= pettitt.breakpointYear)?.date ??
        parsedSeries.dates[0],
    };
  }, [parsedSeries, unitLabel, stripSeasonality]);

  const basinComparison = useMemo(() => {
    if (!analysis || !parsedSeries || !selectedBasin || !activeBasinSeries) return null;
    const basinDates = activeBasinSeries.dates ?? activeBasinSeries.timestamps ?? [];
    if (!basinDates.length) return null;

    const varMeta = BASIN_VAR_OPTIONS.find((o) => o.key === effectiveCompareVar) ?? BASIN_VAR_OPTIONS[0];
    let basinValues: (number | null)[];
    if (effectiveCompareVar === 'tws') {
      basinValues = stripSeasonality
        ? (activeBasinSeries.deseasonalized ?? activeBasinSeries.raw ?? [])
        : (activeBasinSeries.raw ?? activeBasinSeries.deseasonalized ?? []);
    } else {
      const rawVar = getRawBasinVarArray(activeBasinSeries, effectiveCompareVar);
      basinValues =
        stripSeasonality && effectiveCompareVar !== 'precip'
          ? removeSeasonalCycleByMonth(basinDates, rawVar)
          : rawVar;
    }

    const csvBuckets = new Map<string, { sum: number; count: number }>();
    for (let i = 0; i < Math.min(parsedSeries.dates.length, analysis.activeValues.length); i++) {
      const v = analysis.activeValues[i];
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      const ym = parsedSeries.dates[i].trim().slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(ym)) continue;
      const bucket = csvBuckets.get(ym);
      if (bucket) {
        bucket.sum += v;
        bucket.count += 1;
      } else {
        csvBuckets.set(ym, { sum: v, count: 1 });
      }
    }

    const basinMap = new Map<string, number>();
    for (let i = 0; i < Math.min(basinDates.length, basinValues.length); i++) {
      const v = basinValues[i];
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      const ym = basinDates[i].trim().slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym)) basinMap.set(ym, v);
    }

    const overlapDates = Array.from(csvBuckets.keys())
      .filter((ym) => basinMap.has(ym))
      .sort();

    if (overlapDates.length === 0) {
      return { n: 0, varMeta, r: 0, hac: null, chartData: [] };
    }

    const csvVals = overlapDates.map((ym) => {
      const b = csvBuckets.get(ym)!;
      return b.sum / b.count;
    });
    const basinVals = overlapDates.map((ym) => basinMap.get(ym)!);

    const r = calculatePearsonR(csvVals, basinVals);
    const hac = calculatePairedNeweyWestHAC(overlapDates, csvVals, overlapDates, basinVals);

    const chartData = overlapDates.map((date, idx) => ({
      date,
      csvVal: Number(csvVals[idx].toFixed(4)),
      basinVal: Number(basinVals[idx].toFixed(4)),
    }));

    return { n: overlapDates.length, varMeta, r, hac, chartData };
  }, [analysis, parsedSeries, selectedBasin, activeBasinSeries, effectiveCompareVar, stripSeasonality]);

  const handleLoadText = (text: string, name: string | null = null) => {
    setRawText(text);
    setFileName(name);
    const inspected = inspectCsvText(text);
    if (inspected.numericColumns.length > 0) {
      setSelectedColumn(inspected.numericColumns[0].name);
    } else {
      setSelectedColumn('');
    }
  };

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      handleLoadText(content, file.name);
    };
    reader.readAsText(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  };

  const handleLoadSample = () => {
    setUnitLabel('°C');
    handleLoadText(SAMPLE_NASA_POWER_CSV, 'sample_nasa_power_central_valley.csv');
  };

  const unitSuffix = unitLabel.trim() ? ` ${unitLabel.trim()}/yr` : ' /yr';

  const triggerDownload = (content: string, mimeType: string, filename: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportJson = () => {
    if (!analysis || !table || !parsedSeries) return;
    const payload = {
      generatedAt: new Date().toISOString(),
      sourceFile: fileName ?? 'pasted-csv',
      detectedFormat: table.detectedFormat,
      column: activeColumn,
      unit: unitLabel.trim() || null,
      deseasonalized12MonthCycleRemoved: analysis.stripSeasonality,
      validObservations: analysis.validCount,
      skippedMissing: parsedSeries.skippedMissing,
      theilSen: analysis.sen,
      fourTestConsensus: analysis.consensus,
      pettittChangePoint: analysis.pettitt,
      weatherheadHorizon: analysis.horizon,
      windowSensitivityMatrix: analysis.sensitivityCells,
      comparisonOppositeSeasonalityMode: {
        mode: analysis.stripSeasonality ? 'raw_un_deseasonalized' : 'deseasonalized_12mo_removed',
        theilSen: analysis.comparisonSen,
        hamedRaoP: analysis.comparisonConsensus.mkHamedRao.p,
        consensus: analysis.comparisonConsensus.consensus,
      },
    };
    triggerDownload(JSON.stringify(payload, null, 2), 'application/json;charset=utf-8', 'csv-trend-audit.json');
  };

  const handleExportMarkdown = () => {
    if (!analysis || !table || !parsedSeries) return;
    const unit = unitLabel.trim() || 'units';
    const modeLabel = analysis.stripSeasonality
      ? 'Deseasonalized (12-month seasonal cycle removed)'
      : 'Raw series (seasonal cycle retained)';
    const otherModeLabel = analysis.stripSeasonality ? 'Raw series' : 'Deseasonalized';
    const matrixHeader = `| Start \\ End | ${analysis.windows.endYears.join(' | ')} |`;
    const matrixSep = `|---|${analysis.windows.endYears.map(() => '---:').join('|')}|`;
    const matrixRows = analysis.windows.startYears.map((sy) => {
      const cells = analysis.windows.endYears.map((ey) => {
        const cell = analysis.sensitivityCells.find((c) => c.startYear === sy && c.endYear === ey);
        if (!cell || cell.n < 4) return '—';
        return `${cell.slope >= 0 ? '+' : ''}${cell.slope.toFixed(3)} (${fmtP(cell.pHamedRao).startsWith('<') ? `p* ${fmtP(cell.pHamedRao)}` : `p*=${fmtP(cell.pHamedRao)}`})`;
      });
      return `| ${sy} | ${cells.join(' | ')} |`;
    });

    const md = [
      `# Stratum-4D CSV Trend Diagnostic Audit`,
      ``,
      `- **Source:** ${fileName ?? 'Pasted CSV/TSV'} (${FORMAT_LABELS[table.detectedFormat]})`,
      `- **Column / Unit:** \`${activeColumn}\` (${unit})`,
      `- **Seasonality Mode:** ${modeLabel}`,
      `- **Valid Observations:** ${analysis.validCount} (skipped missing/sentinel: ${parsedSeries.skippedMissing})`,
      ``,
      `## Summary Diagnostics`,
      `- **Theil-Sen Slope:** ${analysis.sen.slope >= 0 ? '+' : ''}${analysis.sen.slope.toFixed(4)} ${unit}/yr (95% CI [${analysis.sen.ciLow.toFixed(4)}, ${analysis.sen.ciHigh.toFixed(4)}])`,
      `- **4-Test Consensus:** ${analysis.consensus.consensus}`,
      `- **Hamed-Rao MMK:** Z = ${analysis.consensus.mkHamedRao.z.toFixed(2)}, ${fmtP(analysis.consensus.mkHamedRao.p).startsWith('<') ? `p* ${fmtP(analysis.consensus.mkHamedRao.p)}` : `p* = ${fmtP(analysis.consensus.mkHamedRao.p)}`}, n* = ${analysis.consensus.mkHamedRao.nStar}, ρ₁ = ${analysis.consensus.mkHamedRao.rho1}`,
      `- **Naive MK:** Z = ${analysis.consensus.mkOriginal.z.toFixed(2)}, ${fmtP(analysis.consensus.mkOriginal.p).startsWith('<') ? `p ${fmtP(analysis.consensus.mkOriginal.p)}` : `p = ${fmtP(analysis.consensus.mkOriginal.p)}`}`,
      `- **Seasonal MK (Hirsch-Slack):** Z = ${analysis.consensus.mkSeasonal.z.toFixed(2)}, ${fmtP(analysis.consensus.mkSeasonal.p).startsWith('<') ? `p ${fmtP(analysis.consensus.mkSeasonal.p)}` : `p = ${fmtP(analysis.consensus.mkSeasonal.p)}`}`,
      `- **AR(1)-OLS (Santer et al.):** β = ${analysis.consensus.olsAr1.slope.toFixed(4)}, ${fmtP(analysis.consensus.olsAr1.p).startsWith('<') ? `p ${fmtP(analysis.consensus.olsAr1.p)}` : `p = ${fmtP(analysis.consensus.olsAr1.p)}`}, n_eff = ${analysis.consensus.olsAr1.nEff}`,
      `- **Pettitt Change-Point:** ${Math.round(analysis.pettitt.breakpointYear)} (${fmtP(analysis.pettitt.pValue).startsWith('<') ? `p ${fmtP(analysis.pettitt.pValue)}` : `p = ${fmtP(analysis.pettitt.pValue)}`}, ${analysis.pettitt.isSignificantShift ? 'significant shift' : 'non-significant'})`,
      `- **Weatherhead Horizon:** ${analysis.horizon.requiredYears} yrs required (${analysis.horizon.isDetectable ? `detectable at ${analysis.horizon.currentYears} yrs` : `+${analysis.horizon.additionalYears} yrs needed, target ${analysis.horizon.targetYear}`})`,
      ``,
      `## Seasonality Comparison`,
      `- **${otherModeLabel} slope:** ${analysis.comparisonSen.slope >= 0 ? '+' : ''}${analysis.comparisonSen.slope.toFixed(4)} ${unit}/yr (Hamed-Rao ${fmtP(analysis.comparisonConsensus.mkHamedRao.p).startsWith('<') ? `p* ${fmtP(analysis.comparisonConsensus.mkHamedRao.p)}` : `p* = ${fmtP(analysis.comparisonConsensus.mkHamedRao.p)}`}, ${analysis.comparisonConsensus.consensus})`,
      ``,
      `## Window Sensitivity Matrix (${unit}/yr)`,
      matrixHeader,
      matrixSep,
      ...matrixRows,
      ``,
    ].join('\n');

    triggerDownload(md, 'text/markdown;charset=utf-8', 'csv-trend-audit.md');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 backdrop-blur-sm p-4 sm:p-6"
      onClick={onClose}
    >
      <div
        {...dialog.props}
        aria-labelledby="csv-importer-title"
        onClick={(e) => e.stopPropagation()}
        className="popover w-full max-w-5xl flex flex-col max-h-[90vh] overflow-hidden outline-none"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-line flex items-start justify-between gap-4">
          <div>
            <h2 id="csv-importer-title" className="text-title text-ink-1 font-semibold flex items-center gap-2">
              <FileSpreadsheet size={18} className="text-accent" aria-hidden="true" />
              Load your own NASA CSV
            </h2>
            <p className="text-label text-ink-2 mt-1">
              {isStudentMode
                ? 'Explore your own NASA CSV or table right in the browser — check whether a trend is real, spot major shifts, and compare against any basin.'
                : 'Client-side non-parametric trend diagnostics for NASA POWER, Giovanni, AppEEARS, CUAHSI HydroClient, NOAA PSL, or any CSV/TSV time series.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close CSV importer"
            className="btn btn-ghost btn-sm shrink-0 w-7 px-0"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto bg-surface-1 px-5 py-4 flex flex-col gap-4">
          {/* Input controls: dropzone + sample button + paste */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={handleDrop}
              className={`rounded-md border border-dashed p-4 flex flex-col justify-between gap-3 transition-colors ${
                isDragOver ? 'border-accent bg-surface-2' : 'border-line bg-canvas'
              }`}
            >
              <div className="flex items-start gap-3">
                <Upload size={18} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-label font-medium text-ink-1">
                    {fileName ? `Loaded: ${fileName}` : 'Drop a CSV, TSV, or TXT file here'}
                  </div>
                  <p className="text-caption text-ink-3 mt-0.5">
                    Supports NASA POWER headers, Giovanni metadata, AppEEARS exports, CUAHSI WaterML tables, NOAA PSL monthly matrices, and standard ISO date tables.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt"
                  onChange={handleFileChange}
                  className="sr-only"
                  id="csv-file-input"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn btn-secondary btn-sm"
                >
                  <Upload size={14} aria-hidden="true" />
                  <span>Choose file</span>
                </button>
                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="btn btn-primary btn-sm"
                >
                  <Sparkles size={14} aria-hidden="true" />
                  <span>Load sample NASA POWER CSV</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="csv-paste-input" className="text-label font-medium text-ink-2">
                Or paste CSV / TSV text directly
              </label>
              <textarea
                id="csv-paste-input"
                value={rawText}
                onChange={(e) => {
                  const val = e.target.value;
                  setRawText(val);
                  setFileName(null);
                  const inspected = inspectCsvText(val);
                  if (inspected.numericColumns.length > 0 && !inspected.numericColumns.some((c) => c.name === selectedColumn)) {
                    setSelectedColumn(inspected.numericColumns[0].name);
                  }
                }}
                placeholder="YEAR,MO,T2M,PRECTOTCORR&#10;2002,1,12.4,2.1&#10;..."
                rows={4}
                className="w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-caption text-ink-1 placeholder:text-ink-3 resize-y focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          {/* Column & Format Controls */}
          {table && (
            <div className="flex flex-wrap items-end gap-3 rounded-md border border-line bg-surface-2 p-3">
              <div className="flex flex-col gap-1">
                <span className="text-caption text-ink-3">Detected format</span>
                <div className="flex items-center gap-2 h-9">
                  <span className="tag">{FORMAT_LABELS[table.detectedFormat]}</span>
                  <span className="text-caption text-ink-2 tnum">
                    {table.dates.length} rows ({table.dateColumnDescription})
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-1 min-w-[180px] flex-1">
                <label htmlFor="csv-column-select" className="text-caption text-ink-3">
                  Numeric column
                </label>
                <select
                  id="csv-column-select"
                  value={activeColumn}
                  onChange={(e) => setSelectedColumn(e.target.value)}
                  className="field w-full"
                  disabled={table.numericColumns.length === 0}
                >
                  {table.numericColumns.length === 0 ? (
                    <option value="">No numeric columns detected</option>
                  ) : (
                    table.numericColumns.map((col) => (
                      <option key={col.index} value={col.name}>
                        {col.name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="flex flex-col gap-1 w-36">
                <label htmlFor="csv-unit-input" className="text-caption text-ink-3">
                  Unit label (optional)
                </label>
                <input
                  id="csv-unit-input"
                  type="text"
                  value={unitLabel}
                  onChange={(e) => setUnitLabel(e.target.value)}
                  placeholder="e.g. °C, cm, mm/d"
                  className="field w-full"
                />
              </div>

              {parsedSeries && (
                <div className="flex flex-col gap-1">
                  <span className="text-caption text-ink-3">Missing / sentinel cells</span>
                  <div className="flex items-center gap-2 h-9">
                    <span className={`tag tnum ${parsedSeries.skippedMissing > 0 ? 'tag-warn' : ''}`}>
                      {parsedSeries.skippedMissing} skipped (-999 / NaN)
                    </span>
                  </div>
                </div>
              )}

              <div className="flex w-full flex-wrap items-center justify-between gap-3 border-t border-line pt-2.5">
                <label className="inline-flex cursor-pointer items-center gap-2 text-caption text-ink-1">
                  <input
                    type="checkbox"
                    checked={stripSeasonality}
                    onChange={(e) => setStripSeasonality(e.target.checked)}
                    className="h-4 w-4 accent-accent cursor-pointer"
                  />
                  <span>Remove 12-month seasonal cycle</span>
                </label>

                {analysis && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="btn btn-secondary btn-sm"
                    >
                      <Download size={13} aria-hidden="true" />
                      <span>Export JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportMarkdown}
                      className="btn btn-secondary btn-sm"
                    >
                      <Download size={13} aria-hidden="true" />
                      <span>Export Markdown</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {analysis && (
            <div className="rounded-md border border-line bg-canvas px-3 py-2 text-caption text-ink-2 tnum">
              {analysis.stripSeasonality ? (
                <span>
                  <strong className="text-ink-1">12-month seasonal cycle removed</strong>{' '}
                  {isStudentMode ? (
                    <>
                      so repeating winter/summer swings do not hide the long-term direction (adjusted:{' '}
                      <strong className="text-ink-1">
                        {analysis.sen.slope >= 0 ? '+' : ''}
                        {analysis.sen.slope.toFixed(4)}
                        {unitSuffix}
                      </strong>
                      , {fmtPLabel('adjusted p', analysis.consensus.mkHamedRao.p)} vs. raw:{' '}
                      {analysis.comparisonSen.slope >= 0 ? '+' : ''}
                      {analysis.comparisonSen.slope.toFixed(4)}
                      {unitSuffix}, {fmtPLabel('p', analysis.comparisonConsensus.mkHamedRao.p)}).
                    </>
                  ) : (
                    <>
                      via <code>removeSeasonalCycleByMonth</code> before Theil-Sen / Hamed-Rao / AR(1)-OLS (deseasonalized:{' '}
                      <strong className="text-ink-1">
                        {analysis.sen.slope >= 0 ? '+' : ''}
                        {analysis.sen.slope.toFixed(4)}
                        {unitSuffix}
                      </strong>
                      , {fmtPLabel('p*', analysis.consensus.mkHamedRao.p)} vs. raw seasonal:{' '}
                      {analysis.comparisonSen.slope >= 0 ? '+' : ''}
                      {analysis.comparisonSen.slope.toFixed(4)}
                      {unitSuffix}, {fmtPLabel('p*', analysis.comparisonConsensus.mkHamedRao.p)}).
                    </>
                  )}
                </span>
              ) : (
                <span>
                  <strong className="text-warn">
                    {isStudentMode ? 'Raw seasonal swings included' : 'Raw un-deseasonalized series active'}
                  </strong>{' '}
                  (raw:{' '}
                  <strong className="text-ink-1">
                    {analysis.sen.slope >= 0 ? '+' : ''}
                    {analysis.sen.slope.toFixed(4)}
                    {unitSuffix}
                  </strong>
                  , {isStudentMode ? 'adjusted p' : 'p*'} = {fmtP(analysis.consensus.mkHamedRao.p)} vs. 12-month{' '}
                  {isStudentMode ? 'cycle removed' : 'deseasonalized'}:{' '}
                  {analysis.comparisonSen.slope >= 0 ? '+' : ''}
                  {analysis.comparisonSen.slope.toFixed(4)}
                  {unitSuffix}, {isStudentMode ? 'adjusted p' : 'p*'} = {fmtP(analysis.comparisonConsensus.mkHamedRao.p)}).
                </span>
              )}
            </div>
          )}

          {/* Diagnostics & Chart */}
          {rawText.trim() && !analysis && (
            <div className="rounded-md border border-line bg-canvas p-4 text-label text-ink-2">
              At least 4 valid dated numeric observations are needed to run Theil-Sen, 4-test consensus, Pettitt change-point, and Weatherhead horizon diagnostics.
            </div>
          )}

          {analysis && (
            <div className="flex flex-col gap-4">
              {/* Top summary cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-md border border-line bg-canvas p-3">
                  <div className="text-caption text-ink-3">
                    {isStudentMode ? 'Typical yearly change' : 'Theil-Sen robust slope'}
                  </div>
                  <div className="text-body font-semibold text-ink-1 tnum mt-1">
                    {analysis.sen.slope >= 0 ? '+' : ''}
                    {analysis.sen.slope.toFixed(4)}
                    {unitSuffix}
                  </div>
                  <div className="text-caption text-ink-3 tnum mt-0.5">
                    {isStudentMode ? 'Likely range' : '95% CI'} [{analysis.sen.ciLow.toFixed(4)}, {analysis.sen.ciHigh.toFixed(4)}]
                  </div>
                </div>

                <div className="rounded-md border border-line bg-canvas p-3">
                  <div className="text-caption text-ink-3">
                    {isStudentMode ? '4-Check Agreement' : '4-Test Consensus'}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5">
                    {analysis.consensus.methodsDisagree ? (
                      <span className="tag tag-warn">
                        <AlertTriangle size={12} aria-hidden="true" />
                        {isStudentMode ? 'Checks disagree' : 'Methods disagree'}
                      </span>
                    ) : analysis.consensus.consensus === 'AGREE_SIGNIFICANT' ? (
                      <span className="tag">
                        <ShieldCheck size={12} className="text-ok" aria-hidden="true" />
                        {isStudentMode ? 'All 4 agree: real trend' : 'All 4 tests significant'}
                      </span>
                    ) : (
                      <span className="tag">
                        <Activity size={12} aria-hidden="true" />
                        {isStudentMode ? 'No clear trend' : 'All 4 tests null'}
                      </span>
                    )}
                  </div>
                  <div className="text-caption text-ink-3 tnum mt-1">
                    {isStudentMode
                      ? `${analysis.validCount} points (~${analysis.consensus.mkHamedRao.nStar} independent, persistence ${analysis.consensus.mkHamedRao.rho1})`
                      : `n = ${analysis.validCount}, n* = ${analysis.consensus.mkHamedRao.nStar} (ρ₁ = ${analysis.consensus.mkHamedRao.rho1})`}
                  </div>
                </div>

                <div className="rounded-md border border-line bg-canvas p-3">
                  <div className="text-caption text-ink-3">
                    {isStudentMode ? 'Biggest shift year' : 'Pettitt change-point'}
                  </div>
                  <div className="text-body font-semibold text-ink-1 tnum mt-1">
                    {Math.round(analysis.pettitt.breakpointYear)}
                  </div>
                  <div className="text-caption text-ink-3 tnum mt-0.5">
                    {fmtPLabel('p', analysis.pettitt.pValue)} ({analysis.pettitt.isSignificantShift
                      ? isStudentMode ? 'clear jump' : 'significant shift'
                      : isStudentMode ? 'gradual change' : 'gradual / non-significant'})
                  </div>
                </div>

                <div className="rounded-md border border-line bg-canvas p-3">
                  <div className="text-caption text-ink-3">
                    {isStudentMode ? 'Years needed to confirm' : 'Weatherhead horizon'}
                  </div>
                  <div className="text-body font-semibold text-ink-1 tnum mt-1">
                    {analysis.horizon.requiredYears} yrs required
                  </div>
                  <div className="text-caption text-ink-3 tnum mt-0.5">
                    {analysis.horizon.isDetectable
                      ? isStudentMode
                        ? `Enough data (${analysis.horizon.currentYears} yrs collected)`
                        : `Detectable now (${analysis.horizon.currentYears} yrs observed)`
                      : isStudentMode
                        ? `Need ${analysis.horizon.additionalYears} more yrs (around ${analysis.horizon.targetYear})`
                        : `+${analysis.horizon.additionalYears} yrs needed (target ${analysis.horizon.targetYear})`}
                  </div>
                </div>
              </div>

              {/* Interactive Time Series Chart */}
              <div className="rounded-md border border-line bg-canvas p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="text-label font-medium text-ink-1">
                    {activeColumn} {unitLabel.trim() ? `(${unitLabel.trim()})` : ''} ·{' '}
                    {analysis.stripSeasonality ? 'Deseasonalized series (12-mo cycle removed)' : 'Raw series'} &amp; Theil-Sen trend
                  </div>
                  <div className="text-caption text-ink-3 tnum">
                    {analysis.formatted.decadalSlopeText} · Gaps preserved (connectNulls=false)
                  </div>
                </div>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={analysis.chartData} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
                      <CartesianGrid stroke={CHART.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="date" tick={CHART.tick} stroke={CHART.axis} minTickGap={28} />
                      <YAxis tick={CHART.tick} stroke={CHART.axis} width={52} />
                      <RechartsTooltip {...CHART.tooltip} />
                      <ReferenceLine
                        x={analysis.breakpointDate}
                        stroke={COLORS.warn}
                        strokeDasharray="4 4"
                        label={{
                          value: `Break ${Math.round(analysis.pettitt.breakpointYear)}`,
                          fill: COLORS.warn,
                          fontSize: 11,
                          position: 'insideTopRight',
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="raw"
                        name={activeColumn}
                        stroke={SERIES[0]}
                        strokeWidth={1.6}
                        dot={false}
                        connectNulls={false}
                      />
                      <Line
                        type="linear"
                        dataKey="trend"
                        name="Theil-Sen trend"
                        stroke={analysis.sen.slope >= 0 ? COLORS.wet3 : COLORS.dry3}
                        strokeWidth={2}
                        strokeDasharray="5 3"
                        dot={false}
                        connectNulls
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Four-Test Consensus Table + 3x3 Window Sensitivity */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-md border border-line bg-canvas p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <h3 className="m-0 text-label font-semibold text-ink-1">
                      {isStudentMode ? '4-Check Agreement Table' : '4-Test Methodological Consensus'}
                    </h3>
                    {analysis.consensus.methodsDisagree && (
                      <span className="tag tag-warn">{isStudentMode ? 'Checks disagree' : 'Methods disagree'}</span>
                    )}
                  </div>
                  <dl className="m-0 divide-y divide-line text-caption">
                    <div className="flex items-center justify-between py-1.5">
                      <dt className="text-ink-3">
                        {isStudentMode ? 'Basic trend check (ignores memory)' : 'Naive Mann-Kendall (uncorrected)'}
                      </dt>
                      <dd className="m-0 tnum text-ink-1">
                        Z = {analysis.consensus.mkOriginal.z.toFixed(2)}, {fmtP(analysis.consensus.mkOriginal.p).startsWith('<') ? `p ${fmtP(analysis.consensus.mkOriginal.p)}` : `p = ${fmtP(analysis.consensus.mkOriginal.p)}`}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-1.5">
                      <dt className="text-ink-3">
                        {isStudentMode ? 'Memory-adjusted check (Hamed-Rao)' : 'Hamed-Rao MK (AR corrected)'}
                      </dt>
                      <dd className="m-0 tnum text-ink-1">
                        Z = {analysis.consensus.mkHamedRao.z.toFixed(2)}, {fmtP(analysis.consensus.mkHamedRao.p).startsWith('<') ? `${isStudentMode ? 'adj. p' : 'p*'} ${fmtP(analysis.consensus.mkHamedRao.p)}` : `${isStudentMode ? 'adj. p' : 'p*'} = ${fmtP(analysis.consensus.mkHamedRao.p)}`} (n*={analysis.consensus.mkHamedRao.nStar})
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-1.5">
                      <dt className="text-ink-3">
                        {isStudentMode ? 'Season-by-season check' : 'Seasonal Mann-Kendall (Hirsch-Slack)'}
                      </dt>
                      <dd className="m-0 tnum text-ink-1">
                        Z = {analysis.consensus.mkSeasonal.z.toFixed(2)}, {fmtP(analysis.consensus.mkSeasonal.p).startsWith('<') ? `p ${fmtP(analysis.consensus.mkSeasonal.p)}` : `p = ${fmtP(analysis.consensus.mkSeasonal.p)}`} ({analysis.consensus.mkSeasonal.seasonsUsed} mo)
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-1.5">
                      <dt className="text-ink-3">
                        {isStudentMode ? 'Straight-line check (memory-adjusted)' : 'AR(1)-OLS (Santer et al.)'}
                      </dt>
                      <dd className="m-0 tnum text-ink-1">
                        β = {analysis.consensus.olsAr1.slope.toFixed(4)}, {fmtP(analysis.consensus.olsAr1.p).startsWith('<') ? `p ${fmtP(analysis.consensus.olsAr1.p)}` : `p = ${fmtP(analysis.consensus.olsAr1.p)}`} (n_eff={analysis.consensus.olsAr1.nEff})
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="rounded-md border border-line bg-canvas p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <h3 className="m-0 text-label font-semibold text-ink-1">
                      {isStudentMode ? 'Does start/end year change the answer?' : 'Window Sensitivity Matrix (Start × End)'}
                    </h3>
                    <span className="text-caption text-ink-3">
                      {isStudentMode ? 'Colored = clear trend (p < 0.05)' : 'Hamed-Rao p* < 0.05'}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-caption tnum">
                      <thead>
                        <tr className="text-ink-3 border-b border-line">
                          <th className="py-1 px-2 text-left font-medium">Start \ End</th>
                          {analysis.windows.endYears.map((endY) => (
                            <th key={endY} className="py-1 px-2 text-right font-medium">
                              {endY}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {analysis.windows.startYears.map((startY) => (
                          <tr key={startY}>
                            <th className="py-1.5 px-2 text-left font-medium text-ink-2">{startY}</th>
                            {analysis.windows.endYears.map((endY) => {
                              const cell = analysis.sensitivityCells.find(
                                (c) => c.startYear === startY && c.endYear === endY
                              );
                              if (!cell || cell.n < 4) {
                                return (
                                  <td key={endY} className="py-1.5 px-2 text-right text-ink-3">
                                    —
                                  </td>
                                );
                              }
                              return (
                                <td key={endY} className="py-1.5 px-2 text-right">
                                  <span
                                    className={
                                      cell.significant
                                        ? cell.slope < 0
                                          ? 'text-dry-3 font-semibold'
                                          : 'text-wet-3 font-semibold'
                                        : 'text-ink-3'
                                    }
                                    title={`n=${cell.n}, ${fmtP(cell.pHamedRao).startsWith('<') ? `p* ${fmtP(cell.pHamedRao)}` : `p*=${fmtP(cell.pHamedRao)}`}`}
                                  >
                                    {cell.slope >= 0 ? '+' : ''}
                                    {cell.slope.toFixed(3)}
                                  </span>
                                  <span className="block text-micro text-ink-3">
                                    {fmtP(cell.pHamedRao).startsWith('<') ? `p* ${fmtP(cell.pHamedRao)}` : `p*=${fmtP(cell.pHamedRao)}`}
                                  </span>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
              {/* Compare against a STRATUM-4D basin */}
              {sortedBasins.length > 0 && (
                <div className="rounded-md border border-line bg-surface-2 p-3 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="m-0 text-label font-semibold text-ink-1">
                        Compare against a STRATUM-4D basin
                      </h3>
                      <p className="m-0 text-caption text-ink-3 mt-0.5">
                        {isStudentMode
                          ? 'Line up your uploaded months with any basin satellite record to check if they rise and fall together.'
                          : 'Align overlapping YYYY-MM epochs to compute Pearson r and a paired Newey-West HAC slope-difference test.'}
                      </p>
                    </div>
                    {isLoadingBasin && (
                      <span className="tag">Loading basin series...</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-end gap-3">
                    <div className="flex flex-col gap-1 min-w-[220px] flex-1">
                      <label htmlFor="csv-compare-basin" className="text-caption text-ink-3">
                        STRATUM-4D basin
                      </label>
                      <select
                        id="csv-compare-basin"
                        value={compareBasinId}
                        onChange={(e) => setCompareBasinId(e.target.value)}
                        className="field w-full"
                      >
                        <option value="">Select a basin...</option>
                        {sortedBasins.map((b) => (
                          <option key={b.properties.basin_id} value={b.properties.basin_id}>
                            {getBasinDisplayName(b)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1 min-w-[200px]">
                      <label htmlFor="csv-compare-var" className="text-caption text-ink-3">
                        Basin variable
                      </label>
                      <select
                        id="csv-compare-var"
                        value={effectiveCompareVar}
                        onChange={(e) => setCompareVar(e.target.value as BasinCompareVar)}
                        className="field w-full"
                        disabled={!compareBasinId || !activeBasinSeries}
                      >
                        {availableBasinVars.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {isStudentMode ? opt.plainLabel : opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {compareBasinId && !isLoadingBasin && !activeBasinSeries && (
                    <div className="rounded-md border border-line bg-canvas px-3 py-2 text-caption text-ink-3">
                      Unable to load monthly series for this basin.
                    </div>
                  )}

                  {basinComparison && basinComparison.n === 0 && (
                    <div className="rounded-md border border-line bg-canvas px-3 py-2 text-caption text-ink-3">
                      No overlapping YYYY-MM timestamps found between your CSV and {selectedBasin ? getBasinDisplayName(selectedBasin) : 'the selected basin'}.
                    </div>
                  )}

                  {basinComparison && basinComparison.n > 0 && selectedBasin && (
                    <div className="flex flex-col gap-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="rounded-md border border-line bg-canvas p-2.5">
                          <div className="text-caption text-ink-3">
                            {isStudentMode ? 'Shared months' : 'Overlapping epochs (n)'}
                          </div>
                          <div className="text-body font-semibold text-ink-1 tnum mt-0.5">
                            {basinComparison.n}
                          </div>
                          <div className="text-caption text-ink-3 mt-0.5">
                            {analysis.stripSeasonality ? 'Seasonal cycle removed' : 'Raw monthly values'}
                          </div>
                        </div>

                        <div className="rounded-md border border-line bg-canvas p-2.5">
                          <div className="text-caption text-ink-3">
                            {isStudentMode ? 'How closely they move together (r)' : 'Pearson correlation (r)'}
                          </div>
                          <div className="text-body font-semibold text-ink-1 tnum mt-0.5">
                            {basinComparison.n >= 3 ? `${basinComparison.r >= 0 ? '+' : ''}${basinComparison.r.toFixed(3)}` : 'n/a'}
                          </div>
                          <div className="text-caption text-ink-3 mt-0.5">
                            {basinComparison.n < 3
                              ? 'Need at least 3 shared months'
                              : Math.abs(basinComparison.r) >= 0.5
                                ? basinComparison.r > 0
                                  ? 'Strong same-direction match'
                                  : 'Strong opposite-direction match'
                                : Math.abs(basinComparison.r) >= 0.25
                                  ? basinComparison.r > 0
                                    ? 'Moderate same-direction match'
                                    : 'Moderate opposite-direction match'
                                  : 'Weak linear match'}
                          </div>
                        </div>

                        <div className="rounded-md border border-line bg-canvas p-2.5">
                          <div className="text-caption text-ink-3">
                            {isStudentMode ? 'Trend difference test' : 'Paired Newey-West HAC'}
                          </div>
                          {basinComparison.hac && basinComparison.hac.nMatched >= 4 ? (
                            <>
                              <div className="text-body font-semibold text-ink-1 tnum mt-0.5">
                                {basinComparison.hac.deltaBeta >= 0 ? '+' : ''}
                                {basinComparison.hac.deltaBeta.toFixed(3)} /yr
                              </div>
                              <div className="text-caption text-ink-3 tnum mt-0.5">
                                {fmtPLabel('p', basinComparison.hac.pValue)} ({basinComparison.hac.significant ? 'significantly different' : 'no significant gap'})
                              </div>
                            </>
                          ) : (
                            <div className="text-caption text-ink-3 mt-1">
                              Need at least 4 shared months for slope-difference test.
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="rounded-md border border-line bg-canvas px-3 py-2 text-caption text-ink-2">
                        {(() => {
                          const bName = getBasinDisplayName(selectedBasin);
                          const vName = isStudentMode ? basinComparison.varMeta.plainLabel : basinComparison.varMeta.label;
                          const rAbs = Math.abs(basinComparison.r);
                          const rDir = basinComparison.r >= 0 ? 'together' : 'in opposite directions';
                          const rStrength = rAbs >= 0.5 ? 'strongly' : rAbs >= 0.25 ? 'moderately' : 'weakly';
                          const hac = basinComparison.hac;
                          if (isStudentMode) {
                            return (
                              <>
                                <strong className="text-ink-1">Plain-English summary:</strong> Across{' '}
                                <span className="tnum font-medium text-ink-1">{basinComparison.n}</span> shared months,{' '}
                                <code className="text-ink-1">{activeColumn}</code> and {bName} ({vName}) move{' '}
                                <strong className="text-ink-1">{rStrength} {rDir}</strong> (r = {basinComparison.r.toFixed(2)}).
                                {hac && hac.nMatched >= 4 && (
                                  <>
                                    {' '}Their long-term slopes{' '}
                                    <strong className={hac.significant ? 'text-warn' : 'text-ok'}>
                                      {hac.significant ? 'differ noticeably' : 'are not statistically distinguishable'}
                                    </strong>{' '}
                                    ({fmtPLabel('p', hac.pValue)}).
                                  </>
                                )}
                                {' '}Reminder: moving together does not prove one causes the other; compare slopes directly only when both series share the same unit.
                              </>
                            );
                          }
                          return (
                            <>
                              <strong className="text-ink-1">Verdict:</strong> Over n ={' '}
                              <span className="tnum">{basinComparison.n}</span> aligned YYYY-MM epochs, Pearson r ={' '}
                              <span className="tnum">{basinComparison.r.toFixed(3)}</span> ({rStrength} {basinComparison.r >= 0 ? 'positive' : 'negative'}).
                              {hac && hac.nMatched >= 4 && (
                                <>
                                  {' '}Paired Newey-West HAC Δβ ={' '}
                                  <span className="tnum">
                                    {hac.deltaBeta >= 0 ? '+' : ''}
                                    {hac.deltaBeta.toFixed(4)}
                                  </span>{' '}
                                  /yr (95% CI [{hac.ciLow.toFixed(4)}, {hac.ciHigh.toFixed(4)}], {fmtPLabel('p', hac.pValue)},{' '}
                                  {hac.significant ? 'reject H₀: β_csv = β_basin' : 'fail to reject H₀: β_csv = β_basin'}).
                                </>
                              )}{' '}
                              Interpret Δβ in physical units only when CSV and basin variable share identical units ({basinComparison.varMeta.unit}).
                            </>
                          );
                        })()}
                      </div>

                      {basinComparison.n >= 6 && (
                        <div className="rounded-md border border-line bg-canvas p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-caption">
                            <span className="font-medium text-ink-1">
                              {activeColumn} {unitLabel.trim() ? `(${unitLabel.trim()})` : ''} vs. {getBasinDisplayName(selectedBasin)} ({isStudentMode ? basinComparison.varMeta.plainLabel : basinComparison.varMeta.label})
                            </span>
                            <span className="text-ink-3 tnum">
                              Dual axis · {basinComparison.n} aligned months (connectNulls=false)
                            </span>
                          </div>
                          <div className="h-52 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                              <LineChart data={basinComparison.chartData} margin={{ top: 6, right: 12, left: 4, bottom: 4 }}>
                                <CartesianGrid stroke={CHART.grid} strokeDasharray="3 3" />
                                <XAxis dataKey="date" tick={CHART.tick} stroke={CHART.axis} minTickGap={28} />
                                <YAxis yAxisId="left" tick={CHART.tick} stroke={SERIES[0]} width={48} />
                                <YAxis yAxisId="right" orientation="right" tick={CHART.tick} stroke={SERIES[1]} width={48} />
                                <RechartsTooltip {...CHART.tooltip} />
                                <Line
                                  yAxisId="left"
                                  type="monotone"
                                  dataKey="csvVal"
                                  name={`CSV: ${activeColumn}`}
                                  stroke={SERIES[0]}
                                  strokeWidth={1.7}
                                  dot={false}
                                  connectNulls={false}
                                  isAnimationActive={false}
                                />
                                <Line
                                  yAxisId="right"
                                  type="monotone"
                                  dataKey="basinVal"
                                  name={`${getBasinDisplayName(selectedBasin)} (${basinComparison.varMeta.unit})`}
                                  stroke={SERIES[1]}
                                  strokeWidth={1.7}
                                  dot={false}
                                  connectNulls={false}
                                  isAnimationActive={false}
                                />
                              </LineChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
