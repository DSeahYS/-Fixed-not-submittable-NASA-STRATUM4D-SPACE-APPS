import { useState, useMemo, useEffect } from 'react';
import type { ReactNode } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ReferenceLine,
  ReferenceArea,
} from 'recharts';
import {
  ExternalLink,
  Layers,
  ShieldCheck,
  Sliders,
  Droplet,
  CloudRain,
  Thermometer,
  Sprout,
  Info,
  Activity,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Waves,
  Wind,
  Zap,
  AlertTriangle,
  Scale,
  Compass,
  Download,
  BarChart2,
  RotateCcw,
  X,
} from 'lucide-react';
import type { BasinFeature } from './Globe';
import {
  calculateTheilSenSlope,
  calculateMannKendallZ,
  calculateLinearRegressionTTest,
  calculateObservationHorizon,
  removeSeasonalCycleByMonth,
  type LinearRegressionTTestResult,
  type ObservationHorizonResult,
} from '../lib/statistics';
import type { LayerKind } from '../lib/gibs';
import { loadClimateIndices, loadUsgsValidation, type UsgsGaugeValidation } from '../lib/sharedDataLoaders';
import { CHART, COLORS_CSS, SERIES, trendColor } from '../theme/colors';

export type MonitoredVariable = 'tws' | 'precip' | 'et' | 'runoff' | 'temp' | 'soil' | 'ndvi' | 'no2';

export type ProvenanceTier = 'OBSERVED' | 'SATELLITE_RETRIEVAL' | 'REANALYSIS' | 'SATELLITE_WMS' | 'DERIVED_PROXY';

export const CHANNEL_PROVENANCE: Record<string, { tier: ProvenanceTier; label: string; source: string; badgeClass: string }> = {
  TWS: {
    tier: 'OBSERVED',
    label: 'Observed (GRACE / GRACE-FO, JPL RL06.3 CRI)',
    source: 'Twin-satellite gravimetry, NASA JPL mascon solution RL06.3 CRI',
    badgeClass: 'tag',
  },
  CSR_TWS: {
    tier: 'OBSERVED',
    label: 'Observed (GRACE / GRACE-FO, CSR RL06.3)',
    source: 'UT CSR mascon solution RL06.3 cross-product comparison',
    badgeClass: 'tag',
  },
  NDVI: {
    tier: 'OBSERVED',
    label: 'Observed (MODIS MOD13Q1 v061)',
    source: 'Single centroid pixel (250 m Terra MODIS MOD13Q1 v061 / 3×3 0.05° VIIRS patch) — indicative, not spatially integrated across the basin.',
    badgeClass: 'tag',
  },
  NO2: {
    tier: 'SATELLITE_RETRIEVAL',
    label: 'Satellite retrieval (NASA VEDA OMI)',
    source: 'Aura OMI tropospheric NO₂ column density via NASA VEDA',
    badgeClass: 'tag',
  },
  PRECTOTCORR: {
    tier: 'REANALYSIS',
    label: 'Reanalysis (NASA POWER, MERRA-2)',
    source: 'NASA POWER PRECTOTCORR monthly precipitation anomaly',
    badgeClass: 'tag',
  },
  T2M: {
    tier: 'REANALYSIS',
    label: 'Reanalysis (NASA POWER, MERRA-2)',
    source: 'NASA POWER T2M 2-meter surface air temperature',
    badgeClass: 'tag',
  },
  EVPTRNS: {
    tier: 'REANALYSIS',
    label: 'Reanalysis (NASA POWER / VEDA LIS)',
    source: 'NASA POWER EVPTRNS (MJ/m²/day) and/or NASA VEDA LIS evapotranspiration (mm/month)',
    badgeClass: 'tag',
  },
  GWETROOT: {
    tier: 'REANALYSIS',
    label: 'Reanalysis (NASA POWER, MERRA-2)',
    source: 'NASA POWER GWETROOT root-zone & GWETPROF profile soil wetness',
    badgeClass: 'tag',
  },
  GWETPROF: {
    tier: 'REANALYSIS',
    label: 'Reanalysis (NASA POWER, MERRA-2)',
    source: 'NASA POWER GWETPROF full-profile soil wetness',
    badgeClass: 'tag',
  },
  RUNOFF: {
    tier: 'REANALYSIS',
    label: 'Reanalysis (NASA VEDA LIS)',
    source: 'NASA VEDA Land Information System (LIS) total runoff',
    badgeClass: 'tag',
  },
};

export const VAR_KEY_TO_PROVENANCE: Record<string, string> = {
  tws: 'TWS',
  precip: 'PRECTOTCORR',
  et: 'EVPTRNS',
  runoff: 'RUNOFF',
  temp: 'T2M',
  soil: 'GWETROOT',
  ndvi: 'NDVI',
  no2: 'NO2',
  s_sk: 'TWS',
  chi_hydro: 'EVPTRNS',
  TWS: 'TWS',
  CSR_TWS: 'CSR_TWS',
  PRECTOTCORR: 'PRECTOTCORR',
  EVPTRNS: 'EVPTRNS',
  RUNOFF: 'RUNOFF',
  T2M: 'T2M',
  GWETROOT: 'GWETROOT',
  GWETPROF: 'GWETPROF',
  NDVI: 'NDVI',
  NO2: 'NO2',
};

export interface MultiSensorStackProps {
  basin: BasinFeature | null;
  simulatedYear?: number;
  activeVariable?: MonitoredVariable;
  onVariableChange?: (v: MonitoredVariable) => void;
  isStudentMode?: boolean;
  onStudentModeChange?: (s: boolean) => void;
  onSelectLayer?: (layer: LayerKind) => void;
  stripSeasonality?: boolean;
  onStripSeasonalityChange?: (val: boolean) => void;
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function hasValidData(arr: (number | null | undefined)[], minPoints = 2): boolean {
  let count = 0;
  for (const v of arr) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      count += 1;
      if (count >= minPoints) return true;
    }
  }
  return false;
}

export const VARIABLE_DEFINITIONS = {
  tws: {
    name: 'Total Water Storage (TWS)',
    symbol: 'ΔTWS',
    mission: 'Observed (GRACE / GRACE-FO, JPL RL06.3 CRI & CSR RL06.3)',
    plainDefinition:
      "Liquid Water Equivalent — changes in total water stored in ground, rivers, soil, and ice measured by twin satellites feeling Earth's gravity pull (JPL RL06.3 CRI, compared with UT CSR RL06.3).",
    studentSummary: 'Twin satellites weigh underground aquifers using subtle changes in Earth gravity.',
    icon: Droplet,
    color: COLORS_CSS.ink2,
    unit: 'cm',
  },
  precip: {
    name: 'Precipitation Anomaly',
    symbol: 'ΔP',
    mission: 'Reanalysis (NASA POWER, MERRA-2)',
    plainDefinition: 'Monthly precipitation anomaly (PRECTOTCORR) in mm/month from NASA POWER MERRA-2 reanalysis.',
    studentSummary: 'Monthly rain and snowfall anomaly compared to average, from NASA weather reanalysis.',
    icon: CloudRain,
    color: COLORS_CSS.ink2,
    unit: 'mm/mo',
  },
  et: {
    name: 'Evapotranspiration (ET)',
    symbol: 'ET',
    mission: 'Reanalysis (NASA POWER EVPTRNS / VEDA LIS)',
    plainDefinition:
      'Water evaporating from soil and transpiring from plants back into the atmosphere, from NASA POWER EVPTRNS (MJ/m²/day) and NASA VEDA LIS (mm/month).',
    studentSummary: 'Water evaporating from soil and plants releasing moisture back into the air.',
    icon: Wind,
    color: COLORS_CSS.ink2,
    unit: 'MJ/m²/day | mm/mo',
  },
  runoff: {
    name: 'Total Runoff (Q)',
    symbol: 'Q',
    mission: 'Reanalysis (NASA VEDA LIS)',
    plainDefinition:
      'Total surface and subsurface catchment runoff from the NASA VEDA Land Information System (LIS). Shown only for basins with LIS coverage.',
    studentSummary: 'Water draining through rivers and soils out of the catchment, from NASA VEDA LIS.',
    icon: Waves,
    color: COLORS_CSS.ink2,
    unit: 'mm/mo',
  },
  soil: {
    name: 'Soil Moisture & MODIS NDVI',
    symbol: 'θ_soil / NDVI',
    mission: 'Reanalysis (NASA POWER) & Observed (MODIS MOD13Q1 v061)',
    plainDefinition:
      'Root-zone (GWETROOT) and full-profile (GWETPROF) soil wetness from NASA POWER paired with observed Terra MODIS MOD13Q1 v061 vegetation greenness (single centroid pixel: 250 m MODIS / 3×3 0.05° VIIRS patch, not spatially integrated across the basin).',
    studentSummary: 'Soil moisture that plant roots drink paired with satellite measurements of plant greenness.',
    icon: Layers,
    color: COLORS_CSS.ink2,
    unit: '0–1 index',
  },
  ndvi: {
    name: 'MODIS MOD13Q1 v061 NDVI',
    symbol: 'NDVI',
    mission: 'Observed (MODIS MOD13Q1 v061)',
    plainDefinition:
      'Single centroid pixel (250 m Terra MODIS MOD13Q1 v061 / 3×3 0.05° VIIRS patch) — indicative, not spatially integrated across the basin. Zero synthetic fill.',
    studentSummary: 'Satellite plant greenness at one central pixel per basin, not a basin-wide average.',
    icon: Sprout,
    color: COLORS_CSS.ink2,
    unit: 'NDVI/yr',
  },
  temp: {
    name: 'Surface Air Temp (T2M)',
    symbol: 'T_2m',
    mission: 'Reanalysis (NASA POWER, MERRA-2)',
    plainDefinition: '2-meter surface air temperature (T2M) and vapour pressure deficit (VPD) from NASA POWER MERRA-2 reanalysis.',
    studentSummary: 'Air temperature 2 meters off the ground where humans and crops live.',
    icon: Thermometer,
    color: COLORS_CSS.ink2,
    unit: '°C',
  },
  no2: {
    name: 'Tropospheric NO₂',
    symbol: 'NO₂',
    mission: 'Satellite retrieval (NASA VEDA OMI)',
    plainDefinition:
      'Aura OMI tropospheric nitrogen dioxide column density from NASA VEDA. Shown for basins with VEDA OMI coverage.',
    studentSummary: 'Satellite measurement of nitrogen dioxide trace gas from cities and fires.',
    icon: Zap,
    color: COLORS_CSS.ink2,
    unit: '×10¹⁵ molec/cm²',
  },
  s_sk: {
    name: 'Skeletal Storativity (S_sk*)',
    symbol: 'S_sk*',
    mission: 'Conceptual hydrogeologic index',
    plainDefinition:
      'Conceptual indicator of how compressible an alluvial aquifer matrix is under sustained groundwater head decline.',
    studentSummary: 'Checks whether depleted aquifer layers recover elastically or compact permanently.',
    icon: AlertTriangle,
    color: COLORS_CSS.ink2,
    unit: 'dimensionless',
  },
  chi_hydro: {
    name: 'Hydro-Evaporation Ratio (χ_hydro)',
    symbol: 'χ_hydro',
    mission: 'Derived from NASA POWER and GRACE',
    plainDefinition: 'Compares evaporative demand against rainfall anomalies.',
    studentSummary: 'Compares if hot air is drying water faster than rainfall refills it.',
    icon: Thermometer,
    color: COLORS_CSS.ink2,
    unit: 'ratio',
  },
  hamed_rao: {
    name: 'Hamed-Rao Var*(S)',
    symbol: 'Var*(S)',
    mission: 'Mann-Kendall Test',
    plainDefinition:
      'Variance inflation correction preventing normal climate cycles (like El Niño) from faking a long-term trend.',
    studentSummary: 'Strips out El Niño oscillations so temporary droughts are not mistaken for permanent trends.',
    icon: ShieldCheck,
    color: COLORS_CSS.ink2,
    unit: 'corrected p*',
  },
  lag1_rho1: {
    name: 'Lag-1 Autocorrelation ρ₁',
    symbol: 'ρ₁',
    mission: 'Autocorrelation diagnostic',
    plainDefinition: 'Lag-1 serial autocorrelation used to compute effective independent sample size n*.',
    studentSummary: 'Measures month-to-month persistence so serial memory does not inflate trend confidence.',
    icon: Sliders,
    color: COLORS_CSS.ink2,
    unit: 'lag-1 corr',
  },
  barystatic_gmsl: {
    name: 'Barystatic GMSL',
    symbol: 'ΔGMSL',
    mission: 'Derived from the GRACE trend',
    plainDefinition:
      'Sea-level contribution in mm/yr implied by the GRACE trend of this basin (1 mm of sea level is about 361.8 Gt of water).',
    studentSummary: 'Approximate millimeters added to global ocean rise per year from this basin mass change.',
    icon: Compass,
    color: COLORS_CSS.ink2,
    unit: 'mm/yr',
  },
};

