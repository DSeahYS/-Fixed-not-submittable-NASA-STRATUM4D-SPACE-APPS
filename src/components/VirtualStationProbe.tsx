import { useState, useEffect, useMemo, useRef } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
} from 'recharts';
import {
  X,
  Crosshair,
  Wind,
  Navigation,
  ArrowRight,
  Compass,
  Layers,
  Thermometer,
  CloudRain,
  Sprout,
  Radio,
  Loader2,
  Sun,
  Waves,
  Snowflake,
  ShieldCheck,
  AlertTriangle,
  Activity,
  Droplets,
  Flame,
  Sparkles,
  Download,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Gauge,
} from 'lucide-react';
import type { BasinFeature } from './Globe';
import { findNearestBasin, bearingToCardinal } from '../lib/geo';
import { sampleWind, type WindField } from '../lib/wind';
import {
  loadWindField,
  loadUsgsValidation,
  type UsgsGaugeValidation,
} from '../lib/sharedDataLoaders';
import { dayOfYearUTC, fractionalYear, solarDeclination } from '../lib/solar';
import {
  fetchNasaPowerPointWithFallback,
  type LiveProbeData,
  type VariableTrend,
  type ScientificVerdict,
} from '../lib/nasaPower';
import { fetchNearbyUsgsGauges, type UsgsGaugeSeries } from '../lib/usgsLive';
import { formatDecadalTrend } from '../lib/statistics';
import { buildProbeVerdictCardSvg, downloadVerdictCardPng } from '../lib/exportArtifacts';
import { CHART, SERIES } from '../theme/colors';

type ProbeVarKey =
  | 'T2M'
  | 'TS'
  | 'PRECTOTCORR'
  | 'GWETROOT'
  | 'RH2M'
  | 'WS10M'
  | 'ALLSKY_SFC_SW_DWN'
  | 'EVPTRNS';

const VALIDATED_BASIN_CENTROIDS: Record<string, [number, number]> = {
  BASIN_CALIFORNIA_CV: [-118.72, 35.23],
  BASIN_COLORADO: [-110.82, 36.47],
  BASIN_MISSISSIPPI_UPPER: [-92.45, 43.53],
  BASIN_MISSISSIPPI_LOWER: [-91.33, 33.53],
  BASIN_COLUMBIA: [-117.05, 46.2],
  BASIN_OHIO: [-83.57, 39.2],
};

function degreeDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  let dLon = Math.abs(lon1 - lon2);
  if (dLon > 180) dLon = 360 - dLon;
  return Math.hypot(lat1 - lat2, dLon);
}

function formatCachedDate(iso?: string): string {
  if (!iso) return 'unknown date';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'unknown date';
  return parsed.toISOString().slice(0, 10);
}

function formatPValue(p: number | null | undefined): string {
  if (p == null || !Number.isFinite(p)) return '—';
  return p < 0.001 ? '<0.001' : p.toFixed(3);
}

function getProbeVarMeta(
  variable: string,
  fallbackName: string,
  fallbackUnit: string,
  isOceanOrNoSoil: boolean,
  isStudentMode: boolean
): { key: ProbeVarKey; label: string; shortUnit: string; Icon: typeof Thermometer } {
  switch (variable) {
    case 'T2M':
      return { key: 'T2M', label: 'Air temperature', shortUnit: '°C', Icon: Thermometer };
    case 'TS':
      return {
        key: 'TS',
        label: isStudentMode
          ? isOceanOrNoSoil
            ? 'Sea surface temp (skin)'
            : 'Surface skin temperature'
          : isOceanOrNoSoil
            ? 'Earth skin temp (SST proxy)'
            : 'Earth skin temperature',
        shortUnit: '°C',
        Icon: Thermometer,
      };
    case 'PRECTOTCORR':
      return { key: 'PRECTOTCORR', label: 'Rainfall', shortUnit: 'mm/d', Icon: CloudRain };
    case 'GWETROOT':
      return {
        key: 'GWETROOT',
        label: isOceanOrNoSoil
          ? isStudentMode
            ? 'Ocean evaporation demand'
            : 'Marine evaporative flux'
          : 'Root-zone soil wetness',
        shortUnit: isOceanOrNoSoil ? 'mm/d' : 'idx',
        Icon: isOceanOrNoSoil ? Waves : Sprout,
      };
    case 'EVAP_MARINE':
      return {
        key: 'GWETROOT',
        label: isStudentMode ? 'Ocean evaporation demand' : 'Marine evaporative flux',
        shortUnit: 'mm/d',
        Icon: Waves,
      };
    case 'RH2M':
      return { key: 'RH2M', label: 'Relative humidity', shortUnit: '%', Icon: Droplets };
    case 'WS10M':
      return { key: 'WS10M', label: '10m wind speed', shortUnit: 'm/s', Icon: Wind };
    case 'ALLSKY_SFC_SW_DWN':
      return { key: 'ALLSKY_SFC_SW_DWN', label: 'Surface sunlight', shortUnit: 'W/m²', Icon: Sun };
    case 'EVPTRNS':
      return {
        key: 'EVPTRNS',
        label: isStudentMode ? 'Plant & soil evaporation' : 'Evapotranspiration flux',
        shortUnit: 'MJ/m²/d',
        Icon: Flame,
      };
    default:
      return { key: 'T2M', label: fallbackName, shortUnit: fallbackUnit, Icon: Activity };
  }
}

export interface VirtualStationProbeProps {
  lat: number;
  lon: number;
  allBasins: BasinFeature[];
  windField?: WindField | null;
  isStudentMode?: boolean;
  onInspectBasin: (basin: BasinFeature) => void;
  onClose: () => void;
}

function getBeaufortCategory(speedMs: number): { scale: number; description: string } {
  if (speedMs < 0.5) return { scale: 0, description: 'Calm' };
  if (speedMs < 1.6) return { scale: 1, description: 'Light Air' };
  if (speedMs < 3.4) return { scale: 2, description: 'Light Breeze' };
  if (speedMs < 5.5) return { scale: 3, description: 'Gentle Breeze' };
  if (speedMs < 8.0) return { scale: 4, description: 'Moderate Breeze' };
  if (speedMs < 10.8) return { scale: 5, description: 'Fresh Breeze' };
  if (speedMs < 13.9) return { scale: 6, description: 'Strong Breeze' };
  if (speedMs < 17.2) return { scale: 7, description: 'Near Gale' };
  if (speedMs < 20.8) return { scale: 8, description: 'Gale' };
  if (speedMs < 24.5) return { scale: 9, description: 'Strong Gale' };
  if (speedMs < 28.5) return { scale: 10, description: 'Storm' };
  if (speedMs < 32.7) return { scale: 11, description: 'Violent Storm' };
  return { scale: 12, description: 'Hurricane Force' };
}

