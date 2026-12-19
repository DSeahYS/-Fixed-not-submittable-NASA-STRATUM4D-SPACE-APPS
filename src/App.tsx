import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Globe, { type BasinFeature, type ProbePointResult, type GlobeRef } from './components/Globe';
import AnalyticalMap2D from './components/AnalyticalMap2D';
import StratifiedBlockView from './components/StratifiedBlockView';
import AutonomousTriageSentinel from './components/AutonomousTriageSentinel';
import DualCompareInspector from './components/DualCompareInspector';
import CaseFilesModal, { DETECTIVE_CASES, type CaseFile } from './components/CaseFilesModal';
import OmniboxSearch, { type OmniboxCommand } from './components/OmniboxSearch';
import VirtualStationProbe from './components/VirtualStationProbe';
import CsvImporterModal from './components/CsvImporterModal';
import { hydrateBasinFeatureWithSeries } from './lib/basinSeriesLoader';
import { loadMultiVarStats, type ModelDiagnostics } from './lib/sharedDataLoaders';
import { GIBS_LAYERS, type LayerKind } from './lib/gibs';
import ModeSwitcherHUD, { type AppMode } from './components/ModeSwitcherHUD';
import GISAnalysisPanel, { type AOISelection } from './components/GISAnalysisPanel';
import TrendDetectiveAIModal from './components/TrendDetectiveAIModal';
import ClaimFactChecker from './components/ClaimFactChecker';
import type { EONETEvent } from './lib/eonet';
import { analyzeEarthTrend } from './lib/statistics';
import { hydrateBasinOnTheSpot } from './lib/liveDataHydrator';
import GuidedDetectiveTour, { type TourStepAction } from './components/GuidedDetectiveTour';
import StartupOnboardingOverlay from './components/StartupOnboardingOverlay';
import DetectiveIntakeWizard, { type DetectivePlan } from './components/DetectiveIntakeWizard';
import { X, Layers, ArrowRightLeft, PanelLeftOpen, PanelRightOpen, PanelRightClose, Sun, Moon, Globe as GlobeIcon } from 'lucide-react';
import { useI18n } from './i18n/I18nContext';
import { isLocale, LOCALE_OPTIONS } from './i18n/translations';
import TriangulationBadges from './components/TriangulationBadges';
import MultiSensorStack from './components/MultiSensorStack';
import EcologicalPhasePortrait from './components/EcologicalPhasePortrait';
import UltimateDashboard from './components/UltimateDashboard';
import AnswerPanel from './components/AnswerPanel';
import HeaderBar, { type ViewMode } from './components/shell/HeaderBar';
import type { MenuItem } from './components/shell/MenuButton';
import LeftPanel, { type SignificanceLevel } from './components/shell/LeftPanel';
import MapOptions from './components/shell/MapOptions';
import Timeline, { TIMELINE_LAST_OBSERVED, TIMELINE_MAX, TIMELINE_MIN } from './components/shell/Timeline';
import WelcomeCard from './components/shell/WelcomeCard';
import Disclosure from './components/shell/Disclosure';
import InspectorStats from './components/shell/InspectorStats';
import AboutDialog from './components/shell/AboutDialog';
import {
  type ActiveVariable,
  type BasinMapMode,
  type CausalAndCpPayload,
  type EofModesPayload,
  type NisarCatalogPayload,
  type SwotHydrocronPayload,
  type TripleCenterPayload,
  FEATURED_PAIR,
  epochDeltaSupported,
  fmtSigned,
  formatVariableSlope,
  getVariableStat,
  isSignificant,
  regionPairs,
  trendSwatchClass,
} from './components/shell/shellUtils';

export const CASE_07_SEA_CO_PLUME = {
  id: 'case-07-sea-co-plume',
  badge: 'Case 7: 2015 Indonesian El Niño peat fires',
  title: '2015 Indonesian El Niño Peat-Fire & 5,500m CO Plume Crisis',
  subtitle: 'Indonesia (Sumatra & Kalimantan) → Malaysia & Singapore',
  isBreakingEvent: false,
  camera: {
    lat: 0.5,
    lon: 106.0,
    altitude: 1.85,
  },
  virtualProbeTarget: {
    lat: -2.21,
    lon: 113.92,
    label: 'Central Kalimantan Peat Dome (Sebangau / Mega Rice Complex)',
  },
  gibsLayer: 'AIRS_CO_500HPA' as LayerKind,
  epochDate: '2015-10-14',
  enableWindParticles: true,
  headlineMetrics: {
    plumeAltitude: '5,500 m (500 hPa)',
    peakWindow: 'Oct 13–15, 2015 (Sep–Oct 2015 El Niño Episode)',
    combustionMode: 'Subsurface Smoldering (O₂-Starved Peat)',
    primarySensor: 'NASA Aqua AIRS 500 hPa CO (2015-10-14) + POWER / GRACE 2015 Drought Anomalies',
  },
  forensicSummary:
    'During the 2015 El Niño drought, NASA POWER precipitation deficits and GRACE terrestrial water storage anomalies exposed drained Indonesian peatlands in Sumatra and Kalimantan to subsurface smoldering. Incomplete peat combustion lofted massive Carbon Monoxide (CO) plumes observed by Aqua AIRS at 500 hPa (~5,500 m) on 2015-10-14 across Malaysia and Singapore (Field et al., 2016, PNAS, doi:10.1073/pnas.1524888113).',
};

/** Extra search words for the Learn commands, so 'brief', 'wizard' or 'intake' find them. */
const LEARN_KEYWORDS: Record<string, string> = {
  wizard: 'brief wizard intake guide help onboarding question',
  tour: 'guide lessons walkthrough help',
  demo: 'guide video walkthrough help',
  featured: 'example pair dipole',
  interface: 'guide help layout onboarding',
  about: 'brief overview challenge nasa guide help',
};

/** Region pre-selected on first load when the URL names none. */
const DEFAULT_BASIN_ID = 'BASIN_CALIFORNIA_CV';

/** One key for the first-run welcome card; any of the legacy keys also counts as "already welcomed". */
const WELCOME_KEY = 'stratum4d_welcome_dismissed';
const LEGACY_ONBOARDING_KEYS = [
  'stratum4d_has_seen_onboarding_arrows',
  'stratum4d_has_seen_tour',
  'stratum4d_has_seen_wizard',
];

function rememberKey(key: string) {
  try {
    localStorage.setItem(key, 'true');
  } catch {
    // storage unavailable: nothing to remember
  }
}

interface Notice {
  id: string;
  text: string;
  action?: { label: string; run: () => void };
  /** Auto-dismiss after this many ms. */
  timeoutMs?: number;
}

