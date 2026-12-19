import type { BasinFeature } from '../components/Globe';

export type BasinTimeSeries = NonNullable<BasinFeature['properties']['time_series']>;

const seriesCache = new Map<string, BasinTimeSeries>();
const inFlightRequests = new Map<string, Promise<BasinTimeSeries | null>>();

export async function loadBasinSeries(basinId: string): Promise<BasinTimeSeries | null> {
  if (!basinId) return null;

  const cached = seriesCache.get(basinId);
  if (cached) return cached;

  const existing = inFlightRequests.get(basinId);
  if (existing) return existing;

  const request = fetch(`/data/series/${encodeURIComponent(basinId)}.json`)
    .then(async (res) => {
      if (!res.ok) return null;
      const payload = (await res.json()) as BasinTimeSeries | { time_series?: BasinTimeSeries };
      const series =
        payload && typeof payload === 'object' && 'time_series' in payload && payload.time_series
          ? payload.time_series
          : (payload as BasinTimeSeries);

      if (series && (Array.isArray(series.dates) || Array.isArray(series.timestamps))) {
        seriesCache.set(basinId, series);
        return series;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      inFlightRequests.delete(basinId);
    });

  inFlightRequests.set(basinId, request);
  return request;
}

export async function hydrateBasinFeatureWithSeries(basin: BasinFeature): Promise<BasinFeature> {
  const existing = basin.properties.time_series;
  if (existing && (existing.dates?.length || existing.timestamps?.length)) {
    return basin;
  }

  const series = await loadBasinSeries(basin.properties.basin_id);
  if (!series) return basin;

  return {
    ...basin,
    properties: {
      ...basin.properties,
      time_series: series,
    },
  };
}
