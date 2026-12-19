import { describe, it, expect, vi, afterEach } from 'vitest';
import { computePolygonBoxOverlapFraction } from './geo';
import { parseClimateClaim } from './openrouter';
import {
  buildVerdictCardSvg,
  buildProbeVerdictCardSvg,
  generatePythonColabSnippet,
  buildEducatorLabWorksheetHtml,
} from './exportArtifacts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('computePolygonBoxOverlapFraction', () => {
  it('handles full containment, disjointness, symmetric split, and empty rings', () => {
    const square = [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]];

    expect(
      computePolygonBoxOverlapFraction(square, { minLon: -5, maxLon: 15, minLat: -5, maxLat: 15 })
    ).toBeCloseTo(1, 5);

    expect(
      computePolygonBoxOverlapFraction(square, { minLon: 20, maxLon: 30, minLat: 0, maxLat: 10 })
    ).toBe(0);

    expect(
      computePolygonBoxOverlapFraction(square, { minLon: 0, maxLon: 5, minLat: 0, maxLat: 10 })
    ).toBeCloseTo(0.5, 5);

    expect(computePolygonBoxOverlapFraction([], { minLon: 0, maxLon: 5, minLat: 0, maxLat: 5 })).toBe(0);
  });

  it('applies exact cosine-latitude spherical area weighting and handles antimeridian crossings', () => {
    const band = [[[0, 0], [10, 0], [10, 60], [0, 60], [0, 0]]];
    // Exact spherical zone ratio for [30..60] over [0..60] is (sin(60)-sin(30)) / sin(60)
    const expectedNorthFraction = (Math.sin(Math.PI / 3) - Math.sin(Math.PI / 6)) / Math.sin(Math.PI / 3);
    const northFrac = computePolygonBoxOverlapFraction(band, {
      minLon: 0,
      maxLon: 10,
      minLat: 30,
      maxLat: 60,
    });
    expect(northFrac).toBeCloseTo(expectedNorthFraction, 4);
    expect(northFrac).toBeLessThan(0.45);

    // Polygon crossing antimeridian from 175E to 175W (-175)
    const datelinePoly = [[[175, -5], [-175, -5], [-175, 5], [175, 5], [175, -5]]];
    const westHalf = computePolygonBoxOverlapFraction(datelinePoly, {
      minLon: 175,
      maxLon: 180,
      minLat: -5,
      maxLat: 5,
    });
    expect(westHalf).toBeCloseTo(0.5, 4);

    const antimeridianBox = computePolygonBoxOverlapFraction(datelinePoly, {
      minLon: 175,
      maxLon: -175,
      minLat: -5,
      maxLat: 5,
    });
    expect(antimeridianBox).toBeCloseTo(1.0, 4);
  });
});

describe('parseClimateClaim (deterministic fallback)', () => {
  const sampleCatalog = [
    { properties: { basin_id: 'BASIN_CALIFORNIA_CV', basin_name: 'California Central Valley Basin' } },
    { properties: { basin_id: 'BASIN_AMAZON_LOWER', basin_name: 'Lower Amazon / Tapajós Basin' } },
    { properties: { basin_id: 'BASIN_INDUS', basin_name: 'Indus River Basin' } },
    { properties: { basin_id: 'BASIN_WEST_ANTARCTICA', basin_name: 'West Antarctica Ice Sheet' } },
    { properties: { basin_id: 'BASIN_RHINE', basin_name: 'Rhine River Basin' } },
    { properties: { basin_id: 'BASIN_DANUBE', basin_name: 'Danube River Basin' } },
    { properties: { basin_id: 'HYBAS_TEST_MEKONG', basin_name: 'Mekong River Basin' } },
  ];

  it('extracts basin aliases, variables, timeframes, and directions without network', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

    const cv = await parseClimateClaim(
      'Groundwater storage in the Central Valley has been drying rapidly from 2003 to 2024.',
      sampleCatalog
    );
    expect(cv.usedFallback).toBe(true);
    expect(cv.basinId).toBe('BASIN_CALIFORNIA_CV');
    expect(cv.variable).toBe('tws');
    expect(cv.startYear).toBe(2003);
    expect(cv.endYear).toBe(2024);
    expect(cv.direction).toBe('drying');

    const rhine = await parseClimateClaim(
      'Air temperature across the Rhine has been warming since 2005.',
      sampleCatalog
    );
    expect(rhine.basinId).toBe('BASIN_RHINE');
    expect(rhine.variable).toBe('t2m');
    expect(rhine.startYear).toBe(2005);
    expect(rhine.endYear).toBeNull();
    expect(rhine.direction).toBe('warming');

    const mekong = await parseClimateClaim(
      'Vegetation NDVI in the Mekong showed an abrupt regime shift in 2016.',
      sampleCatalog
    );
    expect(mekong.basinId).toBe('HYBAS_TEST_MEKONG');
    expect(mekong.variable).toBe('ndvi');
    expect(mekong.startYear).toBe(2016);
    expect(mekong.direction).toBe('abrupt_shift');
  });
});

