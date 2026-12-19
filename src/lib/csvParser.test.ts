import { describe, it, expect } from 'vitest';
import {
  inspectCsvText,
  parseCsvTimeSeries,
  parseNumericCell,
  normalizeDateToken,
} from './csvParser';

describe('parseNumericCell and normalizeDateToken', () => {
  it('strips NASA sentinel fill values and missing tokens to null', () => {
    expect(parseNumericCell('-999')).toBeNull();
    expect(parseNumericCell('-9999')).toBeNull();
    expect(parseNumericCell('-999.9')).toBeNull();
    expect(parseNumericCell('-99.9')).toBeNull();
    expect(parseNumericCell('-99.99')).toBeNull();
    expect(parseNumericCell('NA')).toBeNull();
    expect(parseNumericCell('NaN')).toBeNull();
    expect(parseNumericCell('nodata')).toBeNull();
    expect(parseNumericCell('')).toBeNull();
    expect(parseNumericCell('  "14.25"  ')).toBe(14.25);
  });

  it('normalizes supported date token formats and rejects invalid ones', () => {
    expect(normalizeDateToken('2020-04-15')).toBe('2020-04-15');
    expect(normalizeDateToken('2020-4')).toBe('2020-04');
    expect(normalizeDateToken('20200415')).toBe('2020-04-15');
    expect(normalizeDateToken('202004')).toBe('2020-04');
    expect(normalizeDateToken('2020/4/5')).toBe('2020-04-05');
    expect(normalizeDateToken('4/5/2020')).toBe('2020-04-05');
    expect(normalizeDateToken('not-a-date')).toBeNull();
    expect(normalizeDateToken('')).toBeNull();
  });
});

describe('NASA POWER CSV parsing', () => {
  it('strips -BEGIN HEADER-..-END HEADER- block, parses YEAR,MO, and maps -999 to null', () => {
    const csv = [
      '-BEGIN HEADER-',
      'NASA/POWER CERES/MERRA2 Native Resolution Monthly and Annual',
      'Location: Latitude  36.75   Longitude -119.75',
      'The value for missing source data that cannot be computed or is outside of the sources availability range: -999',
      '-END HEADER-',
      'YEAR,MO,T2M,PRECTOTCORR',
      '2020,1,8.45,1.25',
      '2020,2,-999,0.80',
      '2020,3,13.10,-999.9',
      '2020,4,16.50,0.42',
    ].join('\n');

    const parsed = parseCsvTimeSeries(csv);
    expect(parsed.detectedFormat).toBe('NASA_POWER');
    expect(parsed.selectedColumn).toBe('T2M');
    expect(parsed.dates).toEqual(['2020-01', '2020-02', '2020-03', '2020-04']);
    expect(parsed.values).toEqual([8.45, null, 13.1, 16.5]);
    expect(parsed.skippedMissing).toBe(1);

    const precip = parseCsvTimeSeries(csv, 'PRECTOTCORR');
    expect(precip.selectedColumn).toBe('PRECTOTCORR');
    expect(precip.values).toEqual([1.25, 0.8, null, 0.42]);
    expect(precip.skippedMissing).toBe(1);
  });

  it('supports NASA POWER CSV with YYYYMMDD column', () => {
    const csv = [
      '-BEGIN HEADER-',
      'NASA/POWER Daily Data',
      '-END HEADER-',
      'YYYYMMDD,T2M,GWETROOT',
      '20210501,21.4,0.38',
      '20210502,-999,0.37',
      '20210503,22.9,-999',
    ].join('\n');

    const parsed = parseCsvTimeSeries(csv);
    expect(parsed.detectedFormat).toBe('NASA_POWER');
    expect(parsed.dates).toEqual(['2021-05-01', '2021-05-02', '2021-05-03']);
    expect(parsed.values).toEqual([21.4, null, 22.9]);
    expect(parsed.skippedMissing).toBe(1);
  });
});

