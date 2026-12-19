import { describe, it, expect, vi, afterEach } from 'vitest';
import { parseUsgsDailyRdb, fetchNearbyUsgsGauges } from './usgsLive';

const SAMPLE_DV_RDB = `# ---------------------------------- WARNING ----------------------------------------
# Data for the following 2 site(s) are contained in this file
#    USGS 11447650 SACRAMENTO R A FREEPORT CA
#    USGS 09380000 COLORADO RIVER AT LEES FERRY, AZ
# -----------------------------------------------------------------------------------
agency_cd\tsite_no\tdatetime\t12345_00060_00003\t12345_00060_00003_cd
5s\t15s\t20d\t14n\t10s
USGS\t11447650\t2024-01-01\t10000\tA
USGS\t11447650\t2024-01-02\t20000\tA
USGS\t11447650\t2024-01-03\tIce\tP
USGS\t11447650\t2024-02-01\t30000\tA
# Next site block with different TS header
agency_cd\tsite_no\tdatetime\t99999_00060_00003\t99999_00060_00003_cd
5s\t15s\t20d\t14n\t10s
USGS\t09380000\t2024-01-15\t10000\tA
USGS\t09380000\t2024-01-16\t\tP
`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('parseUsgsDailyRdb', () => {
  it('parses daily discharge RDB into monthly mean m^3/s series across multiple site blocks', () => {
    const gauges = parseUsgsDailyRdb(SAMPLE_DV_RDB);

    expect(gauges).toHaveLength(2);

    const colorado = gauges.find((g) => g.siteNo === '09380000')!;
    expect(colorado.stationName).toBe('COLORADO RIVER AT LEES FERRY, AZ');
    expect(colorado.unit).toBe('m³/s');
    expect(colorado.monthly).toEqual([
      { date: '2024-01', value: parseFloat((10000 * 0.0283168466).toFixed(3)) },
    ]);

    const sac = gauges.find((g) => g.siteNo === '11447650')!;
    expect(sac.stationName).toBe('SACRAMENTO R A FREEPORT CA');
    expect(sac.monthly).toEqual([
      { date: '2024-01', value: parseFloat((15000 * 0.0283168466).toFixed(3)) },
      { date: '2024-02', value: parseFloat((30000 * 0.0283168466).toFixed(3)) },
    ]);
  });

  it('returns an empty array for comment-only RDB responses', () => {
    expect(parseUsgsDailyRdb('# no data found\n# end\n')).toEqual([]);
  });
});

describe('fetchNearbyUsgsGauges', () => {
  it('queries USGS NWIS dv endpoint with bbox and returns parsed monthly gauges', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(SAMPLE_DV_RDB, { status: 200 }));

    const result = await fetchNearbyUsgsGauges(38.45, -121.5, 1.0, 8000);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const url = String(fetchSpy.mock.calls[0][0]);
    expect(url).toContain('waterservices.usgs.gov/nwis/dv/');
    expect(url).toContain('bBox=-122.5000,37.4500,-120.5000,39.4500');
    expect(url).toContain('parameterCd=00060');
    expect(result.error).toBeUndefined();
    expect(result.gauges).toHaveLength(2);
  });

  it('returns structured error without fabricating gauges on HTTP failures', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('Service Unavailable', { status: 503 })
    );

    const result = await fetchNearbyUsgsGauges(38.45, -121.5);
    expect(result.gauges).toEqual([]);
    expect(result.error).toContain('503');
  });

  it('rejects non-finite coordinates without calling fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const result = await fetchNearbyUsgsGauges(Number.NaN, -121.5);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.gauges).toEqual([]);
    expect(result.error).toBeTruthy();
  });
});