interface ClimateIndexRecord {
  date: string;
  mei: number | null;
  iod: number | null;
  nao?: number | null;
}

const CustomRibbonTooltip = ({ active, payload, unit, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="tnum z-30 px-2.5 py-1.5" style={CHART.tooltip.contentStyle}>
        <div className="mb-0.5 text-micro" style={CHART.tooltip.labelStyle}>
          {label}
        </div>
        {payload.map((p: any, idx: number) => (
          <div key={idx} className="flex items-center gap-1.5 text-caption" style={CHART.tooltip.itemStyle}>
            <span
              className="inline-block h-0.5 w-3 shrink-0"
              style={{ background: p.color || p.stroke }}
              aria-hidden="true"
            />
            <span>{p.name || 'Value'}:</span>
            <span className="font-semibold">
              {typeof p.value === 'number' ? p.value.toFixed(2) : p.value} {p.unit || unit}
            </span>
          </div>
        ))}
      </div>
    );
  }
  return null;
};

const signedClass = (isDrivenByWater: boolean, v: number | null) =>
  !isDrivenByWater || v === null || v === 0 ? 'text-ink-1' : v < 0 ? 'text-dry-3' : 'text-wet-3';

const fmtSign = (v: number) => (v > 0 ? '+' : '');

function EmptyChannelNotice({ message = 'Channel not observed for this basin / outside satellite coverage' }: { message?: string }) {
  return (
    <div className="rounded border border-line bg-surface-1 px-3 py-4 text-center text-caption text-ink-3">
      {message}
    </div>
  );
}

/** Source badge plus its one-line description. */
function Provenance({ k }: { k: string }) {
  const p = CHANNEL_PROVENANCE[k];
  if (!p) return null;
  return (
    <div className="flex flex-col items-start gap-0.5" title={p.source}>
      <span className={p.badgeClass}>{p.label}</span>
      <span className="text-caption text-ink-3">{p.source}</span>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-caption">
      <dt className="text-ink-2">{label}</dt>
      <dd className="tnum m-0 text-right text-ink-1">{value}</dd>
    </div>
  );
}

function ReadoutCell({
  active,
  icon,
  label,
  value,
  subLabel,
  subValue,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  value: string;
  subLabel: string;
  subValue: ReactNode;
}) {
  return (
    <div className={`flex flex-col gap-0.5 border-l-2 pl-2 ${active ? 'border-accent' : 'border-line'}`}>
      <div className="flex items-start gap-1.5 text-caption text-ink-2">
        <span className="mt-0.5 shrink-0 text-ink-3">{icon}</span>
        <span>{label}</span>
      </div>
      <div className="tnum text-label font-semibold text-ink-1">{value}</div>
      <div className="tnum flex flex-wrap justify-between gap-x-2 text-caption text-ink-3">
        <span>{subLabel}</span>
        <span>{subValue}</span>
      </div>
    </div>
  );
}

interface LegendItem {
  label: string;
  color: string;
  dashed?: boolean;
  fade?: boolean;
}