// Astronomical solar insolation calculation for ocean/remote ice domains
function computeSolarInsolation(lat: number, now: Date = new Date()) {
  const doy = dayOfYearUTC(now);
  const gamma = fractionalYear(now);
  const declDeg = solarDeclination(gamma);
  const declRad = declDeg * (Math.PI / 180);
  const latRad = lat * (Math.PI / 180);

  // Solar constant (W/m^2)
  const S0 = 1361.0;
  // Earth-Sun distance eccentricity factor
  const E0 = 1.0 + 0.033 * Math.cos((2 * Math.PI * doy) / 365.25);

  // Sunset hour angle (radians)
  const tanProduct = -Math.tan(latRad) * Math.tan(declRad);
  let omegaS = 0;
  let polarRegime = 'Normal Day/Night';

  if (tanProduct >= 1.0) {
    omegaS = 0; // Polar night
    polarRegime = 'Polar Night (Sun Below Horizon)';
  } else if (tanProduct <= -1.0) {
    omegaS = Math.PI; // Midnight sun / polar day
    polarRegime = 'Polar Day (24h Midnight Sun)';
  } else {
    omegaS = Math.acos(tanProduct);
  }

  // Daylight duration (hours)
  const photoperiodHours = (24 / Math.PI) * omegaS;

  // Daily integrated extraterrestrial solar insolation (W/m^2 mean over 24h)
  let dailyMeanWm2 = 0;
  if (omegaS > 0) {
    dailyMeanWm2 =
      ((S0 * E0) / Math.PI) *
      (omegaS * Math.sin(latRad) * Math.sin(declRad) +
        Math.cos(latRad) * Math.cos(declRad) * Math.sin(omegaS));
  }
  const dailyKwhM2 = (dailyMeanWm2 * 24) / 1000;

  // Solar noon peak elevation and flux
  const noonElevationDeg = Math.max(0, 90 - Math.abs(lat - declDeg));
  const peakNoonWm2 = Math.max(0, S0 * E0 * Math.sin(noonElevationDeg * (Math.PI / 180)));

  return {
    doy,
    declinationDeg: declDeg,
    noonElevationDeg,
    peakNoonWm2,
    dailyMeanWm2,
    dailyKwhM2,
    photoperiodHours,
    polarRegime,
  };
}

// Ocean / remote ice domain geographic classification
function classifyOceanOrIceDomain(lat: number, lon: number): {
  isPolar: boolean;
  domainTitle: string;
  domainSubtitle: string;
  regimeTag: string;
} {
  const absLat = Math.abs(lat);
  if (absLat >= 66.5) {
    if (lat > 0) {
      return {
        isPolar: true,
        domainTitle: 'Arctic cryosphere domain',
        domainSubtitle: 'Arctic Ocean pack ice & perennial sea ice shelf',
        regimeTag: 'Polar sea ice pack',
      };
    } else {
      return {
        isPolar: true,
        domainTitle: 'Antarctic cryosphere domain',
        domainSubtitle: 'Antarctic polar ice sheet margin & Southern Ocean shelf',
        regimeTag: 'Antarctic ice sheet',
      };
    }
  }

  let oceanName = 'Pacific Ocean Basin';
  if (lat < -50) {
    oceanName = 'Southern Ocean Basin';
  } else if (lon >= -70 && lon <= 20 && lat >= 0) {
    oceanName = 'North Atlantic Ocean Basin';
  } else if (lon >= -70 && lon <= 20 && lat < 0) {
    oceanName = 'South Atlantic Ocean Basin';
  } else if (lon > 20 && lon < 105 && lat < 30) {
    oceanName = 'Indian Ocean Basin';
  } else if (lat >= 30 && lat <= 46 && lon >= -6 && lon <= 36) {
    oceanName = 'Mediterranean Pelagic Sea';
  }

  return {
    isPolar: false,
    domainTitle: `${oceanName} · open pelagic domain`,
    domainSubtitle: 'Open marine pelagic hydrographic domain (>350 km from land catchments)',
    regimeTag: 'Pelagic hydrosphere',
  };
}