describe('NASA Giovanni, AppEEARS, and NOAA PSL formats', () => {
  it('parses NASA Giovanni time series with metadata comments and NA/NaN/empty cells', () => {
    const csv = [
      'Title: Giovanni Time Series Area-Averaged of AOD',
      'User: anonymous',
      'Data Set: MODIS Terra',
      'time,mean_MOD08_D3_6_1_AOD',
      '2022-01,0.142',
      '2022-02,NA',
      '2022-03,NaN',
      '2022-04,',
      '2022-05,0.198',
    ].join('\n');

    const parsed = parseCsvTimeSeries(csv);
    expect(parsed.detectedFormat).toBe('GIOVANNI');
    expect(parsed.dates).toEqual(['2022-01', '2022-02', '2022-03', '2022-04', '2022-05']);
    expect(parsed.values).toEqual([0.142, null, null, null, 0.198]);
    expect(parsed.skippedMissing).toBe(3);
  });

  it('parses NASA AppEEARS point CSV with YYYY-MM-DD and missing cells', () => {
    const csv = [
      'ID,Category,Date,MOD13Q1_061__250m_16_days_NDVI',
      'BASIN_TEST,Cropland,2023-01-01,0.412',
      'BASIN_TEST,Cropland,2023-01-17,NA',
      'BASIN_TEST,Cropland,2023-02-02,',
      'BASIN_TEST,Cropland,2023-02-18,0.465',
    ].join('\n');

    const parsed = parseCsvTimeSeries(csv);
    expect(parsed.detectedFormat).toBe('APPEEARS');
    expect(parsed.selectedColumn).toBe('MOD13Q1_061__250m_16_days_NDVI');
    expect(parsed.dates).toEqual(['2023-01-01', '2023-01-17', '2023-02-02', '2023-02-18']);
    expect(parsed.values).toEqual([0.412, null, null, 0.465]);
    expect(parsed.skippedMissing).toBe(2);
  });

  it('unpivots NOAA PSL whitespace-delimited YEAR + JAN..DEC matrix', () => {
    const psl = [
      'YEAR   JAN   FEB   MAR   APR   MAY   JUN   JUL   AUG   SEP   OCT   NOV   DEC',
      '2020  0.50  0.42 -99.9  0.10 -0.20  NA    -0.55 -0.70 -0.85 -1.10 -1.20 -1.05',
      '2021 -0.95 -0.80 -0.60 -0.40 -0.25  0.00  NaN  -0.30 -0.50 -0.85 -0.99 -1.10',
    ].join('\n');

    const table = inspectCsvText(psl);
    expect(table.detectedFormat).toBe('NOAA_PSL');
    expect(table.delimiter).toBe('whitespace');
    expect(table.dateColumnDescription).toBe('YEAR + JAN..DEC matrix');
    expect(table.dates).toHaveLength(24);
    expect(table.dates[0]).toBe('2020-01');
    expect(table.dates[23]).toBe('2021-12');

    const parsed = parseCsvTimeSeries(psl);
    expect(parsed.values[0]).toBe(0.5);
    expect(parsed.values[2]).toBeNull(); // -99.9
    expect(parsed.values[5]).toBeNull(); // NA
    expect(parsed.values[18]).toBeNull(); // NaN
    expect(parsed.skippedMissing).toBe(3);
  });
});

describe('Generic CSV/TSV and invalid date handling', () => {
  it('parses generic TSV and skips rows with invalid or missing dates', () => {
    const tsv = [
      'date\twater_anomaly\tnotes',
      '2022-01-15\t-2.4\tok',
      'invalid-date\t9.9\tskip_me',
      '\t5.5\tempty_date',
      '2022-03-15\tNaN\tmissing_val',
      '2022-04-15\t-3.1\tok',
    ].join('\n');

    const table = inspectCsvText(tsv);
    expect(table.detectedFormat).toBe('GENERIC_TSV');
    expect(table.delimiter).toBe('\t');

    const parsed = parseCsvTimeSeries(tsv);
    expect(parsed.dates).toEqual(['2022-01-15', '2022-03-15', '2022-04-15']);
    expect(parsed.values).toEqual([-2.4, null, -3.1]);
    expect(parsed.skippedMissing).toBe(1);
  });

  it('handles header-only or empty inputs gracefully', () => {
    const empty = parseCsvTimeSeries('');
    expect(empty.dates).toEqual([]);
    expect(empty.values).toEqual([]);
    expect(empty.skippedMissing).toBe(0);

    const headerOnly = parseCsvTimeSeries('date,value\n');
    expect(headerOnly.dates).toEqual([]);
    expect(headerOnly.values).toEqual([]);
  });
});
