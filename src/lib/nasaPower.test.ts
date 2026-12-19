import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  deseasonalizeMonthlyEntries,
  generateBenchmarkFallback,
  fetchNasaPowerPointWithFallback,
  computeSolarSpliceCheck,
  clearNasaPowerCache,
  NasaPowerUnavailableError,
  type MonthlyEntry,
} from './nasaPower';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  vi.stubGlobal('localStorage', mockStorage);
  return mockStorage;
}

beforeEach(() => {
  installMemoryLocalStorage();
});

afterEach(() => {
  clearNasaPowerCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('deseasonalizeMonthlyEntries', () => {
  it('computes calendar-month anomalies and decimal years without shifting across null gaps', () => {
    const entries: MonthlyEntry[] = [];
    for (let yr = 2000; yr < 2004; yr++) {
      for (let mo = 1; mo <= 12; mo++) {
        const date = `${yr}${String(mo).padStart(2, '0')}`;
        const seasonal = 10 * Math.sin((2 * Math.PI * (mo - 1)) / 12);
        // Drop July 2001 and Jan-Mar 2002
        const isGap =
          date === '200107' || date === '200201' || date === '200202' || date === '200203';
        entries.push({ date, value: isGap ? null : seasonal });
      }
    }

    const out = deseasonalizeMonthlyEntries(entries);

    expect(out).toHaveLength(48);
    // July 2001 index 18 remains null and keeps exact decimal year 2001.5
    expect(out[18].date).toBe('200107');
    expect(out[18].year).toBeCloseTo(2001 + 6 / 12, 6);
    expect(out[18].value).toBeNull();

    // August 2001 index 19 stays aligned to August (year 2001 + 7/12) with 0 anomaly
    expect(out[19].date).toBe('200108');
    expect(out[19].year).toBeCloseTo(2001 + 7 / 12, 6);
    expect(out[19].value).toBeCloseTo(0, 6);
  });
});

describe('generateBenchmarkFallback', () => {
  it('is deterministic across calls for the same coordinates and sets isFallback: true', () => {
    const first = generateBenchmarkFallback(36.75, -119.75);
    const second = generateBenchmarkFallback(36.75, -119.75);
    const other = generateBenchmarkFallback(-12.5, 45.25);

    expect(first).toEqual(second);
    expect(first.isFallback).toBe(true);
    expect(first.fallbackReason).toBeTruthy();
    expect(first.ts).toBeDefined();
    expect(first.ts!.variable).toBe('TS');
    expect(first.t2m.theilSenRate).not.toBe(other.t2m.theilSenRate);
  });
});

describe('fetchNasaPowerPointWithFallback', () => {
  it('preserves calendar alignment when NASA POWER JSON contains -999 missing months, fetches TS, and sets isFallback: false', async () => {
    const t2m: Record<string, number> = {};
    const precip: Record<string, number> = {};
    const soil: Record<string, number> = {};
    const rh: Record<string, number> = {};
    const ws: Record<string, number> = {};
    const allsky: Record<string, number> = {};
    const evp: Record<string, number> = {};
    const ts: Record<string, number> = {};

    const missingMonths = new Set([
      '198501',
      '198502',
      '198807',
      '199104',
      '199511',
      '199906',
    ]);
    let validCount = 0;

    for (let yr = 1984; yr <= 2003; yr++) {
      for (let mo = 1; mo <= 12; mo++) {
        const key = `${yr}${String(mo).padStart(2, '0')}`;
        const decYr = yr + (mo - 1) / 12;
        const seasonalTemp = 12 * Math.sin((2 * Math.PI * (mo - 1)) / 12);
        const trueTemp = 15 + seasonalTemp + 0.5 * (decYr - 1984);

        if (missingMonths.has(key)) {
          t2m[key] = -999;
          ts[key] = -999;
        } else {
          t2m[key] = trueTemp;
          ts[key] = trueTemp + 0.6;
          validCount++;
        }

        precip[key] = missingMonths.has(key) ? -999 : 2.5 + 0.5 * Math.cos((2 * Math.PI * (mo - 1)) / 12);
        soil[key] = 0.45 + 0.05 * Math.sin((2 * Math.PI * (mo - 1)) / 12);
        rh[key] = 60;
        ws[key] = 3.5;
        allsky[key] = 200;
        evp[key] = 3.0;
      }
      // Annual summary key 13 should be ignored
      t2m[`${yr}13`] = 99;
    }

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          properties: {
            parameter: {
              T2M: t2m,
              PRECTOTCORR: precip,
              GWETROOT: soil,
              RH2M: rh,
              WS10M: ws,
              ALLSKY_SFC_SW_DWN: allsky,
              EVPTRNS: evp,
              TS: ts,
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const probe = await fetchNasaPowerPointWithFallback(36.75, -119.75);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toContain(',TS&');
    expect(probe.isFallback).toBe(false);
    expect(probe.fromCache).toBe(false);
    expect(probe.fallbackReason).toBeUndefined();
    expect(probe.isOcean).toBe(false);
    expect(probe.t2m.sampleMonths).toBe(validCount);
    expect(probe.ts).toBeDefined();
    expect(probe.ts!.variable).toBe('TS');
    expect(probe.ts!.sampleMonths).toBe(validCount);
    expect(probe.ts!.theilSenRate).toBeCloseTo(5.0, 1);
    // 0.5 C/yr = 5.0 C/decade; unshifted calendar alignment recovers ~5.0
    expect(probe.t2m.theilSenRate).toBeCloseTo(5.0, 1);
    expect(probe.t2m.snr).toBeGreaterThan(10);
    expect(probe.t2m.verdict).toBe('SIGNIFICANT_TREND');
  });

  it('aligns marineEvap by exact calendar date when soil moisture is missing (ocean point)', async () => {
    const t2m: Record<string, number> = {};
    const precip: Record<string, number> = {};
    const soil: Record<string, number> = {};
    const rh: Record<string, number> = {};
    const ws: Record<string, number> = {};
    const allsky: Record<string, number> = {};
    const evp: Record<string, number> = {};

    for (let yr = 1990; yr <= 1993; yr++) {
      for (let mo = 1; mo <= 12; mo++) {
        const key = `${yr}${String(mo).padStart(2, '0')}`;
        // Missing January 1991 temperature, missing June 1991 RH
        t2m[key] = key === '199101' ? -999 : 24 + 0.4 * (yr - 1990);
        rh[key] = key === '199106' ? -999 : 70;
        precip[key] = 2.0;
        soil[key] = -999; // Ocean point
        ws[key] = 5.0;
        allsky[key] = 220;
        evp[key] = 4.0;
      }
    }

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          properties: {
            parameter: {
              T2M: t2m,
              PRECTOTCORR: precip,
              GWETROOT: soil,
              RH2M: rh,
              WS10M: ws,
              ALLSKY_SFC_SW_DWN: allsky,
              EVPTRNS: evp,
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const probe = await fetchNasaPowerPointWithFallback(0, -140);

    expect(probe.isFallback).toBe(false);
    expect(probe.isOcean).toBe(true);
    expect(probe.marineEvap).toBeDefined();
    expect(probe.marineEvap!.sampleMonths).toBe(47);
    expect(probe.t2m.sampleMonths).toBe(47);
    expect(probe.rh2m.sampleMonths).toBe(47);
  });

  it('retries 3 times on HTTP 429 and throws NasaPowerUnavailableError when allowSyntheticFallback is false (default)', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('Too Many Requests', { status: 429 })));

    await expect(
      fetchNasaPowerPointWithFallback(36.75, -119.75, { retryDelayMs: 0 })
    ).rejects.toBeInstanceOf(NasaPowerUnavailableError);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('falls back deterministically on HTTP 429 when allowSyntheticFallback is explicitly true', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('Too Many Requests', { status: 429 })));

    const probe = await fetchNasaPowerPointWithFallback(36.75, -119.75, {
      allowSyntheticFallback: true,
      retryDelayMs: 0,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(probe.isFallback).toBe(true);
    expect(probe.fallbackReason).toContain('429');
  });

  it('caches live responses by rounded 0.25-deg key and honors bypassCache: true', async () => {
    const mkParams = () => {
      const t2m: Record<string, number> = {};
      const precip: Record<string, number> = {};
      const soil: Record<string, number> = {};
      const rh: Record<string, number> = {};
      const ws: Record<string, number> = {};
      const allsky: Record<string, number> = {};
      const evp: Record<string, number> = {};
      const ts: Record<string, number> = {};
      for (let yr = 2000; yr <= 2003; yr++) {
        for (let mo = 1; mo <= 12; mo++) {
          const key = `${yr}${String(mo).padStart(2, '0')}`;
          t2m[key] = 20 + 0.1 * (yr - 2000);
          precip[key] = 2.0;
          soil[key] = 0.5;
          rh[key] = 60;
          ws[key] = 3.0;
          allsky[key] = 200;
          evp[key] = 2.5;
          ts[key] = 21 + 0.1 * (yr - 2000);
        }
      }
      return {
        T2M: t2m,
        PRECTOTCORR: precip,
        GWETROOT: soil,
        RH2M: rh,
        WS10M: ws,
        ALLSKY_SFC_SW_DWN: allsky,
        EVPTRNS: evp,
        TS: ts,
      };
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ properties: { parameter: mkParams() } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );

    const first = await fetchNasaPowerPointWithFallback(36.74, -119.76, { retryDelayMs: 0 });
    expect(first.fromCache).toBe(false);
    expect(first.cachedAt).toBeTruthy();
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const hit = await fetchNasaPowerPointWithFallback(36.78, -119.71, { retryDelayMs: 0 });
    expect(hit.fromCache).toBe(true);
    expect(hit.cachedAt).toBe(first.cachedAt);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const refreshed = await fetchNasaPowerPointWithFallback(36.78, -119.71, {
      bypassCache: true,
      retryDelayMs: 0,
    });
    expect(refreshed.fromCache).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

describe('computeSolarSpliceCheck', () => {
  it('flags the 2001 GEWEX SRB -> CERES SYN1deg step splice and attaches to LiveProbeData', async () => {
    const entries: MonthlyEntry[] = [];
    const t2m: Record<string, number> = {};
    const precip: Record<string, number> = {};
    const soil: Record<string, number> = {};
    const rh: Record<string, number> = {};
    const ws: Record<string, number> = {};
    const allsky: Record<string, number> = {};
    const evp: Record<string, number> = {};

    for (let yr = 1990; yr <= 2010; yr++) {
      for (let mo = 1; mo <= 12; mo++) {
        const key = `${yr}${String(mo).padStart(2, '0')}`;
        const seasonal = 40 * Math.sin((2 * Math.PI * (mo - 1)) / 12);
        const solarVal = (yr < 2001 ? 185 : 193.5) + seasonal; // +8.5 W/m² splice jump at 2001
        entries.push({ date: key, value: solarVal });
        t2m[key] = 18;
        precip[key] = 2.0;
        soil[key] = 0.45;
        rh[key] = 60;
        ws[key] = 3.5;
        allsky[key] = solarVal;
        evp[key] = 3.0;
      }
    }

    const diag = computeSolarSpliceCheck(entries);
    expect(diag.pre2001Months).toBe(11 * 12);
    expect(diag.post2001Months).toBe(10 * 12);
    expect(diag.stepOffsetWm2).toBeCloseTo(8.5, 1);
    expect(diag.spliceWarning).toBe(true);
    expect(diag.reason).toContain('2001');

    // Verify smooth continuous series is NOT flagged
    const smoothEntries: MonthlyEntry[] = [];
    for (let yr = 1990; yr <= 2010; yr++) {
      for (let mo = 1; mo <= 12; mo++) {
        const key = `${yr}${String(mo).padStart(2, '0')}`;
        const seasonal = 40 * Math.sin((2 * Math.PI * (mo - 1)) / 12);
        smoothEntries.push({ date: key, value: 190 + 0.05 * (yr - 1990) + seasonal });
      }
    }
    const smoothDiag = computeSolarSpliceCheck(smoothEntries);
    expect(smoothDiag.spliceWarning).toBe(false);

    // Verify fetchNasaPowerPointWithFallback attaches solarSpliceCheck
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          properties: {
            parameter: {
              T2M: t2m,
              PRECTOTCORR: precip,
              GWETROOT: soil,
              RH2M: rh,
              WS10M: ws,
              ALLSKY_SFC_SW_DWN: allsky,
              EVPTRNS: evp,
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const probe = await fetchNasaPowerPointWithFallback(35.0, -119.0);
    expect(probe.solarSpliceCheck).toBeDefined();
    expect(probe.solarSpliceCheck!.spliceWarning).toBe(true);
    expect(probe.solarSpliceCheck!.stepOffsetWm2).toBeCloseTo(8.5, 1);
  });
});
