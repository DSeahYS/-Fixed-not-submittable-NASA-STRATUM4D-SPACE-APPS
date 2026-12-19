import { parseWindField, type WindField } from './wind';

export interface VariableStatSummary {
  slope: number;
  ci_low: number;
  ci_high: number;
  z: number;
  p_hr: number;
  q_fdr: number | null;
  significant: boolean;
  consensus: string;
  n_valid: number;
  n_star: number;
  unit: string;
  source: string;
}

export interface ModelDiagnostics {
  rho1?: number;
  pettitt_bp_year?: number | null;
  pettitt_p?: number | null;
  best_model: 'null' | 'linear' | 'step' | 'quadratic' | string;
  bic_null?: number;
  bic_linear?: number;
  bic_step?: number;
  bic_quadratic?: number;
  delta_bic_step_vs_linear?: number;
  delta_bic_quad_vs_linear?: number;
  quadratic_accel_cm_yr2?: number;
  step_year?: number | null;
  step_magnitude?: number | null;
  pre_slope?: number | null;
  post_slope?: number | null;
  regime_label?: string;
}

export interface MultiVarStatsPayload {
  variables?: Record<string, { label: string; unit: string; source: string }>;
  basins: Record<string, Record<string, VariableStatSummary | null>>;
  model_diagnostics?: Record<string, ModelDiagnostics>;
}

export interface VedaAoiStatsResult {
  ok: boolean;
  collection: string;
  mean: number | null;
  min: number | null;
  max: number | null;
  std: number | null;
  validCount: number | null;
  itemDatetime: string | null;
  sourceUrl: string;
  error?: string;
}

export interface UsgsGaugeValidation {
  site_no: string;
  station_name: string;
  unit: string;
  valid_months: number;
  mean_m3s: number | null;
  theil_sen_slope_m3s_yr: number | null;
  p_hr: number | null;
  hamed_rao_z: number | null;
  ols_ar1_p: number | null;
  q10_m3s: number | null;
  q50_m3s: number | null;
  q90_m3s: number | null;
  fdc_curve: Array<{ p_exceed: number; discharge_m3s: number }>;
  r_grace: number | null;
  lag_grace_months: number | null;
  r_veda_runoff: number | null;
}

export interface UsgsValidationPayload {
  source: string;
  unit: string;
  gauges: Record<string, UsgsGaugeValidation>;
}

let windFieldPromise: Promise<WindField> | null = null;
let climateIndicesPromise: Promise<any> | null = null;
let multiVarStatsPromise: Promise<MultiVarStatsPayload | null> | null = null;
let usgsValidationPromise: Promise<UsgsValidationPayload | null> | null = null;

export function loadWindField(): Promise<WindField> {
  if (!windFieldPromise) {
    windFieldPromise = fetch('/data/wind.json')
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} loading /data/wind.json`);
        }
        return res.json();
      })
      .then((json) => parseWindField(json))
      .catch((err) => {
        windFieldPromise = null;
        throw err;
      });
  }
  return windFieldPromise;
}

export function loadClimateIndices(): Promise<any> {
  if (!climateIndicesPromise) {
    climateIndicesPromise = fetch('/data/climate_indices.json')
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} loading /data/climate_indices.json`);
        }
        return res.json();
      })
      .catch((err) => {
        climateIndicesPromise = null;
        throw err;
      });
  }
  return climateIndicesPromise;
}

export function loadMultiVarStats(): Promise<MultiVarStatsPayload | null> {
  if (!multiVarStatsPromise) {
    multiVarStatsPromise = fetch('/data/multi_var_stats.json')
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as MultiVarStatsPayload;
      })
      .catch(() => {
        multiVarStatsPromise = null;
        return null;
      });
  }
  return multiVarStatsPromise;
}

export function loadUsgsValidation(): Promise<UsgsValidationPayload | null> {
  if (!usgsValidationPromise) {
    usgsValidationPromise = fetch('/data/usgs_validation.json')
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as UsgsValidationPayload;
      })
      .catch(() => {
        usgsValidationPromise = null;
        return null;
      });
  }
  return usgsValidationPromise;
}

const vedaAoiStatsCache = new Map<string, VedaAoiStatsResult>();

type VedaBboxInput =
  | [number, number, number, number]
  | { minLon: number; maxLon: number; minLat: number; maxLat: number };

function normalizeVedaBbox(
  bbox: VedaBboxInput
): { minLon: number; minLat: number; maxLon: number; maxLat: number } | null {
  const minLon = Array.isArray(bbox) ? bbox[0] : bbox.minLon;
  const minLat = Array.isArray(bbox) ? bbox[1] : bbox.minLat;
  const maxLon = Array.isArray(bbox) ? bbox[2] : bbox.maxLon;
  const maxLat = Array.isArray(bbox) ? bbox[3] : bbox.maxLat;
  if (![minLon, minLat, maxLon, maxLat].every((v) => typeof v === 'number' && Number.isFinite(v))) {
    return null;
  }
  return { minLon, minLat, maxLon, maxLat };
}

function makeTimeoutSignal(ms: number): { signal: AbortSignal; cleanup: () => void } {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return { signal: AbortSignal.timeout(ms), cleanup: () => {} };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, cleanup: () => clearTimeout(timer) };
}

function finiteOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function extractRasterBandStats(payload: any): {
  mean: number | null;
  min: number | null;
  max: number | null;
  std: number | null;
  validCount: number | null;
} | null {
  const statsContainer =
    payload?.properties?.statistics ||
    payload?.statistics ||
    payload;
  if (!statsContainer || typeof statsContainer !== 'object') return null;

  let band: any = statsContainer.b1;
  if (!band || typeof band !== 'object') {
    if (typeof statsContainer.mean === 'number') {
      band = statsContainer;
    } else {
      const firstKey = Object.keys(statsContainer).find(
        (k) => statsContainer[k] && typeof statsContainer[k] === 'object' && 'mean' in statsContainer[k]
      );
      band = firstKey ? statsContainer[firstKey] : null;
    }
  }
  if (!band || typeof band !== 'object') return null;

  return {
    mean: finiteOrNull(band.mean),
    min: finiteOrNull(band.min),
    max: finiteOrNull(band.max),
    std: finiteOrNull(band.std),
    validCount: finiteOrNull(band.valid_pixels ?? band.validCount ?? band.count),
  };
}

/**
 * Queries NASA VEDA TiTiler raster statistics for a drawn bounding-box polygon.
 * Uses AbortSignal.timeout(10000), caches successful responses, and never throws on offline/CORS failures.
 */
export async function queryVedaAoiStatistics(
  bbox: VedaBboxInput,
  collection: string = 'lis-global-da-evap'
): Promise<VedaAoiStatsResult> {
  const norm = normalizeVedaBbox(bbox);
  const col = encodeURIComponent(collection);
  const fallbackUrl = `https://openveda.cloud/api/raster/collections/${col}/statistics`;

  if (!norm || norm.maxLon <= norm.minLon || norm.maxLat <= norm.minLat) {
    return {
      ok: false,
      collection,
      mean: null,
      min: null,
      max: null,
      std: null,
      validCount: null,
      itemDatetime: null,
      sourceUrl: fallbackUrl,
      error: 'Invalid AOI bounding box.',
    };
  }

  const cacheKey = `${collection}:${norm.minLon.toFixed(3)},${norm.minLat.toFixed(3)},${norm.maxLon.toFixed(3)},${norm.maxLat.toFixed(3)}`;
  const cached = vedaAoiStatsCache.get(cacheKey);
  if (cached) return cached;

  const aoiFeature = {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [norm.minLon, norm.minLat],
        [norm.maxLon, norm.minLat],
        [norm.maxLon, norm.maxLat],
        [norm.minLon, norm.maxLat],
        [norm.minLon, norm.minLat],
      ]],
    },
  };

  let sourceUrl = fallbackUrl;
  let itemDatetime: string | null = null;

  try {
    let statsUrl = fallbackUrl;
    const stacUrl = `https://openveda.cloud/api/stac/collections/${col}/items?limit=1`;
    const stacTimeout = makeTimeoutSignal(10000);
    try {
      const stacRes = await fetch(stacUrl, { signal: stacTimeout.signal });
      if (stacRes.ok) {
        const stacJson = await stacRes.json();
        const item = Array.isArray(stacJson?.features) ? stacJson.features[0] : null;
        if (item?.id) {
          itemDatetime = typeof item.properties?.datetime === 'string' ? item.properties.datetime : null;
          const assets = item.assets && typeof item.assets === 'object' ? Object.keys(item.assets) : [];
          const assetKey = assets.includes('cog_default') ? 'cog_default' : assets[0];
          const assetQuery = assetKey ? `?assets=${encodeURIComponent(assetKey)}` : '';
          statsUrl = `https://openveda.cloud/api/raster/collections/${col}/items/${encodeURIComponent(item.id)}/statistics${assetQuery}`;
        }
      }
    } catch {
      // Fall back to collection-level statistics endpoint
    } finally {
      stacTimeout.cleanup();
    }

    sourceUrl = statsUrl;
    const postTimeout = makeTimeoutSignal(10000);
    let statsRes: Response;
    try {
      statsRes = await fetch(statsUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(aoiFeature),
        signal: postTimeout.signal,
      });
    } finally {
      postTimeout.cleanup();
    }

    if (!statsRes.ok && statsUrl !== fallbackUrl) {
      sourceUrl = fallbackUrl;
      const fallbackTimeout = makeTimeoutSignal(10000);
      try {
        statsRes = await fetch(fallbackUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(aoiFeature),
          signal: fallbackTimeout.signal,
        });
      } finally {
        fallbackTimeout.cleanup();
      }
    }

    if (!statsRes.ok) {
      return {
        ok: false,
        collection,
        mean: null,
        min: null,
        max: null,
        std: null,
        validCount: null,
        itemDatetime,
        sourceUrl,
        error: `NASA VEDA HTTP ${statsRes.status}`,
      };
    }

    const payload = await statsRes.json();
    const band = extractRasterBandStats(payload);
    if (!band || band.mean === null) {
      return {
        ok: false,
        collection,
        mean: null,
        min: null,
        max: null,
        std: null,
        validCount: null,
        itemDatetime,
        sourceUrl,
        error: 'VEDA response did not include raster band statistics.',
      };
    }

    const result: VedaAoiStatsResult = {
      ok: true,
      collection,
      mean: band.mean,
      min: band.min,
      max: band.max,
      std: band.std,
      validCount: band.validCount,
      itemDatetime,
      sourceUrl,
    };
    vedaAoiStatsCache.set(cacheKey, result);
    return result;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      collection,
      mean: null,
      min: null,
      max: null,
      std: null,
      validCount: null,
      itemDatetime,
      sourceUrl,
      error: message || 'NASA VEDA query failed (network or CORS unavailable)',
    };
  }
}
