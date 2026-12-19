import { useEffect, useMemo, useRef, useState, forwardRef, useImperativeHandle } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { sampleWind, advectLatLon, type WindField } from '../lib/wind';
import { type VariableStatSummary, type ModelDiagnostics, loadWindField } from '../lib/sharedDataLoaders';
import {
  eofLoadingColor,
  getVariableSlopeColorHex,
  tripleSpreadColor,
  type EofModesPayload,
  type SummaryMeta,
  type TripleCenterPayload,
} from './shell/shellUtils';
import { sunDirection } from '../lib/solar';
import {
  latLonToVector3,
  latLonToVector3Into,
  latLonToUnitVector3,
  slerpUnitVectors,
  subdivideSphericalTriangle,
  vector3ToLatLon,
  findNearestBasin,
} from '../lib/geo';
import { calculatePearsonR } from '../lib/statistics';
import { buildWmsSnapshotUrl, getEffectiveGibsDate, getGibsAirsCoWmsUrl, type LayerKind } from '../lib/gibs';
import {
  EARTH_VERTEX,
  EARTH_FRAGMENT,
  ATMOSPHERE_VERTEX,
  ATMOSPHERE_FRAGMENT,
  DIPOLE_ARC_VERTEX,
  DIPOLE_ARC_FRAGMENT,
} from './globeShaders';
import { fetchActiveEONETEvents, type EONETEvent } from '../lib/eonet';
import type { AppMode } from './ModeSwitcherHUD';
import type { AOISelection } from './GISAnalysisPanel';
import { matchesEarthClassOrArchetype } from '../lib/earthClasses';
import { COLORS } from '../theme/colors';

export interface BasinFeature {
  type: string;
  id: string;
  geometry: {
    type: string;
    coordinates: any;
  };
  properties: {
    basin_id: string;
    basin_name: string;
    name?: string;
    continent: string;
    centroid: [number, number];
    area_sqkm: number;
    theil_sen_slope: number;
    theil_sen_ci_low: number;
    theil_sen_ci_high: number;
    theil_sen_unit: string;
    mann_kendall_z: number;
    mann_kendall_s: number;
    mann_kendall_var_s: number;
    rho_1_autocorr?: number;
    p_value_raw: number;
    p_value_fdr: number;
    p_value_corrected?: number;
    p_value_naive?: number;
    p_value_seasonal?: number;
    seasonal_mk_z?: number;
    p_value_ols_ar1?: number;
    ols_t?: number;
    test_consensus?: string;
    time_of_emergence_year?: number | null;
    significant: boolean;
    confidence_pct?: number;
    is_control?: boolean;
    is_negative_control?: boolean;
    trend_category: string;
    anomaly_class?: string;
    causal_attribution?: string;
    earth_classes?: string[];
    triangulation?: {
      chi_hydro_evap_ratio: number | null;
      seasonal_lag_months: number | null;
      vegetation_resilience_score: number | null;
      buffer_collapsed: boolean;
      skeletal_storativity_s_sk: number | null;
      compaction_rate_mm_yr: number | null;
      irreversible_subsidence: boolean;
    };
    breakpoint_year?: number | null;
    n_star?: number | null;
    dipole_partner_id: string | null;
    dipole_system: string | null;
    dipole_r?: number;
    dipole_strength?: number;
    dipole_mechanism?: string;
    area_km2?: number;
    pettitt_p?: number;
    is_significant_shift?: boolean;
    optimal_driver?: string;
    driver_lag_months?: number;
    driver_r?: number;
    bbox?: any;
    signal_to_noise_ratio?: number;
    is_flagship?: boolean;
    source_dataset?: string;
    csr_theil_sen_slope?: number;
    jpl_csr_slope_diff?: number;
    jpl_csr_r?: number;
    jpl_csr_agreement?: 'AGREE' | 'DIVERGE';
    block_boot_ci_low?: number;
    block_boot_ci_high?: number;
    bootstrap_ci_low?: number;
    bootstrap_ci_high?: number;
    pair_type?: 'confirmed_dipole' | 'statistical_anti_phase' | 'regional_contrast' | null;
    four_test_consensus?: {
      mk_original: any;
      mk_hamed_rao: any;
      mk_seasonal: any;
      ols_ar1: any;
      consensus: string;
      methods_disagree: boolean;
    };
    alluvial_clay_fraction?: number;
    var_stats?: Record<string, VariableStatSummary | null>;
    model_diagnostics?: ModelDiagnostics;
    time_series?: {
      timestamps?: string[];
      dates?: string[];
      raw?: (number | null)[];
      deseasonalized?: (number | null)[];
      conf_lower?: (number | null)[];
      conf_upper?: (number | null)[];
      seasonal?: (number | null)[];
      trend_line?: number[];
      swot_wse?: (number | null)[];
      modis_ndvi?: (number | null)[];
      atmospheric_vpd?: (number | null)[];
      insar_subsidence?: (number | null)[];
      stl_trend?: (number | null)[];
      stl_seasonal?: (number | null)[];
      precip_anom?: (number | null)[];
      soil_moisture?: (number | null)[];
      csr_raw?: (number | null)[];
      gwetprof?: (number | null)[];
      evptrns?: (number | null)[];
      t2m?: (number | null)[];
      no2?: (number | null)[];
      runoff?: (number | null)[];
      evap_lis?: (number | null)[];
    };
  };
}

export interface ProbePointResult {
  lat: number;
  lon: number;
  windSpeed: number;
  windAzimuth: number;
  nearestBasin: BasinFeature | null;
  distanceKm: number;
  cardinal: string;
}

export type MapMode = 'trend' | 'consensus' | 'jpl_csr' | 'triple_spread' | 'driver' | 'toe' | 'regime' | 'eof1' | 'eof2';

export interface BasinModelDiagnosticLite {
  best_model?: string | null;
  regime_label?: string | null;
}

const BATCHED_BASIN_VERTEX = /* glsl */ `
  attribute float aBasinIdx;

  uniform sampler2D uStateTex;
  uniform float uTexWidth;
  uniform float uReliefActive;

  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying float vBasinIdx;

  void main() {
    float idx = floor(aBasinIdx + 0.5);
    vBasinIdx = idx;
    float reliefDelta = 0.0;
    if (uReliefActive > 0.5) {
      float u = (idx + 0.5) / uTexWidth;
      float r = texture2D(uStateTex, vec2(u, 0.5)).r;
      reliefDelta = (r * 0.12) - 0.04;
    }
    vec3 displacedPos = position * (1.0 + reliefDelta);
    vNormal = normalize(normalMatrix * normal);
    vec4 worldPos = modelMatrix * vec4(displacedPos, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const BATCHED_BASIN_FRAGMENT = /* glsl */ `
  uniform sampler2D uColorTex;
  uniform sampler2D uStateTex;
  uniform float uTexWidth;
  uniform float uSignificanceLock;
  uniform float uCategoricalMode;
  uniform float uHighlightIdx;
  uniform float uHighlightPulse;
  uniform vec3 uHighlightColor;

  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying float vBasinIdx;

  void main() {
    float idx = floor(vBasinIdx + 0.5);
    float u = (idx + 0.5) / uTexWidth;
    vec4 colSample = texture2D(uColorTex, vec2(u, 0.5));
    vec4 state = texture2D(uStateTex, vec2(u, 0.5));

    vec3 baseTrendColor = colSample.rgb;
    float baseOpacity = colSample.a;
    float isHatched = step(0.5, state.g);
    float selected = step(0.85, state.b);
    float flags = floor(state.a * 255.0 + 0.5);
    float isSig = mod(flags, 2.0);
    float isHl = (uHighlightIdx >= -0.25 && abs(idx - uHighlightIdx) < 0.25) ? 1.0 : 0.0;

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    vec3 n = normalize(vNormal);
    float fresnelRim = pow(1.0 - clamp(abs(dot(viewDir, n)), 0.0, 1.0), 2.5);

    vec3 color;
    float alpha;

    if (uCategoricalMode > 0.5) {
      color = baseTrendColor + vec3(0.12) * fresnelRim;
      alpha = baseOpacity;
    } else {
      vec2 stippleCoord = mod(gl_FragCoord.xy, 6.0);
      float dotStipple = (stippleCoord.x < 2.0 && stippleCoord.y < 2.0) ? 1.0 : 0.0;
      vec3 sigColor = baseTrendColor + vec3(0.18) * fresnelRim + vec3(dotStipple * 0.25);

      float hatch = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) * 0.08));
      vec3 desaturatedTone = vec3(dot(baseTrendColor, vec3(0.299, 0.587, 0.114)));
      vec3 nonSigColor = mix(vec3(0.20), desaturatedTone, 0.35) * hatch;
      float unhatched = (1.0 - isHatched) * isSig;

      if (uSignificanceLock > 0.5) {
        if (isSig < 0.5) {
          color = nonSigColor;
          alpha = 0.15;
        } else {
          color = sigColor;
          alpha = clamp(baseOpacity > 0.01 ? (baseOpacity / 0.85) * 0.92 : 0.92, 0.0, 1.0);
        }
      } else {
        color = mix(nonSigColor, sigColor, unhatched);
        float baseAlpha = mix(0.28, 0.92, unhatched);
        alpha = baseAlpha * (baseOpacity > 0.01 ? (baseOpacity / 0.85) : 1.0);
      }
    }

    color = mix(color, vec3(1.0), 0.14 * selected);
    alpha = mix(alpha, 0.95, selected);

    if (isHl > 0.5 && selected < 0.5) {
      color = uHighlightColor;
      alpha = 0.35 + 0.45 * uHighlightPulse;
    }

    gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
    #include <colorspace_fragment>
  }
`;

const BATCHED_BORDER_VERTEX = /* glsl */ `
  attribute float aBasinIdx;

  uniform sampler2D uStateTex;
  uniform float uTexWidth;
  uniform float uReliefActive;

  varying float vBasinIdx;

  void main() {
    float idx = floor(aBasinIdx + 0.5);
    vBasinIdx = idx;
    float reliefDelta = 0.0;
    if (uReliefActive > 0.5) {
      float u = (idx + 0.5) / uTexWidth;
      float r = texture2D(uStateTex, vec2(u, 0.5)).r;
      reliefDelta = (r * 0.12) - 0.04;
    }
    vec3 displacedPos = position * (1.0 + reliefDelta);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displacedPos, 1.0);
  }
