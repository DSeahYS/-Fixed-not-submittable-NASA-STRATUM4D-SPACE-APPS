import type { BasinFeature } from '../components/Globe';
import { calculateTheilSenSlope } from './statistics';

const STORAGE_KEY_PREFIX = 'stratum4d_power_basin_v2_';
const memoryCache = new Map<string, BasinFeature>();

interface HydratedPowerPayload {
  vpdArr: (number | null)[];
  precipAnom: (number | null)[];
  soilArr: (number | null)[];
  gwetprofArr: (number | null)[];
  evptrnsArr: (number | null)[];
  t2mArr: (number | null)[];
}

function validPowerVal(v: unknown, min: number, max: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v === -999 || v <= -900) {
    return null;
  }
  return v >= min && v <= max ? v : null;
}

/**
 * Hydrates a BasinFeature on the spot with real NASA POWER (MERRA-2 / GEWEX)
 * monthly observations (2002–2025) and caches in memory + localStorage.
 */
export async function hydrateBasinOnTheSpot(
  basin: BasinFeature,
  forceRefresh: boolean = false
): Promise<BasinFeature> {
  const basinId = basin.properties.basin_id;
  if (!forceRefresh && memoryCache.has(basinId)) {
    return memoryCache.get(basinId)!;
  }

  const ts = basin.properties.time_series;
  const timestamps = ts?.timestamps || ts?.dates || [];
  if (!ts || !timestamps.length) return basin;

  if (!forceRefresh) {
    try {
      const cachedRaw = localStorage.getItem(STORAGE_KEY_PREFIX + basinId);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw) as HydratedPowerPayload;
        const hydrated = mergeHydratedTelemetry(basin, parsed);
        memoryCache.set(basinId, hydrated);
        return hydrated;
      }
    } catch {
      // Ignore storage quota / privacy mode errors
    }

    if (ts.precip_anom?.length && ts.soil_moisture?.length && ts.gwetprof?.length && ts.evptrns?.length) {
      memoryCache.set(basinId, basin);
      return basin;
    }
  }

  const [lon, lat] = basin.properties.centroid;
  const url = `https://power.larc.nasa.gov/api/temporal/monthly/point?parameters=T2M,PRECTOTCORR,GWETROOT,GWETPROF,RH2M,EVPTRNS&community=AG&longitude=${lon.toFixed(4)}&latitude=${lat.toFixed(4)}&start=2002&end=2025&format=JSON`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) throw new Error(`NASA POWER HTTP ${res.status}`);
    const data = await res.json();
    const param = data?.properties?.parameter;
    if (!param) throw new Error('Missing parameter block');

    const t2mMap = param.T2M || {};
    const precipMap = param.PRECTOTCORR || {};
    const soilMap = param.GWETROOT || {};
    const gwetprofMap = param.GWETPROF || {};
    const rhMap = param.RH2M || {};
    const evptrnsMap = param.EVPTRNS || {};

    const vpdArr: (number | null)[] = [];
    const precipMmMo: (number | null)[] = [];
    const soilArr: (number | null)[] = [];
    const gwetprofArr: (number | null)[] = [];
    const evptrnsArr: (number | null)[] = [];
    const t2mArr: (number | null)[] = [];

    for (let i = 0; i < timestamps.length; i++) {
      const ym = timestamps[i].slice(0, 4) + timestamps[i].slice(5, 7);
      const t = validPowerVal(t2mMap[ym], -85, 70);
      const pDay = validPowerVal(precipMap[ym], 0, 500);
      const s = validPowerVal(soilMap[ym], 0, 1);
      const gp = validPowerVal(gwetprofMap[ym], 0, 1);
      const rh = validPowerVal(rhMap[ym], 0, 100);
      const evp = validPowerVal(evptrnsMap[ym], 0, 500);

      let vpd: number | null = null;
      if (t !== null && rh !== null) {
        const es = 0.61078 * Math.exp((17.27 * t) / (t + 237.3));
        vpd = Math.max(0.05, +(es * (1 - rh / 100)).toFixed(3));
      }

      t2mArr.push(t);
      precipMmMo.push(pDay !== null ? +(pDay * 30.4375).toFixed(1) : null);
      soilArr.push(s !== null ? +s.toFixed(3) : null);
      gwetprofArr.push(gp !== null ? +gp.toFixed(3) : null);
      evptrnsArr.push(evp !== null ? +evp.toFixed(3) : null);
      vpdArr.push(vpd);
    }

    const monthSums = new Float64Array(12);
    const monthCounts = new Uint32Array(12);
    timestamps.forEach((d, idx) => {
      const val = precipMmMo[idx];
      if (val === null) return;
      const m = (parseInt(d.slice(5, 7), 10) || 1) - 1;
      monthSums[m] += val;
      monthCounts[m] += 1;
    });
    const precipAnom: (number | null)[] = precipMmMo.map((val, idx) => {
      if (val === null) return null;
      const m = (parseInt(timestamps[idx].slice(5, 7), 10) || 1) - 1;
      const mean = monthCounts[m] > 0 ? monthSums[m] / monthCounts[m] : 0;
      return +(val - mean).toFixed(1);
    });

    const payload: HydratedPowerPayload = {
      vpdArr,
      precipAnom,
      soilArr,
      gwetprofArr,
      evptrnsArr,
      t2mArr,
    };
    try {
      localStorage.setItem(STORAGE_KEY_PREFIX + basinId, JSON.stringify(payload));
    } catch {
      // Ignore quota errors
    }

    const hydrated = mergeHydratedTelemetry(basin, payload);
    memoryCache.set(basinId, hydrated);
    return hydrated;
  } catch {
    return basin;
  }
}

function mergeHydratedTelemetry(
  basin: BasinFeature,
  payload: HydratedPowerPayload
): BasinFeature {
  const p = basin.properties;
  const ts = p.time_series;
  if (!ts) return basin;

  const timestamps = ts.timestamps || ts.dates || [];
  const monthsPerStep = 1;
  const precipSlope = calculateTheilSenSlope(payload.precipAnom, monthsPerStep, timestamps).slope;
  const tempSlope = calculateTheilSenSlope(payload.t2mArr, monthsPerStep, timestamps).slope;
  const soilSlope = calculateTheilSenSlope(payload.soilArr, monthsPerStep, timestamps).slope;

  const rawSsk = p.triangulation?.skeletal_storativity_s_sk ?? null;
  const normalizedSsk =
    rawSsk !== null && rawSsk > 0 && rawSsk < 0.05 ? +(rawSsk / 0.002).toFixed(2) : rawSsk;
  const compactionRate = p.triangulation?.compaction_rate_mm_yr ?? null;

  return {
    ...basin,
    properties: {
      ...p,
      precip_slope: +precipSlope.toFixed(4),
      temp_slope: +tempSlope.toFixed(4),
      soil_slope: +soilSlope.toFixed(4),
      triangulation: p.triangulation
        ? {
            ...p.triangulation,
            skeletal_storativity_s_sk: normalizedSsk,
            compaction_rate_mm_yr: compactionRate,
          }
        : undefined,
      time_series: {
        ...ts,
        atmospheric_vpd: payload.vpdArr,
        precip_anom: payload.precipAnom,
        soil_moisture: payload.soilArr,
        gwetprof: payload.gwetprofArr,
        evptrns: payload.evptrnsArr,
        t2m: payload.t2mArr,
      } as NonNullable<BasinFeature['properties']['time_series']>,
    } as BasinFeature['properties'],
  };
}