export default function App() {
  const { locale, setLocale, t } = useI18n();
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return window.localStorage.getItem('stratum4d_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('stratum4d_theme', theme);
    } catch {
      // Storage unavailable
    }
  }, [theme]);
  // Clock (also drives the globe's sun position)
  const [now, setNow] = useState(() => Date.now());
  const [explodeAmount, setExplodeAmount] = useState(0.0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 5 | 10>(1);
  const [showWind, setShowWind] = useState(true);
  const [showDipoles, setShowDipoles] = useState(true);
  const [activeLayer, setActiveLayer] = useState<LayerKind>('base');
  const [overlayEnabled, setOverlayEnabled] = useState<boolean>(false);
  const [lastOverlayLayer, setLastOverlayLayer] = useState<LayerKind>('base');
  const [mapMode, setMapMode] = useState<BasinMapMode>('trend');
  const [eofModesData, setEofModesData] = useState<EofModesPayload | null>(null);
  const [tripleCenterData, setTripleCenterData] = useState<TripleCenterPayload | null>(null);
  const [causalAndCpData, setCausalAndCpData] = useState<CausalAndCpPayload | null>(null);
  const [nisarCatalogData, setNisarCatalogData] = useState<NisarCatalogPayload | null>(null);
  const [swotHydrocronData, setSwotHydrocronData] = useState<SwotHydrocronPayload | null>(null);
  const [modelDiagnosticsMap, setModelDiagnosticsMap] = useState<Record<string, ModelDiagnostics>>({});
  const [windSpeed, setWindSpeed] = useState<number>(1.0);
  const [selectedBasin, setSelectedBasin] = useState<BasinFeature | null>(null);
  const [hoveredBasin, setHoveredBasin] = useState<BasinFeature | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [summaryMeta, setSummaryMeta] = useState<any>(null);
  const [allBasins, setAllBasins] = useState<BasinFeature[]>([]);
  const [searchFilter, setSearchFilter] = useState('');
  const [cameraTarget, setCameraTarget] = useState<[number, number] | null>(null);
  const [highlightedBasinId, setHighlightedBasinId] = useState<string | null>(null);

  // URL deep-linked state
  const initialParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialBasinId = useMemo(() => initialParams.get('basin'), [initialParams]);
  const initialCompare = useMemo(() => initialParams.get('compare'), [initialParams]);
  const [hasRestoredFromUrl, setHasRestoredFromUrl] = useState(false);
  // Camera target chosen while restoring from the URL; re-sent once the globe's camera exists (see below).
  const initialCameraTargetRef = useRef<[number, number] | null>(null);

  // View: '3D' globe | '2D' map | '4D' subsurface block
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const v = initialParams.get('view')?.toLowerCase();
    if (v === '2d' || v === 'map') return '2D';
    if (v === '4d' || v === 'block') return '4D';
    return '3D';
  });

  const [simulatedYear, setSimulatedYear] = useState<number>(() => {
    const y = parseInt(initialParams.get('year') || String(TIMELINE_LAST_OBSERVED), 10);
    return y >= TIMELINE_MIN && y <= TIMELINE_MAX ? y : TIMELINE_LAST_OBSERVED;
  });
  const [confidenceFilter, setConfidenceFilter] = useState<'all' | 'high' | 'likely' | 'disputed'>(() => {
    const f = initialParams.get('filter');
    return f === 'high' || f === 'likely' || f === 'disputed' ? f : 'all';
  });
  const [isExtruded, setIsExtruded] = useState<boolean>(() => {
    return initialParams.get('extrude') === 'true' || initialParams.get('extrude') === '1';
  });
  const [significanceLock, setSignificanceLock] = useState<boolean>(() => {
    return (
      initialParams.get('significanceLock') === 'true' ||
      initialParams.get('siglock') === 'true' ||
      initialParams.get('significanceLock') === '1' ||
      initialParams.get('siglock') === '1'
    );
  });
  const [epochDeltaMode, setEpochDeltaMode] = useState(false);
  const [activeCaseStudy, setActiveCaseStudy] = useState<string | null>(() => initialParams.get('case'));
  // The subsurface view is just the '4D' view mode (one source of truth, so it round-trips through ?view=4d).
  // The mode we came from is remembered so closing the subsurface view returns to it.
  const prevViewRef = useRef<ViewMode>('3D');
  const showBlockView = viewMode === '4D';
  const openBlockView = useCallback((from?: ViewMode) => {
    setViewMode((cur) => {
      if (from) prevViewRef.current = from === '4D' ? '3D' : from;
      else if (cur !== '4D') prevViewRef.current = cur;
      return '4D';
    });
  }, []);
  const closeBlockView = useCallback(() => {
    setViewMode((cur) => (cur === '4D' ? prevViewRef.current : cur));
  }, []);
  const globeRef = useRef<GlobeRef | null>(null);

  // Exploration tools
  const [showOmniboxSearch, setShowOmniboxSearch] = useState(false);
  const [probeLocation, setProbeLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  // Modals
  const [showNarrativeModal, setShowNarrativeModal] = useState(false);
  const [showUltimateDashboard, setShowUltimateDashboard] = useState(false);
  const [showCaseFilesModal, setShowCaseFilesModal] = useState(false);
  const [showCsvImporterModal, setShowCsvImporterModal] = useState(false);
  const [attemptedSeriesIds, setAttemptedSeriesIds] = useState<Set<string>>(() => new Set());
  const [loadingSeriesCount, setLoadingSeriesCount] = useState(0);
  const [compareData, setCompareData] = useState<{
    regionA: BasinFeature;
    regionB: BasinFeature;
    dipoleName?: string;
    mechanism?: string;
  } | null>(null);

  // Side panels (collapsible so narrow screens can reclaim space)
  const [showLeftDrawer, setShowLeftDrawer] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [showRightDock, setShowRightDock] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [showGuidedTour, setShowGuidedTour] = useState(false);
  const [tourAutoPlay, setTourAutoPlay] = useState(false);
  // The interface map is opened on demand only (Learn > Interface map); it no longer blocks the first load.
  const [showOnboardingGuide, setShowOnboardingGuide] = useState(false);
  const [welcomeDismissed, setWelcomeDismissed] = useState<boolean>(() => {
    try {
      return [WELCOME_KEY, ...LEGACY_ONBOARDING_KEYS].some((k) => Boolean(localStorage.getItem(k)));
    } catch {
      return false;
    }
  });

  const dismissWelcome = useCallback(() => {
    setWelcomeDismissed(true);
    rememberKey(WELCOME_KEY);
  }, []);

  const handleCloseOnboardingGuide = useCallback(() => {
    setShowOnboardingGuide(false);
    rememberKey('stratum4d_has_seen_onboarding_arrows');
  }, []);
  const [stripSeasonality, setStripSeasonality] = useState(false);
  const [showIntakeWizard, setShowIntakeWizard] = useState(false);

  // Case Study 7
  const activateCase07 = useCallback(() => {
    setActiveCaseStudy(CASE_07_SEA_CO_PLUME.id);
    setSimulatedYear(2015);
    globeRef.current?.flyTo(
      CASE_07_SEA_CO_PLUME.camera.lat,
      CASE_07_SEA_CO_PLUME.camera.lon,
      CASE_07_SEA_CO_PLUME.camera.altitude
    );
    setLastOverlayLayer('AIRS_CO_500HPA');
    setOverlayEnabled(true);
    setActiveLayer('AIRS_CO_500HPA');
    setShowWind(true);
    setSelectedBasin(null);
    setProbeLocation({
      lat: CASE_07_SEA_CO_PLUME.virtualProbeTarget.lat,
      lon: CASE_07_SEA_CO_PLUME.virtualProbeTarget.lon,
    });
  }, []);

  // Analysis mode = right-panel tab (Inspect / Region select / Ask); the ?mode= URL param is unchanged.
  const [activeMode, setActiveMode] = useState<AppMode>(() => {
    const m = initialParams.get('mode');
    return m === 'GIS' || m === 'AGENT' || m === 'REMOTE_SENSING' ? m : 'REMOTE_SENSING';
  });
  const [selectedEarthClass, setSelectedEarthClass] = useState<string | null>(null);
  const [activeVariable, setActiveVariable] = useState<ActiveVariable>('tws');
  // isStudentMode = the "Plain" side of the Plain | Technical toggle.
  const [isStudentMode, setIsStudentMode] = useState<boolean>(true);
  const [aoiSelection, setAoiSelection] = useState<AOISelection | null>(null);
  const [showDetectiveModal, setShowDetectiveModal] = useState(false);
  const [activeEonetEvent, setActiveEonetEvent] = useState<EONETEvent | null>(null);

  const handleChangeMode = useCallback((m: AppMode) => {
    setActiveMode(m);
    setShowRightDock(true);
    if (m === 'AGENT') setShowDetectiveModal(true);
  }, []);

  const allBasinsRef = useRef(allBasins);
  const viewModeRef = useRef(viewMode);
  useEffect(() => {
    allBasinsRef.current = allBasins;
  }, [allBasins]);
  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);

  // Guided tour dispatcher. Every flag a step sets still drives the same state; selecting a region or
  // probing a point also brings the right panel back to the Inspect tab so the step's content is visible.
  const handleApplyTourStep = useCallback(
    (action: TourStepAction) => {
      if (action.activateCase07) {
        closeBlockView();
        setCompareData(null);
        activateCase07();
        setActiveMode('REMOTE_SENSING');
        setShowRightDock(true);
        setHighlightedBasinId('BASIN_IOD_EAST');
        return;
      }

      if (action.viewMode) {
        setViewMode(action.viewMode);
      }

      if (action.activeVariable) {
        setActiveVariable(action.activeVariable);
      }

      if (action.isStudentMode !== undefined) {
        setIsStudentMode(action.isStudentMode);
      }

      if (action.openIntakeWizard !== undefined) {
        setShowIntakeWizard(action.openIntakeWizard);
      }

      if (action.stripSeasonality !== undefined) {
        setStripSeasonality(action.stripSeasonality);
      }

      if (action.probeCoordinate) {
        setSelectedBasin(null);
        setProbeLocation({ lat: action.probeCoordinate[0], lon: action.probeCoordinate[1] });
        setActiveMode('REMOTE_SENSING');
        setShowRightDock(true);
      }

      const basins = allBasinsRef.current;
      const found = basins.find((b) => b.properties.basin_id === action.basinId || b.id === action.basinId);
      if (found && !action.probeCoordinate) {
        setSelectedBasin(found);
        setHighlightedBasinId(found.properties.basin_id);
        setProbeLocation(null);
        setActiveMode('REMOTE_SENSING');
        setShowRightDock(true);
        if (action.openCompare && action.partnerBasinId) {
          const partner = basins.find(
            (b) => b.properties.basin_id === action.partnerBasinId || b.id === action.partnerBasinId
          );
          if (partner) {
            setCompareData({
              regionA: found,
              regionB: partner,
              dipoleName: found.properties.dipole_system || 'Teleconnection Coupling System',
              mechanism: found.properties.dipole_mechanism || undefined,
            });
          }
        } else {
          setCompareData(null);
        }
      }
      if (action.cameraTarget) {
        setCameraTarget(action.cameraTarget);
      }
      setIsExtruded(action.extrudeRelief);
      setSignificanceLock(action.significanceLock);
      setSimulatedYear(action.simulatedYear);
      if (action.openBlockView) openBlockView(action.viewMode ?? viewModeRef.current);
      else closeBlockView();
      if (action.toggleEpochDelta !== undefined) {
        setEpochDeltaMode(action.toggleEpochDelta);
      }
    },
    [activateCase07, openBlockView, closeBlockView]
  );

  const handleCloseTour = useCallback(() => {
    setShowGuidedTour(false);
    setTourAutoPlay(false);
    setHighlightedBasinId(null);
    rememberKey('stratum4d_has_seen_tour');
  }, []);

  // Intake wizard dispatcher
  const handleCompleteWizard = useCallback(
    (plan: DetectivePlan) => {
      setShowIntakeWizard(false);
      setActiveVariable(plan.variable);
      if (plan.layer === 'base') {
        setOverlayEnabled(false);
        setActiveLayer('base');
      } else {
        setLastOverlayLayer(plan.layer);
        setOverlayEnabled(true);
        setActiveLayer(plan.layer);
      }
      setSimulatedYear(plan.year);
      setActiveMode('REMOTE_SENSING');

      if (plan.activateCase07) {
        activateCase07();
        setShowRightDock(true);
        return;
      }

      const found = allBasins.find((b) => b.properties.basin_id === plan.basinId || b.id === plan.basinId);
      if (found) {
        setSelectedBasin(found);
        setHighlightedBasinId(found.properties.basin_id);
        setCameraTarget(found.properties.centroid);
        setProbeLocation(null);
        setShowRightDock(true);
      }
    },
    [allBasins, activateCase07]
  );

  // Load optional EOF/PCA spatial modes once on mount
  useEffect(() => {
    let cancelled = false;
    fetch('/data/eof_modes.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (cancelled) return;
        if (
          data &&
          typeof data === 'object' &&
          'modes' in data &&
          Array.isArray((data as { modes?: unknown }).modes)
        ) {
          setEofModesData(data as EofModesPayload);
        }
      })
      .catch(() => {
        // Optional EOF dataset; leave null when absent
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load optional triple-center GRACE, causal/changepoint, NISAR catalog, and SWOT Hydrocron datasets once on mount
  useEffect(() => {
    let cancelled = false;
    const loadOptional = <T,>(
      url: string,
      guard: (data: unknown) => data is T,
      setter: (val: T | null) => void
    ) => {
      fetch(url)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: unknown) => {
          if (cancelled) return;
          if (guard(data)) setter(data);
        })
        .catch(() => {
          if (!cancelled) setter(null);
        });
    };

    loadOptional<TripleCenterPayload>(
      '/data/triple_center_grace.json',
      (d): d is TripleCenterPayload =>
        Boolean(d && typeof d === 'object' && 'basins' in d && typeof (d as { basins?: unknown }).basins === 'object' && (d as { basins?: unknown }).basins !== null),
      setTripleCenterData
    );
    loadOptional<CausalAndCpPayload>(
      '/data/causal_and_changepoints.json',
      (d): d is CausalAndCpPayload =>
        Boolean(d && typeof d === 'object' && 'basins' in d && typeof (d as { basins?: unknown }).basins === 'object' && (d as { basins?: unknown }).basins !== null),
      setCausalAndCpData
    );
    loadOptional<NisarCatalogPayload>(
      '/data/nisar_catalog.json',
      (d): d is NisarCatalogPayload =>
        Boolean(d && typeof d === 'object' && 'hotspots' in d && typeof (d as { hotspots?: unknown }).hotspots === 'object' && (d as { hotspots?: unknown }).hotspots !== null),
      setNisarCatalogData
    );
    loadOptional<SwotHydrocronPayload>(
      '/data/swot_hydrocron.json',
      (d): d is SwotHydrocronPayload =>
        Boolean(d && typeof d === 'object' && 'reaches' in d && typeof (d as { reaches?: unknown }).reaches === 'object' && (d as { reaches?: unknown }).reaches !== null),
      setSwotHydrocronData
    );

    return () => {
      cancelled = true;
    };
  }, []);

  // Load summary and basins index (falling back to full GeoJSON if index is absent)
  useEffect(() => {
    fetch('/data/summary.json')
      .then((res) => res.json())
      .then((data) => setSummaryMeta(data))
      .catch((err) => console.error('Failed to load summary.json:', err));

    const loadBasinsPayload = async () => {
      try {
        const indexRes = await fetch('/data/basins_index.json');
        if (indexRes.ok) {
          return await indexRes.json();
        }
      } catch {
        // Fallback to full basins.geojson
      }
      const geoRes = await fetch('/data/basins.geojson');
      return await geoRes.json();
    };

    Promise.all([loadBasinsPayload(), loadMultiVarStats()])
      .then(([data, multiVar]) => {
        if (multiVar?.model_diagnostics) {
          setModelDiagnosticsMap(multiVar.model_diagnostics);
        }
        const rawFeatures: BasinFeature[] | undefined = Array.isArray(data)
          ? (data as BasinFeature[])
          : (data?.features as BasinFeature[] | undefined);
        if (rawFeatures && rawFeatures.length > 0) {
          const features = rawFeatures.map((f) => {
            const p = f.properties;
            const bid = p.basin_id ?? f.id;
            const rawSsk = p.triangulation?.skeletal_storativity_s_sk ?? 1.0;
            const normalizedSsk = rawSsk > 0 && rawSsk < 0.05 ? +(rawSsk / 0.002).toFixed(2) : rawSsk;
            const updatedTriangulation = p.triangulation
              ? {
                  ...p.triangulation,
                  skeletal_storativity_s_sk: normalizedSsk,
                }
              : undefined;
            const normalizedBase: BasinFeature['properties'] = {
              ...p,
              basin_name: p.basin_name ?? p.name ?? p.basin_id,
              block_boot_ci_low: p.block_boot_ci_low ?? p.bootstrap_ci_low,
              block_boot_ci_high: p.block_boot_ci_high ?? p.bootstrap_ci_high,
              p_value_raw: p.p_value_raw ?? p.p_value_corrected ?? p.p_value_fdr,
              triangulation: updatedTriangulation,
              var_stats: multiVar?.basins?.[bid] ?? p.var_stats,
              model_diagnostics: multiVar?.model_diagnostics?.[bid] ?? p.model_diagnostics,
            };
            const ts = p.time_series;
            const hasPrecomputedStats =
              p.n_star != null &&
              p.rho_1_autocorr != null &&
              p.breakpoint_year != null &&
              p.signal_to_noise_ratio != null &&
              p.time_of_emergence_year !== undefined;

            if (ts && !hasPrecomputedStats) {
              const deseas = ts.deseasonalized || ts.stl_trend || ts.raw || ts.swot_wse || [];
              const timestamps = ts.timestamps || ts.dates || [];
              const years = timestamps.map((d) => {
                const yr = parseInt(d.slice(0, 4), 10);
                const mo = parseInt(d.slice(5, 7), 10) || 1;
                return yr + (mo - 1) / 12;
              });
              const finiteCount = deseas.filter((v) => typeof v === 'number' && Number.isFinite(v)).length;
              if (finiteCount >= 3 && years.length >= 3) {
                const trend = analyzeEarthTrend(years, deseas);
                return {
                  ...f,
                  properties: {
                    ...normalizedBase,
                    n_star: p.n_star ?? trend.nStar,
                    rho_1_autocorr: p.rho_1_autocorr ?? trend.rho1,
                    breakpoint_year: p.breakpoint_year ?? trend.breakpointYear,
                    signal_to_noise_ratio: p.signal_to_noise_ratio ?? trend.snr,
                    time_of_emergence_year: p.time_of_emergence_year ?? trend.timeOfEmergence,
                  },
                };
              }
            }
            return {
              ...f,
              properties: normalizedBase,
            };
          });
          setAllBasins(features);

          // Restore deep-linked basin or compare state; with neither, pre-select the default region.
          const compareParam = initialCompare;
          const basinParam = initialBasinId;
          let restored = false;

          if (compareParam) {
            const parts = compareParam.includes(',') ? compareParam.split(',') : [basinParam || '', compareParam];
            const [idA, idB] = parts;
            const bA = features.find((b) => b.properties.basin_id === idA);
            const bB = features.find((b) => b.properties.basin_id === idB);
            if (bA && bB) {
              setSelectedBasin(bA);
              setCompareData({
                regionA: bA,
                regionB: bB,
                dipoleName: `Teleconnection Analysis: ${bA.properties.basin_name} vs. ${bB.properties.basin_name}`,
                mechanism: 'Restored from deep-linked mission findings URL.',
              });
              restored = true;
            }
          } else if (basinParam) {
            const match = features.find((b) => b.properties.basin_id === basinParam);
            if (match) {
              setSelectedBasin(match);
              setCameraTarget(match.properties.centroid);
              initialCameraTargetRef.current = match.properties.centroid;
              restored = true;
            }
          }

          if (!restored && !basinParam) {
            const fallback = features.find((b) => b.properties.basin_id === DEFAULT_BASIN_ID) ?? features[0];
            if (fallback) {
              setSelectedBasin(fallback);
              setCameraTarget(fallback.properties.centroid);
              initialCameraTargetRef.current = fallback.properties.centroid;
            }
          }

          const caseParam = initialParams.get('case');
          const layerParam = initialParams.get('layer');
          if (caseParam === 'case-07-sea-co-plume') {
            setActiveCaseStudy(CASE_07_SEA_CO_PLUME.id);
            setLastOverlayLayer('AIRS_CO_500HPA');
            setOverlayEnabled(true);
            setActiveLayer('AIRS_CO_500HPA');
            setShowWind(true);
            setSelectedBasin(null);
            setProbeLocation({
              lat: CASE_07_SEA_CO_PLUME.virtualProbeTarget.lat,
              lon: CASE_07_SEA_CO_PLUME.virtualProbeTarget.lon,
            });
            setCameraTarget([CASE_07_SEA_CO_PLUME.camera.lon, CASE_07_SEA_CO_PLUME.camera.lat]);
          }
          if (
            layerParam &&
            (layerParam in GIBS_LAYERS || layerParam === 'AIRS_CO_500HPA' || layerParam === 'OMI_NO2' || layerParam === 'base')
          ) {
            const lp = layerParam as LayerKind;
            if (lp === 'base') {
              setOverlayEnabled(false);
              setActiveLayer('base');
            } else {
              setLastOverlayLayer(lp);
              setOverlayEnabled(true);
              setActiveLayer(lp);
            }
          }
          const epochDeltaParam = initialParams.get('epochDelta');
          if (epochDeltaParam === 'true') {
            setEpochDeltaMode(true);
          }

          setHasRestoredFromUrl(true);
        }
      })
      .catch((err) => console.error('Failed to load basins index/geojson:', err));
  }, [initialBasinId, initialCompare]);

  // The globe builds its camera only after its textures load, so a fly-to requested earlier is dropped.
  // Re-send the restored target once the globe reports its textures loaded, unless the user has moved on.
  useEffect(() => {
    const target = initialCameraTargetRef.current;
    if (!hasRestoredFromUrl || !target) return;
    let tries = 0;
    let resend: ReturnType<typeof setTimeout> | undefined;
    const poll = setInterval(() => {
      tries += 1;
      const ready = Boolean((window as unknown as { __STRATUM4D_BASE_LOADED__?: boolean }).__STRATUM4D_BASE_LOADED__);
      if (ready || tries > 60) {
        clearInterval(poll);
        resend = setTimeout(() => {
          setCameraTarget((cur) => (cur && cur[0] === target[0] && cur[1] === target[1] ? [target[0], target[1]] : cur));
        }, 500);
      }
    }, 250);
    return () => {
      clearInterval(poll);
      if (resend) clearTimeout(resend);
    };
  }, [hasRestoredFromUrl]);

  const markSeriesAttempted = useCallback((ids: string[]) => {
    setAttemptedSeriesIds((prev) => {
      if (ids.every((id) => prev.has(id))) return prev;
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
  }, []);

  const mergeHydratedBasins = useCallback((hydratedList: BasinFeature[]) => {
    if (hydratedList.length === 0) return;
    const byId = new Map(hydratedList.map((b) => [b.properties.basin_id, b]));
    setAllBasins((prev) => prev.map((b) => byId.get(b.properties.basin_id) ?? b));
    setSelectedBasin((cur) => (cur ? byId.get(cur.properties.basin_id) ?? cur : cur));
    setCompareData((cur) => {
      if (!cur) return cur;
      const nextA = byId.get(cur.regionA.properties.basin_id);
      const nextB = byId.get(cur.regionB.properties.basin_id);
      if (!nextA && !nextB) return cur;
      return {
        ...cur,
        regionA: nextA ?? cur.regionA,
        regionB: nextB ?? cur.regionB,
      };
    });
  }, []);

  const attemptedSeriesRef = useRef<Set<string>>(attemptedSeriesIds);
  useEffect(() => {
    attemptedSeriesRef.current = attemptedSeriesIds;
  }, [attemptedSeriesIds]);

  // Lazy-load /data/series/{basin_id}.json and hydrate with live NASA POWER data for selectedBasin
  useEffect(() => {
    if (!selectedBasin) return;
    const basinId = selectedBasin.properties.basin_id;
    let cancelled = false;
    (async () => {
      const withSeries = selectedBasin.properties.time_series
        ? selectedBasin
        : await hydrateBasinFeatureWithSeries(selectedBasin);
      if (cancelled) return;
      markSeriesAttempted([basinId]);
      if (withSeries !== selectedBasin) {
        mergeHydratedBasins([withSeries]);
      }
      const hydrated = await hydrateBasinOnTheSpot(withSeries);
      if (!cancelled && hydrated !== withSeries) {
        mergeHydratedBasins([hydrated]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedBasin?.properties.basin_id, markSeriesAttempted, mergeHydratedBasins]);

  // Lazy-load series for compareData regionA & regionB when DualCompareInspector opens/changes
  useEffect(() => {
    if (!compareData) return;
    const { regionA, regionB } = compareData;
    const needsA = !regionA.properties.time_series;
    const needsB = !regionB.properties.time_series;
    if (!needsA && !needsB) return;

    let cancelled = false;
    Promise.all([
      needsA ? hydrateBasinFeatureWithSeries(regionA) : Promise.resolve(regionA),
      needsB ? hydrateBasinFeatureWithSeries(regionB) : Promise.resolve(regionB),
    ]).then(([hydratedA, hydratedB]) => {
      if (cancelled) return;
      markSeriesAttempted([regionA.properties.basin_id, regionB.properties.basin_id]);
      const updates: BasinFeature[] = [];
      if (hydratedA !== regionA) updates.push(hydratedA);
      if (hydratedB !== regionB) updates.push(hydratedB);
      if (updates.length > 0) {
        mergeHydratedBasins(updates);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    compareData?.regionA.properties.basin_id,
    compareData?.regionB.properties.basin_id,
    markSeriesAttempted,
    mergeHydratedBasins,
  ]);

  const blockBasin = selectedBasin || (allBasins.length > 0 ? allBasins[0] : null);

  // Lazy-load series for StratifiedBlockView if not yet loaded
  useEffect(() => {
    if (!showBlockView || !blockBasin || blockBasin.properties.time_series) return;
    let cancelled = false;
    const id = blockBasin.properties.basin_id;
    hydrateBasinFeatureWithSeries(blockBasin).then((hydrated) => {
      if (cancelled) return;
      markSeriesAttempted([id]);
      if (hydrated !== blockBasin) {
        mergeHydratedBasins([hydrated]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [showBlockView, blockBasin?.properties.basin_id, markSeriesAttempted, mergeHydratedBasins]);

  const inFlightSeriesRef = useRef<Set<string>>(new Set());

  // On-demand lazy-loading of time series for requested basins (e.g. UltimateDashboard)
  const loadBasinSeriesOnDemand = useCallback(
    async (basinIds: string[]) => {
      const wanted = new Set(basinIds);
      const missing = allBasinsRef.current.filter(
        (b) =>
          wanted.has(b.properties.basin_id) &&
          !b.properties.time_series &&
          !attemptedSeriesRef.current.has(b.properties.basin_id) &&
          !inFlightSeriesRef.current.has(b.properties.basin_id)
      );
      if (missing.length === 0) return;

      missing.forEach((b) => inFlightSeriesRef.current.add(b.properties.basin_id));
      setLoadingSeriesCount((prev) => prev + missing.length);
      let remaining = missing.length;
      try {
        const batchSize = 20;
        for (let i = 0; i < missing.length; i += batchSize) {
          const batch = missing.slice(i, i + batchSize);
          const hydratedBatch = await Promise.all(batch.map((b) => hydrateBasinFeatureWithSeries(b)));
          markSeriesAttempted(batch.map((b) => b.properties.basin_id));
          const changed = hydratedBatch.filter((b, idx) => b !== batch[idx]);
          if (changed.length > 0) {
            mergeHydratedBasins(changed);
          }
          remaining -= batch.length;
          setLoadingSeriesCount((prev) => Math.max(0, prev - batch.length));
        }
      } catch (err) {
        console.error('Failed to load basin series on demand:', err);
      } finally {
        missing.forEach((b) => inFlightSeriesRef.current.delete(b.properties.basin_id));
        if (remaining > 0) {
          setLoadingSeriesCount((prev) => Math.max(0, prev - remaining));
        }
      }
    },
    [markSeriesAttempted, mergeHydratedBasins]
  );

  // Sync state to URL search parameters
  useEffect(() => {
    if (!hasRestoredFromUrl) return;
    const url = new URL(window.location.href);

    if (selectedBasin) {
      url.searchParams.set('basin', selectedBasin.properties.basin_id);
    } else {
      url.searchParams.delete('basin');
    }

    if (compareData) {
      url.searchParams.set(
        'compare',
        `${compareData.regionA.properties.basin_id},${compareData.regionB.properties.basin_id}`
      );
    } else {
      url.searchParams.delete('compare');
    }

    if (activeMode !== 'REMOTE_SENSING') {
      url.searchParams.set('mode', activeMode);
    } else {
      url.searchParams.delete('mode');
    }

    if (simulatedYear !== TIMELINE_LAST_OBSERVED) {
      url.searchParams.set('year', String(simulatedYear));
    } else {
      url.searchParams.delete('year');
    }

    if (confidenceFilter !== 'all') {
      url.searchParams.set('filter', confidenceFilter);
    } else {
      url.searchParams.delete('filter');
    }

    if (isExtruded) {
      url.searchParams.set('extrude', 'true');
    } else {
      url.searchParams.delete('extrude');
    }

    if (significanceLock) {
      url.searchParams.set('significanceLock', 'true');
    } else {
      url.searchParams.delete('significanceLock');
      url.searchParams.delete('siglock');
    }

    if (activeCaseStudy) {
      url.searchParams.set('case', activeCaseStudy);
    } else {
      url.searchParams.delete('case');
    }

    if (epochDeltaMode) {
      url.searchParams.set('epochDelta', 'true');
    } else {
      url.searchParams.delete('epochDelta');
    }

    if (activeLayer !== 'base') {
      url.searchParams.set('layer', activeLayer);
    } else {
      url.searchParams.delete('layer');
    }

    if (viewMode === '2D') {
      url.searchParams.set('view', '2d');
    } else if (viewMode === '4D') {
      url.searchParams.set('view', '4d');
    } else {
      url.searchParams.delete('view');
    }

    window.history.replaceState(null, '', url.toString());
  }, [
    selectedBasin,
    compareData,
    activeMode,
    simulatedYear,
    confidenceFilter,
    isExtruded,
    significanceLock,
    hasRestoredFromUrl,
    activeCaseStudy,
    activeLayer,
    viewMode,
    epochDeltaMode,
  ]);

  // Ctrl+K / Cmd+K opens the omnibox
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowOmniboxSearch((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    let prevWidth = window.innerWidth;
    const handleResize = () => {
      const width = window.innerWidth;
      if (prevWidth >= 1280 && width < 1280) {
        setShowLeftDrawer(false);
      }
      if (prevWidth >= 1024 && width < 1024) {
        setShowRightDock(false);
      }
      prevWidth = width;
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Clock tick (UTC readout in the status strip, sun position on the globe)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Timeline playback (1x: 1200 ms per year, 5x: 280 ms, 10x: 140 ms)
  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = playbackSpeed === 10 ? 140 : playbackSpeed === 5 ? 280 : 1200;
    const interval = setInterval(() => {
      setSimulatedYear((prev) => (prev >= TIMELINE_MAX ? TIMELINE_MIN : prev + 1));
    }, intervalMs);
    return () => clearInterval(interval);
  }, [isPlaying, playbackSpeed]);

  // Auto-dismiss timed notices
  useEffect(() => {
    if (!notice?.timeoutMs) return;
    const t = setTimeout(() => setNotice((cur) => (cur?.id === notice.id ? null : cur)), notice.timeoutMs);
    return () => clearTimeout(t);
  }, [notice]);

  const utcDate = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  const utcClockStr = `${utcDate.getUTCFullYear()}-${pad(utcDate.getUTCMonth() + 1)}-${pad(utcDate.getUTCDate())} ${pad(utcDate.getUTCHours())}:${pad(utcDate.getUTCMinutes())} UTC`;

  // Regions still losing more than 1 cm/yr when the timeline is extended past the last observed year
  const forwardDrying = useMemo(
    () => allBasins.filter((b) => isSignificant(b) && b.properties.theil_sen_slope < -1.0).length,
    [allBasins]
  );

  const handleSelectCase = useCallback(
    (caseItem: CaseFile) => {
      setShowCaseFilesModal(false);

      if (caseItem.id === 'case-07-sea-co-plume') {
        activateCase07();
        return;
      }

      const bA = allBasins.find((b) => b.properties.basin_id === caseItem.regionAId);
      const bB = allBasins.find((b) => b.properties.basin_id === caseItem.regionBId);

      if (caseItem.id === 'case-08-data-artifact') {
        setActiveCaseStudy(caseItem.id);
        const targetBasin =
          allBasins.find((b) => b.properties.basin_id === 'BASIN_WEST_ANTARCTICA') ??
          allBasins.find((b) => b.properties.basin_id === 'BASIN_CALIFORNIA_CV') ??
          bA;
        if (targetBasin) {
          setSelectedBasin(targetBasin);
          setHighlightedBasinId(targetBasin.properties.basin_id);
          setCameraTarget(targetBasin.properties.centroid);
        } else {
          setCameraTarget(caseItem.cameraCenter);
        }
        setProbeLocation(null);
        setCompareData(null);
        closeBlockView();
        setActiveMode('REMOTE_SENSING');
        setShowRightDock(true);
        setSimulatedYear(caseItem.breakpointYear ?? 2018);
        setNotice({
          id: `case-08-audit-${Date.now()}`,
          text: 'Data Artifact Audit (2017–2018 GRACE Gap & SLR C20/C30): Interpolating the 11-month gap inflates n and deflates p; swapping SLR-C20/C30 vs MasconC20/C30 shifts polar slopes in cm/yr.',
          action: {
            label: 'View Case 08 audit',
            run: () => setShowCaseFilesModal(true),
          },
          timeoutMs: 12000,
        });
        return;
      }

      setActiveCaseStudy(caseItem.id);

      if (typeof caseItem.breakpointYear === 'number') {
        setSimulatedYear(caseItem.breakpointYear);
      }

      if (caseItem.caseType === 'dipole') {
        if (bA && bB) {
          const midLon = (bA.properties.centroid[0] + bB.properties.centroid[0]) / 2;
          const midLat = (bA.properties.centroid[1] + bB.properties.centroid[1]) / 2;
          setCameraTarget(caseItem.cameraCenter || [midLon, midLat]);
        } else {
          setCameraTarget(caseItem.cameraCenter);
        }
      } else if (bA) {
        setCameraTarget(bA.properties.centroid || caseItem.cameraCenter);
      } else {
        setCameraTarget(caseItem.cameraCenter);
      }

      if (caseItem.caseType === 'dipole') {
        if (bA && bB) {
          setSelectedBasin(bA);
          closeBlockView();
          setCompareData({
            regionA: bA,
            regionB: bB,
            dipoleName: caseItem.title,
            mechanism: caseItem.driverMechanism,
          });
        }
      } else if (caseItem.caseType === 'aquifer' || caseItem.caseType === 'cryosphere' || caseItem.caseType === 'peatland') {
        if (bA) {
          setSelectedBasin(bA);
          setCompareData(null);
          openBlockView();
        }
      }
    },
    [allBasins, activateCase07, openBlockView, closeBlockView]
  );

  const handleCompareCustomBasins = useCallback(
    (basinA: BasinFeature, basinB: BasinFeature, dipoleName?: string, mechanism?: string) => {
      setActiveCaseStudy(null);
      setSelectedBasin(basinA);
      setCompareData({
        regionA: basinA,
        regionB: basinB,
        dipoleName: dipoleName || `Custom Dipole: ${basinA.properties.basin_name} vs. ${basinB.properties.basin_name}`,
        mechanism: mechanism || 'Custom teleconnection evaluation evaluated at edge runtime.',
      });
    },
    []
  );

  // Leaving the case's own layer ends the case (Case 7 is the carbon monoxide layer plus its probe).
  const handleChangeLayer = useCallback((l: LayerKind) => {
    if (l === 'base') {
      setOverlayEnabled(false);
      setLastOverlayLayer('base');
      setActiveLayer('base');
    } else {
      setLastOverlayLayer(l);
      setOverlayEnabled(true);
      setActiveLayer(l);
    }
    setActiveCaseStudy((cur) => (cur === CASE_07_SEA_CO_PLUME.id && l !== 'AIRS_CO_500HPA' ? null : cur));
  }, []);

  const handleToggleOverlay = useCallback(
    (enabled: boolean) => {
      if (enabled) {
        const nextLayer = lastOverlayLayer !== 'base' ? lastOverlayLayer : 'grace-ewt';
        setLastOverlayLayer(nextLayer);
        setOverlayEnabled(true);
        setActiveLayer(nextLayer);
      } else {
        setOverlayEnabled(false);
        setActiveLayer('base');
        setActiveCaseStudy((cur) => (cur === CASE_07_SEA_CO_PLUME.id ? null : cur));
      }
    },
    [lastOverlayLayer]
  );

  const selectBasin = useCallback((b: BasinFeature) => {
    setActiveCaseStudy(null);
    setSelectedBasin(b);
    setCameraTarget(b.properties.centroid);
    setProbeLocation(null);
    setActiveMode((m) => (m === 'AGENT' ? m : 'REMOTE_SENSING'));
    setShowRightDock(true);
  }, []);

  // Keyboard route for the globe: arrows rotate, plus and minus zoom (the mouse does the same by dragging and scrolling).
  const kbView = useRef({ lat: 20, lon: 0, alt: 2.5 });
  const handleGlobeKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
    const v = kbView.current;
    if (e.key === 'ArrowLeft') v.lon -= 15;
    else if (e.key === 'ArrowRight') v.lon += 15;
    else if (e.key === 'ArrowUp') v.lat = Math.min(80, v.lat + 15);
    else if (e.key === 'ArrowDown') v.lat = Math.max(-80, v.lat - 15);
    else if (e.key === '+' || e.key === '=') v.alt = Math.max(1.3, v.alt * 0.8);
    else if (e.key === '-' || e.key === '_') v.alt = Math.min(4, v.alt * 1.25);
    else return;
    e.preventDefault();
    v.lon = ((v.lon + 540) % 360) - 180;
    globeRef.current?.flyTo(v.lat, v.lon, v.alt);
  };

  const handleShareFinding = () => {
    const done = (ok: boolean) =>
      setNotice({ id: `share-${Date.now()}`, text: ok ? t('answer.linkCopied') : t('answer.linkCopyFailed'), timeoutMs: 2400 });
    try {
      navigator.clipboard.writeText(window.location.href).then(
        () => done(true),
        () => done(false)
      );
    } catch {
      done(false);
    }
  };

  // ---- Learn and Tools actions (each also listed as an omnibox command) ----
  const openWizard = () => {
    setShowIntakeWizard(true);
    rememberKey('stratum4d_has_seen_wizard');
    dismissWelcome();
  };
  const openTour = (autoPlay: boolean) => {
    setShowGuidedTour(true);
    setTourAutoPlay(autoPlay);
    rememberKey('stratum4d_has_seen_tour');
    dismissWelcome();
  };
  const openFeaturedComparison = () => {
    const a = allBasins.find((b) => b.properties.basin_id === FEATURED_PAIR[0]);
    const b = allBasins.find((x) => x.properties.basin_id === FEATURED_PAIR[1]);
    if (a && b) {
      handleCompareCustomBasins(a, b, a.properties.dipole_system || undefined, a.properties.dipole_mechanism);
    }
  };
  const [pairsKey, setPairsKey] = useState(0);
  const openPairs = () => {
    handleChangeMode('GIS');
    setPairsKey((k) => k + 1); // remounts the Paired regions disclosure, open
    setTimeout(() => document.querySelector<HTMLElement>('#paired-regions button')?.focus(), 60);
  };
  const showProbeHint = () =>
    setNotice({
      id: 'probe-hint',
      text: 'To probe any point, click a spot on the globe outside the regions, or type coordinates such as 2.1S, 60.0W in search.',
      action: { label: 'Open search', run: () => setShowOmniboxSearch(true) },
      timeoutMs: 8000,
    });
  const resetOnboarding = () => {
    try {
      [WELCOME_KEY, ...LEGACY_ONBOARDING_KEYS].forEach((k) => localStorage.removeItem(k));
    } catch {
      // storage unavailable
    }
    setWelcomeDismissed(false);
    setNotice({ id: `reset-${Date.now()}`, text: 'Onboarding reset. The welcome card is back.', timeoutMs: 3200 });
  };

  const handleChangeView = (v: ViewMode) => {
    if (v === '4D') {
      if (!selectedBasin && allBasins.length > 0) {
        setSelectedBasin(allBasins.find((b) => b.properties.basin_id === DEFAULT_BASIN_ID) ?? allBasins[0]);
      }
      openBlockView();
      return;
    }
    setViewMode(v);
  };

  const learnItems: MenuItem[] = [
    { id: 'wizard', label: t('welcome.primaryCta'), hint: 'Three short steps to pick a region and a variable', onSelect: openWizard },
    { id: 'tour', label: t('menu.guidedTour'), onSelect: () => openTour(false) },
    { id: 'demo', label: t('welcome.secondaryCta'), hint: 'Plays the tour automatically', onSelect: () => openTour(true) },
    { id: 'featured', label: t('menu.featuredPair'), hint: 'West vs. East Antarctica ice balance, opposite trends', onSelect: openFeaturedComparison },
    { id: 'interface', label: t('menu.interfaceMap'), hint: 'What each part of the screen does', onSelect: () => setShowOnboardingGuide(true) },
    { id: 'about', label: t('menu.aboutProject'), onSelect: () => setShowNarrativeModal(true) },
  ];
  const toolItems: MenuItem[] = [
    { id: 'cases', label: t('menu.caseStudies'), hint: 'Eight curated investigations', onSelect: () => setShowCaseFilesModal(true) },
    { id: 'matrix', label: t('menu.compareAllBasins'), hint: 'Every region in one table', onSelect: () => setShowUltimateDashboard(true) },
    { id: 'pairs', label: t('menu.comparePaired'), hint: 'Paired regions, side by side', onSelect: openPairs },
    {
      id: 'fact-check',
      label: t('menu.factCheck'),
      hint: 'Verify a hydrological claim against GRACE & multi-sensor evidence',
      onSelect: () => {
        setActiveMode('AGENT');
        setShowRightDock(true);
      },
    },
    { id: 'csv-import', label: t('menu.loadCsv'), hint: 'Client-side POWER, Giovanni, AppEEARS & NOAA analysis', onSelect: () => setShowCsvImporterModal(true) },
    { id: 'probe', label: t('menu.probePoint'), hint: 'Click the map, or type coordinates in search', onSelect: showProbeHint },
    { id: 'reset', label: t('menu.resetOnboarding'), quiet: true, onSelect: resetOnboarding },
  ];

  const pairs = useMemo(() => regionPairs(allBasins, summaryMeta), [allBasins, summaryMeta]);

  const commands: OmniboxCommand[] = [
    ...learnItems.map((i) => ({
      id: `learn-${i.id}`,
      label: i.label,
      section: 'Learn',
      keywords: `${i.hint ?? ''} ${LEARN_KEYWORDS[i.id] ?? ''}`,
      run: i.onSelect,
    })),
    ...toolItems.map((i) => ({
      id: `tools-${i.id}`,
      label: i.label,
      section: 'Tools',
      keywords: `${i.hint ?? ''} ${i.id === 'matrix' ? 'matrix dashboard table' : ''} ${i.id === 'cases' ? 'case files' : ''} ${i.id === 'pairs' ? 'dipole pair opposite compare' : ''} ${i.id === 'fact-check' ? 'fact check claim verify evidence' : ''} ${i.id === 'csv-import' ? 'csv tsv import upload power giovanni appeears noaa' : ''}`,
      run: i.onSelect,
    })),
    { id: 'view-3d', label: 'Show the 3D globe', section: 'View', keywords: 'globe 3d', run: () => handleChangeView('3D') },
    { id: 'view-2d', label: 'Show the 2D map', section: 'View', keywords: 'map flat 2d', run: () => handleChangeView('2D') },
    { id: 'view-4d', label: 'Show the subsurface view', section: 'View', keywords: '4d block underground voxel', run: () => handleChangeView('4D') },
    { id: 'tab-inspect', label: 'Inspect the selected region', section: 'Panel', keywords: 'inspect details statistics', run: () => handleChangeMode('REMOTE_SENSING') },
    { id: 'tab-gis', label: 'Region select (draw an area)', section: 'Panel', keywords: 'gis lasso area select', run: () => handleChangeMode('GIS') },
    { id: 'tab-ask', label: 'Ask the analyst', section: 'Panel', keywords: 'ai agent ask question', run: () => handleChangeMode('AGENT') },
    {
      id: 'mode-plain',
      label: isStudentMode ? 'Switch to technical labels' : 'Switch to plain labels',
      section: 'Panel',
      keywords: 'student geophysicist plain technical',
      run: () => setIsStudentMode((v) => !v),
    },
    { id: 'share', label: 'Copy a link to this view', section: 'Share', keywords: 'share url link', run: handleShareFinding },
    ...pairs.map((p) => ({
      id: `pair-${p.a.properties.basin_id}`,
      label: `Compare ${p.a.properties.basin_name} and ${p.b.properties.basin_name}`,
      section: 'Compare',
      keywords: p.name,
      run: () => handleCompareCustomBasins(p.a, p.b, p.name, p.mechanism),
    })),
  ];

  // Four-state significance control over confidenceFilter + significanceLock state (and URL params)
  const significance: SignificanceLevel =
    confidenceFilter === 'disputed'
      ? 'disputed'
      : confidenceFilter === 'high'
      ? 'high'
      : confidenceFilter === 'likely' || significanceLock
      ? 'likely'
      : 'all';
  const handleChangeSignificance = (s: SignificanceLevel) => {
    if (s === 'all') {
      setConfidenceFilter('all');
      setSignificanceLock(false);
    } else if (s === 'disputed') {
      setConfidenceFilter('disputed');
      setSignificanceLock(false);
    } else if (s === 'likely') {
      setConfidenceFilter('likely');
      setSignificanceLock(true);
    } else {
      setConfidenceFilter('high');
      setSignificanceLock(true);
    }
  };

  const partner = selectedBasin?.properties.dipole_partner_id
    ? allBasins.find((b) => b.properties.basin_id === selectedBasin.properties.dipole_partner_id)
    : undefined;

  const period = summaryMeta?.temporal_range
    ? (summaryMeta.temporal_range as [string, string])
        .map((d) =>
          new Date(`${d.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-GB', {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          })
        )
        .join(' to ')
    : '2002 to 2026';

  const rightTitle = selectedBasin
    ? selectedBasin.properties.basin_name
    : probeLocation
      ? t('answer.pointProbe')
      : t('answer.noRegionSelected');

  const openSubsurface = () => handleChangeView('4D');

  // One notification at a time: a notice (toast or hint) wins over a natural-event banner.
  const notification = notice
    ? { key: notice.id, text: notice.text, sub: undefined as string | undefined, curated: false, action: notice.action, onClose: () => setNotice(null) }
    : activeEonetEvent
      ? {
          key: `eonet-${activeEonetEvent.title}`,
          text: `Natural event: ${activeEonetEvent.title}`,
          sub: `${activeEonetEvent.curated ? 'Scenario event' : 'NASA EONET'}, ${activeEonetEvent.date}`,
          curated: !!activeEonetEvent.curated,
          action:
            activeEonetEvent.nearestBasinId || activeEonetEvent.hostBasinId || activeEonetEvent.coordinates
              ? {
                  label: allBasins.some(
                    (b) =>
                      b.properties.basin_id === activeEonetEvent.nearestBasinId ||
                      b.properties.basin_id === activeEonetEvent.hostBasinId
                  )
                    ? 'Inspect region'
                    : 'Probe this point',
                  run: () => {
                    const match =
                      allBasins.find((b) => b.properties.basin_id === activeEonetEvent.nearestBasinId) ||
                      allBasins.find((b) => b.properties.basin_id === activeEonetEvent.hostBasinId);
                    if (match) {
                      selectBasin(match);
                    } else {
                      setActiveCaseStudy(null);
                      setSelectedBasin(null);
                      setProbeLocation({
                        lat: activeEonetEvent.lat ?? activeEonetEvent.coordinates[1],
                        lon: activeEonetEvent.lon ?? activeEonetEvent.coordinates[0],
                      });
                    }
                    setActiveEonetEvent(null);
                  },
                }
              : undefined,
          onClose: () => setActiveEonetEvent(null),
        }
      : null;

  const activeCaseLabel =
    activeCaseStudy === CASE_07_SEA_CO_PLUME.id
      ? 'Case 7 active: 2015 Indonesian El Niño peat fires'
      : (() => {
          const c = DETECTIVE_CASES.find((x) => x.id === activeCaseStudy);
          return c ? `${c.caseNumber} active: ${c.title}` : 'Case study active';
        })();

  const isCanvasPaused =
    showBlockView ||
    showUltimateDashboard ||
    Boolean(compareData) ||
    showCsvImporterModal ||
    showCaseFilesModal ||
    showDetectiveModal ||
    showIntakeWizard ||
    showNarrativeModal;

  const showHoverTooltip =
    hoveredBasin && hoverPos && hoveredBasin.properties.basin_id !== selectedBasin?.properties.basin_id;

  const regionsOverview = (
    <GISAnalysisPanel
      mode="REMOTE_SENSING"
      allBasins={allBasins}
      selectedEarthClass={selectedEarthClass}
      aoiSelection={aoiSelection}
      onClearAOI={() => setAoiSelection(null)}
      onFlyToBasin={selectBasin}
      onHoverBasin={(b) => setHighlightedBasinId(b ? b.properties.basin_id : null)}
    />
  );

  const trendScanner = (
    <AutonomousTriageSentinel
      className="w-full flex flex-col text-label"
      selectedBasin={selectedBasin}
      allBasins={allBasins}
      isStudentMode={isStudentMode}
      onSelectBasin={(b) => {
        setActiveCaseStudy(null);
        setSelectedBasin(b);
        setProbeLocation(null);
      }}
    />
  );

  return (
    <div className="flex flex-col w-screen h-screen bg-canvas text-ink-1 overflow-hidden font-sans">
      <a
        href="#region-search"
        className="sr-only focus:not-sr-only focus:absolute focus:z-[60] focus:top-2 focus:left-2 btn btn-primary"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('region-search')?.focus();
        }}
      >
        {t('answer.skipToRegions')}
      </a>
      <HeaderBar
        viewMode={viewMode}
        subsurfaceOpen={showBlockView}
        onChangeView={handleChangeView}
        onOpenSearch={() => setShowOmniboxSearch(true)}
        onOpenCsv={() => setShowCsvImporterModal(true)}
        learnItems={learnItems}
        toolItems={toolItems}
        extraRightControls={
          <div className="flex items-center gap-1.5 shrink-0">
            <label className="relative inline-flex items-center shrink-0">
              <GlobeIcon size={14} aria-hidden="true" className="absolute left-2 text-ink-3 pointer-events-none" />
              <select
                aria-label={t('header.languageLabel')}
                value={locale}
                onChange={(e) => {
                  const val = e.target.value;
                  if (isLocale(val)) setLocale(val);
                }}
                className="field h-9 pl-7 pr-2 text-label bg-surface-2 cursor-pointer"
              >
                {LOCALE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn btn-secondary w-9 px-0 shrink-0"
              aria-label={theme === 'dark' ? t('header.lightTheme') : t('header.darkTheme')}
              aria-pressed={theme === 'light'}
              title={theme === 'dark' ? t('header.lightTheme') : t('header.darkTheme')}
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
            </button>
          </div>
        }
        onShare={handleShareFinding}
      />

      <div className="flex-1 min-h-0 flex">
        {showLeftDrawer && (
          <div className="flex min-h-0 shrink-0 max-xl:fixed max-xl:left-0 max-xl:top-14 max-xl:bottom-0 max-xl:z-30 max-xl:shadow-2xl">
            <LeftPanel
              allBasins={allBasins}
              selectedBasinId={selectedBasin?.properties.basin_id ?? null}
              onSelectBasin={selectBasin}
              activeLayer={overlayEnabled ? activeLayer : lastOverlayLayer}
              onChangeLayer={handleChangeLayer}
              overlayEnabled={overlayEnabled}
              onToggleOverlay={handleToggleOverlay}
              year={simulatedYear}
              significance={significance}
              onChangeSignificance={handleChangeSignificance}
              selectedEarthClass={selectedEarthClass}
              onSelectEarthClass={setSelectedEarthClass}
              searchFilter={searchFilter}
              onSearchFilter={setSearchFilter}
              viewMode={viewMode}
              activeVariable={activeVariable}
              onChangeVariable={setActiveVariable}
              mapMode={mapMode}
              onChangeMapMode={setMapMode}
              eofModes={eofModesData}
              summaryMeta={summaryMeta}
              mapVariableIsWater={activeVariable === 'tws'}
              onCollapse={() => setShowLeftDrawer(false)}
            />
          </div>
        )}

        <main className="flex-1 min-w-0 flex flex-col" aria-label="Map">
          <div id="globe-container" className="relative flex-1 min-h-0 overflow-hidden bg-canvas">
            {activeCaseStudy && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 popover bg-surface-1 flex items-center gap-2 pl-3 pr-1 py-1">
                <span className="text-label text-ink-1">{activeCaseLabel}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm px-1.5"
                  aria-label="Close the active case study"
                  onClick={() => setActiveCaseStudy(null)}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            )}
            {viewMode === '2D' ? (
              <AnalyticalMap2D
                allBasins={allBasins}
                selectedBasin={selectedBasin}
                hoveredBasin={hoveredBasin}
                compareData={compareData}
                activeLayer={activeLayer}
                activeVariable={activeVariable}
                mapMode={mapMode}
                eofModes={eofModesData}
                tripleCenterData={tripleCenterData}
                isPaused={isCanvasPaused}
                modelDiagnostics={modelDiagnosticsMap}
                simulatedYear={simulatedYear}
                confidenceFilter={confidenceFilter}
                significanceLock={significanceLock}
                showWind={showWind}
                showDipoles={showDipoles}
                windSpeedScale={windSpeed}
                mode={activeMode}
                selectedEarthClass={selectedEarthClass}
                summaryMeta={summaryMeta}
                aoiSelection={aoiSelection}
                onSelectBasin={(b) => {
                  setSelectedBasin(b);
                  if (b) {
                    setProbeLocation(null);
                    setActiveCaseStudy(null);
                  }
                }}
                onHoverBasin={(b, x, y) => {
                  setHoveredBasin(b);
                  setHoverPos(x !== undefined && y !== undefined ? { x, y } : null);
                }}
                onSelectAOI={(aoi) => setAoiSelection(aoi)}
                onSelectEONETEvent={(ev) => {
                  setActiveEonetEvent(ev);
                  setCameraTarget(ev.coordinates);
                }}
                onToggleWind={() => setShowWind((prev) => !prev)}
                onToggleDipoles={() => setShowDipoles((prev) => !prev)}
                onCompareCustomBasins={(basinA, basinB) => handleCompareCustomBasins(basinA, basinB)}
              />
            ) : (
              <div
                id="globe-keyboard"
                className="absolute inset-0"
                tabIndex={0}
                role="group"
                aria-label="Globe. Arrow keys rotate, plus and minus zoom. The region list is the keyboard way to select a region."
                onFocus={(e) => {
                  if (e.target !== e.currentTarget) return;
                  const c = selectedBasin?.properties.centroid;
                  if (c) kbView.current = { lat: c[1], lon: c[0], alt: kbView.current.alt };
                }}
                onKeyDown={handleGlobeKey}
              >
              <Globe
                ref={globeRef}
                allBasins={allBasins}
                timestamp={now}
                explodeAmount={explodeAmount}
                simulatedYear={simulatedYear}
                confidenceFilter={confidenceFilter}
                significanceLock={significanceLock}
                showWind={showWind}
                showDipoles={showDipoles}
                showStratifiedStack
                compareData={compareData}
                activeLayer={activeLayer}
                epochDeltaMode={epochDeltaMode}
                windSpeedScale={windSpeed}
                extrudeRelief={isExtruded}
                activeProbeCoordinate={probeLocation ? [probeLocation.lat, probeLocation.lon] : null}
                selectedBasinId={selectedBasin ? selectedBasin.properties.basin_id : highlightedBasinId}
                highlightedBasinId={highlightedBasinId}
                cameraTarget={cameraTarget}
                onSelectBasin={(b) => {
                  setSelectedBasin(b);
                  if (b) {
                    setProbeLocation(null);
                    setActiveCaseStudy(null);
                  }
                }}
                onHoverBasin={(b, x, y) => {
                  setHoveredBasin(b);
                  setHoverPos(x !== undefined && y !== undefined ? { x, y } : null);
                }}
                mode={activeMode}
                activeVariable={activeVariable}
                mapMode={mapMode}
                eofModes={eofModesData}
                tripleCenterData={tripleCenterData}
                isPaused={isCanvasPaused}
                modelDiagnostics={modelDiagnosticsMap}
                selectedEarthClass={selectedEarthClass}
                summaryMeta={summaryMeta}
                aoiSelection={aoiSelection}
                onSelectAOI={(aoi) => setAoiSelection(aoi)}
                onSelectEONETEvent={(ev) => {
                  setActiveEonetEvent(ev);
                  setCameraTarget(ev.coordinates);
                }}
                onProbePoint={(probe: ProbePointResult) => {
                  setActiveCaseStudy(null);
                  setSelectedBasin(null);
                  setProbeLocation({ lat: probe.lat, lon: probe.lon });
                  setActiveMode((m) => (m === 'AGENT' ? m : 'REMOTE_SENSING'));
                  setShowRightDock(true);
                }}
                onCompareCustomBasins={(basinA, basinB) => handleCompareCustomBasins(basinA, basinB)}
              />
              </div>
            )}

            {/* Top-left: reopen the left panel */}
            {!showLeftDrawer && (
              <button
                type="button"
                className="btn btn-secondary bg-surface-1 absolute top-3 left-3 z-20"
                onClick={() => setShowLeftDrawer(true)}
                aria-label={t('answer.showLeftPanel')}
              >
                <PanelLeftOpen size={16} aria-hidden="true" />
                <span>{t('answer.layers')}</span>
              </button>
            )}

            {/* Top-right: map options, and reopen the right panel */}
            <div className="absolute top-3 right-3 z-20 flex items-start gap-2">
              <MapOptions
                extrudeRelief={isExtruded}
                onToggleRelief={() => setIsExtruded((v) => !v)}
                showWind={showWind}
                onToggleWind={() => setShowWind((v) => !v)}
                windSpeed={windSpeed}
                onChangeWindSpeed={setWindSpeed}
                showDipoles={showDipoles}
                onToggleDipoles={() => setShowDipoles((v) => !v)}
                epochDelta={epochDeltaMode}
                onToggleEpochDelta={() => setEpochDeltaMode((v) => !v)}
                hasOverlay={epochDeltaSupported(activeLayer)}
                layerSpacing={explodeAmount}
                onChangeLayerSpacing={setExplodeAmount}
                is2D={viewMode === '2D'}
              />
              {!showRightDock && (
                <button
                  type="button"
                  className="btn btn-secondary bg-surface-1"
                  onClick={() => setShowRightDock(true)}
                  aria-label={t('answer.showRightPanel')}
                >
                  <PanelRightOpen size={16} aria-hidden="true" />
                  <span>{t('answer.details')}</span>
                </button>
              )}
            </div>

            {/* Single notification slot */}
            <div role="status" aria-live="polite" className="absolute top-16 left-1/2 -translate-x-1/2 z-20 w-max max-w-[min(560px,calc(100%-2rem))]">
              {notification && (
                <div key={notification.key} className="popover bg-surface-1 flex items-center gap-3 pl-4 pr-1.5 py-1.5">
                  <div className="min-w-0">
                    <div className="text-label text-ink-1">
                      {notification.text}
                      {notification.curated && <span className="tag tag-warn ml-2 align-middle">Curated scenario</span>}
                    </div>
                    {notification.sub && <div className="text-caption text-ink-3">{notification.sub}</div>}
                  </div>
                  {notification.action && (
                    <button type="button" className="btn btn-secondary btn-sm shrink-0" onClick={notification.action.run}>
                      {notification.action.label}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm px-1.5 shrink-0"
                    aria-label="Dismiss notification"
                    onClick={notification.onClose}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {!welcomeDismissed && (
              <WelcomeCard
                onStartQuestion={openWizard}
                onWatchDemo={() => openTour(true)}
                onDismiss={dismissWelcome}
              />
            )}
          </div>

          <Timeline
            year={simulatedYear}
            onYearChange={setSimulatedYear}
            isPlaying={isPlaying}
            onTogglePlay={() => setIsPlaying((v) => !v)}
            speed={playbackSpeed}
            onCycleSpeed={() => setPlaybackSpeed((prev) => (prev === 1 ? 5 : prev === 5 ? 10 : 1))}
            onReset={() => setSimulatedYear(TIMELINE_LAST_OBSERVED)}
          />

          <div className="shrink-0 flex flex-wrap items-center gap-x-5 gap-y-0.5 px-4 py-1.5 bg-canvas border-t border-line text-caption text-ink-3">
            <span>Observed: NASA GRACE and GRACE-FO (JPL mascons), {period}</span>
            {simulatedYear > TIMELINE_LAST_OBSERVED ? (
              <span className="text-warn">
                {simulatedYear}: straight-line extrapolation of the observed trends, for illustration only
                {forwardDrying > 0 && ` (${forwardDrying} significant regions are losing more than 1 cm/yr)`}
              </span>
            ) : (
              <span>
                Before {TIMELINE_LAST_OBSERVED}, the globe grows the single full-record trend from 2002; it is not
                year-by-year data. The 2D map does not change with the year.
              </span>
            )}
            <span className="ml-auto tnum">{utcClockStr}</span>
          </div>
        </main>

        {showRightDock && (
          <aside
            aria-label="Region details"
            className="w-[368px] 2xl:w-96 shrink-0 flex flex-col min-h-0 bg-surface-1 border-l border-line max-lg:fixed max-lg:right-0 max-lg:top-14 max-lg:bottom-0 max-lg:z-30 max-lg:w-full max-lg:max-w-[368px]"
          >
            <div className="px-5 pt-4 flex flex-col gap-3 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <h2 className="m-0 text-title font-semibold text-ink-1 min-w-0 break-words">{rightTitle}</h2>
                <div className="flex items-center gap-1 shrink-0">
                  <div className="seg" role="group" aria-label={t('answer.labelStyleAria')}>
                    <button
                      type="button"
                      className="seg-item h-6 px-2 text-caption"
                      aria-pressed={isStudentMode}
                      onClick={() => setIsStudentMode(true)}
                    >
                      {t('answer.plain')}
                    </button>
                    <button
                      type="button"
                      className="seg-item h-6 px-2 text-caption"
                      aria-pressed={!isStudentMode}
                      onClick={() => setIsStudentMode(false)}
                    >
                      {t('answer.technical')}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm px-1.5"
                    aria-label={t('answer.hideRightPanel')}
                    title={t('answer.hideRightPanel')}
                    onClick={() => setShowRightDock(false)}
                  >
                    <PanelRightClose size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <ModeSwitcherHUD activeMode={activeMode} onChangeMode={handleChangeMode} />
            </div>

            <div
              id="right-panel-tabpanel"
              role="tabpanel"
              aria-labelledby={activeMode === 'GIS' ? 'tab-region-select' : activeMode === 'AGENT' ? 'tab-ask' : 'tab-inspect'}
              className="flex-1 min-h-0 overflow-y-auto px-5 py-4 flex flex-col gap-4"
            >
              {activeMode === 'REMOTE_SENSING' &&
                (selectedBasin ? (() => {
                  const selId = selectedBasin.properties.basin_id;
                  const selectedTripleCenter = tripleCenterData?.basins?.[selId] ?? null;
                  const selectedCausalAndCp = causalAndCpData?.basins?.[selId] ?? null;
                  const selectedNisarHotspot = nisarCatalogData?.hotspots?.[selId] ?? null;
                  const selectedSwotReach = swotHydrocronData?.reaches?.[selId] ?? null;
                  return (
                  <>
                    <AnswerPanel
                      basin={selectedBasin}
                      plain={isStudentMode}
                      onFlyTo={() => setCameraTarget(selectedBasin.properties.centroid)}
                      modelDiagnostics={
                        modelDiagnosticsMap[selId] ??
                        selectedBasin.properties.model_diagnostics ??
                        null
                      }
                      series={selectedBasin.properties.time_series ?? null}
                      tripleCenter={selectedTripleCenter}
                    />
                    <div className="flex flex-wrap gap-2">
                      <button id="voxel-view-btn" type="button" className="btn btn-secondary btn-sm" onClick={openSubsurface}>
                        <Layers size={14} aria-hidden="true" />
                        {t('answer.aquiferIllustration')}
                      </button>
                      {partner && (
                        <button
                          id="dual-compare-btn"
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            handleCompareCustomBasins(
                              selectedBasin,
                              partner,
                              selectedBasin.properties.dipole_system || undefined,
                              selectedBasin.properties.dipole_mechanism
                            )
                          }
                        >
                          <ArrowRightLeft size={14} aria-hidden="true" />
                          {t('answer.compareWithPair')}
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col border-b border-line">
                      <Disclosure title={t('answer.statistics')}>
                        <InspectorStats
                          basin={selectedBasin}
                          plain={isStudentMode}
                          tripleCenter={selectedTripleCenter}
                          causalAndCp={selectedCausalAndCp}
                        />
                        <p className="m-0 text-caption text-ink-3">
                          The side-by-side comparison of the Theil-Sen and ordinary least-squares estimates is under
                          Other variables.
                        </p>
                      </Disclosure>
                      <Disclosure title={t('answer.evidence')}>
                        <TriangulationBadges
                          basin={selectedBasin}
                          isStudentMode={isStudentMode}
                          series={selectedBasin.properties.time_series ?? null}
                          nisarHotspot={selectedNisarHotspot}
                          swotReach={selectedSwotReach}
                        />
                      </Disclosure>
                      <Disclosure title={t('answer.otherVariables')}>
                        {selectedBasin.properties.time_series || attemptedSeriesIds.has(selectedBasin.properties.basin_id) ? (
                          <MultiSensorStack
                            basin={selectedBasin}
                            simulatedYear={simulatedYear}
                            activeVariable={activeVariable}
                            onVariableChange={setActiveVariable}
                            onSelectLayer={handleChangeLayer}
                            isStudentMode={isStudentMode}
                            stripSeasonality={stripSeasonality}
                            onStripSeasonalityChange={setStripSeasonality}
                          />
                        ) : (
                          <div className="py-3 text-caption text-ink-3">Loading basin time series...</div>
                        )}
                        <EcologicalPhasePortrait basin={selectedBasin} />
                      </Disclosure>
                      <Disclosure title={t('answer.compareAnother')}>
                        {partner ? (
                          <p className="m-0 text-label text-ink-2">
                            {selectedBasin.properties.dipole_system ? `${selectedBasin.properties.dipole_system}: ` : ''}
                            studied together with {partner.properties.basin_name} (
                            <span className="tnum">{fmtSigned(partner.properties.theil_sen_slope)} cm/yr</span>).
                          </p>
                        ) : (
                          <p className="m-0 text-label text-ink-2">
                            Pick any other region to compare the two side by side.
                          </p>
                        )}
                        <div className="flex flex-col gap-1.5">
                          <label htmlFor="pair-select" className="text-label font-medium text-ink-2">
                            Compare with
                          </label>
                          <select
                            id="pair-select"
                            className="field w-full"
                            defaultValue=""
                            onChange={(e) => {
                              const targetBasin = allBasins.find((b) => b.properties.basin_id === e.target.value);
                              if (targetBasin) {
                                handleCompareCustomBasins(
                                  selectedBasin,
                                  targetBasin,
                                  `Custom Pair: ${selectedBasin.properties.basin_name} vs. ${targetBasin.properties.basin_name}`
                                );
                                e.target.value = '';
                              }
                            }}
                          >
                            <option value="" disabled>
                              Choose a region
                            </option>
                            {allBasins
                              .filter((b) => b.properties.basin_id !== selectedBasin.properties.basin_id)
                              .map((b) => (
                                <option key={b.properties.basin_id} value={b.properties.basin_id}>
                                  {b.properties.basin_name} ({fmtSigned(b.properties.theil_sen_slope)} cm/yr)
                                </option>
                              ))}
                          </select>
                        </div>
                      </Disclosure>
                      <Disclosure title={t('answer.trendScanner')}>{trendScanner}</Disclosure>
                      <Disclosure title={t('answer.allRegionsOverview')}>{regionsOverview}</Disclosure>
                    </div>
                  </>
                  );
                })() : probeLocation ? (
                  <>
                    <div className="flex flex-col">
                      <VirtualStationProbe
                        lat={probeLocation.lat}
                        lon={probeLocation.lon}
                        allBasins={allBasins}
                        isStudentMode={isStudentMode}
                        onInspectBasin={selectBasin}
                        onClose={() => setProbeLocation(null)}
                      />
                    </div>
                    <div className="flex flex-col border-b border-line">
                      <Disclosure title={t('answer.trendScanner')}>{trendScanner}</Disclosure>
                      <Disclosure title={t('answer.allRegionsOverview')}>{regionsOverview}</Disclosure>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="m-0 text-body text-ink-2">
                      Pick a region in the list or on the map to see what is changing there, by how much, and whether
                      the change is significant.
                    </p>
                    <div className="flex flex-col border-b border-line">
                      <Disclosure title={t('answer.allRegionsOverview')} defaultOpen>
                        {regionsOverview}
                      </Disclosure>
                      <Disclosure title={t('answer.trendScanner')}>{trendScanner}</Disclosure>
                    </div>
                  </>
                ))}

              {activeMode === 'GIS' && (
                <>
                  <section aria-label={t('answer.drawAnArea')} className="flex flex-col gap-2">
                    <h3 className="m-0 text-body font-semibold text-ink-1">{t('answer.drawAnArea')}</h3>
                    <p className="m-0 text-caption text-ink-3">
                      Drag on the map to draw a box. The regions it touches are summarised here, with a live count.
                    </p>
                    <GISAnalysisPanel
                      mode="GIS"
                      allBasins={allBasins}
                      selectedEarthClass={selectedEarthClass}
                      aoiSelection={aoiSelection}
                      onClearAOI={() => setAoiSelection(null)}
                      onFlyToBasin={(b) => {
                        setActiveCaseStudy(null);
                        setSelectedBasin(b);
                        setCameraTarget(b.properties.centroid);
                        setProbeLocation(null);
                      }}
                      onHoverBasin={(b) => setHighlightedBasinId(b ? b.properties.basin_id : null)}
                    />
                  </section>
                  <div className="border-b border-line">
                    <Disclosure key={pairsKey} id="paired-regions" title={t('left.pairedRegions')} meta={`${pairs.length}`} defaultOpen={pairsKey > 0}>
                      <p className="m-0 text-caption text-ink-3">
                        Regions studied together because their water trends may be linked. Opens a side-by-side
                        comparison. Only pairs whose trends have opposite signs are true see-saws.
                      </p>
                      <ul className="m-0 p-0 list-none flex flex-col gap-0.5">
                        {pairs.map((p) => {
                          const opposite = p.a.properties.theil_sen_slope * p.b.properties.theil_sen_slope < 0;
                          return (
                            <li key={`${p.a.properties.basin_id}-${p.b.properties.basin_id}`}>
                              <button
                                type="button"
                                className="w-full text-left px-2 py-1.5 rounded-md bg-transparent border-0 hover:bg-surface-2 cursor-pointer"
                                onClick={() => handleCompareCustomBasins(p.a, p.b, p.name, p.mechanism)}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-body text-ink-1">{p.name}</span>
                                  <span className="tag shrink-0">{opposite ? 'Opposite signs' : 'Same sign'}</span>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 text-caption text-ink-3">
                                  {[p.a, p.b].map((b) => (
                                    <span key={b.properties.basin_id} className="inline-flex items-center gap-1.5 min-w-0">
                                      <span aria-hidden="true" className={`w-2 h-2 rounded-xs ${trendSwatchClass(b)}`} />
                                      <span className="truncate">{b.properties.basin_name}</span>
                                      <span className="tnum text-ink-2">{fmtSigned(b.properties.theil_sen_slope)}</span>
                                    </span>
                                  ))}
                                </div>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </Disclosure>
                  </div>
                </>
              )}

              {activeMode === 'AGENT' && (
                <section aria-label={t('answer.askAnalyst')} className="flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <p className="m-0 text-body text-ink-2">
                      Ask questions about{' '}
                      {selectedBasin ? selectedBasin.properties.basin_name : 'the selected region'}
                      {aoiSelection ? ' and the area you drew' : ''}. Answers come from a built-in template summary unless
                      an AI model is connected.
                    </p>
                    <div>
                      <button type="button" className="btn btn-secondary" onClick={() => setShowDetectiveModal(true)}>
                        {t('answer.openAnalyst')}
                      </button>
                    </div>
                  </div>
                  <div className="border-t border-line pt-3">
                    <ClaimFactChecker
                      allBasins={allBasins}
                      selectedBasin={selectedBasin}
                      onSelectBasin={selectBasin}
                    />
                  </div>
                </section>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Hover tooltip */}
      {showHoverTooltip && (() => {
        if (mapMode !== 'trend') {
          const p = hoveredBasin.properties;
          const diag = modelDiagnosticsMap[p.basin_id] ?? p.model_diagnostics;
          let detail = '';
          if (mapMode === 'consensus') {
            const raw = p.four_test_consensus?.consensus ?? p.test_consensus;
            const label =
              raw === 'AGREE_SIGNIFICANT'
                ? 'Agree significant'
                : raw === 'METHODS_DISAGREE'
                ? 'Methods disagree'
                : raw === 'AGREE_NOT_SIGNIFICANT'
                ? 'Agree not significant'
                : raw || 'Unavailable';
            detail = `4-test consensus: ${label}`;
          } else if (mapMode === 'jpl_csr') {
            const ag = p.jpl_csr_agreement;
            const rText =
              typeof p.jpl_csr_r === 'number' && Number.isFinite(p.jpl_csr_r)
                ? ` (r = ${p.jpl_csr_r.toFixed(2)})`
                : '';
            detail = `JPL vs CSR: ${ag === 'AGREE' ? 'Agree' : ag === 'DIVERGE' ? 'Diverge' : 'Unavailable'}${rText}`;
          } else if (mapMode === 'triple_spread') {
            const entry = tripleCenterData?.basins?.[p.basin_id];
            const cons = entry?.triple_consensus ? entry.triple_consensus.replace('_', ' ') : null;
            detail =
              entry && typeof entry.ensemble_std_cm_yr === 'number' && Number.isFinite(entry.ensemble_std_cm_yr)
                ? `JPL/CSR/GSFC spread: ±${entry.ensemble_std_cm_yr.toFixed(2)} cm/yr${cons ? ` (${cons})` : ''}`
                : 'JPL/CSR/GSFC spread: Unavailable';
          } else if (mapMode === 'driver') {
            const drv = p.optimal_driver;
            const rText =
              typeof p.driver_r === 'number' && Number.isFinite(p.driver_r)
                ? ` (r = ${fmtSigned(p.driver_r, 2)}, lag ${p.driver_lag_months ?? 0} mo)`
                : '';
            detail = drv ? `Driver: ${drv}${rText}` : 'No strong driver';
          } else if (mapMode === 'toe') {
            const toe = p.time_of_emergence_year;
            detail =
              typeof toe === 'number' && Number.isFinite(toe)
                ? `Time of emergence: ${toe}${toe <= 2026 ? ' (emerged)' : toe <= 2040 ? ' (near-term)' : ' (long-term)'}`
                : 'Time of emergence: Not significant';
          } else if (mapMode === 'regime') {
            const label = diag?.regime_label || diag?.best_model || 'Null / flat';
            detail = `Regime model: ${label}`;
          } else if (mapMode === 'eof1' || mapMode === 'eof2') {
            const modeIdx = mapMode === 'eof1' ? 0 : 1;
            const mode = eofModesData?.modes?.[modeIdx];
            const loading = mode?.loadings?.[p.basin_id];
            const varPct =
              typeof mode?.variance_explained_pct === 'number' && Number.isFinite(mode.variance_explained_pct)
                ? ` (${mode.variance_explained_pct.toFixed(1)}% var.)`
                : '';
            const prefix = mapMode === 'eof1' ? 'EOF1' : 'EOF2';
            detail =
              typeof loading === 'number' && Number.isFinite(loading)
                ? `${prefix} loading: ${fmtSigned(loading, 2)}${varPct}`
                : `${prefix} loading: Unavailable${varPct}`;
          }
          return (
            <div
              className="fixed pointer-events-none z-30 px-3 py-2 popover"
              style={{ left: hoverPos.x + 12, top: hoverPos.y - 12 }}
            >
              <div className="text-label font-medium text-ink-1">{p.basin_name}</div>
              <div className="text-caption text-ink-2 tnum">{detail}</div>
            </div>
          );
        }
        if (activeVariable === 'tws') {
          return (
            <div
              className="fixed pointer-events-none z-30 px-3 py-2 popover"
              style={{ left: hoverPos.x + 12, top: hoverPos.y - 12 }}
            >
              <div className="text-label font-medium text-ink-1">{hoveredBasin.properties.basin_name}</div>
              <div className="text-caption text-ink-2 tnum">
                {fmtSigned(hoveredBasin.properties.theil_sen_slope)} cm/yr ·{' '}
                {isSignificant(hoveredBasin) ? 'significant' : 'not significant'} (FDR q ={' '}
                {hoveredBasin.properties.p_value_fdr.toFixed(3)})
              </div>
            </div>
          );
        }
        const st = getVariableStat(hoveredBasin, activeVariable);
        return (
          <div
            className="fixed pointer-events-none z-30 px-3 py-2 popover"
            style={{ left: hoverPos.x + 12, top: hoverPos.y - 12 }}
          >
            <div className="text-label font-medium text-ink-1">{hoveredBasin.properties.basin_name}</div>
            <div className="text-caption text-ink-2 tnum">
              {st.available
                ? `${formatVariableSlope(st.slope, activeVariable)} ${st.unit} · ${
                    st.significant ? 'significant' : 'not significant'
                  } (FDR q = ${st.p.toFixed(3)})`
                : 'Unavailable for this region'}
            </div>
          </div>
        );
      })()}

      <OmniboxSearch
        isOpen={showOmniboxSearch}
        onClose={() => setShowOmniboxSearch(false)}
        allBasins={allBasins}
        summaryMeta={summaryMeta}
        onSelectBasin={selectBasin}
        onSelectCase={handleSelectCase}
        onTriggerProbe={(lat, lon) => {
          setActiveCaseStudy(null);
          setSelectedBasin(null);
          setProbeLocation({ lat, lon });
          setActiveMode('REMOTE_SENSING');
          setShowRightDock(true);
        }}
        onFlyCamera={(lat, lon) => setCameraTarget([lon, lat])}
        commands={commands}
      />

      {/* Subsurface block view (full-screen) */}
      {showBlockView && blockBasin && (
        blockBasin.properties.time_series || attemptedSeriesIds.has(blockBasin.properties.basin_id) ? (
          <StratifiedBlockView
            basin={blockBasin}
            simulatedYear={simulatedYear}
            onYearChange={(y) => setSimulatedYear(y)}
            isStudentMode={isStudentMode}
            onClose={closeBlockView}
          />
        ) : (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 backdrop-blur-sm p-4">
            <div className="popover px-5 py-4 flex items-center gap-3 text-label text-ink-1">
              <span>Loading subsurface basin time series...</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={closeBlockView}>
                {t('answer.cancel')}
              </button>
            </div>
          </div>
        )
      )}

      {compareData && (
        (compareData.regionA.properties.time_series || attemptedSeriesIds.has(compareData.regionA.properties.basin_id)) &&
        (compareData.regionB.properties.time_series || attemptedSeriesIds.has(compareData.regionB.properties.basin_id)) ? (
          <DualCompareInspector
            regionA={compareData.regionA}
            regionB={compareData.regionB}
            allBasins={allBasins}
            summaryMeta={summaryMeta}
            isStudentMode={isStudentMode}
            dipoleName={compareData.dipoleName}
            driverMechanism={compareData.mechanism}
            onChangeRegionA={(b) => setCompareData((prev) => (prev ? { ...prev, regionA: b } : null))}
            onChangeRegionB={(b) => setCompareData((prev) => (prev ? { ...prev, regionB: b } : null))}
            onSwapRegions={() =>
              setCompareData((prev) => (prev ? { ...prev, regionA: prev.regionB, regionB: prev.regionA } : null))
            }
            onClose={() => setCompareData(null)}
          />
        ) : (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 backdrop-blur-sm p-4">
            <div className="popover px-5 py-4 flex items-center gap-3 text-label text-ink-1">
              <span>Loading region comparison time series...</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCompareData(null)}>
                {t('answer.cancel')}
              </button>
            </div>
          </div>
        )
      )}

      {showCaseFilesModal && (
        <CaseFilesModal
          allBasins={allBasins}
          onSelectCase={handleSelectCase}
          onClose={() => setShowCaseFilesModal(false)}
        />
      )}

      {showCsvImporterModal && (
        <CsvImporterModal
          onClose={() => setShowCsvImporterModal(false)}
          isStudentMode={isStudentMode}
          allBasins={allBasins}
        />
      )}

      {showNarrativeModal && (
        <AboutDialog allBasins={allBasins} summaryMeta={summaryMeta} onClose={() => setShowNarrativeModal(false)} />
      )}

      <TrendDetectiveAIModal
        isOpen={showDetectiveModal}
        onClose={() => setShowDetectiveModal(false)}
        basin={selectedBasin}
        allBasins={allBasins}
        summaryMeta={summaryMeta}
        aoiData={
          aoiSelection
            ? {
                bounds: aoiSelection.bounds,
                areaKm2: aoiSelection.areaKm2,
                basins: aoiSelection.intersectingBasins,
              }
            : null
        }
        onSelectBasin={(b) => {
          setSelectedBasin(b);
          setCameraTarget(b.properties.centroid);
          setShowDetectiveModal(false);
        }}
        activeEonetEvents={activeEonetEvent}
        activeCaseStudy={activeCaseStudy}
        partnerName={
          allBasins.find((b) => b.properties.basin_id === (selectedBasin?.properties as { dipole_partner_id?: string } | undefined)?.dipole_partner_id)
            ?.properties.basin_name
        }
      />

      {showUltimateDashboard && (
        <UltimateDashboard
          allBasins={allBasins}
          summaryMeta={summaryMeta}
          eofModes={eofModesData}
          isStudentMode={isStudentMode}
          onSelectBasin={(b) => {
            selectBasin(b);
            setShowUltimateDashboard(false);
          }}
          onOpenBlockView={(b) => {
            setSelectedBasin(b);
            openBlockView();
            setShowUltimateDashboard(false);
          }}
          onLoadBasinSeries={loadBasinSeriesOnDemand}
          loadingSeriesCount={loadingSeriesCount}
          onClose={() => setShowUltimateDashboard(false)}
        />
      )}

      {showGuidedTour && (
        <GuidedDetectiveTour
          isOpen={showGuidedTour}
          onApplyStep={handleApplyTourStep}
          initialAutoPlay={tourAutoPlay}
          onAutoPlayChange={setTourAutoPlay}
          currentAppState={{
            isExtruded,
            significanceLock,
            epochDeltaMode,
            compareData: Boolean(compareData),
            showBlockView,
            activeCaseStudy,
            activeLayer,
            simulatedYear,
            stripSeasonality,
            viewMode,
            activeVariable,
            showIntakeWizard,
            isStudentMode,
          }}
          onClose={handleCloseTour}
        />
      )}

      {showIntakeWizard && (
        <DetectiveIntakeWizard
          isOpen={showIntakeWizard}
          onClose={() => setShowIntakeWizard(false)}
          onComplete={handleCompleteWizard}
          allBasins={allBasins}
        />
      )}

      {/* Interface map, on demand from Learn */}
      <StartupOnboardingOverlay
        isOpen={showOnboardingGuide}
        onClose={handleCloseOnboardingGuide}
        onStartTour={() => openTour(false)}
        onStartAutoDemo={() => openTour(true)}
        onOpenIntakeWizard={openWizard}
      />
    </div>
  );
}
