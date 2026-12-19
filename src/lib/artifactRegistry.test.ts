import { describe, it, expect } from 'vitest';
import { MISSION_ARTIFACT_REGISTRY, getArtifactsForRange } from './artifactRegistry';

describe('MISSION_ARTIFACT_REGISTRY', () => {
  it('contains all 5 real mission artifacts with expected metadata and DOIs', () => {
    expect(MISSION_ARTIFACT_REGISTRY).toHaveLength(5);
    const byId = new Map(MISSION_ARTIFACT_REGISTRY.map((a) => [a.id, a]));

    const grace = byId.get('grace-gap-2017-2018');
    expect(grace).toMatchObject({
      sensor: 'GRACE',
      startYm: '2017-07',
      endYm: '2018-05',
      severity: 'critical',
      doi: '10.5067/TELND-3AJ63',
    });

    expect(byId.get('power-solar-splice-2001')).toMatchObject({
      sensor: 'POWER_SOLAR',
      startYm: '2000-12',
      endYm: '2001-03',
      severity: 'caution',
    });

    expect(byId.get('omi-row-anomaly-2007')).toMatchObject({
      sensor: 'OMI_NO2',
      startYm: '2007-06',
      endYm: '2009-01',
      severity: 'caution',
    });

    expect(byId.get('swot-vc-vd-2025')).toMatchObject({
      sensor: 'SWOT',
      startYm: '2025-05',
      endYm: '2025-06',
      severity: 'info',
    });

    expect(byId.get('modis-viirs-continuity-2022')).toMatchObject({
      sensor: 'MODIS_NDVI',
      startYm: '2022-01',
      endYm: '2026-09',
      severity: 'info',
    });
  });

  it('filters artifacts by sensor list (case-insensitive) and date range overlap', () => {
    expect(getArtifactsForRange([])).toEqual([]);
    expect(getArtifactsForRange(['grace'], '2018-01', '2020-01').map((a) => a.id)).toEqual([
      'grace-gap-2017-2018',
    ]);
    expect(getArtifactsForRange(['GRACE'], '2018-06', '2022-01')).toEqual([]);
    expect(getArtifactsForRange(['OMI_NO2', 'SWOT'], '2008-01-15', '2025-05-01').map((a) => a.id)).toEqual([
      'omi-row-anomaly-2007',
      'swot-vc-vd-2025',
    ]);
    expect(getArtifactsForRange(['MODIS_NDVI'])).toHaveLength(1);
    expect(getArtifactsForRange(['POWER_SOLAR'], '2001-04', '2026-09')).toEqual([]);
  });
});