`;

const BATCHED_BORDER_FRAGMENT = /* glsl */ `
  uniform sampler2D uStateTex;
  uniform float uTexWidth;
  uniform float uSignificanceLock;
  uniform float uCategoricalMode;
  uniform float uHighlightIdx;
  uniform float uHighlightPulse;
  uniform vec3 uHighlightColor;
  uniform vec3 uDisputedColor;
  uniform vec3 uFilteredColor;
  uniform vec3 uMutedColor;

  varying float vBasinIdx;

  void main() {
    float idx = floor(vBasinIdx + 0.5);
    float u = (idx + 0.5) / uTexWidth;
    vec4 state = texture2D(uStateTex, vec2(u, 0.5));

    float selected = step(0.85, state.b);
    float flags = floor(state.a * 255.0 + 0.5);
    float isSig = mod(flags, 2.0);
    float isFilteredOut = mod(floor(flags / 4.0), 2.0);
    float isDisputedBorder = mod(floor(flags / 8.0), 2.0);
    float isHl = (uHighlightIdx >= -0.25 && abs(idx - uHighlightIdx) < 0.25) ? 1.0 : 0.0;

    vec3 color = vec3(1.0);
    float alpha = 0.75;

    if (selected > 0.5) {
      color = vec3(1.0);
      alpha = 1.0;
    } else if (isHl > 0.5) {
      color = uHighlightColor;
      alpha = 0.85 + 0.15 * uHighlightPulse;
    } else if (isDisputedBorder > 0.5) {
      color = uDisputedColor;
      alpha = 0.95;
    } else if (uCategoricalMode > 0.5) {
      color = isFilteredOut > 0.5 ? uFilteredColor : vec3(0.82);
      alpha = isFilteredOut > 0.5 ? 0.12 : 0.55;
    } else if (isSig > 0.5) {
      color = vec3(1.0);
      alpha = 0.75;
    } else if (isFilteredOut > 0.5) {
      color = uFilteredColor;
      alpha = 0.12;
    } else {
      color = uMutedColor;
      alpha = uSignificanceLock > 0.5 ? 0.15 : 0.45;
    }

    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

interface BatchedBasinsState {
  mesh: THREE.Mesh;
  lines: THREE.LineSegments;
  fillGeo: THREE.BufferGeometry;
  lineGeo: THREE.BufferGeometry;
  fillMat: THREE.ShaderMaterial;
  lineMat: THREE.ShaderMaterial;
  colorTex: THREE.DataTexture;
  stateTex: THREE.DataTexture;
  colorData: Uint8Array;
  stateData: Uint8Array;
  texWidth: number;
  features: BasinFeature[];
  basinIdToIndex: Map<string, number>;
  triBasinIndex: number[];
}

export interface GlobeProps {
  allBasins?: BasinFeature[];
  timestamp?: number;
  explodeAmount?: number;
  simulatedYear?: number;
  confidenceFilter?: 'all' | 'high' | 'likely' | 'disputed';
  significanceLock?: boolean;
  epochDeltaMode?: boolean;
  showWind?: boolean;
  showDipoles?: boolean;
  showStratifiedStack?: boolean;
  selectedBasinId?: string | null;
  compareData?: {
    regionA: BasinFeature;
    regionB: BasinFeature;
    dipoleName?: string;
    dipoleSystem?: string;
    mechanism?: string;
  } | null;
  highlightedBasinId?: string | null;
  cameraTarget?: [number, number] | null; // [lon, lat]
  activeLayer?: LayerKind;
  windSpeedScale?: number;
  extrudeRelief?: boolean;
  activeProbeCoordinate?: [number, number] | null; // [lat, lon]
  mode?: AppMode;
  activeVariable?: 'tws' | 'precip' | 'et' | 'runoff' | 'temp' | 'soil' | 'ndvi' | 'no2';
  selectedEarthClass?: string | null;
  summaryMeta?: SummaryMeta | null;
  aoiSelection?: AOISelection | null;
  mapMode?: MapMode;
  eofModes?: EofModesPayload | null;
  tripleCenterData?: TripleCenterPayload | null;
  isPaused?: boolean;
  modelDiagnostics?: Record<string, BasinModelDiagnosticLite>;
  onSelectBasin?: (basin: BasinFeature | null) => void;
  onHoverBasin?: (basin: BasinFeature | null, x?: number, y?: number) => void;
  onProbePoint?: (probe: ProbePointResult) => void;
  onCompareCustomBasins?: (basinA: BasinFeature, basinB: BasinFeature) => void;
  onSelectAOI?: (aoi: AOISelection | null) => void;
  onSelectEONETEvent?: (event: EONETEvent) => void;
}

export interface GlobeRef {
  flyTo: (lat: number, lon: number, altitude?: number) => void;
}

export interface BasinMeshRecord {
  mesh: THREE.Mesh;
  line: THREE.LineLoop;
  feature: BasinFeature;
  baseColor: THREE.Color;
  baseOpacity: number;
  baseLineColor: number;
  baseLineOpacity: number;
}

// Screen-Space Centroid Projection for AOI Selection in GIS Mode
export function getBasinsInScreenBox(
  basins: BasinFeature[],
  box: { minX: number; minY: number; maxX: number; maxY: number },
  camera: THREE.Camera,
  canvasWidth: number,
  canvasHeight: number
): BasinFeature[] {
  const selected: BasinFeature[] = [];
  const tempVec = new THREE.Vector3();
  const cameraPos = new THREE.Vector3();
  camera.getWorldPosition(cameraPos);
  const camDir = cameraPos.clone().normalize();

  for (const basin of basins) {
    const [lng, lat] = basin.properties.centroid;
    const pos3D = new THREE.Vector3(...latLonToVector3(lat, lng, 1.0));
    // Back-face culling: do not select basins on the far side of the globe
    const isBackFace = pos3D.distanceTo(cameraPos.length() > 1.4 ? camDir : cameraPos) > 1.35;
    if (isBackFace) continue;

    tempVec.copy(pos3D).project(camera);
    const screenX = ((tempVec.x + 1) * canvasWidth) / 2;
    const screenY = ((-tempVec.y + 1) * canvasHeight) / 2;
    if (screenX >= box.minX && screenX <= box.maxX && screenY >= box.minY && screenY <= box.maxY) {
      selected.push(basin);
    }
  }
  return selected;
}

function isBasinDisputed(basin: BasinFeature): boolean {
  return (
    Boolean(basin.properties.four_test_consensus?.methods_disagree) ||
    basin.properties.test_consensus === 'METHODS_DISAGREE'
  );
}

function disposeMaterialAndTextures(
  mat: THREE.Material | THREE.Material[] | null | undefined,
  skipTextures?: Set<THREE.Texture>
) {
  if (!mat) return;
  const list = Array.isArray(mat) ? mat : [mat];
  const textureKeys = [
    'map',
    'alphaMap',
    'aoMap',
    'bumpMap',
    'displacementMap',
    'emissiveMap',
    'envMap',
    'lightMap',
    'metalnessMap',
    'normalMap',
    'roughnessMap',
    'specularMap',
  ] as const;
  for (const m of list) {
    const anyMat = m as unknown as Record<string, unknown>;
    for (const key of textureKeys) {
      const tex = anyMat[key];
      if (tex instanceof THREE.Texture && !skipTextures?.has(tex)) {
        tex.dispose();
      }
    }
    const uniforms = (anyMat.uniforms ?? null) as Record<string, { value?: unknown }> | null;
    if (uniforms) {
      for (const u of Object.values(uniforms)) {
        if (u?.value instanceof THREE.Texture && !skipTextures?.has(u.value)) {
          u.value.dispose();
        }
      }
    }
    m.dispose();
  }
}

// Color matching for Multi-Variable Layer Support
export function getBasinMultiVariableColor(
  basin: BasinFeature,
  isSelected: boolean,
  confidenceFilter: 'all' | 'high' | 'likely' | 'disputed',
  activeVariable: 'tws' | 'precip' | 'et' | 'runoff' | 'temp' | 'soil' | 'ndvi' | 'no2' = 'tws',
  simulatedYear: number = 2026,
  selectedEarthClass: string | null = null
): { color: THREE.Color; opacity: number; isInconclusive: boolean } {
  if (isSelected) {
    // The selected region keeps its own trend colour, so colour always means the trend.
    // The shader lifts it and the outline goes fully white to mark the selection.
    const own = getBasinMultiVariableColor(basin, false, 'all', activeVariable, simulatedYear, null);
    return { color: own.color, opacity: 0.95, isInconclusive: own.isInconclusive };
  }

  // Earth Classification & Prompt Biome Archetype Filter check
  if (selectedEarthClass) {
    const matches = matchesEarthClassOrArchetype(basin, selectedEarthClass);
    if (!matches) {
      return { color: new THREE.Color('#1E222A'), opacity: 0.14, isInconclusive: true };
    }
  }

  const elapsedYears = Math.max(0, simulatedYear - 2002);
  const yearFraction = Math.max(0.15, Math.min(1.5, elapsedYears / 24.0));
  const yearIntensity = Math.min(1.3, 0.45 + yearFraction * 0.55);

  if (confidenceFilter === 'disputed') {
    if (!isBasinDisputed(basin)) {
      return { color: new THREE.Color('#334155'), opacity: 0.14, isInconclusive: true };
    }
    return {
      color: new THREE.Color(COLORS.warn),
      opacity: Math.min(0.95, 0.8 * yearIntensity),
      isInconclusive: false,
    };
  }

  if (activeVariable !== 'tws') {
    const vs = basin.properties.var_stats?.[activeVariable] ?? null;
    if (!vs) {
      return { color: new THREE.Color('#1E293B'), opacity: 0.14, isInconclusive: true };
    }
    const pVar = vs.q_fdr ?? vs.p_hr;
    const isVarInconclusive =
      (confidenceFilter === 'high' && pVar >= 0.01) ||
      (confidenceFilter === 'likely' && pVar >= 0.05) ||
      (!vs.significant && confidenceFilter === 'all') ||
      pVar >= 0.05;
    if (isVarInconclusive) {
      return {
        color: new THREE.Color('#334155'),
        opacity: confidenceFilter === 'all' ? 0.85 : 0.14,
        isInconclusive: true,
      };
    }
    const op = Math.min(0.95, 0.75 * yearIntensity);
    return {
      color: new THREE.Color(getVariableSlopeColorHex(vs.slope, activeVariable)),
      opacity: op,
      isInconclusive: false,
    };
  }

  // Filter evaluation (GRACE TWS)
  const pVal = basin.properties.p_value_fdr;
  let passesConfidence = true;
  if (confidenceFilter === 'high') passesConfidence = pVal < 0.01;
  else if (confidenceFilter === 'likely') passesConfidence = pVal < 0.05;

  const isInconclusive =
    !passesConfidence || (!basin.properties.significant && confidenceFilter === 'all') || pVal >= 0.05;

  if (isInconclusive) {
    return {
      color: new THREE.Color('#334155'),
      opacity: confidenceFilter === 'all' ? 0.85 : 0.14,
      isInconclusive: true,
    };
  }

  // Default: TWS RdBu modulated by timeline progression
  const cumulativeTrend = basin.properties.theil_sen_slope * yearFraction;
  const op = Math.min(0.95, 0.65 * yearIntensity);
  // Same five bins and colours as the left-panel legend (src/theme/colors.ts).
  if (cumulativeTrend < -0.9) {
    return { color: new THREE.Color(COLORS.dry3), opacity: op, isInconclusive: false };
  }
  if (cumulativeTrend < -0.18) {
    return { color: new THREE.Color(COLORS.dry2), opacity: op, isInconclusive: false };
  }
  if (cumulativeTrend > 0.9) {
    return { color: new THREE.Color(COLORS.wet3), opacity: op, isInconclusive: false };
  }
  if (cumulativeTrend > 0.18) {
    return { color: new THREE.Color(COLORS.wet2), opacity: op, isInconclusive: false };
  }
  return { color: new THREE.Color(COLORS.ink3), opacity: 0.5 * yearIntensity, isInconclusive: false };
}

export function getCategoricalBasinStyle(
  basin: BasinFeature,
  mapMode: Exclude<MapMode, 'trend'>,
  modelDiagnostics?: Record<string, BasinModelDiagnosticLite>,
  eofModes?: EofModesPayload | null,
  tripleCenterData?: TripleCenterPayload | null
): { hex: string; opacity: number; isInconclusive: boolean } {
  if (mapMode === 'triple_spread') {
    const entry = tripleCenterData?.basins?.[basin.properties.basin_id];
    const std = entry?.ensemble_std_cm_yr;
    const hasStd = typeof std === 'number' && Number.isFinite(std);
    return {
      hex: tripleSpreadColor(std),
      opacity: hasStd ? 0.84 : 0.52,
      isInconclusive: !hasStd,
    };
  }

  if (mapMode === 'eof1' || mapMode === 'eof2') {
    const modeIdx = mapMode === 'eof1' ? 0 : 1;
    const rawLoading = eofModes?.modes?.[modeIdx]?.loadings?.[basin.properties.basin_id];
    const hasLoading = typeof rawLoading === 'number' && Number.isFinite(rawLoading);
    return {
      hex: eofLoadingColor(rawLoading),
      opacity: hasLoading ? 0.42 + 0.50 * Math.min(1, Math.abs(rawLoading)) : 0.42,
      isInconclusive: !hasLoading,
    };
  }

  if (mapMode === 'consensus') {
    const consensus = basin.properties.four_test_consensus?.consensus ?? basin.properties.test_consensus;
    if (consensus === 'AGREE_SIGNIFICANT') {
      return { hex: '#59c886', opacity: 0.82, isInconclusive: false };
    }
    if (consensus === 'METHODS_DISAGREE') {
      return { hex: '#eab532', opacity: 0.85, isInconclusive: false };
    }
    return { hex: '#6b7280', opacity: 0.58, isInconclusive: true };
  }

  if (mapMode === 'jpl_csr') {
    const ag = basin.properties.jpl_csr_agreement;
    if (ag === 'AGREE') {
      return { hex: '#4ea4f1', opacity: 0.82, isInconclusive: false };
    }
    if (ag === 'DIVERGE') {
      return { hex: '#f75d59', opacity: 0.85, isInconclusive: false };
    }
    return { hex: '#6b7280', opacity: 0.52, isInconclusive: true };
  }

  if (mapMode === 'driver') {
    const drv = basin.properties.optimal_driver;
    const absR = Math.min(1, Math.abs(basin.properties.driver_r ?? 0));
    const op = 0.35 + 0.57 * Math.max(0.15, absR);
    if (drv === 'ENSO_MEI') {
      return { hex: '#e0a458', opacity: op, isInconclusive: false };
    }
    if (drv === 'IOD_DMI') {
      return { hex: '#c59ad6', opacity: op, isInconclusive: false };
    }
    if (drv === 'NAO') {
      return { hex: '#59c886', opacity: op, isInconclusive: false };
    }
    return { hex: '#494e52', opacity: 0.48, isInconclusive: true };
  }

  if (mapMode === 'toe') {
    const toe = basin.properties.time_of_emergence_year;
    if (typeof toe !== 'number' || !Number.isFinite(toe)) {
      return { hex: '#494e52', opacity: 0.48, isInconclusive: true };
    }
    if (toe <= 2026) {
      return { hex: '#59c886', opacity: 0.84, isInconclusive: false };
    }
    if (toe <= 2040) {
      return { hex: '#eab532', opacity: 0.84, isInconclusive: false };
    }
    return { hex: '#f75d59', opacity: 0.84, isInconclusive: false };
  }

  const diag = modelDiagnostics?.[basin.properties.basin_id] ?? basin.properties.model_diagnostics;
  const best = (diag?.best_model ?? '').toLowerCase();
  const label = (diag?.regime_label ?? '').toLowerCase();
  if (
    best === 'step' ||
    label === 'abrupt_step' ||
    (!diag && (basin.properties.is_significant_shift || (basin.properties.pettitt_p != null && basin.properties.pettitt_p < 0.05)))
  ) {
    return { hex: '#f75d59', opacity: 0.84, isInconclusive: false };
  }
  if (best === 'quadratic' || best === 'quad' || label === 'accelerating_trend') {
    return { hex: '#eab532', opacity: 0.84, isInconclusive: false };
  }
  if (best === 'linear' || label === 'steady_trend') {
    return { hex: '#4ea4f1', opacity: 0.82, isInconclusive: false };
  }
  return { hex: '#6b7280', opacity: 0.55, isInconclusive: true };
}

export function getBasinColorForMode(
  basin: BasinFeature,
  isSelected: boolean,
  confidenceFilter: 'all' | 'high' | 'likely' | 'disputed',
  activeVariable: 'tws' | 'precip' | 'et' | 'runoff' | 'temp' | 'soil' | 'ndvi' | 'no2' = 'tws',
  simulatedYear: number = 2026,
  selectedEarthClass: string | null = null,
  mapMode: MapMode = 'trend',
  modelDiagnostics?: Record<string, BasinModelDiagnosticLite>,
  eofModes?: EofModesPayload | null,
  tripleCenterData?: TripleCenterPayload | null
): { color: THREE.Color; opacity: number; isInconclusive: boolean; isHatched: boolean } {
  if (mapMode === 'trend') {
    const res = getBasinMultiVariableColor(
      basin,
      isSelected,
      confidenceFilter,
      activeVariable,
      simulatedYear,
      selectedEarthClass
    );
    return { ...res, isHatched: res.isInconclusive };
  }

  if (isSelected) {
    const own = getCategoricalBasinStyle(basin, mapMode, modelDiagnostics, eofModes, tripleCenterData);
    return { color: new THREE.Color(own.hex), opacity: 0.95, isInconclusive: own.isInconclusive, isHatched: false };
  }

  if (selectedEarthClass && !matchesEarthClassOrArchetype(basin, selectedEarthClass)) {
    return { color: new THREE.Color('#1E222A'), opacity: 0.14, isInconclusive: true, isHatched: false };
  }

  if (confidenceFilter === 'disputed' && !isBasinDisputed(basin)) {
    return { color: new THREE.Color('#334155'), opacity: 0.14, isInconclusive: true, isHatched: false };
  }

  const style = getCategoricalBasinStyle(basin, mapMode, modelDiagnostics, eofModes, tripleCenterData);
  return { color: new THREE.Color(style.hex), opacity: style.opacity, isInconclusive: style.isInconclusive, isHatched: false };
}

// 2D Point-in-polygon ray casting algorithm
function isPointInPoly(pt: [number, number], ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

const Globe = forwardRef<GlobeRef, GlobeProps>(function Globe(
  {
    allBasins,
    timestamp = 1704067200000,
    explodeAmount = 0,
    simulatedYear = 2026,
    confidenceFilter = 'all',
    significanceLock = false,
    epochDeltaMode = false,
    showWind = true,
    showDipoles = true,
    showStratifiedStack = true,
    compareData = null,
    selectedBasinId = null,
    highlightedBasinId = null,
    cameraTarget = null,
    activeLayer = 'base',
    windSpeedScale = 1.0,
    extrudeRelief = false,
    activeProbeCoordinate = null,
    mode = 'REMOTE_SENSING',
    activeVariable = 'tws',
    selectedEarthClass = null,
    summaryMeta = null,
    aoiSelection = null,
    mapMode = 'trend',
    eofModes = null,
    tripleCenterData = null,
    isPaused = false,
    modelDiagnostics,
    onSelectBasin,
    onHoverBasin,
    onProbePoint,
    onCompareCustomBasins,
    onSelectAOI,
    onSelectEONETEvent,
  }: GlobeProps,
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragBoxRef = useRef<HTMLDivElement>(null);

  const timestampRef = useRef(timestamp);
  const windSpeedScaleRef = useRef(windSpeedScale);
  const explodeAmountRef = useRef(explodeAmount);
  const simulatedYearRef = useRef(simulatedYear);
  const significanceLockRef = useRef(significanceLock);
  const epochDeltaModeRef = useRef(epochDeltaMode);
  const showWindRef = useRef(showWind);
  const showDipolesRef = useRef(showDipoles);
  const showStratifiedStackRef = useRef(showStratifiedStack);
  const compareDataRef = useRef(compareData);
  const selectedBasinIdRef = useRef(selectedBasinId);
  const highlightedBasinIdRef = useRef(highlightedBasinId);
  const extrudeReliefRef = useRef(extrudeRelief);
  const activeLayerRef = useRef(activeLayer);
  const modeRef = useRef(mode);
  const activeVariableRef = useRef(activeVariable);
  const selectedEarthClassRef = useRef(selectedEarthClass);
  const confidenceFilterRef = useRef(confidenceFilter);
  const mapModeRef = useRef(mapMode);
  const eofModesRef = useRef(eofModes);
  const tripleCenterDataRef = useRef(tripleCenterData);
  const isPausedRef = useRef(isPaused);
  const modelDiagnosticsRef = useRef(modelDiagnostics);
  const onSelectBasinRef = useRef(onSelectBasin);
  const onHoverBasinRef = useRef(onHoverBasin);
  const onProbePointRef = useRef(onProbePoint);
  const onCompareCustomBasinsRef = useRef(onCompareCustomBasins);
  const onSelectAOIRef = useRef(onSelectAOI);
  const onSelectEONETEventRef = useRef(onSelectEONETEvent);

  useEffect(() => {
    timestampRef.current = timestamp;
    windSpeedScaleRef.current = windSpeedScale;
    explodeAmountRef.current = explodeAmount;
    simulatedYearRef.current = simulatedYear;
    significanceLockRef.current = significanceLock;
    epochDeltaModeRef.current = epochDeltaMode;
    if (earthUniformsRef.current) {
      earthUniformsRef.current.uEpochDeltaMode.value = epochDeltaMode ? 1.0 : 0.0;
    }
    showWindRef.current = showWind;
    showDipolesRef.current = showDipoles;
    showStratifiedStackRef.current = showStratifiedStack;
    compareDataRef.current = compareData;
    selectedBasinIdRef.current = selectedBasinId;
    highlightedBasinIdRef.current = highlightedBasinId;
    extrudeReliefRef.current = extrudeRelief;
    activeLayerRef.current = activeLayer;
    modeRef.current = mode;
    activeVariableRef.current = activeVariable;
    selectedEarthClassRef.current = selectedEarthClass;
    confidenceFilterRef.current = confidenceFilter;
    mapModeRef.current = mapMode;
    eofModesRef.current = eofModes;
    tripleCenterDataRef.current = tripleCenterData;
    isPausedRef.current = isPaused;
    modelDiagnosticsRef.current = modelDiagnostics;
    onSelectBasinRef.current = onSelectBasin;
    onHoverBasinRef.current = onHoverBasin;
    onProbePointRef.current = onProbePoint;
    onCompareCustomBasinsRef.current = onCompareCustomBasins;
    onSelectAOIRef.current = onSelectAOI;
    onSelectEONETEventRef.current = onSelectEONETEvent;
  }, [
    timestamp,
    windSpeedScale,
    explodeAmount,
    simulatedYear,
    significanceLock,
    epochDeltaMode,
    showWind,
    showDipoles,
    showStratifiedStack,
    compareData,
    selectedBasinId,
    highlightedBasinId,
    extrudeRelief,
    activeLayer,
    mode,
    activeVariable,
    selectedEarthClass,
    confidenceFilter,
    mapMode,
    eofModes,
    tripleCenterData,
    isPaused,
    modelDiagnostics,
    onSelectBasin,
    onHoverBasin,
    onProbePoint,
    onCompareCustomBasins,
    onSelectAOI,
    onSelectEONETEvent,
  ]);

  // Three.js internal objects refs
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const earthMeshRef = useRef<THREE.Mesh | null>(null);
  const earthUniformsRef = useRef<any>(null);
  const atmosphereUniformsRef = useRef<any>(null);
  const windLinesRef = useRef<THREE.LineSegments | null>(null);
  const dipolesGroupRef = useRef<THREE.Group | null>(null);
  const dipoleMaterialsRef = useRef<THREE.ShaderMaterial[]>([]);
  const stipplingGroupRef = useRef<THREE.Group | null>(null);
  const subBasinMaskGroupRef = useRef<THREE.Group | null>(null);
  const eonetPinsGroupRef = useRef<THREE.Group | null>(null);
  const aoiLassoGroupRef = useRef<THREE.Group | null>(null);
  const troposphereGroupRef = useRef<THREE.Group | null>(null);
  const lithosphereGroupRef = useRef<THREE.Group | null>(null);
  const beaconGroupRef = useRef<THREE.Group | null>(null);
  const batchedBasinsRef = useRef<BatchedBasinsState | null>(null);
  const syncAnimLoopRef = useRef<(() => void) | null>(null);
  const renderOnceRef = useRef<(() => void) | null>(null);
  const syncBasinTexturesRef = useRef<(() => void) | null>(null);
  const eonetSpritesRef = useRef<Array<{ sprite: THREE.Sprite; event: EONETEvent }>>([]);
  const windFieldRef = useRef<WindField | null>(null);
  const emptyTextureRef = useRef<THREE.Texture | null>(null);
  const gibsOverlayTexRef = useRef<THREE.Texture | null>(null);
  const gibsBaselineTexRef = useRef<THREE.Texture | null>(null);
  const eonetTexturesRef = useRef<THREE.Texture[]>([]);
  const flyAnimIdRef = useRef<number | null>(null);
  const basinsGeoJsonRef = useRef<any>(null);

  // AOI Drag state
  const isDraggingAOIRef = useRef(false);
  const aoiStartScreenPosRef = useRef<{ x: number; y: number } | null>(null);

  // Fetch wind dataset
  useEffect(() => {
    let cancelled = false;
    loadWindField()
      .then((wf) => {
        if (!cancelled) {
          windFieldRef.current = wf;
        }
      })
      .catch((err) => console.error('Failed to load wind.json:', err));
    return () => {
      cancelled = true;
    };
  }, []);

  // Preload NASA base textures asynchronously
  const [baseTextures, setBaseTextures] = useState<{ day: THREE.Texture; night: THREE.Texture } | null>(null);
  useEffect(() => {
    let cancelled = false;
    let loaded: { day: THREE.Texture; night: THREE.Texture } | null = null;
    const loader = new THREE.TextureLoader();
    Promise.all([
      loader.loadAsync('/textures/earth-day-blue-marble.jpg'),
      loader.loadAsync('/textures/earth-night-black-marble.jpg'),
    ])
      .then(([day, night]) => {
        if (cancelled) {
          day.dispose();
          night.dispose();
          return;
        }
        day.colorSpace = THREE.SRGBColorSpace;
        day.wrapS = THREE.RepeatWrapping;
        day.anisotropy = 8;
        night.colorSpace = THREE.SRGBColorSpace;
        night.wrapS = THREE.RepeatWrapping;
        night.anisotropy = 8;
        loaded = { day, night };
        setBaseTextures(loaded);
        if (typeof window !== 'undefined') {
          (window as any).__STRATUM4D_BASE_LOADED__ = true;
        }
      })
      .catch((err) => console.error('Failed to preload textures:', err));
    return () => {
      cancelled = true;
      if (loaded) {
        loaded.day.dispose();
        loaded.night.dispose();
      }
    };
  }, []);

  const basinsGeoJson = useMemo(
    () =>
      allBasins && allBasins.length > 0
        ? { type: 'FeatureCollection', features: allBasins }
        : null,
    [allBasins]
  );

  const basinsGeometryKey = useMemo(
    () => (allBasins || []).map((b) => b.properties.basin_id).join('|'),
    [allBasins]
  );

  useEffect(() => {
    basinsGeoJsonRef.current = basinsGeoJson;
  }, [basinsGeoJson]);

  // Camera Fly-To animation
  const flyTo = (lat: number, lon: number, altitude = 2.25) => {
    if (!cameraRef.current || !controlsRef.current) return;
    if (flyAnimIdRef.current !== null) {
      cancelAnimationFrame(flyAnimIdRef.current);
      flyAnimIdRef.current = null;
    }
    const dest = latLonToVector3(lat, lon, altitude);
    const cam = cameraRef.current;
    const controls = controlsRef.current;

    const startPos = cam.position.clone();
    const endPos = new THREE.Vector3(...dest);
    let progress = 0;

    const flyAnim = () => {
      progress += 0.04;
      cam.position.lerpVectors(startPos, endPos, Math.min(1.0, progress));
      controls.target.set(0, 0, 0);
      controls.update();
      if (isPausedRef.current && !document.hidden) {
        renderOnceRef.current?.();
      }
      if (progress < 1.0) {
        flyAnimIdRef.current = requestAnimationFrame(flyAnim);
      } else {
        flyAnimIdRef.current = null;
      }
    };
    flyAnim();
  };

  useImperativeHandle(ref, () => ({
    flyTo: (lat: number, lon: number, altitude?: number) => {
      flyTo(lat, lon, altitude ?? 2.25);
    },
  }), []);

  useEffect(() => {
    if (!cameraTarget) return;
    const [lon, lat] = cameraTarget;
    flyTo(lat, lon, 2.25);
  }, [cameraTarget]);

  // Main Three.js Scene Setup
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !baseTextures) return;

    const width = container.clientWidth;
    const height = container.clientHeight;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(2.36, 0.99, 1.36);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.setAttribute('data-basin-draw-calls', '2');
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.minDistance = 1.2;
    controls.maxDistance = 5.5;
    controls.rotateSpeed = 0.8;
    controls.zoomSpeed = 0.85;
    controlsRef.current = controls;

    const globeGroup = new THREE.Group();
    scene.add(globeGroup);

    const { day: dayTexture, night: nightTexture } = baseTextures;

    const emptyCanvas = document.createElement('canvas');
    emptyCanvas.width = 1;
    emptyCanvas.height = 1;
    const emptyTexture = new THREE.CanvasTexture(emptyCanvas);
    emptyTextureRef.current = emptyTexture;

    const earthUniforms = {
      dayMap: { value: dayTexture },
      nightMap: { value: nightTexture },
      overlayMap: { value: emptyTexture },
      baselineMap: { value: emptyTexture },
      overlayStrength: { value: 0.0 },
      sunDir: { value: new THREE.Vector3(1, 0, 0) },
      uDataFocusFactor: { value: 0.0 },
      uEpochDeltaMode: { value: epochDeltaModeRef.current ? 1.0 : 0.0 },
    };
    earthUniformsRef.current = earthUniforms;

    const earthMaterial = new THREE.ShaderMaterial({
      vertexShader: EARTH_VERTEX,
      fragmentShader: EARTH_FRAGMENT,
      uniforms: earthUniforms,
    });
    const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(1.0, 64, 64), earthMaterial);
    earthMeshRef.current = earthMesh;
    globeGroup.add(earthMesh);

    const atmosphereUniforms = {
      sunDir: { value: new THREE.Vector3(1, 0, 0) },
    };
    atmosphereUniformsRef.current = atmosphereUniforms;

    const atmosphereMaterial = new THREE.ShaderMaterial({
      vertexShader: ATMOSPHERE_VERTEX,
      fragmentShader: ATMOSPHERE_FRAGMENT,
      uniforms: atmosphereUniforms,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    const atmosphereMesh = new THREE.Mesh(new THREE.SphereGeometry(1.0, 64, 64), atmosphereMaterial);
    atmosphereMesh.scale.setScalar(1.045);
    globeGroup.add(atmosphereMesh);

    // Wind lines
    const NUM_PARTICLES = 8500;
    const TRAIL_LEN = 8;
    const particleLats = new Float32Array(NUM_PARTICLES);
    const particleLons = new Float32Array(NUM_PARTICLES);
    const particleAges = new Int16Array(NUM_PARTICLES);
    const particleMaxAges = new Int16Array(NUM_PARTICLES);

    const totalVertices = NUM_PARTICLES * TRAIL_LEN;
    const positionsBuffer = new Float32Array(totalVertices * 3);
    const colorsBuffer = new Float32Array(totalVertices * 4);
    const segmentsPerParticle = TRAIL_LEN - 1;
    const indicesBuffer = new Uint32Array(NUM_PARTICLES * segmentsPerParticle * 2);

    let idxPtr = 0;
    for (let p = 0; p < NUM_PARTICLES; p++) {
      const baseVertex = p * TRAIL_LEN;
      for (let s = 0; s < segmentsPerParticle; s++) {
        indicesBuffer[idxPtr++] = baseVertex + s;
        indicesBuffer[idxPtr++] = baseVertex + s + 1;
      }
      const lat = (Math.asin(2 * Math.random() - 1) * 180) / Math.PI;
      const lon = Math.random() * 360 - 180;
      particleLats[p] = lat;
      particleLons[p] = lon;
      particleAges[p] = Math.floor(Math.random() * 120);
      particleMaxAges[p] = 120 + Math.floor(Math.random() * 160);

      const initialPos = latLonToVector3(lat, lon, 1.008);
      for (let v = 0; v < TRAIL_LEN; v++) {
        const off = (p * TRAIL_LEN + v) * 3;
        positionsBuffer[off] = initialPos[0];
        positionsBuffer[off + 1] = initialPos[1];
        positionsBuffer[off + 2] = initialPos[2];
      }
    }

    const windGeometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positionsBuffer, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    windGeometry.setAttribute('position', posAttr);

    const colAttr = new THREE.BufferAttribute(colorsBuffer, 4);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    windGeometry.setAttribute('color', colAttr);
    windGeometry.setIndex(new THREE.BufferAttribute(indicesBuffer, 1));

    const windMaterial = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.95,
    });
    const windLines = new THREE.LineSegments(windGeometry, windMaterial);
    windLinesRef.current = windLines;

    // Groups
    const troposphereGroup = new THREE.Group();
    troposphereGroupRef.current = troposphereGroup;
    troposphereGroup.add(windLines);
    globeGroup.add(troposphereGroup);

    const dipolesGroup = new THREE.Group();
    dipolesGroupRef.current = dipolesGroup;
    globeGroup.add(dipolesGroup);

    const stipplingGroup = new THREE.Group();
    stipplingGroupRef.current = stipplingGroup;
    globeGroup.add(stipplingGroup);

    const subBasinMaskGroup = new THREE.Group();
    subBasinMaskGroupRef.current = subBasinMaskGroup;
    globeGroup.add(subBasinMaskGroup);

    const eonetPinsGroup = new THREE.Group();
    eonetPinsGroupRef.current = eonetPinsGroup;
    globeGroup.add(eonetPinsGroup);

    const aoiLassoGroup = new THREE.Group();
    aoiLassoGroupRef.current = aoiLassoGroup;
    globeGroup.add(aoiLassoGroup);

    const lithosphereGroup = new THREE.Group();
    lithosphereGroupRef.current = lithosphereGroup;
    globeGroup.add(lithosphereGroup);

    const beaconGroup = new THREE.Group();
    beaconGroupRef.current = beaconGroup;
    globeGroup.add(beaconGroup);

    const uvScratch = [0, 0];
    const advectScratch = [0, 0];
    const posScratch: [number, number, number] = [0, 0, 0];
    const sunVec = new THREE.Vector3();

    let animId: number | null = null;
    let isDisposed = false;
    let lastFrameTime = performance.now();
    let elapsed = 0;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const shouldRun = () => !isDisposed && !document.hidden && !isPausedRef.current;

    const stopLoop = () => {
      if (animId !== null) {
        cancelAnimationFrame(animId);
        animId = null;
      }
    };

    const renderOnce = () => {
      if (isDisposed || document.hidden) return;
      renderer.render(scene, camera);
    };
    renderOnceRef.current = renderOnce;

    const animate = () => {
      if (!shouldRun()) {
        animId = null;
        return;
      }
      animId = requestAnimationFrame(animate);

      controls.update();

      const now = performance.now();
      const rawDelta = Math.max(0, (now - lastFrameTime) / 1000);
      lastFrameTime = now;
      const dt = Math.min(rawDelta, 1 / 30);
      if (!reduceMotion) elapsed += dt;
      const simSeconds = dt * 16000 * (windSpeedScaleRef.current ?? 1.0);

      const curSun = sunDirection(new Date(timestampRef.current));
      sunVec.set(curSun[0], curSun[1], curSun[2]).normalize();
      earthUniforms.sunDir.value.copy(sunVec);
      atmosphereUniforms.sunDir.value.copy(sunVec);

      const extrudeRelief = extrudeReliefRef.current;
      const activeLayer = activeLayerRef.current;
      earthUniforms.uDataFocusFactor.value = THREE.MathUtils.lerp(
        earthUniforms.uDataFocusFactor.value,
        (extrudeRelief || activeLayer !== 'base') ? 1.0 : 0.0,
        0.05
      );

      if (troposphereGroupRef.current) {
        const expScale = 1.0 + (explodeAmountRef.current ?? 0) * 0.08;
        troposphereGroupRef.current.scale.set(expScale, expScale, expScale);
      }

      if (dipoleMaterialsRef.current.length > 0) {
        for (const mat of dipoleMaterialsRef.current) {
          if (mat.uniforms?.uTime) {
            mat.uniforms.uTime.value = elapsed;
          }
        }
      }

      if (subBasinMaskGroupRef.current?.children.length) {
        const pulse = 0.75 + 0.25 * Math.sin(elapsed * 4.0);
        for (const child of subBasinMaskGroupRef.current.children) {
          const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
          if (mat) mat.opacity = pulse;
        }
      }

      const batched = batchedBasinsRef.current;
      if (batched) {
        const hlId = highlightedBasinIdRef.current;
        const hlIdx = hlId ? (batched.basinIdToIndex.get(hlId) ?? -1) : -1;
        const hlPulse = 0.5 + 0.5 * Math.sin(elapsed * 7.0);
        batched.fillMat.uniforms.uHighlightIdx.value = hlIdx;
        batched.fillMat.uniforms.uHighlightPulse.value = hlPulse;
        batched.lineMat.uniforms.uHighlightIdx.value = hlIdx;
        batched.lineMat.uniforms.uHighlightPulse.value = hlPulse;
      }

      // Wind advection
      const field = windFieldRef.current;
      if (showWindRef.current && field && windLines.visible) {
        for (let p = 0; p < NUM_PARTICLES; p++) {
          const baseOffset = p * TRAIL_LEN;
          for (let k = TRAIL_LEN - 1; k >= 1; k--) {
            const destIdx = (baseOffset + k) * 3;
            const srcIdx = (baseOffset + k - 1) * 3;
            positionsBuffer[destIdx] = positionsBuffer[srcIdx];
            positionsBuffer[destIdx + 1] = positionsBuffer[srcIdx + 1];
            positionsBuffer[destIdx + 2] = positionsBuffer[srcIdx + 2];
          }

          let lat = particleLats[p];
          let lon = particleLons[p];
          sampleWind(field, lat, lon, uvScratch);
          const speed = Math.sqrt(uvScratch[0] * uvScratch[0] + uvScratch[1] * uvScratch[1]);

          advectLatLon(lat, lon, uvScratch[0], uvScratch[1], simSeconds, advectScratch);
          lat = advectScratch[0];
          lon = advectScratch[1];
          particleLats[p] = lat;
          particleLons[p] = lon;

          latLonToVector3Into(lat, lon, 1.008, posScratch, 0);
          const headIdx = baseOffset * 3;
          positionsBuffer[headIdx] = posScratch[0];
          positionsBuffer[headIdx + 1] = posScratch[1];
          positionsBuffer[headIdx + 2] = posScratch[2];

          const speedRatio = Math.min(1.0, speed / 26.0);
          for (let k = 0; k < TRAIL_LEN; k++) {
            const t = 1.0 - k / (TRAIL_LEN - 1);
            const brightness = t * t;
            const colIdx = (baseOffset + k) * 4;
            colorsBuffer[colIdx] = 1.0 * brightness;
            colorsBuffer[colIdx + 1] = (0.55 + 0.40 * speedRatio) * brightness;
            colorsBuffer[colIdx + 2] = (0.15 + 0.50 * speedRatio) * brightness;
            colorsBuffer[colIdx + 3] = brightness * 0.95;
          }

          particleAges[p]++;
          if (particleAges[p] >= particleMaxAges[p] || Math.abs(lat) > 88) {
            const newLat = (Math.asin(2 * Math.random() - 1) * 180) / Math.PI;
            const newLon = Math.random() * 360 - 180;
            particleLats[p] = newLat;
            particleLons[p] = newLon;
            particleAges[p] = 0;
            particleMaxAges[p] = 120 + Math.floor(Math.random() * 160);

            latLonToVector3Into(newLat, newLon, 1.008, posScratch, 0);
            for (let k = 0; k < TRAIL_LEN; k++) {
              const off = (baseOffset + k) * 3;
              positionsBuffer[off] = posScratch[0];
              positionsBuffer[off + 1] = posScratch[1];
              positionsBuffer[off + 2] = posScratch[2];
            }
          }
        }
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
      }

      renderer.render(scene, camera);
    };

    const startLoop = () => {
      if (!shouldRun() || animId !== null) return;
      lastFrameTime = performance.now();
      animId = requestAnimationFrame(animate);
    };

    const syncAnimLoop = () => {
      if (shouldRun()) {
        startLoop();
      } else {
        stopLoop();
      }
    };
    syncAnimLoopRef.current = syncAnimLoop;

    const handleVisibilityChange = () => {
      syncAnimLoop();
    };
    const handleControlsChange = () => {
      if (animId === null) {
        renderOnce();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    controls.addEventListener('change', handleControlsChange);

    if (shouldRun()) {
      startLoop();
    } else {
      const curSun = sunDirection(new Date(timestampRef.current));
      sunVec.set(curSun[0], curSun[1], curSun[2]).normalize();
      earthUniforms.sunDir.value.copy(sunVec);
      atmosphereUniforms.sunDir.value.copy(sunVec);
      renderOnce();
    }

    // Raycasting & AOI Lasso Mouse Events
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const updateAOILassoGeometry = (minLng: number, minLat: number, maxLng: number, maxLat: number) => {
      const group = aoiLassoGroupRef.current;
      if (!group) return;

      while (group.children.length > 0) {
        const c = group.children[0] as any;
        group.remove(c);
        c.geometry?.dispose();
        c.material?.dispose();
      }

      const rBox = 1.004;
      const rBorder = 1.0045;
      const steps = 16;
      const ptsTop: THREE.Vector3[] = [];
      const ptsRight: THREE.Vector3[] = [];
      const ptsBottom: THREE.Vector3[] = [];
      const ptsLeft: THREE.Vector3[] = [];

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const lon = minLng + t * (maxLng - minLng);
        const p = latLonToVector3(maxLat, lon, rBorder);
        ptsTop.push(new THREE.Vector3(...p));
      }
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const lat = maxLat - t * (maxLat - minLat);
        const p = latLonToVector3(lat, maxLng, rBorder);
        ptsRight.push(new THREE.Vector3(...p));
      }
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const lon = maxLng - t * (maxLng - minLng);
        const p = latLonToVector3(minLat, lon, rBorder);
        ptsBottom.push(new THREE.Vector3(...p));
      }
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const lat = minLat + t * (maxLat - minLat);
        const p = latLonToVector3(lat, minLng, rBorder);
        ptsLeft.push(new THREE.Vector3(...p));
      }

      const loopPoints = [...ptsTop, ...ptsRight, ...ptsBottom, ...ptsLeft];
      const lineGeo = new THREE.BufferGeometry().setFromPoints(loopPoints);
      const lineMat = new THREE.LineBasicMaterial({ color: 0x3b82f6, linewidth: 2, transparent: true, opacity: 0.95 });
      const borderLine = new THREE.LineLoop(lineGeo, lineMat);
      group.add(borderLine);

      // Translucent Blue Box Fill
      const meshVertices: number[] = [];
      const gridSteps = 12;
      for (let i = 0; i < gridSteps; i++) {
        for (let j = 0; j < gridSteps; j++) {
          const u0 = minLng + (i / gridSteps) * (maxLng - minLng);
          const u1 = minLng + ((i + 1) / gridSteps) * (maxLng - minLng);
          const v0 = minLat + (j / gridSteps) * (maxLat - minLat);
          const v1 = minLat + ((j + 1) / gridSteps) * (maxLat - minLat);

          const p00 = latLonToVector3(v0, u0, rBox);
          const p10 = latLonToVector3(v0, u1, rBox);
          const p11 = latLonToVector3(v1, u1, rBox);
          const p01 = latLonToVector3(v1, u0, rBox);

          meshVertices.push(...p00, ...p10, ...p11);
          meshVertices.push(...p00, ...p11, ...p01);
        }
      }
      const fillGeo = new THREE.BufferGeometry();
      fillGeo.setAttribute('position', new THREE.Float32BufferAttribute(meshVertices, 3));
      fillGeo.computeVertexNormals();
      const fillMat = new THREE.MeshBasicMaterial({
        color: 0x3b82f6,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const fillMesh = new THREE.Mesh(fillGeo, fillMat);
      group.add(fillMesh);
    };

    const handlePointerDown = (e: MouseEvent) => {
      downPos = { x: e.clientX, y: e.clientY };

      if (modeRef.current === 'GIS' && e.button === 0) {
        controls.enabled = false;
        isDraggingAOIRef.current = true;
        aoiStartScreenPosRef.current = { x: e.clientX, y: e.clientY };

        if (dragBoxRef.current) {
          const rect = renderer.domElement.getBoundingClientRect();
          const startX = e.clientX - rect.left;
          const startY = e.clientY - rect.top;
          dragBoxRef.current.style.display = 'block';
          dragBoxRef.current.style.left = `${startX}px`;
          dragBoxRef.current.style.top = `${startY}px`;
          dragBoxRef.current.style.width = '0px';
          dragBoxRef.current.style.height = '0px';
        }
      }
    };

    const handlePointerMove = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      // Handle active AOI Drag in GIS mode
      if (isDraggingAOIRef.current && aoiStartScreenPosRef.current) {
        const start = aoiStartScreenPosRef.current;
        const startX = start.x - rect.left;
        const startY = start.y - rect.top;
        const curX = e.clientX - rect.left;
        const curY = e.clientY - rect.top;

        const minX = Math.min(startX, curX);
        const minY = Math.min(startY, curY);
        const w = Math.abs(curX - startX);
        const h = Math.abs(curY - startY);

        if (dragBoxRef.current) {
          dragBoxRef.current.style.display = 'block';
          dragBoxRef.current.style.left = `${minX}px`;
          dragBoxRef.current.style.top = `${minY}px`;
          dragBoxRef.current.style.width = `${w}px`;
          dragBoxRef.current.style.height = `${h}px`;
        }
        return;
      }

      // Check EONET sprites hover
      raycaster.setFromCamera(mouse, camera);
      const spriteHits = raycaster.intersectObjects(eonetSpritesRef.current.map((s) => s.sprite));
      if (spriteHits.length > 0) {
        renderer.domElement.style.cursor = 'pointer';
        return;
      }

      const batched = batchedBasinsRef.current;
      if (batched) {
        const intersects = raycaster.intersectObject(batched.mesh, false);
        if (intersects.length > 0) {
          const faceIdx = intersects[0].faceIndex;
          if (faceIdx != null && faceIdx >= 0 && faceIdx < batched.triBasinIndex.length) {
            const feature = batched.features[batched.triBasinIndex[faceIdx]];
            if (feature) {
              onHoverBasinRef.current?.(feature, e.clientX, e.clientY);
              renderer.domElement.style.cursor = 'pointer';
              return;
            }
          }
        }
      }
      onHoverBasinRef.current?.(null);
      renderer.domElement.style.cursor = modeRef.current === 'GIS' ? 'crosshair' : 'grab';
    };

    const handlePointerUp = (e: MouseEvent) => {
      if (isDraggingAOIRef.current && aoiStartScreenPosRef.current) {
        isDraggingAOIRef.current = false;
        controls.enabled = true;

        if (dragBoxRef.current) {
          dragBoxRef.current.style.display = 'none';
        }

        const start = aoiStartScreenPosRef.current;
        aoiStartScreenPosRef.current = null;

        const rect = renderer.domElement.getBoundingClientRect();
        const startX = start.x - rect.left;
        const startY = start.y - rect.top;
        const endX = e.clientX - rect.left;
        const endY = e.clientY - rect.top;

        const minX = Math.min(startX, endX);
        const maxX = Math.max(startX, endX);
        const minY = Math.min(startY, endY);
        const maxY = Math.max(startY, endY);

        const boxWidth = maxX - minX;
        const boxHeight = maxY - minY;

        if (boxWidth > 5 || boxHeight > 5) {
          const allFeatures = (basinsGeoJsonRef.current?.features || []) as BasinFeature[];
          const selected = getBasinsInScreenBox(
            allFeatures,
            { minX, minY, maxX, maxY },
            camera,
            rect.width,
            rect.height
          );

          let minLng = Infinity;
          let maxLng = -Infinity;
          let minLat = Infinity;
          let maxLat = -Infinity;
          let hasBounds = false;

          if (selected.length > 0) {
            for (const b of selected) {
              const rings: number[][][] = [];
              if (b.geometry?.type === 'Polygon') {
                rings.push(b.geometry.coordinates[0]);
              } else if (b.geometry?.type === 'MultiPolygon') {
                for (const poly of b.geometry.coordinates) {
                  if (poly.length > 0) rings.push(poly[0]);
                }
              }
              if (rings.length > 0) {
                for (const ring of rings) {
                  for (const [lng, lat] of ring) {
                    if (lng < minLng) minLng = lng;
                    if (lng > maxLng) maxLng = lng;
                    if (lat < minLat) minLat = lat;
                    if (lat > maxLat) maxLat = lat;
                  }
                }
              } else {
                const [cLng, cLat] = b.properties.centroid;
                if (cLng < minLng) minLng = cLng;
                if (cLng > maxLng) maxLng = cLng;
                if (cLat < minLat) minLat = cLat;
                if (cLat > maxLat) maxLat = cLat;
              }
            }
            hasBounds = true;
          } else if (earthMeshRef.current) {
            // Raycast bounds if no basins matched
            const p1 = new THREE.Vector2((startX / rect.width) * 2 - 1, -(startY / rect.height) * 2 + 1);
            const p2 = new THREE.Vector2((endX / rect.width) * 2 - 1, -(endY / rect.height) * 2 + 1);
            raycaster.setFromCamera(p1, camera);
            const hit1 = raycaster.intersectObject(earthMeshRef.current, false);
            raycaster.setFromCamera(p2, camera);
            const hit2 = raycaster.intersectObject(earthMeshRef.current, false);

            if (hit1.length > 0 && hit2.length > 0) {
              const geo1 = vector3ToLatLon(hit1[0].point.x, hit1[0].point.y, hit1[0].point.z);
              const geo2 = vector3ToLatLon(hit2[0].point.x, hit2[0].point.y, hit2[0].point.z);
              minLng = Math.min(geo1.lon, geo2.lon);
              maxLng = Math.max(geo1.lon, geo2.lon);
              minLat = Math.min(geo1.lat, geo2.lat);
              maxLat = Math.max(geo1.lat, geo2.lat);
              hasBounds = true;
            }
          }

          if (hasBounds) {
            // Calculate spherical surface area in km² (R = 6371 km)
            const DEG2RAD = Math.PI / 180;
            const R = 6371.0;
            const dLonRad = Math.abs((maxLng - minLng) * DEG2RAD);
            const lat1Rad = minLat * DEG2RAD;
            const lat2Rad = maxLat * DEG2RAD;
            const areaKm2 = Math.round(R * R * dLonRad * Math.abs(Math.sin(lat2Rad) - Math.sin(lat1Rad)));

            updateAOILassoGeometry(minLng, minLat, maxLng, maxLat);

            onSelectAOIRef.current?.({
              bounds: [minLng, minLat, maxLng, maxLat],
              areaKm2,
              intersectingBasins: selected,
            });
          }
        }
        return;
      }
    };

    const handleClick = (e: MouseEvent) => {
      const dx = e.clientX - downPos.x;
      const dy = e.clientY - downPos.y;
      if (Math.hypot(dx, dy) > 6) return;

      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);

      // Check EONET pins first
      const spriteHits = raycaster.intersectObjects(eonetSpritesRef.current.map((s) => s.sprite));
      if (spriteHits.length > 0) {
        const found = eonetSpritesRef.current.find((s) => s.sprite === spriteHits[0].object);
        if (found) {
          onSelectEONETEventRef.current?.(found.event);
          return;
        }
      }

      const batched = batchedBasinsRef.current;
      if (batched) {
        const basinIntersects = raycaster.intersectObject(batched.mesh, false);
        if (basinIntersects.length > 0) {
          const faceIdx = basinIntersects[0].faceIndex;
          const feature =
            faceIdx != null && faceIdx >= 0 && faceIdx < batched.triBasinIndex.length
              ? batched.features[batched.triBasinIndex[faceIdx]]
              : undefined;
          if (feature) {
            if (e.shiftKey) {
              const allFeatures = (basinsGeoJsonRef.current?.features || []) as BasinFeature[];
              const currentSelected =
                allFeatures.find((b) => b.properties.basin_id === selectedBasinIdRef.current) ||
                compareDataRef.current?.regionA;
              if (currentSelected && currentSelected.properties.basin_id !== feature.properties.basin_id) {
                onCompareCustomBasinsRef.current?.(currentSelected, feature);
                return;
              }
            }
            onSelectBasinRef.current?.(feature);
            return;
          }
        }
      }

      // No basin hit -> raycast onto the Earth sphere for probe point
      if (earthMeshRef.current && modeRef.current !== 'GIS') {
        const earthIntersects = raycaster.intersectObject(earthMeshRef.current, false);
        if (earthIntersects.length > 0) {
          const pt = earthIntersects[0].point;
          const { lat, lon } = vector3ToLatLon(pt.x, pt.y, pt.z);

          let windSpeed = 0;
          let windAzimuth = 0;
          const field = windFieldRef.current;
          if (field) {
            const uv = [0, 0];
            sampleWind(field, lat, lon, uv);
            const u = uv[0];
            const v = uv[1];
            windSpeed = Math.sqrt(u * u + v * v);
            windAzimuth = (Math.atan2(u, v) * (180 / Math.PI) + 360) % 360;
          }

          const allFeatures = (basinsGeoJsonRef.current?.features || []) as BasinFeature[];
          const nearest = findNearestBasin(lat, lon, allFeatures);

          onProbePointRef.current?.({
            lat: +lat.toFixed(4),
            lon: +lon.toFixed(4),
            windSpeed: +windSpeed.toFixed(2),
            windAzimuth: +windAzimuth.toFixed(1),
            nearestBasin: nearest ? nearest.basin : null,
            distanceKm: nearest ? nearest.distanceKm : 0,
            cardinal: nearest ? nearest.cardinal : '',
          });

          onSelectBasinRef.current?.(null);
          return;
        }
      }

      onSelectBasinRef.current?.(null);
    };

    renderer.domElement.addEventListener('mousedown', handlePointerDown);
    renderer.domElement.addEventListener('mousemove', handlePointerMove);
    window.addEventListener('mouseup', handlePointerUp);
    renderer.domElement.addEventListener('click', handleClick);

    const handleResize = () => {
      if (!containerRef.current) return;
      const w = containerRef.current.clientWidth;
      const h = containerRef.current.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (animId === null) {
        renderOnce();
      }
    };
    // Follow the container (not just the window) so the canvas tracks layout changes.
    const resizeObserver = new ResizeObserver(() => handleResize());
    resizeObserver.observe(container);

    return () => {
      isDisposed = true;
      stopLoop();
      syncAnimLoopRef.current = null;
      renderOnceRef.current = null;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      controls.removeEventListener('change', handleControlsChange);
      if (flyAnimIdRef.current !== null) {
        cancelAnimationFrame(flyAnimIdRef.current);
        flyAnimIdRef.current = null;
      }
      resizeObserver.disconnect();
      window.removeEventListener('mouseup', handlePointerUp);
      renderer.domElement.removeEventListener('mousedown', handlePointerDown);
      renderer.domElement.removeEventListener('mousemove', handlePointerMove);
      renderer.domElement.removeEventListener('click', handleClick);

      const ownedBaseTextures = new Set<THREE.Texture>([dayTexture, nightTexture]);
      scene.traverse((obj) => {
        const meshLike = obj as { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
        if (meshLike.geometry) {
          meshLike.geometry.dispose();
        }
        if (meshLike.material) {
          disposeMaterialAndTextures(meshLike.material, ownedBaseTextures);
        }
      });

      emptyTexture.dispose();
      if (gibsOverlayTexRef.current) {
        gibsOverlayTexRef.current.dispose();
        gibsOverlayTexRef.current = null;
      }
      if (gibsBaselineTexRef.current) {
        gibsBaselineTexRef.current.dispose();
        gibsBaselineTexRef.current = null;
      }
      for (const tex of eonetTexturesRef.current) {
        tex.dispose();
      }
      eonetTexturesRef.current = [];

      batchedBasinsRef.current = null;
      dipoleMaterialsRef.current = [];
      eonetSpritesRef.current = [];
      emptyTextureRef.current = null;
      earthUniformsRef.current = null;
      atmosphereUniformsRef.current = null;
      earthMeshRef.current = null;
      windLinesRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;

      controls.dispose();
      renderer.dispose();
      if (container && renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [baseTextures]);

  // NASA GIBS WMS overlay + Baseline Epoch texture for GPU Delta Anomaly Mode
  useEffect(() => {
    const earthUniforms = earthUniformsRef.current;
    if (!earthUniforms) return;
    let cancelled = false;

    if (typeof window !== 'undefined') {
      (window as any).__STRATUM4D_OVERLAY_LOADED__ = activeLayer === 'base' ? 'base' : false;
      (window as any).__STRATUM4D_BASELINE_LOADED__ = activeLayer === 'base' ? 'base' : false;
    }

    if (activeLayer === 'base') {
      earthUniforms.overlayStrength.value = 0.0;
      if (emptyTextureRef.current) {
        earthUniforms.overlayMap.value = emptyTextureRef.current;
        earthUniforms.baselineMap.value = emptyTextureRef.current;
      }
      if (gibsOverlayTexRef.current) {
        gibsOverlayTexRef.current.dispose();
        gibsOverlayTexRef.current = null;
      }
      if (gibsBaselineTexRef.current) {
        gibsBaselineTexRef.current.dispose();
        gibsBaselineTexRef.current = null;
      }
    } else {
      const effectiveDate = getEffectiveGibsDate(activeLayer, simulatedYear);
      const baselineDate = getEffectiveGibsDate(activeLayer, 2003);
      const currentUrl =
        activeLayer === 'AIRS_CO_500HPA'
          ? getGibsAirsCoWmsUrl(effectiveDate)
          : buildWmsSnapshotUrl(activeLayer, effectiveDate);
      const baselineUrl =
        activeLayer === 'AIRS_CO_500HPA'
          ? getGibsAirsCoWmsUrl(baselineDate)
          : buildWmsSnapshotUrl(activeLayer, baselineDate);
      const loader = new THREE.TextureLoader();

      if (currentUrl) {
        loader.load(
          currentUrl,
          (tex) => {
            if (cancelled) {
              tex.dispose();
              return;
            }
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = THREE.ClampToEdgeWrapping;
            tex.wrapT = THREE.ClampToEdgeWrapping;
            if (gibsOverlayTexRef.current && gibsOverlayTexRef.current !== tex) {
              gibsOverlayTexRef.current.dispose();
            }
            gibsOverlayTexRef.current = tex;
            earthUniforms.overlayMap.value = tex;
            earthUniforms.overlayStrength.value = 1.0;
            renderOnceRef.current?.();
            if (typeof window !== 'undefined') {
              (window as any).__STRATUM4D_OVERLAY_LOADED__ = activeLayer;
            }
          },
          undefined,
          (err) => {
            if (cancelled) return;
            console.warn(`[GIBS] Satellite tile failed to load: ${currentUrl}`, err);
            earthUniforms.overlayStrength.value = 0.0;
            if (typeof window !== 'undefined') {
              (window as any).__STRATUM4D_OVERLAY_LOADED__ = 'error';
            }
          }
        );
      }
      if (baselineUrl) {
        loader.load(
          baselineUrl,
          (baseTex) => {
            if (cancelled) {
              baseTex.dispose();
              return;
            }
            baseTex.colorSpace = THREE.SRGBColorSpace;
            baseTex.wrapS = THREE.ClampToEdgeWrapping;
            baseTex.wrapT = THREE.ClampToEdgeWrapping;
            if (gibsBaselineTexRef.current && gibsBaselineTexRef.current !== baseTex) {
              gibsBaselineTexRef.current.dispose();
            }
            gibsBaselineTexRef.current = baseTex;
            earthUniforms.baselineMap.value = baseTex;
            renderOnceRef.current?.();
            if (typeof window !== 'undefined') {
              (window as any).__STRATUM4D_BASELINE_LOADED__ = activeLayer;
            }
          },
          undefined,
          (err) => {
            if (cancelled) return;
            console.warn(`[GIBS] Baseline tile failed to load: ${baselineUrl}`, err);
            if (typeof window !== 'undefined') {
              (window as any).__STRATUM4D_BASELINE_LOADED__ = 'error';
            }
          }
        );
      }
    }
    return () => {
      cancelled = true;
    };
  }, [activeLayer, simulatedYear]);

  // Synchronize Epoch Delta Mode with Earth shader uniform
  useEffect(() => {
    if (earthUniformsRef.current?.uEpochDeltaMode) {
      earthUniformsRef.current.uEpochDeltaMode.value = epochDeltaMode ? 1.0 : 0.0;
      renderOnceRef.current?.();
    }
  }, [epochDeltaMode]);

  useEffect(() => {
    isPausedRef.current = isPaused;
    syncAnimLoopRef.current?.();
  }, [isPaused]);

  useEffect(() => {
    const batched = batchedBasinsRef.current;
    if (!batched) return;
    const hlIdx = highlightedBasinId ? (batched.basinIdToIndex.get(highlightedBasinId) ?? -1) : -1;
    batched.fillMat.uniforms.uHighlightIdx.value = hlIdx;
    batched.lineMat.uniforms.uHighlightIdx.value = hlIdx;
    if (isPausedRef.current) {
      renderOnceRef.current?.();
    }
  }, [highlightedBasinId]);

  useEffect(() => {
    if (windLinesRef.current) {
      windLinesRef.current.visible = showWind;
      if (isPausedRef.current) {
        renderOnceRef.current?.();
      }
    }
  }, [showWind]);

  // NASA EONET Hotspot Pins: 3D Billboard Sprites
  useEffect(() => {
    const group = eonetPinsGroupRef.current;
    if (!group) return;
    let cancelled = false;

    while (group.children.length > 0) {
      const c = group.children[0] as any;
      group.remove(c);
      c.geometry?.dispose();
      c.material?.map?.dispose();
      c.material?.dispose();
    }
    for (const tex of eonetTexturesRef.current) {
      tex.dispose();
    }
    eonetTexturesRef.current = [];
    eonetSpritesRef.current = [];

    // Billboard sprite canvas generators
    const createBillboardTexture = (category: string) => {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 64;
      const ctx = canvas.getContext('2d')!;

      // Glowing circular badge
      const cx = 32;
      const cy = 32;
      const r = 24;

      const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
      let strokeColor = '#f59e0b';
      let icon = '⚠️';

      if (category === 'wildfires' || category === 'Wildfires') {
        grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
        grad.addColorStop(0.4, 'rgba(239, 68, 68, 0.95)');
        grad.addColorStop(1, 'rgba(185, 28, 28, 0.2)');
        strokeColor = '#ef4444';
        icon = '🔥';
      } else if (category === 'dustHaze' || category === 'Dust and Haze') {
        grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
        grad.addColorStop(0.4, 'rgba(217, 119, 6, 0.95)');
        grad.addColorStop(1, 'rgba(120, 53, 15, 0.2)');
        strokeColor = '#f59e0b';
        icon = '🌫️';
      } else {
        grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
        grad.addColorStop(0.4, 'rgba(245, 158, 11, 0.95)');
        grad.addColorStop(1, 'rgba(180, 83, 9, 0.2)');
        strokeColor = '#f59e0b';
        icon = '⚠️';
      }

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      // Outer ring
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = strokeColor;
      ctx.stroke();

      // Emoji/Symbol icon
      ctx.font = '22px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(icon, cx, cy + 1);

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    const textureMap = new Map<string, THREE.CanvasTexture>();
    const getTextureForCategory = (cat: string) => {
      if (!textureMap.has(cat)) {
        const tex = createBillboardTexture(cat);
        textureMap.set(cat, tex);
        eonetTexturesRef.current.push(tex);
      }
      return textureMap.get(cat)!;
    };

    fetchActiveEONETEvents().then((events) => {
      if (cancelled) return;
      for (const ev of events) {
        const catKey = ev.categoryId || ev.category;
        const tex = getTextureForCategory(catKey);
        const mat = new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(mat);
        const pos = latLonToVector3(ev.coordinates[1], ev.coordinates[0], 1.025);
        sprite.position.set(...pos);
        sprite.scale.set(0.045, 0.045, 0.045);
        group.add(sprite);

        eonetSpritesRef.current.push({ sprite, event: ev });
      }
    });

    return () => {
      cancelled = true;
      while (group.children.length > 0) {
        const c = group.children[0] as any;
        group.remove(c);
        c.geometry?.dispose();
        c.material?.map?.dispose();
        c.material?.dispose();
      }
      for (const tex of eonetTexturesRef.current) {
        tex.dispose();
      }
      eonetTexturesRef.current = [];
      eonetSpritesRef.current = [];
    };
  }, [baseTextures]);

  // Clipped Sub-Basin Anomaly Masks
  useEffect(() => {
    const group = subBasinMaskGroupRef.current;
    if (!group || !basinsGeoJson) return;

    while (group.children.length > 0) {
      const c = group.children[0] as any;
      group.remove(c);
      c.geometry?.dispose();
      c.material?.dispose();
    }

    if (mode !== 'REMOTE_SENSING' || !selectedBasinId) return;

    const features = basinsGeoJson.features as BasinFeature[];
    const target = features.find((b) => b.properties.basin_id === selectedBasinId);
    if (!target) return;

    const rings: number[][][] = [];
    if (target.geometry.type === 'Polygon') {
      rings.push(target.geometry.coordinates[0]);
    } else if (target.geometry.type === 'MultiPolygon') {
      for (const poly of target.geometry.coordinates) {
        if (poly.length > 0) rings.push(poly[0]);
      }
    }

    const rMask = 1.0035;
    const gridStep = 0.5; // 0.5 degree grid resolution
    const maskVertices: number[] = [];

    for (const ring of rings) {
      let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
      for (const pt of ring) {
        if (pt[0] < minLon) minLon = pt[0];
        if (pt[0] > maxLon) maxLon = pt[0];
        if (pt[1] < minLat) minLat = pt[1];
        if (pt[1] > maxLat) maxLat = pt[1];
      }

      const absSlope = Math.abs(target.properties.theil_sen_slope);

      for (let lat = minLat; lat <= maxLat; lat += gridStep) {
        for (let lon = minLon; lon <= maxLon; lon += gridStep) {
          const center: [number, number] = [lon + gridStep / 2, lat + gridStep / 2];
          if (isPointInPoly(center, ring) && absSlope > 0.8) {
            const p0 = latLonToVector3(lat, lon, rMask);
            const p1 = latLonToVector3(lat, lon + gridStep * 0.85, rMask);
            const p2 = latLonToVector3(lat + gridStep * 0.85, lon + gridStep * 0.85, rMask);
            const p3 = latLonToVector3(lat + gridStep * 0.85, lon, rMask);

            maskVertices.push(...p0, ...p1, ...p2);
            maskVertices.push(...p0, ...p2, ...p3);
          }
        }
      }
    }

    if (maskVertices.length > 0) {
      const maskGeo = new THREE.BufferGeometry();
      maskGeo.setAttribute('position', new THREE.Float32BufferAttribute(maskVertices, 3));
      maskGeo.computeVertexNormals();

      const isDepleting = (target.properties?.theil_sen_slope ?? 0) < 0;
      const maskMat = new THREE.MeshBasicMaterial({
        color: isDepleting ? 0xff4d30 : 0x2563eb,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const maskMesh = new THREE.Mesh(maskGeo, maskMat);
      group.add(maskMesh);
    }
  }, [mode, selectedBasinId, basinsGeoJson]);

  // Synchronize AOI selection visual box when aoiSelection changes from parent
  useEffect(() => {
    const group = aoiLassoGroupRef.current;
    if (!group) return;

    if (!aoiSelection) {
      while (group.children.length > 0) {
        const c = group.children[0] as any;
        group.remove(c);
        c.geometry?.dispose();
        c.material?.dispose();
      }
    }
  }, [aoiSelection]);

  useEffect(() => {
    const scene = sceneRef.current;
    const stippleGroup = stipplingGroupRef.current;
    const currentGeoJson = basinsGeoJsonRef.current;
    if (!scene || !currentGeoJson) return;

    const prevBatched = batchedBasinsRef.current;
    if (prevBatched) {
      scene.remove(prevBatched.mesh);
      scene.remove(prevBatched.lines);
      prevBatched.fillGeo.dispose();
      prevBatched.lineGeo.dispose();
      prevBatched.fillMat.dispose();
      prevBatched.lineMat.dispose();
      prevBatched.colorTex.dispose();
      prevBatched.stateTex.dispose();
      batchedBasinsRef.current = null;
    }

    if (stippleGroup) {
      while (stippleGroup.children.length > 0) {
        const child = stippleGroup.children[0] as any;
        stippleGroup.remove(child);
        child.geometry?.dispose();
        child.material?.dispose();
      }
    }

    const features = currentGeoJson.features as BasinFeature[];
    if (features.length === 0) return;

    const positions: number[] = [];
    const normals: number[] = [];
    const fillBasinIndices: number[] = [];
    const triBasinIndex: number[] = [];
    const linePositions: number[] = [];
    const lineBasinIndices: number[] = [];
    const basinIdToIndex = new Map<string, number>();

    for (let basinIdx = 0; basinIdx < features.length; basinIdx++) {
      const basin = features[basinIdx];
      basinIdToIndex.set(basin.properties.basin_id, basinIdx);

      const absSlope = Math.abs(basin.properties.theil_sen_slope ?? 0);
      const baseReliefOffset = extrudeRelief ? Math.min(0.08, absSlope * 0.015) : 0;
      const rPoly = 1.002 + baseReliefOffset;
      const rLine = 1.0025 + baseReliefOffset;

      const rings: number[][][] = [];
      if (basin.geometry.type === 'Polygon') {
        rings.push(basin.geometry.coordinates[0]);
      } else if (basin.geometry.type === 'MultiPolygon') {
        for (const poly of basin.geometry.coordinates) {
          if (poly.length > 0) rings.push(poly[0]);
        }
      }

      for (const ring of rings) {
        if (!ring || ring.length < 3) continue;

        const pts2d = ring.slice(0, ring.length - 1).map((pt) => new THREE.Vector2(pt[0], pt[1]));
        const faces = THREE.ShapeUtils.triangulateShape(pts2d, []);

        for (const [i0, i1, i2] of faces) {
          const v0 = latLonToUnitVector3(pts2d[i0].y, pts2d[i0].x);
          const v1 = latLonToUnitVector3(pts2d[i1].y, pts2d[i1].x);
          const v2 = latLonToUnitVector3(pts2d[i2].y, pts2d[i2].x);

          const subDepth = basin.properties.is_flagship ? 3 : 2;
          const subVerts = subdivideSphericalTriangle(v0, v1, v2, 0.043633, subDepth);
          for (let i = 0; i < subVerts.length; i++) {
            const v = subVerts[i];
            positions.push(v[0] * rPoly, v[1] * rPoly, v[2] * rPoly);
            normals.push(v[0], v[1], v[2]);
            fillBasinIndices.push(basinIdx);
            if (i % 3 === 2) {
              triBasinIndex.push(basinIdx);
            }
          }
        }

        if (extrudeRelief && baseReliefOffset > 0.0005) {
          const rBase = 1.0015;
          for (let i = 0; i < ring.length - 1; i++) {
            const ptA = ring[i];
            const ptB = ring[i + 1];
            const uA = latLonToUnitVector3(ptA[1], ptA[0]);
            const uB = latLonToUnitVector3(ptB[1], ptB[0]);

            const dot = Math.max(-1, Math.min(1, uA[0] * uB[0] + uA[1] * uB[1] + uA[2] * uB[2]));
            const angDist = Math.acos(dot);
            const numSteps = Math.max(1, Math.ceil(angDist / 0.043633));

            for (let s = 0; s < numSteps; s++) {
              const tA = s / numSteps;
              const tB = (s + 1) / numSteps;
              const subA = slerpUnitVectors(uA, uB, tA);
              const subB = slerpUnitVectors(uA, uB, tB);

              const b0x = subA[0] * rBase, b0y = subA[1] * rBase, b0z = subA[2] * rBase;
              const b1x = subB[0] * rBase, b1y = subB[1] * rBase, b1z = subB[2] * rBase;
              const t0x = subA[0] * rPoly, t0y = subA[1] * rPoly, t0z = subA[2] * rPoly;
              const t1x = subB[0] * rPoly, t1y = subB[1] * rPoly, t1z = subB[2] * rPoly;

              positions.push(b0x, b0y, b0z, t0x, t0y, t0z, t1x, t1y, t1z);
              normals.push(subA[0], subA[1], subA[2], subA[0], subA[1], subA[2], subB[0], subB[1], subB[2]);
              fillBasinIndices.push(basinIdx, basinIdx, basinIdx);
              triBasinIndex.push(basinIdx);

              positions.push(b0x, b0y, b0z, t1x, t1y, t1z, b1x, b1y, b1z);
              normals.push(subA[0], subA[1], subA[2], subB[0], subB[1], subB[2], subB[0], subB[1], subB[2]);
              fillBasinIndices.push(basinIdx, basinIdx, basinIdx);
              triBasinIndex.push(basinIdx);
            }
          }
        }

        for (let i = 0; i < ring.length - 1; i++) {
          const p0 = latLonToVector3(ring[i][1], ring[i][0], rLine);
          const p1 = latLonToVector3(ring[i + 1][1], ring[i + 1][0], rLine);
          linePositions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
          lineBasinIndices.push(basinIdx, basinIdx);
        }
        const first = ring[0];
        const last = ring[ring.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) {
          const pLast = latLonToVector3(last[1], last[0], rLine);
          const pFirst = latLonToVector3(first[1], first[0], rLine);
          linePositions.push(pLast[0], pLast[1], pLast[2], pFirst[0], pFirst[1], pFirst[2]);
          lineBasinIndices.push(basinIdx, basinIdx);
        }
      }
    }

    const texWidth = nextPowerOfTwo(features.length);
    const colorData = new Uint8Array(texWidth * 4);
    const stateData = new Uint8Array(texWidth * 4);

    const colorTex = new THREE.DataTexture(colorData, texWidth, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    colorTex.minFilter = THREE.NearestFilter;
    colorTex.magFilter = THREE.NearestFilter;
    colorTex.generateMipmaps = false;
    colorTex.wrapS = THREE.ClampToEdgeWrapping;
    colorTex.wrapT = THREE.ClampToEdgeWrapping;
    colorTex.flipY = false;
    colorTex.colorSpace = THREE.SRGBColorSpace;
    colorTex.needsUpdate = true;

    const stateTex = new THREE.DataTexture(stateData, texWidth, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    stateTex.minFilter = THREE.NearestFilter;
    stateTex.magFilter = THREE.NearestFilter;
    stateTex.generateMipmaps = false;
    stateTex.wrapS = THREE.ClampToEdgeWrapping;
    stateTex.wrapT = THREE.ClampToEdgeWrapping;
    stateTex.flipY = false;
    stateTex.colorSpace = THREE.NoColorSpace;
    stateTex.needsUpdate = true;

    const fillGeo = new THREE.BufferGeometry();
    fillGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    fillGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    fillGeo.setAttribute('aBasinIdx', new THREE.Float32BufferAttribute(fillBasinIndices, 1));

    const fillMat = new THREE.ShaderMaterial({
      vertexShader: BATCHED_BASIN_VERTEX,
      fragmentShader: BATCHED_BASIN_FRAGMENT,
      uniforms: {
        uColorTex: { value: colorTex },
        uStateTex: { value: stateTex },
        uTexWidth: { value: texWidth },
        uReliefActive: { value: extrudeRelief ? 1.0 : 0.0 },
        uSignificanceLock: { value: significanceLockRef.current ? 1.0 : 0.0 },
        uCategoricalMode: { value: mapModeRef.current === 'trend' ? 0.0 : 1.0 },
        uHighlightIdx: { value: highlightedBasinIdRef.current ? (basinIdToIndex.get(highlightedBasinIdRef.current) ?? -1) : -1 },
        uHighlightPulse: { value: 0.5 },
        uHighlightColor: { value: new THREE.Color(0x38bdf8) },
      },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
    });

    const mesh = new THREE.Mesh(fillGeo, fillMat);
    mesh.renderOrder = 1;
    scene.add(mesh);

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    lineGeo.setAttribute('aBasinIdx', new THREE.Float32BufferAttribute(lineBasinIndices, 1));

    const lineMat = new THREE.ShaderMaterial({
      vertexShader: BATCHED_BORDER_VERTEX,
      fragmentShader: BATCHED_BORDER_FRAGMENT,
      uniforms: {
        uStateTex: { value: stateTex },
        uTexWidth: { value: texWidth },
        uReliefActive: { value: extrudeRelief ? 1.0 : 0.0 },
        uSignificanceLock: { value: significanceLockRef.current ? 1.0 : 0.0 },
        uCategoricalMode: { value: mapModeRef.current === 'trend' ? 0.0 : 1.0 },
        uHighlightIdx: { value: highlightedBasinIdRef.current ? (basinIdToIndex.get(highlightedBasinIdRef.current) ?? -1) : -1 },
        uHighlightPulse: { value: 0.5 },
        uHighlightColor: { value: new THREE.Color(0x38bdf8) },
        uDisputedColor: { value: new THREE.Color(0xeab532) },
        uFilteredColor: { value: new THREE.Color(0x475569) },
        uMutedColor: { value: new THREE.Color(0x64748b) },
      },
      transparent: true,
      depthWrite: false,
    });

    const lines = new THREE.LineSegments(lineGeo, lineMat);
    lines.renderOrder = 2;
    scene.add(lines);

    batchedBasinsRef.current = {
      mesh,
      lines,
      fillGeo,
      lineGeo,
      fillMat,
      lineMat,
      colorTex,
      stateTex,
      colorData,
      stateData,
      texWidth,
      features,
      basinIdToIndex,
      triBasinIndex,
    };

    syncBasinTexturesRef.current?.();
  }, [basinsGeometryKey, extrudeRelief, baseTextures]);

  useEffect(() => {
    const batched = batchedBasinsRef.current;
    if (!allBasins || allBasins.length === 0 || !batched) return;
    const byId = new Map(allBasins.map((b) => [b.properties.basin_id, b]));
    for (let i = 0; i < batched.features.length; i++) {
      const updated = byId.get(batched.features[i].properties.basin_id);
      if (updated) {
        batched.features[i] = updated;
      }
    }
  }, [allBasins]);

  useEffect(() => {
    const syncBasinTextures = () => {
      const batched = batchedBasinsRef.current;
      if (!batched) return;

      const curYear = simulatedYearRef.current;
      const curConfidence = confidenceFilterRef.current;
      const curVar = activeVariableRef.current;
      const curEarthClass = selectedEarthClassRef.current;
      const curSelectedId = selectedBasinIdRef.current;
      const curSigLock = significanceLockRef.current;
      const curRelief = extrudeReliefRef.current;
      const curExplode = explodeAmountRef.current;
      const curMode = mapModeRef.current;
      const curEofModes = eofModesRef.current;
      const curTripleCenter = tripleCenterDataRef.current;
      const curDiags = modelDiagnosticsRef.current;

      const yearFactor = Math.max(0.3, Math.min(1.8, (curYear - 2002) / 24.0));
      const explodeOffset = (curExplode || 0) * 0.06;
      const isCategorical = curMode !== 'trend';
      const { colorData, stateData, features, colorTex, stateTex, fillMat, lineMat, mesh, lines } = batched;
      const rgbScratch = { r: 0, g: 0, b: 0 };

      for (let i = 0; i < features.length; i++) {
        const basin = features[i];
        const isSelected = basin.properties.basin_id === curSelectedId;
        const { color: basinColor, opacity: basinOpacity, isInconclusive, isHatched } = getBasinColorForMode(
          basin,
          isSelected,
          curConfidence,
          curVar,
          curYear,
          curEarthClass,
          curMode,
          curDiags,
          curEofModes,
          curTripleCenter
        );

        const matchesClass = !curEarthClass || matchesEarthClassOrArchetype(basin, curEarthClass);
        const isDisputed = isBasinDisputed(basin);
        const hasVarData = curVar === 'tws' || Boolean(basin.properties.var_stats?.[curVar]);
        const isFilteredOut = isCategorical
          ? !matchesClass || (curConfidence === 'disputed' && !isDisputed)
          : !matchesClass || curConfidence !== 'all' || !hasVarData;

        const isSig = isCategorical
          ? !isInconclusive
          : curVar === 'tws'
          ? Boolean(basin.properties.significant && basin.properties.p_value_fdr < 0.05 && !isInconclusive)
          : (() => {
              const vs = basin.properties.var_stats?.[curVar];
              return Boolean(vs && vs.significant && (vs.q_fdr ?? vs.p_hr) < 0.05 && !isInconclusive);
            })();

        const isDisputedBorder = matchesClass && curConfidence === 'disputed' && isDisputed;
        const flags =
          (isSig ? 1 : 0) |
          (isDisputed ? 2 : 0) |
          (isFilteredOut ? 4 : 0) |
          (isDisputedBorder ? 8 : 0);

        const absSlope = Math.abs(basin.properties.theil_sen_slope ?? 0);
        const dynamicReliefDelta = curRelief
          ? Math.max(-0.04, Math.min(0.08, absSlope * 0.015 * yearFactor) - Math.min(0.08, absSlope * 0.015))
          : 0;
        const reliefByte = Math.round(THREE.MathUtils.clamp((dynamicReliefDelta + 0.04) / 0.12, 0, 1) * 255);

        basinColor.getRGB(rgbScratch, THREE.SRGBColorSpace);
        const o = i * 4;
        colorData[o] = Math.round(THREE.MathUtils.clamp(rgbScratch.r, 0, 1) * 255);
        colorData[o + 1] = Math.round(THREE.MathUtils.clamp(rgbScratch.g, 0, 1) * 255);
        colorData[o + 2] = Math.round(THREE.MathUtils.clamp(rgbScratch.b, 0, 1) * 255);
        colorData[o + 3] = Math.round(THREE.MathUtils.clamp(basinOpacity, 0, 1) * 255);

        stateData[o] = reliefByte;
        stateData[o + 1] = isHatched ? 255 : 0;
        stateData[o + 2] = isSelected ? 255 : 0;
        stateData[o + 3] = flags;
      }

      colorTex.needsUpdate = true;
      stateTex.needsUpdate = true;

      fillMat.uniforms.uReliefActive.value = curRelief ? 1.0 : 0.0;
      fillMat.uniforms.uSignificanceLock.value = curSigLock ? 1.0 : 0.0;
      fillMat.uniforms.uCategoricalMode.value = isCategorical ? 1.0 : 0.0;
      lineMat.uniforms.uReliefActive.value = curRelief ? 1.0 : 0.0;
      lineMat.uniforms.uSignificanceLock.value = curSigLock ? 1.0 : 0.0;
      lineMat.uniforms.uCategoricalMode.value = isCategorical ? 1.0 : 0.0;

      const radialScale = 1.0 + explodeOffset;
      mesh.scale.setScalar(radialScale);
      lines.scale.setScalar(radialScale);

      if (isPausedRef.current) {
        renderOnceRef.current?.();
      }
    };

    syncBasinTexturesRef.current = syncBasinTextures;
    syncBasinTextures();
  }, [
    basinsGeoJson,
    baseTextures,
    selectedBasinId,
    confidenceFilter,
    extrudeRelief,
    activeVariable,
    selectedEarthClass,
    significanceLock,
    simulatedYear,
    explodeAmount,
    mapMode,
    eofModes,
    tripleCenterData,
    modelDiagnostics,
  ]);

  // Animated Great-Circle Dipoles
  useEffect(() => {
    const group = dipolesGroupRef.current;
    if (!group) return;

    while (group.children.length > 0) {
      const child = group.children[0] as any;
      group.remove(child);
      child.geometry?.dispose();
      child.material?.dispose();
    }
    dipoleMaterialsRef.current = [];

    const hasCompare = Boolean(compareData?.regionA && compareData?.regionB);
    if (!showDipoles && !hasCompare) return;

    const pairs: Array<{ basinA: BasinFeature; basinB: BasinFeature }> = [];
    const pairTypeOverrideByKey = new Map<string, string>();
    const seenPairs = new Set<string>();
    const pairKeyFor = (idA: string, idB: string) => [idA, idB].sort().join('|');
    const addPair = (basinA: BasinFeature | undefined, basinB: BasinFeature | undefined) => {
      if (!basinA || !basinB) return;
      const key = pairKeyFor(basinA.properties.basin_id, basinB.properties.basin_id);
      if (seenPairs.has(key)) return;
      seenPairs.add(key);
      pairs.push({ basinA, basinB });
    };

    if (Array.isArray(summaryMeta?.auto_discovered_dipoles)) {
      for (const d of summaryMeta.auto_discovered_dipoles) {
        if (typeof d.pair_type === 'string') {
          pairTypeOverrideByKey.set(pairKeyFor(d.basin_a, d.basin_b), d.pair_type);
        }
      }
    }
    if (Array.isArray(summaryMeta?.dipole_pairs)) {
      for (const d of summaryMeta.dipole_pairs) {
        if (typeof d.pair_type === 'string') {
          const k = pairKeyFor(d.basin_a, d.basin_b);
          if (!pairTypeOverrideByKey.has(k)) pairTypeOverrideByKey.set(k, d.pair_type);
        }
      }
    }

    if (hasCompare && compareData) {
      addPair(compareData.regionA, compareData.regionB);
    }
    if (showDipoles && basinsGeoJson) {
      const features = basinsGeoJson.features as BasinFeature[];
      const basinMap = new Map<string, BasinFeature>();
      for (const f of features) basinMap.set(f.properties.basin_id, f);

      if (Array.isArray(summaryMeta?.auto_discovered_dipoles)) {
        for (const d of summaryMeta.auto_discovered_dipoles) {
          addPair(basinMap.get(d.basin_a), basinMap.get(d.basin_b));
        }
      }
      if (Array.isArray(summaryMeta?.dipole_pairs)) {
        for (const d of summaryMeta.dipole_pairs) {
          addPair(basinMap.get(d.basin_a), basinMap.get(d.basin_b));
        }
      }
      for (const f of features) {
        const partnerId = f.properties.dipole_partner_id;
        if (partnerId) {
          addPair(f, basinMap.get(partnerId));
        }
      }
    }

    for (const { basinA, basinB } of pairs) {
      const [lonA, latA] = basinA.properties.centroid;
      const [lonB, latB] = basinB.properties.centroid;

      const vecA = latLonToUnitVector3(latA, lonA);
      const vecB = latLonToUnitVector3(latB, lonB);

      const slopeA = basinA.properties.theil_sen_slope ?? 0.0;
      const slopeB = basinB.properties.theil_sen_slope ?? 0.0;

      // Pulse direction: from positive slope (accumulation) to negative slope (depletion)
      const startVec = slopeA >= slopeB ? vecA : vecB;
      const endVec = slopeA >= slopeB ? vecB : vecA;

      const dot = Math.max(-1, Math.min(1, startVec[0] * endVec[0] + startVec[1] * endVec[1] + startVec[2] * endVec[2]));
      const angularDistance = Math.acos(dot);
      const hMax = Math.min(0.18, 0.05 + angularDistance * 0.08);

      const NUM_POINTS = 64;
      const arcPositions = new Float32Array(NUM_POINTS * 3);
      const arcT = new Float32Array(NUM_POINTS);

      for (let i = 0; i < NUM_POINTS; i++) {
        const t = i / (NUM_POINTS - 1);
        const ht = 4.0 * hMax * t * (1.0 - t);
        const explodeArc = (explodeAmount || 0) * 0.10;
        const r = 1.002 + ht + explodeArc;
        const u = slerpUnitVectors(startVec, endVec, t);

        const off = i * 3;
        arcPositions[off] = u[0] * r;
        arcPositions[off + 1] = u[1] * r;
        arcPositions[off + 2] = u[2] * r;
        arcT[i] = t;
      }

      const arcGeo = new THREE.BufferGeometry();
      arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPositions, 3));
      arcGeo.setAttribute('aArcT', new THREE.BufferAttribute(arcT, 1));

      // Calculate Pearson correlation r between detrended anomaly series of basinA and basinB
      const tsA = basinA.properties.time_series;
      const tsB = basinB.properties.time_series;
      const srcA = tsA?.deseasonalized ?? tsA?.raw ?? [];
      const srcB = tsB?.deseasonalized ?? tsB?.raw ?? [];
      const seriesA: (number | null)[] = srcA.map((v, idx) => {
        if (typeof v !== 'number' || !Number.isFinite(v)) return null;
        const tr = tsA?.trend_line?.[idx] ?? tsA?.stl_trend?.[idx];
        return typeof tr === 'number' && Number.isFinite(tr) ? v - tr : v;
      });
      const seriesB: (number | null)[] = srcB.map((v, idx) => {
        if (typeof v !== 'number' || !Number.isFinite(v)) return null;
        const tr = tsB?.trend_line?.[idx] ?? tsB?.stl_trend?.[idx];
        return typeof tr === 'number' && Number.isFinite(tr) ? v - tr : v;
      });
      let r = 0;
      if (
        (basinA.properties.dipole_partner_id === basinB.properties.basin_id ||
          basinB.properties.dipole_partner_id === basinA.properties.basin_id) &&
        typeof basinA.properties.dipole_r === 'number'
      ) {
        r = basinA.properties.dipole_r;
      } else if (seriesA.length >= 3 && seriesB.length >= 3) {
        r = calculatePearsonR(seriesA, seriesB);
      } else {
        r = (slopeA > 0 && slopeB < 0) || (slopeA < 0 && slopeB > 0) ? -0.65 : 0.0;
      }

      const rawPairType =
        pairTypeOverrideByKey.get(pairKeyFor(basinA.properties.basin_id, basinB.properties.basin_id)) ??
        basinA.properties.pair_type ??
        basinB.properties.pair_type ??
        null;
      const pairType: BasinFeature['properties']['pair_type'] =
        rawPairType === 'confirmed_dipole' ||
        rawPairType === 'statistical_anti_phase' ||
        rawPairType === 'regional_contrast'
          ? rawPairType
          : null;
      const isConfirmedAntiPhase = slopeA * slopeB < 0 && r <= -0.15;
      const isDipole =
        pairType === 'confirmed_dipole' ||
        (pairType !== 'regional_contrast' &&
          pairType !== 'statistical_anti_phase' &&
          isConfirmedAntiPhase);
      const colorPos = isDipole ? new THREE.Color('#ec4899') : new THREE.Color('#64748b');
      const colorNeg = isDipole ? new THREE.Color('#06b6d4') : new THREE.Color('#94a3b8');

      const arcMat = new THREE.ShaderMaterial({
        vertexShader: DIPOLE_ARC_VERTEX,
        fragmentShader: DIPOLE_ARC_FRAGMENT,
        uniforms: {
          uTime: { value: 0.0 },
          uColorPos: { value: colorPos },
          uColorNeg: { value: colorNeg },
          uIsDashed: { value: isDipole ? 0.0 : 1.0 },
          uGlowIntensity: { value: isDipole ? 2.4 : 0.3 },
        },
        transparent: true,
        depthWrite: false,
      });

      const arcLine = new THREE.Line(arcGeo, arcMat);
      group.add(arcLine);
      dipoleMaterialsRef.current.push(arcMat);
    }
  }, [basinsGeoJson, baseTextures, showDipoles, compareData, explodeAmount, summaryMeta]);

  // 3D Locator Pin / Beacon for Virtual Station Probe
  useEffect(() => {
    const group = beaconGroupRef.current;
    if (!group) return;

    while (group.children.length > 0) {
      const child = group.children[0] as any;
      group.remove(child);
      child.geometry?.dispose();
      child.material?.dispose();
    }

    if (!activeProbeCoordinate) return;

    const [lat, lon] = activeProbeCoordinate;
    const pos = latLonToVector3(lat, lon, 1.003);
    const posVector = new THREE.Vector3(...pos);
    const normal = posVector.clone().normalize();

    // Beacon Pin base ring
    const ringGeo = new THREE.RingGeometry(0.015, 0.022, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.copy(posVector);
    ringMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    group.add(ringMesh);

    // Beacon Pin cylinder / needle
    const pinHeight = 0.06;
    const pinGeo = new THREE.CylinderGeometry(0.002, 0.005, pinHeight, 16);
    const pinMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.95,
    });
    const pinMesh = new THREE.Mesh(pinGeo, pinMat);
    const pinCenter = posVector.clone().add(normal.clone().multiplyScalar(pinHeight / 2));
    pinMesh.position.copy(pinCenter);
    pinMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    group.add(pinMesh);

    // Glowing head sphere
    const headGeo = new THREE.SphereGeometry(0.009, 16, 16);
    const headMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
    });
    const headMesh = new THREE.Mesh(headGeo, headMat);
    headMesh.position.copy(posVector.clone().add(normal.clone().multiplyScalar(pinHeight)));
    group.add(headMesh);
  }, [activeProbeCoordinate]);

  return (
    <div
      role="img"
      aria-label="Interactive 3D globe of water-storage trend by region. Drag to rotate, scroll to zoom, click a region to select it."
      className="relative w-full h-full bg-[#07080A] overflow-hidden select-none"
    >
      <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
      <div
        ref={dragBoxRef}
        className="absolute border-2 border-blue-400 bg-blue-500/20 pointer-events-none hidden z-10 rounded-sm shadow-[0_0_8px_rgba(59,130,246,0.5)]"
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(circle at center, transparent 45%, rgba(7, 8, 10, 0.85) 90%)',
        }}
      />
    </div>
  );
});

export default Globe;
