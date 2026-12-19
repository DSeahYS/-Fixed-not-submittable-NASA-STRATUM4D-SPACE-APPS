import { describe, it, expect, vi, afterEach } from 'vitest';
import { hydrateBasinOnTheSpot } from './liveDataHydrator';
import type { BasinFeature } from '../components/Globe';

afterEach(() => {
  vi.restoreAllMocks();
});

function makeMockBasin(basinId: string, timestamps: string[]): BasinFeature {
  return {
    type: 'Feature',
    id: basinId,
    geometry: {
      type: 'Polygon',
      coordinates: [[[-120, 35], [-119, 35], [-119, 36], [-120, 36], [-120, 35]]],
    },
    properties: {
      basin_id: basinId,
      basin_name: 'Mock Hydration Basin',
      continent: 'North America',
      centroid: [-119.5, 35.5],
      area_sqkm: 50000,
      theil_sen_slope: -0.5,
      theil_sen_ci_low: -0.7,
      theil_sen_ci_high: -0.3,
      theil_sen_unit: 'cm/yr',
      mann_kendall_z: -3.2,
      mann_kendall_s: -100,
      mann_kendall_var_s: 1000,
      p_value_raw: 0.001,
      p_value_fdr: 0.002,
      significant: true,
      trend_category: 'ANTHROPOGENIC',
      dipole_partner_id: null,
      dipole_system: null,
      time_series: {
        timestamps,
        tws: timestamps.map((_, i) => -0.05 * i),
      } as NonNullable<BasinFeature['properties']['time_series']>,
    },
  };
}

describe('hydrateBasinOnTheSpot', () => {
  it('hydrates and aligns NASA POWER monthly telemetry while preserving -999 gaps as null', async () => {
    const timestamps: string[] = [];
    const t2mMap: Record<string, number> = {};
    const precipMap: Record<string, number> = {};
    const soilMap: Record<string, number> = {};
    const gwetprofMap: Record<string, number> = {};
    const rhMap: Record<string, number> = {};
    const evptrnsMap: Record<string, number> = {};

    for (let yr = 2002; yr <= 2006; yr++) {
      for (let mo = 1; mo <= 12; mo++) {
        const ts = `${yr}-${String(mo).padStart(2, '0')}`;
        const ym = `${yr}${String(mo).padStart(2, '0')}`;
        timestamps.push(ts);

        if (ts === '2004-06') {
          t2mMap[ym] = -999;
          precipMap[ym] = -999;
          soilMap[ym] = -999;
          gwetprofMap[ym] = -999;
          rhMap[ym] = -999;
          evptrnsMap[ym] = -999;
        } else {
          const dt = yr + (mo - 1) / 12 - 2002;
          t2mMap[ym] = 15 + 0.5 * dt;
          precipMap[ym] = 2.0 + 0.4 * Math.sin((2 * Math.PI * (mo - 1)) / 12);
          soilMap[ym] = 0.42;
          gwetprofMap[ym] = 0.51;
          rhMap[ym] = 55;
          evptrnsMap[ym] = 2.8;
        }
      }
    }

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          properties: {
            parameter: {
              T2M: t2mMap,
              PRECTOTCORR: precipMap,
              GWETROOT: soilMap,
              GWETPROF: gwetprofMap,
              RH2M: rhMap,
              EVPTRNS: evptrnsMap,
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const basin = makeMockBasin('BASIN_HYDRATE_TEST_1', timestamps);
    const hydrated = await hydrateBasinOnTheSpot(basin, true);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const ts = hydrated.properties.time_series!;
    expect(ts.t2m).toHaveLength(60);
    expect(ts.precip_anom).toHaveLength(60);
    expect(ts.soil_moisture).toHaveLength(60);
    expect(ts.gwetprof).toHaveLength(60);
    expect(ts.evptrns).toHaveLength(60);
    expect(ts.atmospheric_vpd).toHaveLength(60);

    // 2004-06 is index 29 -> preserved as null across all hydrated channels
    expect(ts.t2m![29]).toBeNull();
    expect(ts.precip_anom![29]).toBeNull();
    expect(ts.soil_moisture![29]).toBeNull();
    expect(ts.gwetprof![29]).toBeNull();
    expect(ts.evptrns![29]).toBeNull();
    expect(ts.atmospheric_vpd![29]).toBeNull();

    // Non-gap entries aligned properly and temp slope recovers ~0.5 C/yr
    expect(ts.t2m![0]).toBeCloseTo(15, 2);
    expect(ts.soil_moisture![0]).toBeCloseTo(0.42, 3);
    expect((hydrated.properties as Record<string, unknown>).temp_slope).toBeCloseTo(0.5, 2);
  });

  it('returns original basin safely when fetch fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('Server Error', { status: 500 })
    );

    const basin = makeMockBasin('BASIN_HYDRATE_FAIL', ['2002-01', '2002-02', '2002-03', '2002-04']);
    const result = await hydrateBasinOnTheSpot(basin, true);
    expect(result).toBe(basin);
  });
});
