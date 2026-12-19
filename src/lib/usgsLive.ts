const CFS_TO_M3S = 0.0283168466;

export interface UsgsMonthlyPoint {
  date: string;
  value: number;
}

export interface UsgsGaugeSeries {
  siteNo: string;
  stationName: string;
  monthly: UsgsMonthlyPoint[];
  unit: 'm³/s';
}

export interface UsgsLiveFetchResult {
  gauges: UsgsGaugeSeries[];
  error?: string;
}

function findDischargeColumnIndex(header: string[]): number {
  const exactMean = header.findIndex((col) => /_00060_00003$/.test(col));
  if (exactMean !== -1) return exactMean;
  const fallback = header.findIndex((col) => col.includes('00060') && !col.endsWith('_cd'));
  if (fallback !== -1) return fallback;
  return header.indexOf('mean_va');
}

export function parseUsgsDailyRdb(rdbText: string): UsgsGaugeSeries[] {
  const stationNames = new Map<string, string>();
  const siteBuckets = new Map<string, Map<string, { sum: number; count: number }>>();

  let header: string[] | null = null;
  let skipFormatLine = false;
  let idxSite = -1;
  let idxDate = -1;
  let idxVal = -1;

  for (const rawLine of rdbText.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line) continue;

    if (line.startsWith('#')) {
      header = null;
      skipFormatLine = false;
      const stationMatch = line.match(/^#\s+USGS\s+(\d{6,15})\s+(?:00060\s+)?(.+?)\s*$/);
      if (stationMatch) {
        stationNames.set(stationMatch[1], stationMatch[2].trim());
      }
      continue;
    }

    if (header === null) {
      if (!line.startsWith('agency_cd\t')) continue;
      header = line.split('\t').map((h) => h.trim());
      idxSite = header.indexOf('site_no');
      idxDate = header.indexOf('datetime');
      idxVal = findDischargeColumnIndex(header);
      skipFormatLine = true;
      continue;
    }

    if (skipFormatLine) {
      skipFormatLine = false;
      continue;
    }

    if (idxSite < 0 || idxDate < 0 || idxVal < 0) continue;
    const parts = line.split('\t');
    if (parts.length <= Math.max(idxSite, idxDate, idxVal)) continue;

    const siteNo = parts[idxSite].trim();
    const dateStr = parts[idxDate].trim();
    const valStr = parts[idxVal].trim();
    if (!siteNo || !dateStr || !valStr) continue;

    const ymMatch = dateStr.match(/^(\d{4})-(\d{2})(?:-\d{2})?/);
    if (!ymMatch) continue;

    const cfs = Number(valStr);
    if (!Number.isFinite(cfs) || cfs < 0) continue;

    const ym = `${ymMatch[1]}-${ymMatch[2]}`;
    const m3s = cfs * CFS_TO_M3S;
    let monthMap = siteBuckets.get(siteNo);
    if (!monthMap) {
      monthMap = new Map();
      siteBuckets.set(siteNo, monthMap);
    }
    const existing = monthMap.get(ym);
    if (existing) {
      existing.sum += m3s;
      existing.count += 1;
    } else {
      monthMap.set(ym, { sum: m3s, count: 1 });
    }
  }

  return Array.from(siteBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([siteNo, monthMap]) => ({
      siteNo,
      stationName: stationNames.get(siteNo) || `USGS ${siteNo}`,
      unit: 'm³/s' as const,
      monthly: Array.from(monthMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, agg]) => ({
          date,
          value: parseFloat((agg.sum / agg.count).toFixed(3)),
        })),
    }));
}

export async function fetchNearbyUsgsGauges(
  lat: number,
  lon: number,
  radiusDeg: number = 1.5,
  timeoutMs: number = 8000
): Promise<UsgsLiveFetchResult> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { gauges: [], error: 'Invalid coordinates for USGS gauge lookup.' };
  }

  const safeRadius = Math.max(0.05, Math.min(5, Number.isFinite(radiusDeg) ? radiusDeg : 1.5));
  const west = Math.max(-180, lon - safeRadius).toFixed(4);
  const east = Math.min(180, lon + safeRadius).toFixed(4);
  const south = Math.max(-90, lat - safeRadius).toFixed(4);
  const north = Math.min(90, lat + safeRadius).toFixed(4);

  const startYear = Math.max(1980, new Date().getUTCFullYear() - 10);
  const startDt = `${startYear}-01-01`;
  const url =
    `https://waterservices.usgs.gov/nwis/dv/?format=rdb` +
    `&bBox=${west},${south},${east},${north}` +
    `&parameterCd=00060&statCd=00003&startDT=${startDt}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) {
      return { gauges: [], error: `USGS NWIS returned HTTP ${res.status}` };
    }

    const rdbText = await res.text();
    const gauges = parseUsgsDailyRdb(rdbText);
    return { gauges };
  } catch (err: any) {
    clearTimeout(timer);
    const reason =
      err?.name === 'AbortError'
        ? `USGS NWIS request timed out after ${timeoutMs}ms`
        : `USGS NWIS request failed: ${err?.message || String(err)}`;
    return { gauges: [], error: reason };
  }
}
