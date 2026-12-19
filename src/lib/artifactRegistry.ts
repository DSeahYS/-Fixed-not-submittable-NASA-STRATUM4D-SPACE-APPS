export interface MissionArtifact {
  id: string;
  sensor: string;
  startYm: string;
  endYm: string;
  severity: 'critical' | 'caution' | 'info';
  shortLabel: string;
  title: string;
  summary: string;
  mitigation: string;
  doi?: string;
}

export const MISSION_ARTIFACT_REGISTRY: MissionArtifact[] = [
  {
    id: 'grace-gap-2017-2018',
    sensor: 'GRACE',
    startYm: '2017-07',
    endYm: '2018-05',
    severity: 'critical',
    shortLabel: 'GRACE Gap',
    title: '11-month GRACE to GRACE-FO gap & SLR C20/C30 replacements',
    summary:
      'Mission gap between GRACE end-of-science and GRACE-FO launch, compounded by SLR C20/C30 low-degree harmonic replacements across the handoff.',
    mitigation:
      'Preserve months as null (do not linearly bridge) and fit trends over exact decimal-year timestamps.',
    doi: '10.5067/TELND-3AJ63',
  },
  {
    id: 'power-solar-splice-2001',
    sensor: 'POWER_SOLAR',
    startYm: '2000-12',
    endYm: '2001-03',
    severity: 'caution',
    shortLabel: 'SRB→CERES',
    title: 'NASA POWER solar GEWEX SRB to CERES SYN1deg splice',
    summary:
      'Shortwave irradiance record transitions from GEWEX SRB to CERES SYN1deg in early 2001, introducing a potential step offset.',
    mitigation:
      'Evaluate solar trends separately before and after 2001-03 or restrict trend tests to the post-splice CERES era.',
  },
  {
    id: 'omi-row-anomaly-2007',
    sensor: 'OMI_NO2',
    startYm: '2007-06',
    endYm: '2009-01',
    severity: 'caution',
    shortLabel: 'OMI Row',
    title: 'Aura OMI Row Anomaly',
    summary:
      'Cross-track swath blockage began affecting Aura OMI radiances in June 2007 and expanded through January 2009, altering spatial sampling.',
    mitigation:
      'Use row-anomaly-filtered Level-2/3 retrievals and inspect step-change diagnostics across 2007–2009.',
  },
  {
    id: 'swot-vc-vd-2025',
    sensor: 'SWOT',
    startYm: '2025-05',
    endYm: '2025-06',
    severity: 'info',
    shortLabel: 'SWOT C→D',
    title: 'SWOT processing baseline Version C to Version D transition',
    summary:
      'Operational KaRIn hydrology products migrated from processing baseline Version C to Version D in May–June 2025.',
    mitigation:
      'Check reprocessing tags before attributing small WSE offsets in mid-2025 to physical river stage change.',
  },
  {
    id: 'modis-viirs-continuity-2022',
    sensor: 'MODIS_NDVI',
    startYm: '2022-01',
    endYm: '2026-09',
    severity: 'info',
    shortLabel: 'MODIS→VIIRS',
    title: 'Terra/Aqua orbital drift & MODIS to VIIRS continuity handoff',
    summary:
      'Late-mission Terra and Aqua equatorial crossing-time drift alters solar zenith viewing geometry during the MODIS MOD13Q1 to VIIRS continuity transition.',
    mitigation:
      'Treat slight post-2022 NDVI shifts cautiously and cross-check against sensor-harmonized continuity products.',
  },
];

function normalizeYm(value: string): string {
  return value.trim().slice(0, 7);
}

export function getArtifactsForRange(
  sensors: string[],
  startYm?: string,
  endYm?: string
): MissionArtifact[] {
  const sensorSet = new Set(
    sensors.map((s) => s.trim().toUpperCase()).filter((s) => s.length > 0)
  );
  if (sensorSet.size === 0) return [];

  const start = startYm ? normalizeYm(startYm) : undefined;
  const end = endYm ? normalizeYm(endYm) : undefined;

  return MISSION_ARTIFACT_REGISTRY.filter((artifact) => {
    if (!sensorSet.has(artifact.sensor.toUpperCase())) return false;
    if (start && artifact.endYm < start) return false;
    if (end && artifact.startYm > end) return false;
    return true;
  });
}