export default function VirtualStationProbe({
  lat,
  lon,
  allBasins,
  windField: initialWindField,
  isStudentMode = false,
  onInspectBasin,
  onClose,
}: VirtualStationProbeProps) {
  const [internalWindField, setInternalWindField] = useState<WindField | null>(initialWindField || null);
  const [selectedVarKey, setSelectedVarKey] = useState<ProbeVarKey>('T2M');
  const [exportingPng, setExportingPng] = useState<boolean>(false);
  const [usgsValidationMap, setUsgsValidationMap] = useState<Record<string, UsgsGaugeValidation> | null>(null);
  const [usgsOpen, setUsgsOpen] = useState<boolean>(true);

  const coordKey = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const allBasinsRef = useRef(allBasins);
  useEffect(() => {
    allBasinsRef.current = allBasins;
  }, [allBasins]);

  const [requestState, setRequestState] = useState<{
    key: string;
    nonce: number;
    bypassCache: boolean;
  }>({
    key: coordKey,
    nonce: 0,
    bypassCache: false,
  });
  const requestNonce = requestState.key === coordKey ? requestState.nonce : 0;
  const bypassCacheForCoord = requestState.key === coordKey && requestState.bypassCache;

  const fetchKey = `${coordKey}#${requestNonce}`;

  const [probeState, setProbeState] = useState<{
    key: string;
    data: LiveProbeData | null;
    error: string | null;
  }>({
    key: '',
    data: null,
    error: null,
  });

  const [liveUsgsState, setLiveUsgsState] = useState<{
    key: string;
    checked: boolean;
    loading: boolean;
    gauges: UsgsGaugeSeries[];
    error: string | null;
  }>({
    key: coordKey,
    checked: false,
    loading: false,
    gauges: [],
    error: null,
  });

  const isLoading = probeState.key !== fetchKey;
  const liveData = probeState.key === fetchKey ? probeState.data : null;
  const probeError = probeState.key === fetchKey ? probeState.error : null;

  const activeLiveUsgs =
    liveUsgsState.key === coordKey
      ? liveUsgsState
      : { key: coordKey, checked: false, loading: false, gauges: [], error: null };

  const handleRetryLive = () => {
    setRequestState((prev) => ({
      key: coordKey,
      nonce: (prev.key === coordKey ? prev.nonce : 0) + 1,
      bypassCache: true,
    }));
  };

  useEffect(() => {
    if (internalWindField) return;
    let cancelled = false;
    loadWindField()
      .then((field) => {
        if (!cancelled) {
          setInternalWindField(field);
        }
      })
      .catch((err) => console.error('Failed to fetch wind.json:', err));
    return () => {
      cancelled = true;
    };
  }, [internalWindField]);

  useEffect(() => {
    let cancelled = false;
    loadUsgsValidation()
      .then((payload) => {
        if (!cancelled && payload?.gauges) {
          setUsgsValidationMap(payload.gauges);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let isCancelled = false;
    const targetKey = fetchKey;

    fetchNasaPowerPointWithFallback(lat, lon, {
      allBasins: allBasinsRef.current,
      allowSyntheticFallback: false,
      bypassCache: bypassCacheForCoord,
    })
      .then((data) => {
        if (!isCancelled) {
          setProbeState({
            key: targetKey,
            data,
            error: null,
          });
        }
      })
      .catch((err: unknown) => {
        if (!isCancelled) {
          const message =
            err instanceof Error ? err.message : 'Error querying NASA POWER telemetry';
          setProbeState({
            key: targetKey,
            data: null,
            error: message,
          });
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [lat, lon, fetchKey, bypassCacheForCoord]);

  const handleCheckLiveUsgs = async () => {
    const targetKey = coordKey;
    setLiveUsgsState({
      key: targetKey,
      checked: true,
      loading: true,
      gauges: [],
      error: null,
    });
    const res = await fetchNearbyUsgsGauges(lat, lon);
    setLiveUsgsState((prev) => {
      if (prev.key !== targetKey) return prev;
      return {
        key: targetKey,
        checked: true,
        loading: false,
        gauges: res.gauges,
        error: res.error ?? null,
      };
    });
  };

  // Sample wind vector
  const windTelemetry = useMemo(() => {
    const activeField = initialWindField || internalWindField;
    if (!activeField) {
      return { speedMs: 0, speedKmh: 0, azimuth: 0, cardinal: 'N', beaufort: { scale: 0, description: 'Calm' } };
    }

    const uv = [0, 0];
    sampleWind(activeField, lat, lon, uv);
    const speedMs = Math.sqrt(uv[0] * uv[0] + uv[1] * uv[1]);
    const speedKmh = speedMs * 3.6;
    const azimuth = (Math.atan2(uv[0], uv[1]) * (180 / Math.PI) + 360) % 360;
    const cardinal = bearingToCardinal(azimuth);
    const beaufort = getBeaufortCategory(speedMs);

    return {
      speedMs: parseFloat(speedMs.toFixed(1)),
      speedKmh: parseFloat(speedKmh.toFixed(1)),
      azimuth: Math.round(azimuth),
      cardinal,
      beaufort,
    };
  }, [initialWindField, internalWindField, lat, lon]);

  // Nearest basin probe with 350 km distance threshold
  const nearest = useMemo(() => {
    return findNearestBasin(lat, lon, allBasins, 350);
  }, [lat, lon, allBasins]);

  // Fallback domain classification when distance exceeds 350 km
  const oceanDomain = useMemo(() => {
    return classifyOceanOrIceDomain(lat, lon);
  }, [lat, lon]);

  // Fallback astronomical solar insolation calculation
  const solarInsolation = useMemo(() => {
    return computeSolarInsolation(lat);
  }, [lat]);

  const matchedUsgsGauge = useMemo(() => {
    if (!usgsValidationMap) return null;
    let best: { basinId: string; gauge: UsgsGaugeValidation; distanceDeg: number } | null = null;
    for (const [basinId, gauge] of Object.entries(usgsValidationMap)) {
      const basinMatch = allBasins.find((b) => b.properties?.basin_id === basinId);
      const centroid = basinMatch?.properties?.centroid ?? VALIDATED_BASIN_CENTROIDS[basinId];
      if (!centroid || typeof centroid[0] !== 'number' || typeof centroid[1] !== 'number') continue;
      const dist = degreeDistance(lat, lon, centroid[1], centroid[0]);
      if (dist <= 6 && (!best || dist < best.distanceDeg)) {
        best = { basinId, gauge, distanceDeg: dist };
      }
    }
    return best;
  }, [usgsValidationMap, allBasins, lat, lon]);

  const isOceanDomain = !oceanDomain.isPolar && (nearest?.distanceKm ? nearest.distanceKm > 350 : true);
  const isMissingSoil = !liveData?.gwetroot || isNaN(liveData.gwetroot.theilSenRate) || liveData.gwetroot.theilSenRate === -999 || liveData.gwetroot.sampleMonths < 24;
  const isOceanOrNoSoil = Boolean(liveData?.isOcean) || isOceanDomain || isMissingSoil;

  const marineEvapTrend: VariableTrend | null = useMemo(() => {
    if (!liveData) return null;
    if (liveData.marineEvap) return liveData.marineEvap;
    if (liveData.gwetroot.variable === 'EVAP_MARINE') {
      return liveData.gwetroot;
    }
    return null;
  }, [liveData]);

  const effectiveVarKey: ProbeVarKey =
    selectedVarKey === 'TS' && liveData && !liveData.ts ? 'T2M' : selectedVarKey;

  const activeTrend: VariableTrend | null = useMemo(() => {
    if (!liveData) return null;
    switch (effectiveVarKey) {
      case 'T2M':
        return liveData.t2m;
      case 'TS':
        return liveData.ts ?? liveData.t2m;
      case 'PRECTOTCORR':
        return liveData.prectotcorr;
      case 'GWETROOT':
        return isOceanOrNoSoil ? (marineEvapTrend ?? liveData.gwetroot) : liveData.gwetroot;
      case 'RH2M':
        return liveData.rh2m;
      case 'WS10M':
        return liveData.ws10m;
      case 'ALLSKY_SFC_SW_DWN':
        return liveData.allsky;
      case 'EVPTRNS':
        return liveData.evptrns;
    }
  }, [liveData, effectiveVarKey, isOceanOrNoSoil, marineEvapTrend]);

  const activeMeta = useMemo(() => {
    if (!activeTrend) return null;
    return getProbeVarMeta(
      activeTrend.variable,
      activeTrend.name,
      activeTrend.unit,
      isOceanOrNoSoil,
      isStudentMode
    );
  }, [activeTrend, isOceanOrNoSoil, isStudentMode]);

  const activeFormattedTrend = useMemo(() => {
    if (!activeTrend) return null;
    return formatDecadalTrend(
      activeTrend.theilSenRate / 10,
      activeTrend.unit,
      activeTrend.hamedRaoPStar,
      activeTrend.fdrQ
    );
  }, [activeTrend]);

  const formattedCoord = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`;

  const handleExportVerdictPng = async () => {
    if (!liveData || exportingPng) return;
    setExportingPng(true);
    try {
      const locationLabel = nearest
        ? `${nearest.basin.properties.basin_name} (${formattedCoord})`
        : `${oceanDomain.domainTitle} (${formattedCoord})`;
      const svg = buildProbeVerdictCardSvg({
        probe: liveData,
        locationLabel,
      });
      await downloadVerdictCardPng(
        svg,
        `stratum4d-probe-${lat.toFixed(2)}_${lon.toFixed(2)}.png`
      );
    } finally {
      setExportingPng(false);
    }
  };

  const verdictLabel = (v: ScientificVerdict) =>
    v === 'SIGNIFICANT_TREND'
      ? isStudentMode
        ? 'Clear trend'
        : 'Significant'
      : v === 'RED_NOISE_ILLUSION'
        ? isStudentMode
          ? 'Persistence caution'
          : 'AR(1) warning'
        : isStudentMode
          ? 'Natural swings'
          : 'Natural var.';

  const verdictDescriptionText = (trend: VariableTrend) => {
    if (!isStudentMode) return trend.verdictDescription;
    if (trend.verdict === 'SIGNIFICANT_TREND') {
      return 'Clear long-term trend even after accounting for month-to-month persistence.';
    }
    if (trend.verdict === 'RED_NOISE_ILLUSION') {
      return 'Looks like a trend at first glance, but fades once month-to-month persistence is accounted for.';
    }
    return 'No clear long-term trend; changes stay within normal ups and downs.';
  };

  const takeawayText = useMemo(() => {
    if (!liveData) return '';
    if (!isStudentMode) return liveData.plainEnglishTakeaway;
    const core = liveData.rankedVariables;
    const sigVars = core.filter((v) => (v.fdrQ ?? 1) < 0.05);
    if (sigVars.length === 0) {
      const top = core[0];
      const topLabel = top
        ? getProbeVarMeta(top.variable, top.name, top.unit, isOceanOrNoSoil, true).label
        : 'none';
      return `Across ${liveData.startYear}–${liveData.endYear}, none of the ${core.length} core variables show a clear long-term trend after multiple-check adjustment (closest: ${topLabel}).`;
    }
    const lead = sigVars[0];
    const leadMeta = getProbeVarMeta(lead.variable, lead.name, lead.unit, isOceanOrNoSoil, true);
    const formatted = formatDecadalTrend(
      lead.theilSenRate / 10,
      leadMeta.shortUnit,
      lead.hamedRaoPStar,
      lead.fdrQ
    );
    const dir = lead.theilSenRate >= 0 ? 'rising' : 'falling';
    return `Across ${liveData.startYear}–${liveData.endYear}, ${sigVars.length} of ${core.length} core variables shifted clearly after multiple-check adjustment, led by ${dir} ${leadMeta.label} (${formatted.decadalSlopeText}).`;
  }, [liveData, isStudentMode, isOceanOrNoSoil]);

  const rankedRows = useMemo(() => {
    if (!liveData) return [];
    const baseSource =
      liveData.rankedVariables && liveData.rankedVariables.length > 0
        ? [...liveData.rankedVariables]
        : [
            liveData.t2m,
            liveData.prectotcorr,
            liveData.gwetroot,
            liveData.rh2m,
            liveData.ws10m,
            liveData.allsky,
            liveData.evptrns,
          ];

    if (liveData.ts && !baseSource.some((t) => t.variable === 'TS')) {
      baseSource.push(liveData.ts);
    }

    const sortedSource = [...baseSource].sort((a, b) => {
      const aSig = (a.fdrQ !== undefined ? a.fdrQ : a.hamedRaoPStar) < 0.05 ? 0 : 1;
      const bSig = (b.fdrQ !== undefined ? b.fdrQ : b.hamedRaoPStar) < 0.05 ? 0 : 1;
      if (aSig !== bSig) return aSig - bSig;
      return Math.abs(b.zScore) - Math.abs(a.zScore);
    });

    return sortedSource.map((trend, idx) => {
      const meta = getProbeVarMeta(
        trend.variable,
        trend.name,
        trend.unit,
        isOceanOrNoSoil,
        isStudentMode
      );
      const targetTrend =
        meta.key === 'GWETROOT' && isOceanOrNoSoil && marineEvapTrend ? marineEvapTrend : trend;
      const formatted = formatDecadalTrend(
        targetTrend.theilSenRate / 10,
        meta.shortUnit,
        targetTrend.hamedRaoPStar,
        targetTrend.fdrQ
      );
      return {
        rank: idx + 1,
        key: meta.key,
        label: meta.label,
        code: targetTrend.variable,
        Icon: meta.Icon,
        rateText: formatted.decadalSlopeText,
        fdrQ: targetTrend.fdrQ,
        hamedRaoPStar: targetTrend.hamedRaoPStar,
        verdict: targetTrend.verdict,
        isExtraTs: targetTrend.variable === 'TS' && targetTrend.fdrQ === undefined,
      };
    });
  }, [liveData, isOceanOrNoSoil, isStudentMode, marineEvapTrend]);

  const highlightCards = useMemo(() => {
    if (!liveData) return [];
    const buildCard = (trend: VariableTrend, sub?: string) => {
      const meta = getProbeVarMeta(
        trend.variable,
        trend.name,
        trend.unit,
        isOceanOrNoSoil,
        isStudentMode
      );
      const formatted = formatDecadalTrend(
        trend.theilSenRate / 10,
        meta.shortUnit,
        trend.hamedRaoPStar,
        trend.fdrQ
      );
      return {
        key: meta.key,
        code: trend.variable,
        label: meta.label,
        Icon: meta.Icon,
        rateText: formatted.decadalSlopeText,
        pText: formatPValue(trend.hamedRaoPStar),
        verdict: trend.verdict,
        sub,
        spliceWarning:
          trend.variable === 'ALLSKY_SFC_SW_DWN' &&
          Boolean(liveData.solarSpliceCheck?.spliceWarning),
      };
    };

    if (liveData.isOcean) {
      const cards = [];
      if (liveData.ts) {
        cards.push(
          buildCard(
            liveData.ts,
            isStudentMode ? 'Ocean skin temp' : 'SST proxy · MERRA-2'
          )
        );
      }
      cards.push(
        buildCard(
          marineEvapTrend ?? liveData.gwetroot,
          isStudentMode ? 'Evaporation driver' : 'VPD demand'
        )
      );
      cards.push(buildCard(liveData.allsky, isStudentMode ? 'Sunlight trend' : 'ALLSKY_SFC_SW_DWN'));
      cards.push(
        buildCard(
          liveData.ws10m,
          windTelemetry.speedMs > 0
            ? `Now ${windTelemetry.speedMs} m/s ${windTelemetry.cardinal}`
            : '10m vector'
        )
      );
      return cards;
    }

    if (liveData.ts) {
      return [
        buildCard(
          liveData.ts,
          isStudentMode ? 'Ground surface temp' : `n* = ${liveData.ts.effectiveSampleSize}`
        ),
      ];
    }
    return [];
  }, [liveData, isOceanOrNoSoil, isStudentMode, marineEvapTrend, windTelemetry]);

  return (
    <div
      role="region"
      aria-labelledby="probe-title"
      className="popover flex w-full flex-col gap-4 p-4 text-label text-ink-2"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <Crosshair size={16} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
          <div className="min-w-0">
            <h2 id="probe-title" className="m-0 text-body font-semibold text-ink-1">
              Selected location
            </h2>
            <div className="tnum text-caption text-ink-2">{formattedCoord}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close point probe"
          className="btn btn-ghost btn-sm shrink-0"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {/* 42-year NASA POWER multi-variable trends (1984-2025) */}
      <section aria-label="42-year NASA POWER climate trends" className="flex flex-col gap-3 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="m-0 flex items-center gap-1.5 text-body font-semibold text-ink-1">
            <Radio size={14} className="text-ink-3" aria-hidden="true" />
            42-year climate trends ({liveData?.startYear ?? 1984}–{liveData?.endYear ?? 2025})
          </h3>
          <div className="flex items-center gap-2">
            <span className="text-caption text-ink-3">NASA POWER, MERRA-2 / GEWEX</span>
            {liveData && (
              <button
                type="button"
                onClick={handleExportVerdictPng}
                disabled={exportingPng}
                className="btn btn-secondary btn-sm"
              >
                <Download size={12} aria-hidden="true" />
                <span>{exportingPng ? 'Exporting...' : 'Verdict Card PNG'}</span>
              </button>
            )}
          </div>
        </div>

        {liveData?.fromCache && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface-1 px-2.5 py-1.5">
            <span className="flex items-center gap-1.5 text-micro text-ink-2">
              <span className="tag h-4 px-1.5 text-micro">Cached locally</span>
              <span className="tnum text-ink-3">{formatCachedDate(liveData.cachedAt)}</span>
            </span>
            <button
              type="button"
              onClick={handleRetryLive}
              className="btn btn-ghost btn-sm h-6 px-2 text-micro"
            >
              <RefreshCw size={11} aria-hidden="true" />
              <span>Refresh live</span>
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-6 text-label text-ink-3" role="status">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            <span>Analysing 42 years across 8 climate variables...</span>
          </div>
        ) : liveData ? (
          <div className="flex flex-col gap-4">
            {liveData.isFallback && (
              <div
                role="alert"
                className="rounded-md border border-warn/60 bg-warn/10 px-3 py-2.5 flex items-start gap-2 text-caption text-ink-1"
              >
                <AlertTriangle size={15} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-semibold text-warn">
                    Fallback estimate active — not live MERRA-2 telemetry
                  </span>
                  <span className="text-ink-2 leading-snug">
                    Live NASA POWER telemetry was unavailable or rate-limited (
                    {liveData.fallbackReason || 'API timeout or rate limit'}). Showing deterministic synthetic fallback estimates anchored to the nearest basin rather than observed MERRA-2 measurements.
                  </span>
                </div>
              </div>
            )}

            {/* Open-ocean prominent telemetry cards or compact TS card on land */}
            {highlightCards.length > 0 && (
              <div
                className="flex flex-col gap-1.5"
                aria-label={liveData.isOcean ? 'Open-ocean surface telemetry' : 'Earth skin temperature'}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="m-0 flex items-center gap-1.5 text-caption font-semibold text-ink-2">
                    {liveData.isOcean ? (
                      <>
                        <Waves size={13} className="text-accent" aria-hidden="true" />
                        <span>
                          {isStudentMode
                            ? 'Ocean surface snapshot'
                            : 'Open-ocean telemetry (TS / SST proxy)'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Thermometer size={13} className="text-ink-3" aria-hidden="true" />
                        <span>
                          {isStudentMode
                            ? 'Surface skin temperature'
                            : 'Earth skin temperature (TS)'}
                        </span>
                      </>
                    )}
                  </h4>
                  {liveData.isOcean && (
                    <span className="tag h-4 px-1.5 text-micro">Open ocean</span>
                  )}
                </div>
                <div className={`grid gap-2 ${liveData.isOcean ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {highlightCards.map((card) => {
                    const CardIcon = card.Icon;
                    const isSelected = effectiveVarKey === card.key;
                    const isTsCard = card.code === 'TS';
                    return (
                      <button
                        key={card.code}
                        type="button"
                        onClick={() => setSelectedVarKey(card.key)}
                        aria-pressed={isSelected}
                        className={`flex cursor-pointer flex-col gap-1 rounded-md border p-2.5 text-left transition-colors ${
                          isSelected
                            ? 'border-accent bg-surface-1'
                            : isTsCard && liveData.isOcean
                              ? 'border-accent/50 bg-canvas hover:bg-surface-1'
                              : 'border-line bg-canvas hover:bg-surface-1'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="flex min-w-0 items-center gap-1 text-micro font-medium text-ink-2">
                            <CardIcon size={12} className="shrink-0 text-ink-3" aria-hidden="true" />
                            <span className="truncate">{card.label}</span>
                          </span>
                          {card.spliceWarning && (
                            <span className="tag tag-warn h-4 px-1 text-micro shrink-0">2001</span>
                          )}
                        </div>
                        <div className="tnum text-label font-semibold text-ink-1">
                          {card.rateText}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1 text-micro text-ink-3 tnum">
                          <span className="truncate">
                            {isStudentMode ? `p=${card.pText}` : `p*=${card.pText}`}
                            {card.sub ? ` · ${card.sub}` : ''}
                          </span>
                          <span
                            className={`tag h-4 px-1 text-micro ${
                              card.verdict === 'RED_NOISE_ILLUSION'
                                ? 'tag-warn'
                                : card.verdict === 'SIGNIFICANT_TREND'
                                  ? 'border-ok/60 text-ok'
                                  : ''
                            }`}
                          >
                            {verdictLabel(card.verdict)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Auto-Scanner Takeaway Banner */}
            <div
              role="status"
              aria-label="Auto-Scanner Takeaway"
              className="rounded-md border border-accent/40 bg-canvas px-3 py-2.5 flex flex-col gap-1"
            >
              <div className="flex items-center gap-1.5 text-caption font-semibold text-accent">
                <Sparkles size={13} aria-hidden="true" />
                <span>{isStudentMode ? 'Quick Summary' : 'Auto-Scanner Takeaway'}</span>
              </div>
              <p className="m-0 text-label text-ink-1 leading-snug">
                {takeawayText}
              </p>
            </div>

            {/* Ranked Variables */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="m-0 text-caption font-semibold text-ink-2">
                  {isStudentMode
                    ? 'Ranked Variables (Strongest to Weakest, False-Alarm Adjusted)'
                    : 'Auto-Ranked Variables (Strongest to Weakest, BH-FDR Adjusted)'}
                </h4>
                <span className="text-micro text-ink-3">Click row to inspect</span>
              </div>
              <div role="group" aria-label="Auto-Ranked Variables" className="flex flex-col divide-y divide-line border-y border-line">
                {rankedRows.map((row) => {
                  const Icon = row.Icon;
                  const qDisplay = formatPValue(row.fdrQ);
                  const pDisplay = formatPValue(row.hamedRaoPStar);
                  return (
                    <button
                      key={`${row.rank}-${row.code}`}
                      type="button"
                      onClick={() => setSelectedVarKey(row.key)}
                      aria-pressed={effectiveVarKey === row.key}
                      className={`flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-2 border-0 border-l-2 px-2 py-2 text-left ${
                        effectiveVarKey === row.key
                          ? 'border-accent bg-surface-1 text-ink-1'
                          : 'border-transparent bg-transparent text-ink-2 hover:bg-surface-1'
                      }`}
                    >
                      <span className="flex min-w-0 items-start gap-2">
                        <span className="tnum text-micro text-ink-3 mt-0.5 shrink-0">#{row.rank}</span>
                        <span className="flex min-w-0 flex-col">
                          <span className="flex items-center gap-1.5 text-label font-medium text-ink-1">
                            <Icon size={13} className="shrink-0 text-ink-3" aria-hidden="true" />
                            <span className="truncate">{row.label}</span>
                            {row.code === 'ALLSKY_SFC_SW_DWN' && liveData.solarSpliceCheck?.spliceWarning && (
                              <span className="tag tag-warn h-4 px-1 text-micro">2001 splice</span>
                            )}
                          </span>
                          <span className="flex flex-wrap items-center gap-1.5 text-micro text-ink-3 tnum">
                            {isStudentMode ? (
                              <>
                                <span>{row.isExtraTs ? 'Surface check' : `adj. p=${qDisplay}`}</span>
                                <span>·</span>
                                <span>p={pDisplay}</span>
                              </>
                            ) : (
                              <>
                                <span>{row.code}</span>
                                <span>·</span>
                                <span>{row.isExtraTs ? 'unadj. FDR' : `q=${qDisplay}`}</span>
                                <span>·</span>
                                <span>p*={pDisplay}</span>
                              </>
                            )}
                          </span>
                        </span>
                      </span>
                      <span className="tnum flex shrink-0 flex-col items-end text-right gap-0.5">
                        <span className="text-caption font-semibold text-ink-1">{row.rateText}</span>
                        <span
                          className={`tag h-4 px-1.5 text-micro ${
                            row.verdict === 'RED_NOISE_ILLUSION'
                              ? 'tag-warn'
                              : row.verdict === 'SIGNIFICANT_TREND'
                                ? 'border-ok/60 text-ok'
                                : ''
                          }`}
                        >
                          {verdictLabel(row.verdict)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2001 GEWEX SRB -> CERES SYN1deg Solar Splice Caveat */}
            {liveData.solarSpliceCheck && (liveData.solarSpliceCheck.spliceWarning || activeTrend?.variable === 'ALLSKY_SFC_SW_DWN') && (
              <div
                role="note"
                aria-label="2001 GEWEX SRB to CERES SYN1deg solar splice caveat"
                className={`rounded-md border px-3 py-2.5 flex items-start gap-2 text-caption ${
                  liveData.solarSpliceCheck.spliceWarning
                    ? 'border-warn/60 bg-warn/10 text-ink-1'
                    : 'border-line bg-surface-1 text-ink-2'
                }`}
              >
                <AlertTriangle
                  size={15}
                  className={`mt-0.5 shrink-0 ${liveData.solarSpliceCheck.spliceWarning ? 'text-warn' : 'text-ink-3'}`}
                  aria-hidden="true"
                />
                <div className="flex flex-col gap-1 min-w-0">
                  <span className={`font-semibold ${liveData.solarSpliceCheck.spliceWarning ? 'text-warn' : 'text-ink-1'}`}>
                    {isStudentMode
                      ? '2001 Satellite Sensor Change (Sunlight)'
                      : `2001 GEWEX SRB → CERES SYN1deg Sensor Splice (${activeTrend?.variable === 'ALLSKY_SFC_SW_DWN' ? 'ALLSKY_SFC_SW_DWN' : 'Solar'})`}
                  </span>
                  <span className="text-ink-2 leading-snug">
                    {liveData.solarSpliceCheck.spliceWarning
                      ? isStudentMode
                        ? 'NASA switched sunlight satellites in 2001. A jump right at 2001 may reflect the new sensor rather than real climate change.'
                        : 'NASA POWER shortwave irradiance (ALLSKY_SFC_SW_DWN) transitions from GEWEX SRB (<2001) to CERES SYN1deg (≥2001). Do not misread this 2001 satellite swap as a climate step.'
                      : liveData.solarSpliceCheck.reason}
                  </span>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 tnum text-micro text-ink-2">
                    <span>
                      Step offset:{' '}
                      <strong className="text-ink-1">
                        {liveData.solarSpliceCheck.stepOffsetWm2 !== null
                          ? `${liveData.solarSpliceCheck.stepOffsetWm2 >= 0 ? '+' : ''}${liveData.solarSpliceCheck.stepOffsetWm2.toFixed(2)} W/m²`
                          : 'n/a'}
                      </strong>
                    </span>
                    <span>
                      Pre-2001 slope:{' '}
                      <strong className="text-ink-1">
                        {liveData.solarSpliceCheck.pre2001Slope !== null
                          ? `${liveData.solarSpliceCheck.pre2001Slope >= 0 ? '+' : ''}${liveData.solarSpliceCheck.pre2001Slope.toFixed(2)} W/m²/dec`
                          : 'n/a'}
                      </strong>
                    </span>
                    <span>
                      Post-2001 slope:{' '}
                      <strong className="text-ink-1">
                        {liveData.solarSpliceCheck.post2001Slope !== null
                          ? `${liveData.solarSpliceCheck.post2001Slope >= 0 ? '+' : ''}${liveData.solarSpliceCheck.post2001Slope.toFixed(2)} W/m²/dec`
                          : 'n/a'}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Statistical detail for the chosen variable */}
            {activeTrend && activeMeta && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="m-0 text-label font-semibold text-ink-1">
                    {isStudentMode ? activeMeta.label : activeTrend.name}
                  </h4>
                  <span className="text-caption text-ink-3">
                    {isStudentMode ? '42-year steady rate' : '42-year Theil-Sen median'}
                  </span>
                </div>

                {/* Verdict */}
                <div className="flex items-start gap-2">
                  {activeTrend.verdict === 'SIGNIFICANT_TREND' ? (
                    <ShieldCheck size={16} className="mt-0.5 shrink-0 text-ink-2" aria-hidden="true" />
                  ) : activeTrend.verdict === 'RED_NOISE_ILLUSION' ? (
                    <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
                  ) : (
                    <Activity size={16} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
                  )}
                  <div className="flex flex-col">
                    <span className="text-label font-semibold text-ink-1">
                      {activeTrend.verdict === 'SIGNIFICANT_TREND'
                        ? isStudentMode
                          ? 'Clear long-term trend'
                          : 'Significant long-term trend'
                        : activeTrend.verdict === 'RED_NOISE_ILLUSION'
                          ? isStudentMode
                            ? 'Month-to-month persistence caution'
                            : 'Autocorrelation warning (AR(1))'
                          : 'Natural variability'}
                    </span>
                    <span className="text-caption text-ink-3">
                      {verdictDescriptionText(activeTrend)}
                    </span>
                  </div>
                </div>

                <dl className="m-0 flex flex-col divide-y divide-line border-y border-line text-caption">
                  <div className="flex items-baseline justify-between gap-3 py-1.5">
                    <dt className="text-ink-3">
                      {isStudentMode ? 'Steady trend' : 'Trend (Theil-Sen)'}
                    </dt>
                    <dd className="tnum m-0 text-right">
                      <span className="text-label font-semibold text-ink-1">
                        {activeFormattedTrend
                          ? activeFormattedTrend.decadalSlopeText
                          : `${activeTrend.theilSenRate > 0 ? '+' : ''}${activeTrend.theilSenRate} ${activeTrend.theilSenRateUnit}`}
                      </span>
                      <span className="block text-ink-3">
                        {isStudentMode
                          ? 'Typical range from median pairs'
                          : activeFormattedTrend
                            ? activeFormattedTrend.ci95Text
                            : '95% CI: Sen non-parametric'}
                      </span>
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 py-1.5">
                    <dt className="text-ink-3">
                      {isStudentMode
                        ? 'Simple p and persistence-adjusted p'
                        : 'Naive p and Hamed-Rao p*'}
                    </dt>
                    <dd className="tnum m-0 text-right">
                      <span className="text-label font-semibold text-ink-1">
                        {isStudentMode
                          ? `p: ${activeTrend.naiveP.toFixed(3)} / adj. p: ${activeTrend.hamedRaoPStar.toFixed(3)}`
                          : `p: ${activeTrend.naiveP.toFixed(3)} / p*: ${activeTrend.hamedRaoPStar.toFixed(3)}`}
                      </span>
                      {activeFormattedTrend?.significanceBadge && (
                        <span className="block text-ink-2">
                          {isStudentMode
                            ? `adj. p ${formatPValue(activeTrend.hamedRaoPStar)}${activeTrend.fdrQ !== undefined ? ` (false-alarm p ${formatPValue(activeTrend.fdrQ)})` : ''}, ${(activeTrend.fdrQ ?? activeTrend.hamedRaoPStar) < 0.05 ? 'clear trend' : 'not clear'}`
                            : activeFormattedTrend.significanceBadge}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 py-1.5">
                    <dt className="text-ink-3">
                      {isStudentMode ? 'Independent months' : 'Effective sample size'}
                    </dt>
                    <dd className="tnum m-0 text-right text-label font-semibold text-ink-1">
                      {isStudentMode ? (
                        <>
                          ~{activeTrend.effectiveSampleSize}{' '}
                          <span className="text-caption font-normal text-ink-3">
                            of {activeTrend.sampleMonths} (carryover = {activeTrend.rho1})
                          </span>
                        </>
                      ) : (
                        <>
                          n* = {activeTrend.effectiveSampleSize}{' '}
                          <span className="text-caption font-normal text-ink-3">
                            of {activeTrend.sampleMonths} (ρ₁ = {activeTrend.rho1})
                          </span>
                        </>
                      )}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 py-1.5">
                    <dt className="text-ink-3">
                      {isStudentMode
                        ? 'Signal strength and year it stands out'
                        : 'Signal-to-noise and time of emergence'}
                    </dt>
                    <dd className="tnum m-0 text-right text-label font-semibold text-ink-1">
                      {isStudentMode
                        ? `Strength ${activeTrend.snr}, stands out ${activeTrend.toeYear ? activeTrend.toeYear : 'after 2050'}`
                        : `SNR ${activeTrend.snr}, ToE ${activeTrend.toeYear ? activeTrend.toeYear : 'after 2050'}`}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        ) : (
          <div
            role="alert"
            className="flex flex-col gap-2.5 rounded-md border border-warn/60 bg-warn/10 px-3 py-3 text-caption text-ink-1"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-semibold text-warn">NASA POWER unavailable</span>
                <span className="break-words text-ink-2 leading-snug">
                  {probeError || 'Could not reach NASA POWER telemetry for this location.'} No synthetic fallback data was substituted.
                </span>
              </div>
            </div>
            <div>
              <button
                type="button"
                onClick={handleRetryLive}
                className="btn btn-secondary btn-sm"
              >
                <RefreshCw size={12} aria-hidden="true" />
                <span>Retry NASA POWER</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Independent Ground-Truth Stream Gauge (USGS NWIS) */}
      <section aria-label="Independent Ground-Truth Stream Gauge" className="flex flex-col gap-2 border-t border-line pt-4">
        <button
          type="button"
          onClick={() => setUsgsOpen((prev) => !prev)}
          aria-expanded={usgsOpen}
          className="flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent p-0 text-left"
        >
          <h3 className="m-0 flex items-center gap-1.5 text-body font-semibold text-ink-1">
            <Gauge size={14} className="text-ink-3" aria-hidden="true" />
            <span>Ground-truth stream gauge (USGS)</span>
          </h3>
          <span className="flex items-center gap-1.5 text-caption text-ink-3">
            {matchedUsgsGauge && <span className="tag h-4 px-1.5 text-micro">Matched</span>}
            {usgsOpen ? (
              <ChevronDown size={14} aria-hidden="true" />
            ) : (
              <ChevronRight size={14} aria-hidden="true" />
            )}
          </span>
        </button>

        {usgsOpen && (
          <div className="flex flex-col gap-2.5 pt-1">
            {matchedUsgsGauge ? (
              <div className="flex flex-col gap-1.5 rounded-md border border-line bg-surface-1 p-2.5 text-caption">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-ink-1">
                      {matchedUsgsGauge.gauge.station_name}
                    </div>
                    <div className="tnum text-micro text-ink-3">
                      Site {matchedUsgsGauge.gauge.site_no} · {matchedUsgsGauge.distanceDeg.toFixed(1)}° from probe
                    </div>
                  </div>
                  <span className="tag h-4 px-1.5 text-micro shrink-0">Validated</span>
                </div>
                <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-line pt-1.5 tnum text-micro">
                  <div className="flex items-baseline justify-between gap-1">
                    <dt className="text-ink-3">
                      {isStudentMode ? 'Flow trend' : 'Slope'}
                    </dt>
                    <dd className="m-0 font-semibold text-ink-1">
                      {matchedUsgsGauge.gauge.theil_sen_slope_m3s_yr != null
                        ? `${matchedUsgsGauge.gauge.theil_sen_slope_m3s_yr >= 0 ? '+' : ''}${matchedUsgsGauge.gauge.theil_sen_slope_m3s_yr.toFixed(2)} m³/s/yr`
                        : '—'}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-1">
                    <dt className="text-ink-3">
                      {isStudentMode ? 'adj. p' : 'p_HR'}
                    </dt>
                    <dd className="m-0 font-semibold text-ink-1">
                      {formatPValue(matchedUsgsGauge.gauge.p_hr)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-1">
                    <dt className="text-ink-3">
                      {isStudentMode ? 'Water match (r)' : 'r_GRACE'}
                    </dt>
                    <dd className="m-0 font-semibold text-ink-1">
                      {matchedUsgsGauge.gauge.r_grace != null
                        ? matchedUsgsGauge.gauge.r_grace.toFixed(3)
                        : '—'}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-1">
                    <dt className="text-ink-3">
                      {isStudentMode ? 'Delay' : 'Lag'}
                    </dt>
                    <dd className="m-0 font-semibold text-ink-1">
                      {matchedUsgsGauge.gauge.lag_grace_months != null
                        ? `${matchedUsgsGauge.gauge.lag_grace_months} mo`
                        : '—'}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : (
              <div className="text-caption text-ink-3">
                No pre-validated US basin gauge within ~6° of this point.
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleCheckLiveUsgs}
                disabled={activeLiveUsgs.loading}
                className="btn btn-secondary btn-sm"
              >
                {activeLiveUsgs.loading ? (
                  <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Gauge size={12} aria-hidden="true" />
                )}
                <span>
                  {activeLiveUsgs.loading
                    ? 'Checking USGS NWIS...'
                    : 'Check live USGS gauges nearby'}
                </span>
              </button>
              <span className="text-micro text-ink-3">USGS NWIS · 1.5°</span>
            </div>

            {activeLiveUsgs.error && (
              <div
                role="alert"
                className="rounded-md border border-warn/60 bg-warn/10 px-2.5 py-2 text-micro text-ink-2"
              >
                {activeLiveUsgs.error}
              </div>
            )}

            {activeLiveUsgs.checked &&
              !activeLiveUsgs.loading &&
              !activeLiveUsgs.error &&
              activeLiveUsgs.gauges.length === 0 && (
                <div className="rounded-md border border-line bg-surface-1 px-2.5 py-2 text-micro text-ink-3">
                  No active USGS stream gauges with discharge records found within 1.5°.
                </div>
              )}

            {activeLiveUsgs.gauges.length > 0 && (
              <div className="flex flex-col gap-2">
                {activeLiveUsgs.gauges.length > 3 && (
                  <span className="text-micro text-ink-3">
                    Showing top 3 of {activeLiveUsgs.gauges.length} gauges (by months recorded)
                  </span>
                )}
                {[...activeLiveUsgs.gauges]
                  .sort((a, b) => b.monthly.length - a.monthly.length)
                  .slice(0, 3)
                  .map((g) => {
                    const latest = g.monthly[g.monthly.length - 1];
                    return (
                      <div
                        key={g.siteNo}
                        className="flex flex-col gap-1.5 rounded-md border border-line bg-canvas p-2.5"
                      >
                        <div className="flex items-start justify-between gap-2 text-micro">
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-ink-1">
                              {g.stationName}
                            </div>
                            <div className="tnum text-ink-3">
                              Site {g.siteNo} · {g.monthly.length} mo
                            </div>
                          </div>
                          {latest && (
                            <span className="tnum shrink-0 font-semibold text-ink-1">
                              {latest.value.toFixed(1)} {g.unit}
                            </span>
                          )}
                        </div>
                        {g.monthly.length > 1 && (
                          <div className="h-24 w-full" aria-label={`Monthly discharge chart for ${g.stationName} in ${g.unit}`}>
                            <ResponsiveContainer width="100%" height="100%">
                              <LineChart
                                data={g.monthly}
                                margin={{ top: 4, right: 6, left: -12, bottom: 0 }}
                              >
                                <XAxis
                                  dataKey="date"
                                  tick={CHART.tick}
                                  stroke={CHART.axis}
                                  minTickGap={32}
                                  tickLine={false}
                                />
                                <YAxis
                                  tick={CHART.tick}
                                  stroke={CHART.axis}
                                  width={48}
                                  tickLine={false}
                                />
                                <RechartsTooltip
                                  {...CHART.tooltip}
                                  formatter={(value) => {
                                    const num = typeof value === 'number' ? value : Number(value);
                                    return [
                                      Number.isFinite(num) ? `${num.toFixed(2)} ${g.unit}` : '—',
                                      'Discharge',
                                    ];
                                  }}
                                />
                                <Line
                                  type="monotone"
                                  dataKey="value"
                                  name={`Discharge (${g.unit})`}
                                  stroke={SERIES[0]}
                                  strokeWidth={1.5}
                                  dot={false}
                                  isAnimationActive={false}
                                />
                              </LineChart>
                            </ResponsiveContainer>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Wind */}
      <section aria-label="Atmospheric flow" className="flex flex-col gap-2 border-t border-line pt-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="m-0 flex items-center gap-1.5 text-body font-semibold text-ink-1">
            <Wind size={14} className="text-ink-3" aria-hidden="true" /> Surface wind
          </h3>
          <span className="text-caption text-ink-3">MERRA-2, 10 m vector</span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <div className="tnum flex items-baseline gap-1 text-title font-semibold text-ink-1">
              <span>{windTelemetry.speedMs}</span>
              <span className="text-caption font-normal text-ink-3">m/s</span>
              <span className="text-caption font-normal text-ink-3">({windTelemetry.speedKmh} km/h)</span>
            </div>
            <div className="text-caption text-ink-2">
              Beaufort {windTelemetry.beaufort.scale}: {windTelemetry.beaufort.description}
            </div>
          </div>

          <div
            className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-line bg-canvas"
            role="img"
            aria-label={`Wind blowing towards ${windTelemetry.azimuth} degrees, ${windTelemetry.cardinal}`}
          >
            <span className="absolute top-0.5 text-micro text-ink-3">N</span>
            <span className="absolute bottom-0.5 text-micro text-ink-3">S</span>
            <span className="absolute left-1 text-micro text-ink-3">W</span>
            <span className="absolute right-1 text-micro text-ink-3">E</span>
            <div
              className="transition-transform duration-300 ease-out"
              style={{ transform: `rotate(${windTelemetry.azimuth}deg)` }}
            >
              <Navigation size={16} className="fill-ink-2 text-ink-2" aria-hidden="true" />
            </div>
          </div>
        </div>

        <div className="flex justify-between text-caption text-ink-3">
          <span>Flow azimuth</span>
          <span className="tnum text-ink-1">
            {windTelemetry.azimuth}° ({windTelemetry.cardinal})
          </span>
        </div>
      </section>

      {/* Nearest region (within 350 km) or open-ocean / polar fallback (beyond 350 km) */}
      {nearest ? (
        <section aria-label="Nearest region" className="flex flex-col gap-2 border-t border-line pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 flex items-center gap-1.5 text-body font-semibold text-ink-1">
              <Compass size={14} className="text-ink-3" aria-hidden="true" /> Nearest region
            </h3>
            <span className="text-caption text-ink-3">{nearest.cardinal} direction, within 350 km</span>
          </div>

          <div className="flex flex-col">
            <div className="truncate text-label font-semibold text-ink-1">{nearest.basin.properties.basin_name}</div>
            <div className="tnum text-caption text-ink-2">
              {nearest.distanceKm.toLocaleString()} km {nearest.cardinal} ({nearest.bearingDeg}°)
            </div>
            <div className="tnum mt-1 text-caption text-ink-3">
              Long-term rate:{' '}
              <span className={nearest.basin.properties.theil_sen_slope < 0 ? 'text-dry-3' : 'text-wet-3'}>
                {nearest.basin.properties.theil_sen_slope > 0 ? '+' : ''}
                {nearest.basin.properties.theil_sen_slope.toFixed(2)} cm/yr
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onInspectBasin(nearest.basin)}
            className="btn btn-primary w-full"
          >
            <Layers size={14} aria-hidden="true" />
            <span>Inspect nearest region</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </section>
      ) : (
        /* Open ocean / remote ice fallback */
        <section aria-label={oceanDomain.domainTitle} className="flex flex-col gap-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 flex min-w-0 items-center gap-1.5 text-body font-semibold text-ink-1">
              {oceanDomain.isPolar ? (
                <Snowflake size={14} className="shrink-0 text-ink-3" aria-hidden="true" />
              ) : (
                <Waves size={14} className="shrink-0 text-ink-3" aria-hidden="true" />
              )}
              <span className="truncate">{oceanDomain.domainTitle}</span>
            </h3>
            <span className="tag shrink-0">{oceanDomain.regimeTag}</span>
          </div>

          <p className="m-0 text-caption text-ink-3">
            {oceanDomain.domainSubtitle} · No terrestrial river basins within 350 km. Fallback to astronomical solar radiation forcing.
          </p>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="m-0 flex items-center gap-1.5 text-label font-medium text-ink-1">
                <Sun size={14} className="text-ink-3" aria-hidden="true" />
                {isStudentMode ? 'Top-of-atmosphere sunlight' : 'Astronomical solar insolation'}
              </h4>
              <span className="text-caption text-ink-3">
                {isStudentMode ? 'Incoming sunlight' : 'Top-of-atmosphere flux'}
              </span>
            </div>

            <dl className="m-0 flex flex-col divide-y divide-line border-y border-line text-caption">
              <div className="flex items-baseline justify-between gap-3 py-1.5">
                <dt className="text-ink-3">Daily mean flux</dt>
                <dd className="tnum m-0 text-right">
                  <span className="text-label font-semibold text-ink-1">
                    {solarInsolation.dailyMeanWm2.toFixed(1)} W/m²
                  </span>
                  <span className="block text-ink-3">{solarInsolation.dailyKwhM2.toFixed(2)} kWh/m²/day</span>
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 py-1.5">
                <dt className="text-ink-3">Solar noon peak</dt>
                <dd className="tnum m-0 text-right">
                  <span className="text-label font-semibold text-ink-1">
                    {solarInsolation.peakNoonWm2.toFixed(0)} W/m²
                  </span>
                  <span className="block text-ink-3">{solarInsolation.noonElevationDeg.toFixed(1)}° elevation angle</span>
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 py-1.5">
                <dt className="text-ink-3">Daylight</dt>
                <dd className="tnum m-0 text-right">
                  <span className="text-label font-semibold text-ink-1">
                    {solarInsolation.photoperiodHours.toFixed(1)} hrs/day
                  </span>
                  <span className="block text-ink-3">{solarInsolation.polarRegime}</span>
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 py-1.5">
                <dt className="text-ink-3">
                  {isStudentMode ? 'Sun seasonal angle (δ)' : 'Solar declination (δ)'}
                </dt>
                <dd className="tnum m-0 text-right">
                  <span className="text-label font-semibold text-ink-1">
                    {solarInsolation.declinationDeg > 0 ? '+' : ''}
                    {solarInsolation.declinationDeg.toFixed(2)}°
                  </span>
                  <span className="block text-ink-3">Day {solarInsolation.doy} of 365</span>
                </dd>
              </div>
            </dl>
          </div>
        </section>
      )}

      {/* Footer */}
      <div className="flex items-center justify-between border-t border-line pt-3 text-caption text-ink-3">
        <span>Press Escape to close</span>
        <button type="button" onClick={onClose} className="btn btn-ghost btn-sm">
          Dismiss probe
        </button>
      </div>
    </div>
  );
}