describe('exportArtifacts', () => {
  it('builds XML-safe 1200x675 Verdict Card SVG with consensus, JPL vs CSR, BIC, and DOIs', () => {
    const svg = buildVerdictCardSvg({
      basinId: 'BASIN_INDUS',
      basinName: 'Indus & Punjab <Test> Basin',
      continent: 'Asia',
      areaSqkm: 1120000,
      slopeCmYr: -1.097,
      ciLow: -1.17,
      ciHigh: -1.027,
      pHamedRao: 0.00004,
      qFdr: 0.00002,
      rho1: 0.882,
      nStar: 18,
      consensus: 'AGREE_SIGNIFICANT',
      jplCsrAgreement: 'AGREE',
      csrSlopeCmYr: -0.901,
      jplCsrR: 0.987,
      bicRegime: { bestModel: 'linear', deltaBicVsNull: 142.5, stepYear: null },
    });

    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675"')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).toContain('Indus &amp; Punjab &lt;Test&gt; Basin');
    expect(svg).toContain('AGREE_SIGNIFICANT');
    expect(svg).toContain('JPL VS CSR AGREEMENT');
    expect(svg).toContain('LINEAR');
    expect(svg).toContain('10.5067/TEMSC-3JC63');
  });

  it('builds Probe Verdict Card SVG with solar splice caveat when active', () => {
    const svg = buildProbeVerdictCardSvg({
      lat: 36.75,
      lon: -119.75,
      isOcean: false,
      isFallback: false,
      plainEnglishTakeaway: 'Warming observed.',
      rankedVariables: [],
      solarSpliceCheck: {
        pre2001MeanWm2: 185,
        post2001MeanWm2: 193,
        stepOffsetWm2: 8,
        pre2001Slope: 0,
        post2001Slope: 0,
        fullSlope: 3.2,
        pre2001Months: 132,
        post2001Months: 120,
        spliceWarning: true,
        reason: 'mean step offset +8.00 W/m² across 2001',
      },
    });

    expect(svg).toContain('width="1200" height="675"');
    expect(svg).toContain('SOLAR SPLICE CAVEAT');
    expect(svg).toContain('GEWEX SRB');
  });

  it('generates runnable Python Colab snippet and Educator Worksheet HTML', () => {
    const py = generatePythonColabSnippet({
      basinId: 'BASIN_CALIFORNIA_CV',
      basinName: 'California Central Valley Basin',
      baseUrl: 'https://example.org',
    });

    expect(py).toContain('https://example.org/data/series/BASIN_CALIFORNIA_CV.json');
    expect(py).toContain('from scipy.stats import theilslopes');
    expect(py).toContain('import pymannkendall as mk');
    expect(py).toContain('hamed_rao_modification_test');

    const html = buildEducatorLabWorksheetHtml({
      basinId: 'BASIN_CALIFORNIA_CV',
      basinName: 'California Central Valley Basin',
      slopeCmYr: -0.713,
      qFdr: 0.0011,
      pHamedRao: 0.0005,
      rho1: 0.9,
      nStar: 19,
    });

    expect(html).toContain('Question 1');
    expect(html).toContain('Question 4');
    expect(html).toContain('Teacher Answer Key');
    expect(html).toContain('<details>');
  });
});