function Ribbon({
  active,
  icon,
  title,
  unit,
  provKeys,
  note,
  extra,
  legend,
  children,
}: {
  active: boolean;
  icon: ReactNode;
  title: string;
  unit: string;
  provKeys: string[];
  note?: string;
  extra?: ReactNode;
  legend: LegendItem[];
  children: ReactNode;
}) {
  return (
    <section className={`flex flex-col gap-2 border-l-2 pl-3 ${active ? 'border-accent' : 'border-transparent'}`}>
      <div className="flex flex-col gap-0.5">
        <h4 className="m-0 flex items-start gap-2 text-label font-semibold text-ink-1">
          <span className="mt-0.5 shrink-0 text-ink-2">{icon}</span>
          <span>{title}</span>
        </h4>
        <span className="tnum pl-[22px] text-caption text-ink-3">Unit: {unit}</span>
      </div>
      {provKeys.map((k) => (
        <Provenance key={k} k={k} />
      ))}
      {note && <p className="m-0 text-caption text-ink-3">{note}</p>}
      {extra && <div>{extra}</div>}
      {children}
      {legend.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-0.5 p-0 text-caption text-ink-3">
          {legend.map((l) => (
            <li key={l.label} className="flex items-center gap-1.5">
              <span
                className="inline-block w-4 shrink-0"
                style={{
                  height: l.fade ? 8 : 0,
                  borderTop: l.fade ? undefined : `2px ${l.dashed ? 'dashed' : 'solid'} ${l.color}`,
                  background: l.fade ? `${l.color}33` : undefined,
                }}
                aria-hidden="true"
              />
              {l.label}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function resolveCausalAttribution(basin: BasinFeature) {
  const p = basin.properties as any;
  if (p.causal_attribution) {
    const raw = String(p.causal_attribution).toLowerCase();
    if (raw.includes('anthropogenic') || raw.includes('pumping')) {
      return {
        key: 'anthropogenic',
        title: 'Anthropogenic depletion',
        subtitle: 'Groundwater pumping exceeding natural recharge',
        twsVsDrivers: 'TWS depletion (β < -0.35 cm/yr) decouples from steady rainfall; consistent with pore compaction (conceptual, not measured InSAR).',
        studentNote: 'Humans are pumping water out of deep wells much faster than rain clouds can refill them.',
      };
    }
    if (raw.includes('cryospheric') || raw.includes('ice') || raw.includes('glacier')) {
      return {
        key: 'cryospheric',
        title: 'Cryospheric mass loss',
        subtitle: 'Thermal ice/glacier ablation & meltwater runoff',
        twsVsDrivers: 'Secular warming drives negative surface mass balance regardless of seasonal precipitation.',
        studentNote: 'Warming air temperatures are melting glaciers and polar ice, washing water directly to the sea.',
      };
    }
    if (raw.includes('pluvial') || raw.includes('surplus')) {
      return {
        key: 'pluvial',
        title: 'Pluvial accumulation',
        subtitle: 'Intensified precipitation surplus & monsoon intensification',
        twsVsDrivers: 'Precipitation trend surge (+β_precip) drives rapid aquifer recharge & lake swelling.',
        studentNote: 'Extra rain and monsoons are filling up rivers, lakes, and underground reservoirs.',
      };
    }
    if (raw.includes('meteorological') || raw.includes('rainfall')) {
      return {
        key: 'meteorological',
        title: 'Meteorological drying',
        subtitle: 'Driven by reduced rainfall & persistent moisture divergence',
        twsVsDrivers: 'Water mass deficit correlates directly with negative precipitation trend (β_precip < 0).',
        studentNote: 'A natural drop in rainfall over several years is causing rivers and soils to dry up.',
      };
    }
  }

  const slope = p.theil_sen_slope ?? 0;
  const isSubsidence = p.triangulation?.irreversible_subsidence || (p.triangulation?.compaction_rate_mm_yr ?? 0) > 8;
  const isPolar = ['BASIN_WEST_ANTARCTICA', 'BASIN_EAST_ANTARCTICA', 'BASIN_GREENLAND', 'BASIN_TIBETAN_PLATEAU'].includes(p.basin_id);

  if (isPolar) {
    return {
      key: 'cryospheric',
      title: 'Cryospheric mass loss',
      subtitle: 'Thermal ice/glacier ablation & meltwater discharge',
      twsVsDrivers: 'Atmospheric & oceanic warming forcing mass ablation across ice sheets and glacier headwaters.',
      studentNote: 'Glacial melting is draining frozen water out of the basin.',
    };
  }

  if (slope < -0.8 && (isSubsidence || ['BASIN_CALIFORNIA_CV', 'BASIN_INDUS', 'BASIN_NORTH_CHINA_PLAIN'].includes(p.basin_id))) {
    return {
      key: 'anthropogenic',
      title: 'Anthropogenic depletion',
      subtitle: 'Groundwater pumping exceeding natural recharge',
      twsVsDrivers: 'Severe TWS decline with conceptual compaction risk while rainfall remains within normal variance.',
      studentNote: 'Intensive irrigation pumping is draining ancient underground aquifers faster than rain refills them.',
    };
  }

  if (slope < -0.2) {
    return {
      key: 'meteorological',
      title: 'Meteorological drying',
      subtitle: 'Driven by reduced rainfall & persistent atmospheric divergence',
      twsVsDrivers: 'Precipitation deficit drives catchment storage loss; deep aquifer stress lags rainfall anomaly.',
      studentNote: 'Rainfall deficits over multiple seasons are draining catchment water tables.',
    };
  }

  if (slope > 0.4) {
    return {
      key: 'pluvial',
      title: 'Pluvial accumulation',
      subtitle: 'Intensified precipitation surplus & atmospheric river convergence',
      twsVsDrivers: 'Significant positive rainfall anomaly drives multi-year terrestrial water table rise.',
      studentNote: 'Unusually heavy rainfall events are filling up lakes and raising underground water levels.',
    };
  }

  return {
    key: 'equilibrium',
    title: 'Equilibrium (natural fluctuation)',
    subtitle: 'Catchment operates within historical stationarity bounds',
    twsVsDrivers: 'TWS slope near 0.00 cm/yr; seasonal precipitation balances evapotranspiration and runoff.',
    studentNote: 'Water coming in from rain roughly balances water leaving through evaporation and rivers.',
  };
}

export default function MultiSensorStack({
  basin,
  simulatedYear = 2026,
  activeVariable: controlledVariable,
  onVariableChange,
  isStudentMode: controlledStudentMode,
  onSelectLayer,
  stripSeasonality: controlledStripSeasonality,
  onStripSeasonalityChange,
}: MultiSensorStackProps) {
  const [internalVariable, setInternalVariable] = useState<MonitoredVariable>('tws');
  const activeVar = controlledVariable ?? internalVariable;
  const setVar = (v: MonitoredVariable) => {
    if (onVariableChange) {
      onVariableChange(v);
    } else {
      setInternalVariable(v);
    }
    if (v === 'no2') {
      onSelectLayer?.('OMI_NO2');
    }
  };

  const isStudent = controlledStudentMode ?? false;
  const [showStudentGuide, setShowStudentGuide] = useState<boolean>(false);

  const [internalStripSeasonality, setInternalStripSeasonality] = useState(false);
  const stripSeasonality = controlledStripSeasonality !== undefined ? controlledStripSeasonality : internalStripSeasonality;
  const setStripSeasonality = (val: boolean) => {
    setInternalStripSeasonality(val);
    onStripSeasonalityChange?.(val);
  };

  const [showClimateDriver, setShowClimateDriver] = useState(false);
  const [useWaterYear, setUseWaterYear] = useState(false);
  const [showFdcView, setShowFdcView] = useState(false);
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const [climateIndices, setClimateIndices] = useState<ClimateIndexRecord[]>([]);
  const [usgsGauges, setUsgsGauges] = useState<Record<string, UsgsGaugeValidation> | null>(null);
  const [fdcSourceOverride, setFdcSourceOverride] = useState<{ basinId: string; source: 'usgs' | 'veda' } | null>(null);
  const [sliceStartYear, setSliceStartYear] = useState<number>(2002);
  const [sliceEndYear, setSliceEndYear] = useState<number>(2026);

  useEffect(() => {
    loadClimateIndices()
      .then((data) => {
        if (data && Array.isArray(data.indices)) {
          setClimateIndices(data.indices);
        }
      })
      .catch((err) => console.error('Failed to load climate_indices.json:', err));
  }, []);

  useEffect(() => {
    loadUsgsValidation()
      .then((payload) => {
        if (payload?.gauges) {
          setUsgsGauges(payload.gauges);
        }
      })
      .catch((err) => console.error('Failed to load usgs_validation.json:', err));
  }, []);

  const currentBasinId = basin?.properties.basin_id ?? '';
  const usgsGauge = basin ? usgsGauges?.[basin.properties.basin_id] ?? null : null;
  const preferredFdcSource: 'usgs' | 'veda' =
    fdcSourceOverride && fdcSourceOverride.basinId === currentBasinId ? fdcSourceOverride.source : 'usgs';
  const activeFdcSource: 'usgs' | 'veda' = usgsGauge?.fdc_curve?.length ? preferredFdcSource : 'veda';

  const timeSeries = basin?.properties?.time_series;
  const slope = basin?.properties?.theil_sen_slope ?? 0;

  // Build aligned timeline strictly from real observed / reanalysis arrays (no synthetic fallback fill)
  const rawData = useMemo(() => {
    const timestamps = timeSeries?.dates ?? timeSeries?.timestamps ?? [];
    if (!timeSeries || !timestamps.length) return [];

    const rawGrace = timeSeries.raw ?? [];
    const csrRaw = timeSeries.csr_raw ?? [];
    const preDeseas = timeSeries.deseasonalized ?? [];
    const rawPrecip = timeSeries.precip_anom ?? [];
    const rawT2m = timeSeries.t2m ?? [];
    const rawVpd = timeSeries.atmospheric_vpd ?? [];
    const rawEvptrns = timeSeries.evptrns ?? [];
    const rawEvapLis = timeSeries.evap_lis ?? [];
    const rawRunoff = timeSeries.runoff ?? [];
    const rawSoil = timeSeries.soil_moisture ?? [];
    const rawGwetprof = timeSeries.gwetprof ?? [];
    const rawNdvi = timeSeries.modis_ndvi ?? [];
    const rawNo2 = timeSeries.no2 ?? [];

    const graceVals = timestamps.map((_, i) => numOrNull(rawGrace[i]));
    const computedDeseasTWS = removeSeasonalCycleByMonth(timestamps, graceVals);

    const intermediate = timestamps.map((t, i) => {
      const grace = graceVals[i];
      const csrGrace = numOrNull(csrRaw[i]);
      const trend = numOrNull(timeSeries.trend_line?.[i] ?? timeSeries.stl_trend?.[i]);
      const deseasonalized = numOrNull(preDeseas[i]) ?? computedDeseasTWS[i];
      const cLow = numOrNull(timeSeries.conf_lower?.[i]);
      const cHigh = numOrNull(timeSeries.conf_upper?.[i]);
      const confBand = cLow !== null && cHigh !== null ? ([cLow, cHigh] as [number, number]) : null;

      const precip = numOrNull(rawPrecip[i]);
      const t2m = numOrNull(rawT2m[i]);
      const vpd = numOrNull(rawVpd[i]);
      const evptrns = numOrNull(rawEvptrns[i]);
      const evapLis = numOrNull(rawEvapLis[i]);
      const et = evptrns ?? evapLis;
      const runoff = numOrNull(rawRunoff[i]);
      const soil = numOrNull(rawSoil[i]);
      const gwetprof = numOrNull(rawGwetprof[i]);
      const ndvi = numOrNull(rawNdvi[i]);
      const no2 = numOrNull(rawNo2[i]);

      let dStorageDt: number | null = null;
      if (grace !== null && i > 0 && graceVals[i - 1] !== null) {
        dStorageDt = parseFloat(((grace - (graceVals[i - 1] as number)) * 10).toFixed(1));
      }

      const month = parseInt(t.substring(5, 7), 10) || 1;
      const calYear = parseInt(t.substring(0, 4), 10) || 2002;
      const waterYear = month >= 10 ? calYear + 1 : calYear;

      return {
        date: t,
        year: calYear,
        month,
        waterYear,
        waterYearLabel: `WY${waterYear}`,
        grace,
        csrGrace,
        trend,
        deseasonalized,
        confLower: cLow,
        confUpper: cHigh,
        confBand,
        precip,
        t2m,
        vpd,
        evptrns,
        evapLis,
        et,
        runoff,
        soil,
        gwetprof,
        ndvi,
        no2,
        dStorageDt,
      };
    });

    const deseasCSR = removeSeasonalCycleByMonth(timestamps, intermediate.map((d) => d.csrGrace));
    const deseasPrecip = removeSeasonalCycleByMonth(timestamps, intermediate.map((d) => d.precip));
    const deseasEvptrns = removeSeasonalCycleByMonth(timestamps, intermediate.map((d) => d.evptrns));
    const deseasET = removeSeasonalCycleByMonth(timestamps, intermediate.map((d) => d.et));
    const deseasEvapLis = removeSeasonalCycleByMonth(timestamps, intermediate.map((d) => d.evapLis));
    const deseasRunoff = removeSeasonalCycleByMonth(timestamps, intermediate.map((d) => d.runoff));
    const deseasTemp = removeSeasonalCycleByMonth(timestamps, intermediate.map((d) => d.t2m));
    const deseasSoil = removeSeasonalCycleByMonth(timestamps, intermediate.map((d) => d.soil));
    const deseasGwetprof = removeSeasonalCycleByMonth(timestamps, intermediate.map((d) => d.gwetprof));
    const deseasNDVI = removeSeasonalCycleByMonth(timestamps, intermediate.map((d) => d.ndvi));
    const deseasNO2 = removeSeasonalCycleByMonth(timestamps, intermediate.map((d) => d.no2));

    return intermediate.map((d, idx) => ({
      ...d,
      deseasTWS: d.deseasonalized,
      deseasCSR: deseasCSR[idx],
      deseasPrecip: deseasPrecip[idx],
      deseasEvptrns: deseasEvptrns[idx],
      deseasET: deseasET[idx],
      deseasEvapLis: deseasEvapLis[idx],
      deseasRunoff: deseasRunoff[idx],
      deseasTemp: deseasTemp[idx],
      deseasSoil: deseasSoil[idx],
      deseasGwetprof: deseasGwetprof[idx],
      deseasNDVI: deseasNDVI[idx],
      deseasNO2: deseasNO2[idx],
    }));
  }, [timeSeries]);

  const slicedData = useMemo(() => {
    if (!rawData.length) return [];
    return rawData.filter((d) => {
      const yearToFilter = useWaterYear ? d.waterYear : d.year;
      return yearToFilter >= sliceStartYear && yearToFilter <= sliceEndYear;
    });
  }, [rawData, sliceStartYear, sliceEndYear, useWaterYear]);

  // Channel availability flags (never synthesize when missing)
  const availability = useMemo(() => {
    return {
      tws: hasValidData(slicedData.map((d) => d.grace)),
      csr: hasValidData(slicedData.map((d) => d.csrGrace)),
      precip: hasValidData(slicedData.map((d) => d.precip)),
      evptrns: hasValidData(slicedData.map((d) => d.evptrns)),
      evapLis: hasValidData(slicedData.map((d) => d.evapLis)),
      et: hasValidData(slicedData.map((d) => d.et)),
      runoff: hasValidData(slicedData.map((d) => d.runoff)),
      temp: hasValidData(slicedData.map((d) => d.t2m)),
      vpd: hasValidData(slicedData.map((d) => d.vpd)),
      no2: hasValidData(slicedData.map((d) => d.no2)),
      soil: hasValidData(slicedData.map((d) => d.soil)),
      gwetprof: hasValidData(slicedData.map((d) => d.gwetprof)),
      ndvi: hasValidData(slicedData.map((d) => d.ndvi)),
    };
  }, [slicedData]);

  // Dynamically resolve exact bounding dates for the 2017-2018 GRACE/GRACE-FO inter-mission gap
  const graceGapBounds = useMemo(() => {
    const exactStart = slicedData.find((d) => d.date === '2017-07')?.date;
    const exactEnd = slicedData.find((d) => d.date === '2018-05')?.date;
    if (exactStart && exactEnd) return { x1: exactStart, x2: exactEnd };
    const pts2017 = slicedData.filter((d) => d.date.startsWith('2017'));
    const pts2018 = slicedData.filter((d) => d.date.startsWith('2018'));
    if (!pts2017.length || !pts2018.length) return null;
    return {
      x1: pts2017[pts2017.length - 1].date,
      x2: pts2018[0].date,
    };
  }, [slicedData]);

  const climateBands = useMemo(() => {
    if (!showClimateDriver || !climateIndices.length || !slicedData.length) return [];
    const datesInSlice = new Set(slicedData.map((d) => d.date));
    const sortedIndices = climateIndices.filter((c) => datesInSlice.has(c.date));

    const bands: Array<{ start: string; end: string; phase: 'el_nino' | 'la_nina'; color: string; label: string }> = [];
    let currentBand: { start: string; end: string; phase: 'el_nino' | 'la_nina' } | null = null;

    for (const rec of sortedIndices) {
      const isElNino = typeof rec.mei === 'number' && rec.mei > 0.5;
      const isLaNina = typeof rec.mei === 'number' && rec.mei < -0.5;

      if (isElNino) {
        if (!currentBand || currentBand.phase !== 'el_nino') {
          if (currentBand) {
            bands.push({
              ...currentBand,
              color: currentBand.phase === 'el_nino' ? SERIES[1] : SERIES[3],
              label: currentBand.phase === 'el_nino' ? 'El Niño' : 'La Niña',
            });
          }
          currentBand = { start: rec.date, end: rec.date, phase: 'el_nino' };
        } else {
          currentBand.end = rec.date;
        }
      } else if (isLaNina) {
        if (!currentBand || currentBand.phase !== 'la_nina') {
          if (currentBand) {
            bands.push({
              ...currentBand,
              color: currentBand.phase === 'el_nino' ? SERIES[1] : SERIES[3],
              label: currentBand.phase === 'el_nino' ? 'El Niño' : 'La Niña',
            });
          }
          currentBand = { start: rec.date, end: rec.date, phase: 'la_nina' };
        } else {
          currentBand.end = rec.date;
        }
      } else if (currentBand) {
        bands.push({
          ...currentBand,
          color: currentBand.phase === 'el_nino' ? SERIES[1] : SERIES[3],
          label: currentBand.phase === 'el_nino' ? 'El Niño' : 'La Niña',
        });
        currentBand = null;
      }
    }
    if (currentBand) {
      bands.push({
        ...currentBand,
        color: currentBand.phase === 'el_nino' ? SERIES[1] : SERIES[3],
        label: currentBand.phase === 'el_nino' ? 'El Niño' : 'La Niña',
      });
    }

    return bands;
  }, [showClimateDriver, climateIndices, slicedData]);

  const activeVarConfig = useMemo(() => {
    switch (activeVar) {
      case 'precip':
        return {
          id: 'precip',
          name: 'Precipitation Anomaly (NASA POWER PRECTOTCORR)',
          unit: 'mm/mo/yr',
          rawUnit: 'mm/mo',
          getValue: (d: (typeof rawData)[number]) => d.precip,
          getDeseas: (d: (typeof rawData)[number]) => d.deseasPrecip,
        };
      case 'et':
        return {
          id: 'et',
          name: 'Evapotranspiration (NASA POWER / VEDA LIS)',
          unit: availability.evptrns ? 'MJ/m²/d/yr' : 'mm/mo/yr',
          rawUnit: availability.evptrns ? 'MJ/m²/day' : 'mm/mo',
          getValue: (d: (typeof rawData)[number]) => d.et,
          getDeseas: (d: (typeof rawData)[number]) => d.deseasET,
        };
      case 'runoff':
        return {
          id: 'runoff',
          name: 'Total Runoff (NASA VEDA LIS)',
          unit: 'mm/mo/yr',
          rawUnit: 'mm/mo',
          getValue: (d: (typeof rawData)[number]) => d.runoff,
          getDeseas: (d: (typeof rawData)[number]) => d.deseasRunoff,
        };
      case 'temp':
        return {
          id: 'temp',
          name: 'Surface Air Temperature (NASA POWER T2M)',
          unit: '°C/yr',
          rawUnit: '°C',
          getValue: (d: (typeof rawData)[number]) => d.t2m,
          getDeseas: (d: (typeof rawData)[number]) => d.deseasTemp,
        };
      case 'soil':
        return {
          id: 'soil',
          name: 'Root-Zone Soil Moisture (NASA POWER GWETROOT)',
          unit: 'index/yr',
          rawUnit: '0–1 index',
          getValue: (d: (typeof rawData)[number]) => d.soil,
          getDeseas: (d: (typeof rawData)[number]) => d.deseasSoil,
        };
      case 'ndvi':
        return {
          id: 'ndvi',
          name: 'MODIS MOD13Q1 v061 NDVI',
          unit: 'NDVI/yr',
          rawUnit: '0–1 NDVI',
          getValue: (d: (typeof rawData)[number]) => d.ndvi,
          getDeseas: (d: (typeof rawData)[number]) => d.deseasNDVI,
        };
      case 'no2':
        return {
          id: 'no2',
          name: 'Tropospheric NO₂ (NASA VEDA OMI)',
          unit: '×10¹⁵ molec/yr',
          rawUnit: '×10¹⁵ molec/cm²',
          getValue: (d: (typeof rawData)[number]) => d.no2,
          getDeseas: (d: (typeof rawData)[number]) => d.deseasNO2,
        };
      case 'tws':
      default:
        return {
          id: 'tws',
          name: 'Total Water Storage (GRACE JPL RL06.3 CRI)',
          unit: 'cm/yr',
          rawUnit: 'cm',
          getValue: (d: (typeof rawData)[number]) => d.grace,
          getDeseas: (d: (typeof rawData)[number]) => d.deseasTWS,
        };
    }
  }, [activeVar, availability.evptrns]);

  const activeVarStats = useMemo(() => {
    const emptyOls: LinearRegressionTTestResult = {
      slope: 0,
      intercept: 0,
      r: 0,
      r2: 0,
      se: 0,
      tStat: 0,
      pValue: 1.0,
      df: 1,
      sigmaResidual: 0,
    };
    const emptyHorizon: ObservationHorizonResult = {
      currentMonths: 0,
      currentYears: 0,
      requiredMonths: 0,
      requiredYears: 0,
      additionalMonths: 0,
      additionalYears: 0,
      targetYear: 2026,
      currentNStar: 0,
      requiredNStar: 0,
      isDetectable: true,
    };

    if (!slicedData.length) {
      return {
        hasData: false,
        validCount: 0,
        theilSenSlope: 0,
        ciLow: 0,
        ciHigh: 0,
        mkZ: 0,
        pStar: 1.0,
        pNaive: 1.0,
        rho1: 0,
        nStar: 0,
        vif: 1.0,
        ols: emptyOls,
        obsHorizon: emptyHorizon,
        fittedValues: [] as (number | null)[],
        verdict: 'INTERNAL_VARIABILITY' as const,
      };
    }

    const dates = slicedData.map((d) => d.date);
    const rawY = slicedData.map((d) => activeVarConfig.getValue(d));
    const deseasY = slicedData.map((d) => activeVarConfig.getDeseas(d));
    const targetY = stripSeasonality ? deseasY : rawY;

    const validXs: number[] = [];
    const validYs: number[] = [];
    const validDeseas: number[] = [];
    const validDates: string[] = [];

    for (let i = 0; i < slicedData.length; i++) {
      const y = targetY[i];
      const dy = deseasY[i];
      const yr = slicedData[i].year + (slicedData[i].month - 1) / 12;
      if (typeof y === 'number' && Number.isFinite(y)) {
        validXs.push(yr);
        validYs.push(y);
      }
      if (typeof dy === 'number' && Number.isFinite(dy)) {
        validDeseas.push(dy);
        validDates.push(dates[i]);
      }
    }

    if (validXs.length < 4 || validDeseas.length < 4) {
      return {
        hasData: false,
        validCount: validXs.length,
        theilSenSlope: 0,
        ciLow: 0,
        ciHigh: 0,
        mkZ: 0,
        pStar: 1.0,
        pNaive: 1.0,
        rho1: 0,
        nStar: 0,
        vif: 1.0,
        ols: emptyOls,
        obsHorizon: emptyHorizon,
        fittedValues: slicedData.map(() => null),
        verdict: 'INTERNAL_VARIABILITY' as const,
      };
    }

    let monthsPerStep = 1;
    if (slicedData.length >= 2) {
      const stepMonths: number[] = [];
      for (let i = 1; i < slicedData.length; i++) {
        const prevYr = slicedData[i - 1].year + (slicedData[i - 1].month - 1) / 12;
        const currYr = slicedData[i].year + (slicedData[i].month - 1) / 12;
        const diff = (currYr - prevYr) * 12;
        if (diff > 0.25) stepMonths.push(diff);
      }
      if (stepMonths.length > 0) {
        stepMonths.sort((a, b) => a - b);
        const mid = Math.floor(stepMonths.length / 2);
        const medianStep =
          stepMonths.length % 2 === 0 ? (stepMonths[mid - 1] + stepMonths[mid]) / 2 : stepMonths[mid];
        monthsPerStep = Math.max(1, Math.round(medianStep));
      }
    }

    const ols = calculateLinearRegressionTTest(validXs, validYs);
    const tsRes = calculateTheilSenSlope(validDeseas, monthsPerStep, validDates);
    const rho1Candidate = activeVar === 'tws' ? basin?.properties.rho_1_autocorr : undefined;
    const mkCorrected = calculateMannKendallZ(validDeseas, {
      rho1: rho1Candidate,
      timestamps: validDates,
    });
    const mkNaive = calculateMannKendallZ(validDeseas, {
      rho1: 0,
      naive: true,
      timestamps: validDates,
    });

    const isFullWindowTws =
      activeVar === 'tws' && sliceStartYear === 2002 && sliceEndYear === 2026 && Boolean(basin);
    const pStar = isFullWindowTws
      ? (basin!.properties.p_value_corrected ?? basin!.properties.p_value_fdr)
      : mkCorrected.p;
    const pNaive = isFullWindowTws
      ? ((basin!.properties as any)?.p_value_naive ?? mkNaive.p)
      : mkNaive.p;
    const rho1 = isFullWindowTws ? (basin!.properties.rho_1_autocorr ?? mkCorrected.rho1) : mkCorrected.rho1;
    const nStar = isFullWindowTws ? (basin!.properties.n_star ?? mkCorrected.nStar) : mkCorrected.nStar;
    const vif = mkCorrected.varSStar / (mkCorrected.varS || 1);

    const verdict =
      pStar < 0.05
        ? 'SIGNIFICANT_TREND'
        : pNaive < 0.05 && pStar >= 0.05
          ? 'RED_NOISE_ILLUSION'
          : 'INTERNAL_VARIABILITY';

    const currentMonths = Math.round(validXs.length * monthsPerStep);
    const chosenBeta = Math.abs(tsRes.slope) > 1e-4 ? tsRes.slope : Math.abs(ols.slope) > 1e-4 ? ols.slope : 0.05;
    const obsHorizon = calculateObservationHorizon(
      currentMonths,
      sliceEndYear,
      chosenBeta,
      ols.sigmaResidual > 0.01 ? ols.sigmaResidual : 1.5,
      rho1,
      true,
      monthsPerStep,
      validXs.length
    );

    const fittedValues = slicedData.map((d, i) => {
      if (targetY[i] === null) return null;
      const yr = d.year + (d.month - 1) / 12;
      return ols.intercept + ols.slope * yr;
    });

    return {
      hasData: true,
      validCount: validXs.length,
      theilSenSlope: isFullWindowTws ? basin!.properties.theil_sen_slope : tsRes.slope,
      ciLow: tsRes.ciLow,
      ciHigh: tsRes.ciHigh,
      mkZ: isFullWindowTws ? basin!.properties.mann_kendall_z : mkCorrected.z,
      pStar,
      pNaive,
      rho1,
      nStar,
      vif,
      ols,
      obsHorizon,
      fittedValues,
      verdict,
    };
  }, [slicedData, sliceStartYear, sliceEndYear, activeVar, activeVarConfig, stripSeasonality, basin]);

  const slicedDataWithFit = useMemo(() => {
    return slicedData.map((d, i) => ({
      ...d,
      activeLinearFit:
        typeof activeVarStats.fittedValues[i] === 'number'
          ? parseFloat((activeVarStats.fittedValues[i] as number).toFixed(2))
          : null,
    }));
  }, [slicedData, activeVarStats.fittedValues]);

  // CUAHSI Flow Duration Curve (FDC) from real VEDA LIS runoff only
  const fdcData = useMemo(() => {
    const validRunoff = slicedData
      .map((d) => d.runoff)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (!validRunoff.length) return [];
    const sorted = [...validRunoff].sort((a, b) => b - a);
    const N = sorted.length;
    return sorted.map((q, idx) => ({
      pExceed: parseFloat((((idx + 1) / (N + 1)) * 100).toFixed(1)),
      runoff: parseFloat(q.toFixed(2)),
    }));
  }, [slicedData]);

  const fdcPercentiles = useMemo(() => {
    if (!fdcData.length) return { q10: 0, q50: 0, q90: 0 };
    const getVal = (pTarget: number) => {
      const match = fdcData.find((d) => d.pExceed >= pTarget) || fdcData[fdcData.length - 1];
      return match ? match.runoff : 0;
    };
    return {
      q10: getVal(10),
      q50: getVal(50),
      q90: getVal(90),
    };
  }, [fdcData]);

  const handleExportHydroCsv = () => {
    if (!slicedData.length || !basin) return;
    const headers = [
      'Date',
      'Water_Year',
      'TWS_JPL_RL063_cm',
      'TWS_CSR_RL063_cm',
      'Precip_Anom_POWER_mm_mo',
      'ET_POWER_EVPTRNS',
      'ET_VEDA_LIS',
      'Runoff_VEDA_LIS',
      'Temp_POWER_T2M_C',
      'Soil_GWETROOT',
      'Soil_GWETPROF',
      'MODIS_MOD13Q1_NDVI',
      'OMI_NO2_VEDA',
    ];
    const fmtCsv = (v: number | null, d: number) => (v !== null ? v.toFixed(d) : '');
    const rows = slicedData.map((d) => [
      d.date,
      d.waterYearLabel,
      fmtCsv(d.grace, 2),
      fmtCsv(d.csrGrace, 2),
      fmtCsv(d.precip, 1),
      fmtCsv(d.evptrns, 2),
      fmtCsv(d.evapLis, 2),
      fmtCsv(d.runoff, 2),
      fmtCsv(d.t2m, 1),
      fmtCsv(d.soil, 3),
      fmtCsv(d.gwetprof, 3),
      fmtCsv(d.ndvi, 3),
      fmtCsv(d.no2, 2),
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `${basin.properties.basin_id || 'Catchment'}_MultiSensor_Telemetry.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const sensorRates = useMemo(() => {
    const calcSlope = (vals: (number | null)[], digits: number): number | null => {
      const pairs: Array<{ t: string; y: number }> = [];
      for (let i = 0; i < slicedData.length; i++) {
        const y = vals[i];
        if (y !== null) pairs.push({ t: slicedData[i].date, y });
      }
      if (pairs.length < 4) return null;
      return parseFloat(
        calculateTheilSenSlope(
          pairs.map((p) => p.y),
          1,
          pairs.map((p) => p.t)
        ).slope.toFixed(digits)
      );
    };
    return {
      twsRate: activeVar === 'tws' && activeVarStats.hasData ? activeVarStats.theilSenSlope : slope,
      precipRate: calcSlope(slicedData.map((d) => d.precip), 2),
      etRate: calcSlope(slicedData.map((d) => d.et), 2),
      runoffRate: calcSlope(slicedData.map((d) => d.runoff), 2),
      t2mRate: calcSlope(slicedData.map((d) => d.t2m), 3),
    };
  }, [slicedData, activeVar, activeVarStats, slope]);

  const probePoint = useMemo(() => {
    if (!slicedData.length) return null;
    if (hoveredDate) {
      const match = slicedData.find((d) => d.date === hoveredDate);
      if (match) return match;
    }
    for (let i = slicedData.length - 1; i >= 0; i--) {
      if (slicedData[i].grace !== null) return slicedData[i];
    }
    return slicedData[slicedData.length - 1];
  }, [slicedData, hoveredDate]);

  const exceedanceProbability = useMemo(() => {
    if (!probePoint || probePoint.runoff === null) return null;
    const validRunoff = slicedData
      .map((d) => d.runoff)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (!validRunoff.length) return null;
    const targetQ = probePoint.runoff;
    const sorted = [...validRunoff].sort((a, b) => b - a);
    const rank = sorted.findIndex((val) => val <= targetQ) + 1;
    const m = rank > 0 ? rank : sorted.length;
    const pWeibull = (m / (sorted.length + 1)) * 100;
    return {
      prob: parseFloat(pWeibull.toFixed(1)),
      flowClass:
        pWeibull <= 15
          ? 'High Pluvial Flow Surge (Top 15%)'
          : pWeibull >= 85
            ? 'Extreme Low Streamflow / Drought (Lowest 15%)'
            : 'Normal Hydrologic Flow Range',
      rank: m,
      total: sorted.length,
    };
  }, [probePoint, slicedData]);

  const barystaticGmslMmYr = useMemo(() => {
    if (!basin) return 0;
    const p = basin.properties as any;
    const areaKm2 = p.area_sqkm || p.area_km2 || 350000;
    const twsSlopeCmYr = activeVar === 'tws' && activeVarStats.hasData ? activeVarStats.theilSenSlope : p.theil_sen_slope || 0;
    const deltaMassGtYr = (twsSlopeCmYr / 100) * areaKm2 * 1e-3;
    const gmslRate = -deltaMassGtYr / 361.8;
    return parseFloat(gmslRate.toFixed(4));
  }, [basin, activeVar, activeVarStats]);

  const causalInfo = useMemo(() => (basin ? resolveCausalAttribution(basin) : null), [basin]);

  const playheadDate = useMemo(() => {
    if (!slicedData.length) return null;
    const match = slicedData.find((d) => (useWaterYear ? d.waterYear : d.year) === simulatedYear);
    return match ? match.date : null;
  }, [slicedData, simulatedYear, useWaterYear]);

  if (!basin) return null;

  if (timeSeries === undefined) {
    return <p className="m-0 py-3 text-caption text-ink-3">Loading monthly telemetry...</p>;
  }

  if (!rawData.length) {
    return <p className="m-0 text-caption text-ink-3">No sensor time series is available for this region.</p>;
  }

  const hasFit = stripSeasonality;
  const fitColor = trendColor(activeVarStats.theilSenSlope);
  const slopeClass = signedClass(activeVar === 'tws' || activeVar === 'precip' || activeVar === 'soil' || activeVar === 'ndvi', activeVarStats.theilSenSlope);
  const olsSlopeClass = signedClass(activeVar === 'tws' || activeVar === 'precip' || activeVar === 'soil' || activeVar === 'ndvi', activeVarStats.ols.slope);

  const chartHandlers = {
    onMouseMove: (e: any) => {
      if (e && e.activeLabel !== undefined && e.activeLabel !== null) setHoveredDate(String(e.activeLabel));
    },
    onMouseLeave: () => setHoveredDate(null),
  };

  const renderOverlays = (yAxisId?: string) => [
    ...climateBands.map((band, idx) => (
      <ReferenceArea
        key={`band-${idx}`}
        yAxisId={yAxisId}
        x1={band.start}
        x2={band.end}
        fill={band.color}
        fillOpacity={0.14}
        strokeOpacity={0}
      />
    )),
    graceGapBounds && (
      <ReferenceArea
        key="gap"
        yAxisId={yAxisId}
        x1={graceGapBounds.x1}
        x2={graceGapBounds.x2}
        fill={COLORS_CSS.ink3}
        fillOpacity={0.16}
        stroke={COLORS_CSS.ink3}
        strokeOpacity={0.5}
        strokeDasharray="3 3"
      />
    ),
    hoveredDate && (
      <ReferenceLine
        key="hover"
        yAxisId={yAxisId}
        x={hoveredDate}
        stroke={COLORS_CSS.ink3}
        strokeWidth={1.5}
        strokeDasharray="3 3"
      />
    ),
    playheadDate && (
      <ReferenceLine
        key="play"
        yAxisId={yAxisId}
        x={playheadDate}
        stroke={COLORS_CSS.accent}
        strokeWidth={1.5}
        strokeDasharray="3 3"
      />
    ),
  ];
  const overlays = renderOverlays();

  const yAxis = (domain: any = ['auto', 'auto']) => (
    <YAxis stroke={COLORS_CSS.lineStrong} tick={CHART.tick} domain={domain} width={42} />
  );
  const grid = <CartesianGrid strokeDasharray="2 2" stroke={CHART.grid} vertical={false} />;
  const chartMargin = { top: 6, right: 8, left: 0, bottom: 2 };
  const fitLine = (name: string, yAxisId?: string, unit?: string) => (
    <Line
      type="monotone"
      yAxisId={yAxisId}
      unit={unit}
      dataKey="activeLinearFit"
      name={name}
      stroke={fitColor}
      strokeWidth={2}
      strokeDasharray="4 2"
      dot={false}
      connectNulls={false}
      isAnimationActive={false}
    />
  );

  const windowLabel = useWaterYear ? `WY${sliceStartYear}–WY${sliceEndYear}` : `${sliceStartYear}–${sliceEndYear}`;
  const verdictText =
    activeVarStats.verdict === 'SIGNIFICANT_TREND'
      ? 'Significant after the Hamed-Rao autocorrelation correction'
      : activeVarStats.verdict === 'RED_NOISE_ILLUSION'
        ? 'The naive test is significant but the corrected test is not (autocorrelation)'
        : 'Not distinguishable from natural variability';

  const VARIABLE_CHIPS: Array<{ key: MonitoredVariable; label: string; Icon: typeof Droplet }> = [
    { key: 'tws', label: 'Water storage', Icon: Droplet },
    { key: 'precip', label: 'Rainfall', Icon: CloudRain },
    { key: 'et', label: 'Evapotranspiration', Icon: Wind },
    { key: 'runoff', label: 'Runoff', Icon: Waves },
    { key: 'temp', label: 'Temperature', Icon: Thermometer },
    { key: 'soil', label: 'Soil moisture', Icon: Layers },
    { key: 'ndvi', label: 'MODIS NDVI', Icon: Sprout },
    { key: 'no2', label: 'OMI NO₂', Icon: Zap },
  ];

  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-caption text-ink-3">
        Observed: GRACE / GRACE-FO (JPL RL06.3 CRI &amp; CSR RL06.3) and MODIS MOD13Q1 v061 NDVI (single centroid pixel,
        indicative). Satellite retrieval: NASA VEDA OMI NO₂. Reanalysis: NASA POWER (MERRA-2) and NASA VEDA LIS. Missing
        channels show coverage notices with zero synthetic fill.
      </p>

      {/* Variable guide */}
      <section className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() => setShowStudentGuide(!showStudentGuide)}
          aria-expanded={showStudentGuide}
          aria-controls="sensor-stack-guide"
          className="flex min-h-[28px] w-full items-center justify-between gap-2 text-left text-ink-1"
        >
          <span className="flex items-center gap-2 text-body font-semibold">
            <BookOpen size={14} className="text-ink-2" aria-hidden="true" />
            What do these variables mean?
          </span>
          <span className="flex items-center gap-1 text-caption text-ink-3">
            {Object.keys(VARIABLE_DEFINITIONS).length} variables and metrics
            {showStudentGuide ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          </span>
        </button>

        {showStudentGuide && (
          <div id="sensor-stack-guide" className="flex flex-col gap-3">
            <p className="m-0 text-caption text-ink-2">
              <strong className="font-semibold text-ink-1">Where each series comes from.</strong> Only real satellite
              observations, retrievals, and reanalysis series are plotted. Missing gaps (such as the 2017–2018 GRACE
              mission gap or high-latitude NDVI coverage limits) remain broken without interpolation.
            </p>

            <div className="flex flex-col">
              {Object.entries(VARIABLE_DEFINITIONS).map(([key, item]) => {
                const IconComponent = item.icon;
                const provKey = VAR_KEY_TO_PROVENANCE[key] || key.toUpperCase();
                const prov = CHANNEL_PROVENANCE[provKey];
                return (
                  <div key={key} className="flex flex-col gap-1 border-t border-line py-2.5">
                    <h4 className="m-0 flex items-center gap-2 text-label font-semibold text-ink-1">
                      <IconComponent size={14} className="shrink-0 text-ink-2" aria-hidden="true" />
                      <span>
                        {item.name} <span className="font-normal text-ink-3">({item.symbol})</span>
                      </span>
                    </h4>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {prov && (
                        <span className={prov.badgeClass} title={prov.source}>
                          {prov.label}
                        </span>
                      )}
                      {item.mission !== prov?.label && <span className="tag">{item.mission}</span>}
                    </div>
                    {prov && <p className="m-0 text-caption text-ink-3">{prov.source}</p>}
                    <p className="m-0 text-caption text-ink-2">{item.plainDefinition}</p>
                    {isStudent && (
                      <p className="m-0 text-caption text-ink-1">
                        <strong className="font-semibold">In plain words:</strong> {item.studentSummary}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Variable stack selector */}
      <section className="flex flex-col gap-2 border-t border-line pt-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="m-0 text-body font-semibold text-ink-1">Variable stack</h3>
          <span className="text-caption text-ink-3">Select a channel to highlight</span>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Channel to highlight">
          {VARIABLE_CHIPS.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              className="chip"
              aria-pressed={activeVar === key}
              title={VARIABLE_DEFINITIONS[key].plainDefinition}
              onClick={() => setVar(key)}
            >
              <Icon size={13} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Causal attribution */}
      {causalInfo && (
        <section className="flex flex-col gap-1.5 border-t border-line pt-4">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="m-0 text-body font-semibold text-ink-1">{causalInfo.title}</h3>
            <span className="tag shrink-0">Causal attribution</span>
          </div>
          <p className="m-0 text-label text-ink-2">{causalInfo.subtitle}</p>
          <p className="m-0 flex items-start gap-1.5 text-caption text-ink-2">
            <Info size={14} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
            <span>
              <strong className="font-semibold text-ink-1">Driver coupling: </strong>
              {causalInfo.twsVsDrivers}
            </span>
          </p>
          {isStudent && (
            <p className="m-0 text-caption text-ink-1">
              <strong className="font-semibold">In plain words:</strong> {causalInfo.studentNote}
            </p>
          )}
        </section>
      )}

      {/* USGS NWIS In-Situ Gauge Ground-Truth */}
      {usgsGauge && (
        <section className="flex flex-col gap-2.5 border-t border-line pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="m-0 flex items-center gap-2 text-body font-semibold text-ink-1">
              <ShieldCheck size={14} className="shrink-0 text-ink-2" aria-hidden="true" />
              USGS NWIS In-Situ Gauge Ground-Truth
            </h3>
            <span className="tnum tag shrink-0">Site {usgsGauge.site_no}</span>
          </div>
          <p className="m-0 text-label text-ink-2">
            {usgsGauge.station_name}{' '}
            <span className="tnum text-caption text-ink-3">
              ({usgsGauge.valid_months} valid months · {usgsGauge.unit})
            </span>
          </p>
          <dl className="m-0 flex flex-col gap-1">
            <Stat
              label="Gauge Theil-Sen slope"
              value={
                usgsGauge.theil_sen_slope_m3s_yr !== null ? (
                  <span className={`font-semibold ${signedClass(true, usgsGauge.theil_sen_slope_m3s_yr)}`}>
                    {fmtSign(usgsGauge.theil_sen_slope_m3s_yr)}
                    {usgsGauge.theil_sen_slope_m3s_yr.toFixed(2)} m³/s/yr
                    {usgsGauge.p_hr !== null && (
                      <span className="ml-1.5 font-normal text-ink-3">
                        (Hamed-Rao p = {usgsGauge.p_hr < 0.0001 ? '<0.0001' : usgsGauge.p_hr.toFixed(4)})
                      </span>
                    )}
                  </span>
                ) : (
                  'n/a'
                )
              }
            />
            <Stat
              label="Empirical GRACE correlation"
              value={
                usgsGauge.r_grace !== null
                  ? `r = ${usgsGauge.r_grace.toFixed(3)}${
                      usgsGauge.lag_grace_months !== null ? ` (lag ${usgsGauge.lag_grace_months} mo)` : ''
                    }`
                  : 'n/a'
              }
            />
            <Stat
              label="VEDA LIS runoff correlation"
              value={usgsGauge.r_veda_runoff !== null ? `r = ${usgsGauge.r_veda_runoff.toFixed(3)}` : 'n/a'}
            />
          </dl>
        </section>
      )}

      {/* Two estimators */}
      <section className="flex flex-col gap-3 border-t border-line pt-4">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="m-0 flex items-center gap-2 text-body font-semibold text-ink-1">
              <Scale size={14} className="shrink-0 text-ink-2" aria-hidden="true" />
              Two trend estimators
            </h3>
            <span className="tnum shrink-0 text-caption text-ink-3">
              {sliceStartYear}–{sliceEndYear} ({activeVarStats.validCount} obs)
            </span>
          </div>
          <p className="m-0 text-label text-ink-2">{activeVarConfig.name}</p>
          <Provenance k={VAR_KEY_TO_PROVENANCE[activeVar]} />
        </div>

        {!activeVarStats.hasData ? (
          <EmptyChannelNotice />
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="m-0 text-label font-semibold text-ink-1">
                  Robust trend <span className="font-normal text-ink-3">(Theil-Sen, Mann-Kendall)</span>
                </h4>
                <span className={activeVarStats.pStar < 0.05 ? 'tag' : 'tag tag-warn'}>
                  {activeVarStats.pStar < 0.05 ? 'p* < 0.05 (significant)' : 'p* ≥ 0.05 (not significant)'}
                </span>
              </div>
              <dl className="m-0 flex flex-col gap-1">
                <Stat
                  label="Median slope (β_TS)"
                  value={
                    <span className={`font-semibold ${slopeClass}`}>
                      {fmtSign(activeVarStats.theilSenSlope)}
                      {activeVarStats.theilSenSlope.toFixed(3)} {activeVarConfig.unit}
                    </span>
                  }
                />
                <Stat
                  label="95% Sen's CI"
                  value={`[${activeVarStats.ciLow.toFixed(3)}, ${activeVarStats.ciHigh.toFixed(3)}]`}
                />
                <Stat
                  label="Mann-Kendall Z"
                  value={`Z = ${fmtSign(activeVarStats.mkZ)}${activeVarStats.mkZ.toFixed(2)}`}
                />
                <Stat
                  label="Hamed-Rao corrected p*"
                  value={<span className="font-semibold">p* = {activeVarStats.pStar.toFixed(4)}</span>}
                />
                <Stat
                  label="Autocorrelation ρ₁ · effective N*"
                  value={`${activeVarStats.rho1.toFixed(2)} · ${activeVarStats.nStar}`}
                />
              </dl>
            </div>

            <div className="flex flex-col gap-2 border-t border-line pt-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="m-0 text-label font-semibold text-ink-1">
                  Naive least squares <span className="font-normal text-ink-3">(OLS, ignores autocorrelation)</span>
                </h4>
                <span className="tag">{activeVarStats.ols.pValue < 0.05 ? 'p_t < 0.05 (naive)' : 'p_t ≥ 0.05 (naive)'}</span>
              </div>
              <dl className="m-0 flex flex-col gap-1">
                <Stat
                  label="OLS slope (β_OLS)"
                  value={
                    <span className={`font-semibold ${olsSlopeClass}`}>
                      {fmtSign(activeVarStats.ols.slope)}
                      {activeVarStats.ols.slope.toFixed(3)} {activeVarConfig.unit}
                    </span>
                  }
                />
                <Stat label="Standard error SE(β)" value={`±${activeVarStats.ols.se.toFixed(4)}`} />
                <Stat
                  label={`Student's t (df = ${activeVarStats.ols.df})`}
                  value={`t = ${activeVarStats.ols.tStat.toFixed(2)}`}
                />
                <Stat
                  label="Two-tailed p_t"
                  value={<span className="font-semibold">p_t = {activeVarStats.ols.pValue.toFixed(4)}</span>}
                />
                <Stat
                  label="R² · residual σ"
                  value={`${(activeVarStats.ols.r2 * 100).toFixed(1)}% · ${activeVarStats.ols.sigmaResidual.toFixed(2)}`}
                />
              </dl>
            </div>
          </>
        )}
      </section>

      {/* Observation horizon */}
      {activeVarStats.hasData && activeVarStats.pStar >= 0.05 && (
        <section className="flex flex-col gap-3 border-t border-line pt-4">
          <div className="flex items-start justify-between gap-2">
            <h3 className="m-0 flex items-center gap-2 text-body font-semibold text-ink-1">
              <AlertTriangle size={14} className="shrink-0 text-warn" aria-hidden="true" />
              Observation horizon (p &lt; 0.05 target)
            </h3>
            <span className="tag tag-warn shrink-0">Not significant yet</span>
          </div>
          <p className="m-0 text-caption text-ink-3">Emergence projection</p>

          <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3">
            <div className="flex flex-col border-t border-line pt-2">
              <dt className="text-caption text-ink-3">Required record length (N*)</dt>
              <dd className="tnum m-0 text-label font-semibold text-ink-1">
                {activeVarStats.obsHorizon.requiredMonths} mo (~{activeVarStats.obsHorizon.requiredYears} yrs)
              </dd>
              <dd className="tnum m-0 text-caption text-ink-3">Currently: {activeVarStats.obsHorizon.currentMonths} mo</dd>
            </div>
            <div className="flex flex-col border-t border-line pt-2">
              <dt className="text-caption text-ink-3">Additional data needed</dt>
              <dd className="tnum m-0 text-label font-semibold text-ink-1">
                +{activeVarStats.obsHorizon.additionalMonths} mo (+{activeVarStats.obsHorizon.additionalYears} yrs)
              </dd>
              <dd className="m-0 text-caption text-ink-3">For p* &lt; 0.05</dd>
            </div>
            <div className="flex flex-col border-t border-line pt-2">
              <dt className="text-caption text-ink-3">Projected emergence</dt>
              <dd className="tnum m-0 text-label font-semibold text-ink-1">
                Target year: ~{activeVarStats.obsHorizon.targetYear}
              </dd>
              <dd className="m-0 text-caption text-ink-3">Weatherhead model</dd>
            </div>
            <div className="flex flex-col border-t border-line pt-2">
              <dt className="text-caption text-ink-3">Autocorrelation inflation (VIF)</dt>
              <dd className="tnum m-0 text-label font-semibold text-ink-1">{activeVarStats.vif.toFixed(2)}×</dd>
              <dd className="tnum m-0 text-caption text-ink-3">ρ₁ = {activeVarStats.rho1.toFixed(2)}</dd>
            </div>
          </dl>

          <div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setSliceStartYear(2002);
                setSliceEndYear(2026);
              }}
            >
              <RotateCcw size={13} aria-hidden="true" />
              Reset full window (2002–2026)
            </button>
          </div>
        </section>
      )}

      {/* Time window, benchmarks and export */}
      <section className="flex flex-col gap-3 border-t border-line pt-4">
        <h3 className="m-0 flex items-center gap-2 text-body font-semibold text-ink-1">
          <Sliders size={14} className="text-ink-2" aria-hidden="true" />
          Time window and hydrology benchmarks
        </h3>

        <div className="flex flex-wrap items-center gap-2">
          <div className="seg" role="group" aria-label="Year convention">
            <button type="button" className="seg-item" aria-pressed={!useWaterYear} onClick={() => setUseWaterYear(false)}>
              Calendar year
            </button>
            <button type="button" className="seg-item" aria-pressed={useWaterYear} onClick={() => setUseWaterYear(true)}>
              Water year
            </button>
          </div>
          <button
            type="button"
            className="chip"
            aria-pressed={showFdcView}
            onClick={() => setShowFdcView(!showFdcView)}
          >
            <BarChart2 size={13} aria-hidden="true" />
            Flow duration curve
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={showClimateDriver}
            onClick={() => setShowClimateDriver(!showClimateDriver)}
          >
            El Niño / La Niña
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleExportHydroCsv}
          >
            <Download size={13} aria-hidden="true" />
            Export CSV
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="tnum text-caption text-ink-3">2002</span>
          <div className="flex flex-1 gap-2">
            <input
              type="range"
              aria-label="Window start year"
              min="2002"
              max={sliceEndYear - 2}
              value={sliceStartYear}
              onChange={(e) => setSliceStartYear(parseInt(e.target.value, 10))}
              className="h-6 min-w-0 flex-1 cursor-pointer accent-accent"
            />
            <input
              type="range"
              aria-label="Window end year"
              min={sliceStartYear + 2}
              max="2026"
              value={sliceEndYear}
              onChange={(e) => setSliceEndYear(parseInt(e.target.value, 10))}
              className="h-6 min-w-0 flex-1 cursor-pointer accent-accent"
            />
          </div>
          <span className="tnum text-caption text-ink-3">2026</span>
        </div>

        <div className="tnum flex flex-wrap items-baseline justify-between gap-x-3 text-caption text-ink-2">
          <span>
            Window: <strong className="font-semibold text-ink-1">{windowLabel}</strong>
          </span>
          {activeVarStats.hasData && (
            <span>
              {activeVarConfig.name} β:{' '}
              <strong className={`font-semibold ${slopeClass}`}>
                {fmtSign(activeVarStats.theilSenSlope)}
                {activeVarStats.theilSenSlope.toFixed(2)} {activeVarConfig.unit}
              </strong>
            </span>
          )}
        </div>

        {activeVarStats.hasData && (
          <div className="flex flex-col gap-1 border-t border-line pt-3">
            <div className="flex items-start justify-between gap-2">
              <p className="m-0 text-label font-medium text-ink-1">{verdictText}</p>
              <span className={activeVarStats.verdict === 'RED_NOISE_ILLUSION' ? 'tag tag-warn shrink-0' : 'tag shrink-0'}>
                {activeVarStats.pStar < 0.05 ? 'Significant' : 'Not significant'}
              </span>
            </div>
            <p className="tnum m-0 text-caption text-ink-3">
              Naive p = {activeVarStats.pNaive.toFixed(4)} to Hamed-Rao p* = {activeVarStats.pStar.toFixed(4)} (ρ₁ ={' '}
              {activeVarStats.rho1.toFixed(2)}, n* = {activeVarStats.nStar})
            </p>
          </div>
        )}

        {showClimateDriver && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-ink-2">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-3 rounded-sm border" style={{ background: `${SERIES[1]}66`, borderColor: SERIES[1] }} />
              El Niño (MEI &gt; +0.5)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-3 rounded-sm border" style={{ background: `${SERIES[3]}66`, borderColor: SERIES[3] }} />
              La Niña (MEI &lt; -0.5)
            </span>
          </div>
        )}
      </section>

      {/* Flow duration curve */}
      {showFdcView && (
        <section className="flex flex-col gap-2 border-t border-line pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 flex items-center gap-2 text-body font-semibold text-ink-1">
              <BarChart2 size={14} className="shrink-0 text-ink-2" aria-hidden="true" />
              {activeFdcSource === 'usgs'
                ? 'Flow duration curve, USGS NWIS In-Situ Gauge'
                : 'Flow duration curve, NASA VEDA LIS runoff'}
            </h3>
            <button
              type="button"
              className="btn btn-ghost btn-sm shrink-0"
              aria-label="Close flow duration curve"
              onClick={() => setShowFdcView(false)}
            >
              <X size={14} aria-hidden="true" />
              Close
            </button>
          </div>
          {usgsGauge?.fdc_curve?.length ? (
            <div className="seg self-start" role="group" aria-label="Flow duration curve data source">
              <button
                type="button"
                className="seg-item"
                aria-pressed={activeFdcSource === 'usgs'}
                onClick={() => setFdcSourceOverride({ basinId: currentBasinId, source: 'usgs' })}
              >
                USGS In-Situ Gauge (m³/s)
              </button>
              <button
                type="button"
                className="seg-item"
                aria-pressed={activeFdcSource === 'veda'}
                onClick={() => setFdcSourceOverride({ basinId: currentBasinId, source: 'veda' })}
              >
                NASA VEDA LIS Runoff (mm/mo)
              </button>
            </div>
          ) : null}
          {activeFdcSource === 'usgs' && usgsGauge?.fdc_curve?.length ? (
            <>
              <p className="m-0 text-caption text-ink-2">
                Empirical 25-point Flow Duration Curve from USGS NWIS site {usgsGauge.site_no} ({usgsGauge.station_name},{' '}
                {usgsGauge.valid_months} valid months).
              </p>
              <div className="h-[170px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={usgsGauge.fdc_curve} margin={{ top: 14, right: 12, left: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="2 2" stroke={CHART.grid} />
                    <XAxis dataKey="p_exceed" stroke={COLORS_CSS.lineStrong} tick={CHART.tick} tickFormatter={(v) => `${v}%`} domain={[0, 100]} />
                    <YAxis stroke={COLORS_CSS.lineStrong} tick={CHART.tick} width={48} domain={['auto', 'auto']} />
                    <RechartsTooltip content={<CustomRibbonTooltip unit="m³/s" />} />
                    <Area
                      type="monotone"
                      dataKey="discharge_m3s"
                      name="USGS Gauge Discharge"
                      stroke={COLORS_CSS.accent}
                      strokeWidth={2}
                      fill={COLORS_CSS.accent}
                      fillOpacity={0.14}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <dl className="m-0 grid grid-cols-3 gap-x-3">
                {[
                  { k: 'Q10', t: 'Top 10% flows', v: usgsGauge.q10_m3s, n: 'High-flow threshold' },
                  { k: 'Q50', t: 'Median flow', v: usgsGauge.q50_m3s, n: 'Median discharge' },
                  { k: 'Q90', t: 'Lowest 10% flows', v: usgsGauge.q90_m3s, n: 'Low-flow margin' },
                ].map((q) => (
                  <div key={q.k} className="flex flex-col border-t border-line pt-2">
                    <dt className="text-caption text-ink-2">
                      {q.k} <span className="text-ink-3">({q.t})</span>
                    </dt>
                    <dd className="tnum m-0 text-label font-semibold text-ink-1">
                      {q.v !== null ? `${q.v.toFixed(1)} m³/s` : 'n/a'}
                    </dd>
                    <dd className="m-0 text-caption text-ink-3">{q.n}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : !fdcData.length ? (
            <EmptyChannelNotice />
          ) : (
            <>
              <p className="m-0 text-caption text-ink-2">
                CUAHSI Flow Duration Curve (FDC) computed from observed/reanalysis NASA VEDA LIS catchment runoff.
              </p>
              <div className="h-[170px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={fdcData} margin={{ top: 14, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="2 2" stroke={CHART.grid} />
                    <XAxis dataKey="pExceed" stroke={COLORS_CSS.lineStrong} tick={CHART.tick} tickFormatter={(v) => `${v}%`} domain={[0, 100]} />
                    <YAxis stroke={COLORS_CSS.lineStrong} tick={CHART.tick} width={40} domain={['auto', 'auto']} />
                    <RechartsTooltip content={<CustomRibbonTooltip unit="mm/mo" />} />
                    {exceedanceProbability && (
                      <ReferenceLine
                        x={exceedanceProbability.prob}
                        stroke={COLORS_CSS.accent}
                        strokeWidth={1.5}
                        strokeDasharray="3 3"
                        label={{ value: `Current Q (${exceedanceProbability.prob}%)`, fill: COLORS_CSS.ink2, fontSize: 11, position: 'insideTopRight' }}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="runoff"
                      name="VEDA LIS Runoff"
                      stroke={COLORS_CSS.ink2}
                      strokeWidth={2}
                      fill={COLORS_CSS.ink2}
                      fillOpacity={0.14}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <dl className="m-0 grid grid-cols-3 gap-x-3">
                {[
                  { k: 'Q10', t: 'Top 10% flows', v: fdcPercentiles.q10, n: 'High-flow threshold' },
                  { k: 'Q50', t: 'Median flow', v: fdcPercentiles.q50, n: 'Median runoff' },
                  { k: 'Q90', t: 'Lowest 10% flows', v: fdcPercentiles.q90, n: 'Low-flow margin' },
                ].map((q) => (
                  <div key={q.k} className="flex flex-col border-t border-line pt-2">
                    <dt className="text-caption text-ink-2">
                      {q.k} <span className="text-ink-3">({q.t})</span>
                    </dt>
                    <dd className="tnum m-0 text-label font-semibold text-ink-1">{q.v} mm/mo</dd>
                    <dd className="m-0 text-caption text-ink-3">{q.n}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </section>
      )}

      {/* Synchronised readout and multi-sensor ribbons */}
      <section className="flex flex-col gap-4 border-t border-line pt-4">
        {probePoint && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 flex items-center gap-2 text-body font-semibold text-ink-1">
                <Activity size={14} className="text-ink-2" aria-hidden="true" />
                Synchronised readout
              </h3>
              <div className="flex items-center gap-1.5">
                <span className="tag">{hoveredDate ? 'Hover' : 'Latest record'}</span>
                <span className="tnum text-label font-medium text-ink-1">
                  {useWaterYear ? `${probePoint.waterYearLabel} (${probePoint.date})` : probePoint.date}
                </span>
              </div>
            </div>

            <p className="tnum m-0 flex flex-wrap items-baseline justify-between gap-x-3 text-caption text-ink-2">
              <span className="flex items-center gap-1.5">
                <Compass size={13} className="text-ink-3" aria-hidden="true" />
                Barystatic sea-level contribution
              </span>
              <span>
                <strong className="font-semibold text-ink-1">
                  {barystaticGmslMmYr > 0 ? '+' : ''}
                  {barystaticGmslMmYr} mm/yr
                </strong>{' '}
                sea-level rise <span className="text-ink-3">(1 mm = 361.8 Gt)</span>
              </span>
            </p>

            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <ReadoutCell
                active={activeVar === 'tws'}
                icon={<Droplet size={12} aria-hidden="true" />}
                label="GRACE TWS (JPL / CSR RL06.3)"
                value={probePoint.grace !== null ? `${fmtSign(probePoint.grace)}${probePoint.grace.toFixed(2)} cm` : 'Mission gap'}
                subLabel="Trend rate"
                subValue={
                  <span className={signedClass(true, sensorRates.twsRate)}>
                    {fmtSign(sensorRates.twsRate)}
                    {sensorRates.twsRate.toFixed(2)} cm/yr
                  </span>
                }
              />
              <ReadoutCell
                active={activeVar === 'precip'}
                icon={<CloudRain size={12} aria-hidden="true" />}
                label="Rainfall anomaly (POWER)"
                value={probePoint.precip !== null ? `${fmtSign(probePoint.precip)}${probePoint.precip.toFixed(1)} mm/mo` : 'Not observed'}
                subLabel="Trend rate"
                subValue={
                  sensorRates.precipRate !== null ? (
                    <span className={signedClass(true, sensorRates.precipRate)}>
                      {fmtSign(sensorRates.precipRate)}
                      {sensorRates.precipRate.toFixed(2)} mm/yr
                    </span>
                  ) : (
                    'n/a'
                  )
                }
              />
              <ReadoutCell
                active={activeVar === 'et' || activeVar === 'runoff'}
                icon={<Scale size={12} aria-hidden="true" />}
                label="ET (POWER/LIS) & Runoff (LIS)"
                value={`ET ${probePoint.et !== null ? probePoint.et.toFixed(1) : 'n/a'} · Q ${probePoint.runoff !== null ? probePoint.runoff.toFixed(1) : 'n/a'}`}
                subLabel="Storage dS/dt"
                subValue={
                  probePoint.dStorageDt !== null ? (
                    <span className={signedClass(true, probePoint.dStorageDt)}>
                      {fmtSign(probePoint.dStorageDt)}
                      {probePoint.dStorageDt} mm/mo
                    </span>
                  ) : (
                    'n/a'
                  )
                }
              />
              <ReadoutCell
                active={activeVar === 'temp' || activeVar === 'no2' || activeVar === 'soil' || activeVar === 'ndvi'}
                icon={<Zap size={12} aria-hidden="true" />}
                label="Surface T2M, Soil, NDVI & NO₂"
                value={`T ${probePoint.t2m !== null ? `${probePoint.t2m.toFixed(1)}°C` : 'n/a'} · NO₂ ${probePoint.no2 !== null ? probePoint.no2.toFixed(2) : 'n/a'}`}
                subLabel={`Soil ${probePoint.soil !== null ? `${(probePoint.soil * 100).toFixed(0)}%` : 'n/a'}`}
                subValue={<span>NDVI {probePoint.ndvi !== null ? probePoint.ndvi.toFixed(2) : 'n/a'}</span>}
              />
            </div>
          </div>
        )}

        {/* Ribbon 1: GRACE Water Storage (JPL RL06.3 CRI + CSR RL06.3) */}
        <Ribbon
          active={activeVar === 'tws'}
          icon={<Droplet size={14} aria-hidden="true" />}
          title="Water storage anomaly, GRACE / GRACE-FO ΔTWS (JPL RL06.3 & CSR RL06.3)"
          unit="cm"
          provKeys={availability.csr ? ['TWS', 'CSR_TWS'] : ['TWS']}
          note={
            isStudent
              ? 'Total water stored in ground, rivers, soil, and ice measured by twin gravity satellites. Breaks mark the 2017–2018 satellite transition.'
              : undefined
          }
          extra={
            <button
              type="button"
              className="chip"
              aria-pressed={stripSeasonality}
              onClick={() => setStripSeasonality(!stripSeasonality)}
              title="Remove the average seasonal cycle from every series"
            >
              <Layers size={13} aria-hidden="true" />
              Remove seasonal cycle
            </button>
          }
          legend={
            !availability.tws
              ? []
              : !stripSeasonality
                ? [
                    { label: 'JPL RL06.3 CRI (observed)', color: SERIES[0] },
                    ...(availability.csr ? [{ label: 'CSR RL06.3 (comparison)', color: SERIES[3], dashed: true }] : []),
                    { label: 'STL trend', color: COLORS_CSS.ink1 },
                    { label: '95% confidence band', color: SERIES[0], fade: true },
                  ]
                : [
                    { label: 'Deseasonalized JPL TWS', color: SERIES[0] },
                    ...(availability.csr ? [{ label: 'Deseasonalized CSR TWS', color: SERIES[3], dashed: true }] : []),
                    ...(hasFit && activeVar === 'tws' ? [{ label: 'Linear fit β', color: fitColor, dashed: true }] : []),
                    { label: '95% confidence band', color: SERIES[0], fade: true },
                  ]
          }
        >
          {!availability.tws ? (
            <EmptyChannelNotice />
          ) : (
            <div className="h-[130px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={slicedDataWithFit} syncId="synced-timeline" margin={chartMargin} {...chartHandlers}>
                  {grid}
                  <XAxis dataKey="date" hide />
                  {yAxis()}
                  <RechartsTooltip content={<CustomRibbonTooltip unit="cm" />} />
                  {overlays}
                  <Area
                    type="monotone"
                    dataKey="confBand"
                    name="95% Confidence Band"
                    stroke="none"
                    fill={SERIES[0]}
                    fillOpacity={0.16}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                  {!stripSeasonality ? (
                    <>
                      <Line
                        type="monotone"
                        dataKey="grace"
                        name="JPL RL06.3 CRI"
                        stroke={SERIES[0]}
                        strokeWidth={1.2}
                        strokeOpacity={0.85}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                      {availability.csr && (
                        <Line
                          type="monotone"
                          dataKey="csrGrace"
                          name="CSR RL06.3"
                          stroke={SERIES[3]}
                          strokeWidth={1.1}
                          strokeDasharray="3 2"
                          dot={false}
                          connectNulls={false}
                          isAnimationActive={false}
                        />
                      )}
                      <Line
                        type="monotone"
                        dataKey="trend"
                        name="STL Trend"
                        stroke={COLORS_CSS.ink1}
                        strokeWidth={2}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    </>
                  ) : (
                    <>
                      <Line
                        type="monotone"
                        dataKey="deseasTWS"
                        name="Deseasonalized JPL"
                        stroke={SERIES[0]}
                        strokeWidth={1.4}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                      {availability.csr && (
                        <Line
                          type="monotone"
                          dataKey="deseasCSR"
                          name="Deseasonalized CSR"
                          stroke={SERIES[3]}
                          strokeWidth={1.1}
                          strokeDasharray="3 2"
                          dot={false}
                          connectNulls={false}
                          isAnimationActive={false}
                        />
                      )}
                      {hasFit && activeVar === 'tws' && fitLine('TWS Linear Fit β')}
                    </>
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Ribbon>

        {/* Ribbon 2: Precipitation (NASA POWER PRECTOTCORR) */}
        <Ribbon
          active={activeVar === 'precip'}
          icon={<CloudRain size={14} aria-hidden="true" />}
          title="Precipitation anomaly, NASA POWER PRECTOTCORR"
          unit="mm/month"
          provKeys={['PRECTOTCORR']}
          legend={
            !availability.precip
              ? []
              : [
                  { label: stripSeasonality ? 'Deseasonalized precip anomaly' : 'POWER PRECTOTCORR anomaly', color: SERIES[0] },
                  ...(hasFit && activeVar === 'precip' ? [{ label: 'Linear fit β', color: fitColor, dashed: true }] : []),
                ]
          }
        >
          {!availability.precip ? (
            <EmptyChannelNotice />
          ) : (
            <div className="h-[110px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={slicedDataWithFit} syncId="synced-timeline" margin={chartMargin} {...chartHandlers}>
                  {grid}
                  <XAxis dataKey="date" hide />
                  {yAxis()}
                  <RechartsTooltip content={<CustomRibbonTooltip unit="mm" />} />
                  {overlays}
                  <ReferenceLine y={0} stroke={COLORS_CSS.lineStrong} strokeDasharray="2 2" />
                  <Line
                    type="monotone"
                    dataKey={stripSeasonality ? 'deseasPrecip' : 'precip'}
                    name={stripSeasonality ? 'Deseas Precip Anom' : 'POWER Precip Anomaly'}
                    stroke={SERIES[0]}
                    strokeWidth={1.5}
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                  {hasFit && activeVar === 'precip' && fitLine('Precip Linear Fit β')}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Ribbon>

        {/* Ribbon 3: Evapotranspiration (POWER EVPTRNS / VEDA LIS) & Runoff (VEDA LIS) */}
        {(() => {
          const hasEtFlux = availability.evptrns;
          const hasMmMonth = availability.evapLis || availability.runoff;
          const ribbon3Unit =
            hasEtFlux && hasMmMonth
              ? 'MJ/m²/day (left) · mm/month (right)'
              : hasEtFlux
                ? 'MJ/m²/day'
                : 'mm/month';
          const ribbon3PrimaryAxisId = hasEtFlux ? 'etFlux' : 'mmMonth';
          const ribbon3FitAxisId = activeVar === 'runoff' || !hasEtFlux ? 'mmMonth' : 'etFlux';
          const ribbon3FitUnit = ribbon3FitAxisId === 'etFlux' ? 'MJ/m²/day' : 'mm/month';
          return (
            <Ribbon
              active={activeVar === 'et' || activeVar === 'runoff'}
              icon={<Scale size={14} aria-hidden="true" />}
              title="Evapotranspiration (POWER EVPTRNS / VEDA LIS) & Runoff (VEDA LIS)"
              unit={ribbon3Unit}
              provKeys={[...(availability.evptrns || availability.evapLis ? ['EVPTRNS'] : []), ...(availability.runoff ? ['RUNOFF'] : [])]}
              legend={
                !availability.et && !availability.runoff
                  ? []
                  : [
                      ...(availability.evptrns ? [{ label: `${stripSeasonality ? 'Deseas ' : ''}POWER EVPTRNS (MJ/m²/day)`, color: SERIES[2] }] : []),
                      ...(availability.evapLis ? [{ label: `${stripSeasonality ? 'Deseas ' : ''}VEDA LIS Evap (mm/month)`, color: SERIES[4], dashed: true }] : []),
                      ...(availability.runoff ? [{ label: `${stripSeasonality ? 'Deseas ' : ''}VEDA LIS Runoff (mm/month)`, color: SERIES[1] }] : []),
                      ...(hasFit && (activeVar === 'et' || activeVar === 'runoff') ? [{ label: 'Linear fit β', color: fitColor, dashed: true }] : []),
                    ]
              }
            >
              {!availability.et && !availability.runoff ? (
                <EmptyChannelNotice />
              ) : (
                <div className="h-[130px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={slicedDataWithFit} syncId="synced-timeline" margin={chartMargin} {...chartHandlers}>
                      {grid}
                      <XAxis dataKey="date" hide />
                      {hasEtFlux && (
                        <YAxis
                          yAxisId="etFlux"
                          orientation="left"
                          stroke={COLORS_CSS.lineStrong}
                          tick={CHART.tick}
                          domain={['auto', 'auto']}
                          width={56}
                          label={{
                            value: 'MJ/m²/d',
                            angle: -90,
                            position: 'insideLeft',
                            fill: COLORS_CSS.ink3,
                            fontSize: 11,
                          }}
                        />
                      )}
                      {hasMmMonth && (
                        <YAxis
                          yAxisId="mmMonth"
                          orientation={hasEtFlux ? 'right' : 'left'}
                          stroke={COLORS_CSS.lineStrong}
                          tick={CHART.tick}
                          domain={['auto', 'auto']}
                          width={56}
                          label={{
                            value: 'mm/mo',
                            angle: hasEtFlux ? 90 : -90,
                            position: hasEtFlux ? 'insideRight' : 'insideLeft',
                            fill: COLORS_CSS.ink3,
                            fontSize: 11,
                          }}
                        />
                      )}
                      <RechartsTooltip content={<CustomRibbonTooltip unit="" />} />
                      {renderOverlays(ribbon3PrimaryAxisId)}
                      {availability.evptrns && (
                        <Line
                          type="monotone"
                          yAxisId="etFlux"
                          unit="MJ/m²/day"
                          dataKey={stripSeasonality ? 'deseasEvptrns' : 'evptrns'}
                          name="POWER EVPTRNS"
                          stroke={SERIES[2]}
                          strokeWidth={1.5}
                          dot={false}
                          connectNulls={false}
                          isAnimationActive={false}
                        />
                      )}
                      {availability.evapLis && (
                        <Line
                          type="monotone"
                          yAxisId="mmMonth"
                          unit="mm/month"
                          dataKey={stripSeasonality ? 'deseasEvapLis' : 'evapLis'}
                          name="VEDA LIS Evap"
                          stroke={SERIES[4]}
                          strokeWidth={1.2}
                          strokeDasharray="3 2"
                          dot={false}
                          connectNulls={false}
                          isAnimationActive={false}
                        />
                      )}
                      {availability.runoff && (
                        <Line
                          type="monotone"
                          yAxisId="mmMonth"
                          unit="mm/month"
                          dataKey={stripSeasonality ? 'deseasRunoff' : 'runoff'}
                          name="VEDA LIS Runoff"
                          stroke={SERIES[1]}
                          strokeWidth={1.5}
                          dot={false}
                          connectNulls={false}
                          isAnimationActive={false}
                        />
                      )}
                      {hasFit && (activeVar === 'et' || activeVar === 'runoff') && fitLine(`${activeVar.toUpperCase()} Linear Fit β`, ribbon3FitAxisId, ribbon3FitUnit)}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Ribbon>
          );
        })()}

        {/* Ribbon 4: Surface Temperature (NASA POWER T2M) */}
        <Ribbon
          active={activeVar === 'temp'}
          icon={<Thermometer size={14} aria-hidden="true" />}
          title="Surface air temperature (NASA POWER T2M) & VPD"
          unit="°C, kPa"
          provKeys={['T2M']}
          legend={
            !availability.temp
              ? []
              : [
                  { label: stripSeasonality ? 'Deseasonalized T2M (°C)' : 'Surface T2M (°C)', color: SERIES[1] },
                  ...(!stripSeasonality && availability.vpd ? [{ label: 'VPD (kPa)', color: SERIES[4] }] : []),
                  ...(hasFit && activeVar === 'temp' ? [{ label: 'Linear fit β', color: fitColor, dashed: true }] : []),
                ]
          }
        >
          {!availability.temp ? (
            <EmptyChannelNotice />
          ) : (
            <div className="h-[115px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={slicedDataWithFit} syncId="synced-timeline" margin={chartMargin} {...chartHandlers}>
                  {grid}
                  <XAxis dataKey="date" hide />
                  {yAxis()}
                  <RechartsTooltip content={<CustomRibbonTooltip unit="" />} />
                  {overlays}
                  <Line
                    type="monotone"
                    dataKey={stripSeasonality ? 'deseasTemp' : 't2m'}
                    name={stripSeasonality ? 'Deseas T2M (°C)' : 'POWER T2M (°C)'}
                    stroke={SERIES[1]}
                    strokeWidth={1.6}
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                  {!stripSeasonality && availability.vpd && (
                    <Line
                      type="monotone"
                      dataKey="vpd"
                      name="VPD (kPa)"
                      stroke={SERIES[4]}
                      strokeWidth={1}
                      dot={false}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  )}
                  {hasFit && activeVar === 'temp' && fitLine('T2M Linear Fit β')}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Ribbon>

        {/* Ribbon 5: Tropospheric NO2 (NASA VEDA OMI) */}
        <Ribbon
          active={activeVar === 'no2'}
          icon={<Zap size={14} aria-hidden="true" />}
          title="Tropospheric NO₂ column, NASA VEDA OMI"
          unit="×10¹⁵ molec/cm²"
          provKeys={['NO2']}
          legend={
            !availability.no2
              ? []
              : [
                  { label: stripSeasonality ? 'Deseasonalized OMI NO₂' : 'OMI NO₂ retrieval', color: SERIES[3] },
                  ...(hasFit && activeVar === 'no2' ? [{ label: 'Linear fit β', color: fitColor, dashed: true }] : []),
                ]
          }
        >
          {!availability.no2 ? (
            <EmptyChannelNotice />
          ) : (
            <div className="h-[110px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={slicedDataWithFit} syncId="synced-timeline" margin={chartMargin} {...chartHandlers}>
                  {grid}
                  <XAxis dataKey="date" hide />
                  {yAxis()}
                  <RechartsTooltip content={<CustomRibbonTooltip unit="×10¹⁵" />} />
                  {overlays}
                  <Line
                    type="monotone"
                    dataKey={stripSeasonality ? 'deseasNO2' : 'no2'}
                    name={stripSeasonality ? 'Deseas OMI NO₂' : 'OMI NO₂'}
                    stroke={SERIES[3]}
                    strokeWidth={1.5}
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                  {hasFit && activeVar === 'no2' && fitLine('NO₂ Linear Fit β')}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Ribbon>

        {/* Ribbon 6: Soil Moisture (POWER GWETROOT & GWETPROF) & Real MODIS MOD13Q1 v061 NDVI */}
        <Ribbon
          active={activeVar === 'soil' || activeVar === 'ndvi'}
          icon={<Sprout size={14} aria-hidden="true" />}
          title="Soil wetness (POWER GWETROOT / GWETPROF) & MODIS MOD13Q1 v061 NDVI"
          unit="0–1 index"
          provKeys={[...(availability.soil || availability.gwetprof ? ['GWETROOT'] : []), ...(availability.ndvi ? ['NDVI'] : [])]}
          legend={
            !availability.soil && !availability.gwetprof && !availability.ndvi
              ? []
              : [
                  ...(availability.soil ? [{ label: stripSeasonality ? 'Deseas GWETROOT' : 'POWER GWETROOT', color: SERIES[2] }] : []),
                  ...(availability.gwetprof ? [{ label: stripSeasonality ? 'Deseas GWETPROF' : 'POWER GWETPROF', color: SERIES[0], dashed: true }] : []),
                  ...(availability.ndvi ? [{ label: stripSeasonality ? 'Deseas MODIS NDVI' : 'MODIS MOD13Q1 NDVI', color: SERIES[4] }] : []),
                  ...(hasFit && (activeVar === 'soil' || activeVar === 'ndvi') ? [{ label: 'Linear fit β', color: fitColor, dashed: true }] : []),
                ]
          }
        >
          {!availability.soil && !availability.gwetprof && !availability.ndvi ? (
            <EmptyChannelNotice />
          ) : (
            <div className="flex flex-col gap-2">
              {!availability.ndvi && (
                <p className="m-0 text-caption text-ink-3">
                  MODIS MOD13Q1 NDVI: Channel not observed for this basin / outside satellite coverage.
                </p>
              )}
              <div className="h-[130px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={slicedDataWithFit} syncId="synced-timeline" margin={chartMargin} {...chartHandlers}>
                    {grid}
                    <XAxis
                      dataKey="date"
                      stroke={COLORS_CSS.lineStrong}
                      tick={CHART.tick}
                      minTickGap={28}
                      tickFormatter={(str) => {
                        if (!str) return '';
                        if (useWaterYear) {
                          const yr = parseInt(str.substring(0, 4), 10);
                          const mo = parseInt(str.substring(5, 7), 10);
                          return `WY${mo >= 10 ? yr + 1 : yr}`;
                        }
                        return str.substring(0, 4);
                      }}
                    />
                    {yAxis([0, 1])}
                    <RechartsTooltip content={<CustomRibbonTooltip unit="" />} />
                    {overlays}
                    {availability.soil && (
                      <Line
                        type="monotone"
                        dataKey={stripSeasonality ? 'deseasSoil' : 'soil'}
                        name={stripSeasonality ? 'Deseas GWETROOT' : 'POWER GWETROOT'}
                        stroke={SERIES[2]}
                        strokeWidth={1.5}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    )}
                    {availability.gwetprof && (
                      <Line
                        type="monotone"
                        dataKey={stripSeasonality ? 'deseasGwetprof' : 'gwetprof'}
                        name={stripSeasonality ? 'Deseas GWETPROF' : 'POWER GWETPROF'}
                        stroke={SERIES[0]}
                        strokeWidth={1.2}
                        strokeDasharray="3 2"
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    )}
                    {availability.ndvi && (
                      <Line
                        type="monotone"
                        dataKey={stripSeasonality ? 'deseasNDVI' : 'ndvi'}
                        name={stripSeasonality ? 'Deseas MODIS NDVI' : 'MODIS MOD13Q1 NDVI'}
                        stroke={SERIES[4]}
                        strokeWidth={1.3}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    )}
                    {hasFit && (activeVar === 'soil' || activeVar === 'ndvi') && fitLine(activeVar === 'ndvi' ? 'NDVI Linear Fit β' : 'Soil Linear Fit β')}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </Ribbon>

        <p className="m-0 text-caption text-ink-3">
          The grey band marks the 2017–2018 gap between GRACE and GRACE-FO. Null epochs remain disconnected.
        </p>

        {/* Citations */}
        <div className="flex flex-col gap-1.5 border-t border-line pt-4">
          <h3 className="m-0 flex items-center gap-2 text-body font-semibold text-ink-1">
            <ShieldCheck size={14} className="text-ink-2" aria-hidden="true" />
            NASA Earthdata provenance, CUAHSI benchmark and DOIs
          </h3>
          <ul className="m-0 flex list-none flex-col p-0">
            {[
              { href: 'https://doi.org/10.5067/TEMSC-3JC63', text: 'PO.DAAC · GRACE-FO Mascon CRI RL06.3', id: 'doi:10.5067/TEMSC-3JC63' },
              { href: 'https://doi.org/10.5067/MODIS/MOD13Q1.061', text: 'LP DAAC · MODIS Terra Vegetation Index MOD13Q1 v061', id: 'doi:10.5067/MODIS/MOD13Q1.061' },
              { href: 'https://doi.org/10.5067/0J5LP0MT95Q7', text: 'GES DISC · MERRA-2 / NASA POWER Reanalysis', id: 'doi:10.5067/0J5LP0MT95Q7' },
              { href: 'https://www.earthdata.nasa.gov/dashboard/', text: 'NASA VEDA · OMI NO₂ & LIS Hydrology', id: 'earthdata.nasa.gov/dashboard' },
              { href: 'https://www.cuahsi.org/', text: 'CUAHSI · Water Year and Flow Exceedance Benchmark', id: 'cuahsi.org' },
            ].map((c) => (
              <li key={c.href}>
                <a
                  href={c.href}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-[28px] flex-col justify-center py-1 text-caption text-accent hover:underline"
                >
                  <span>{c.text}</span>
                  <span className="flex items-center gap-1 font-mono text-micro text-ink-3">
                    {c.id} <ExternalLink size={11} aria-hidden="true" />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
