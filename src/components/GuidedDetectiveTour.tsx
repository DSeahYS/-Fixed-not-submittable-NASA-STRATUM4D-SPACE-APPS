import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Compass,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Check,
  Award,
  X,
  Zap,
  Play,
  Pause,
  Eye,
  BookOpen,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
} from 'lucide-react';
import type { MonitoredVariable } from './MultiSensorStack';

export interface TourStepAction {
  stepIndex: number;
  basinId: string;
  partnerBasinId?: string;
  cameraTarget: [number, number]; // [lon, lat]
  extrudeRelief: boolean;
  significanceLock: boolean;
  openCompare: boolean;
  openBlockView: boolean;
  simulatedYear: number;
  toggleEpochDelta?: boolean;
  activateCase07?: boolean;
  stripSeasonality?: boolean;
  viewMode?: '3D' | '2D' | '4D';
  activeVariable?: MonitoredVariable;
  openIntakeWizard?: boolean;
  probeCoordinate?: [number, number] | null; // [lat, lon]
  isStudentMode?: boolean;
}

export interface TourStep {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  scientificFormula: string;
  whereToLook: string[];
  quizQuestion: string;
  quizOptions: string[];
  quizCorrectIndex: number;
  targetZoneLabel: string;
  targetElementId?: string;
  badgeName: string;
  challengePrompt: string;
  cameraPreset?: { lat: number; lon: number; zoom: number };
  action?: TourStepAction;
}

export interface DemoScene {
  id: string;
  sceneNumber: number;
  title: string;
  subtitle: string;
  caption: string;
  action: TourStepAction;
}

export const DEMO_SCENES: DemoScene[] = [
  {
    id: 'scene-1',
    sceneNumber: 1,
    title: 'Overview and 3D relief',
    subtitle: 'Groundwater overdraft in California Central Valley',
    caption: 'Scene 1 of 8: With 3D relief on, each region rises in proportion to the size of its water-storage trend (Theil-Sen slope). California Central Valley stands out at -0.71 cm/yr (JPL RL06.3 CRI), and Plain mode explains each term in everyday words.',
    action: {
      stepIndex: 0,
      basinId: 'BASIN_CALIFORNIA_CV',
      cameraTarget: [-119.0, 36.0],
      extrudeRelief: true,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      stripSeasonality: false,
      viewMode: '3D',
      activeVariable: 'tws',
      isStudentMode: true,
    },
  },
  {
    id: 'scene-2',
    sceneNumber: 2,
    title: 'Removing the seasonal cycle',
    subtitle: 'Seasonal adjustment and the water balance (dS/dt = P - ET - Q)',
    caption: 'Scene 2 of 8: Subtracting the 12-month seasonal cycle flattens the yearly swing in every variable on the Other variables list (GRACE storage, MODIS NDVI, NASA POWER rainfall/temp/soil, NASA VEDA LIS ET/runoff & OMI NO₂) so the long-term trend is easier to see.',
    action: {
      stepIndex: 1,
      basinId: 'BASIN_CALIFORNIA_CV',
      cameraTarget: [-119.0, 36.0],
      extrudeRelief: true,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      stripSeasonality: true,
      viewMode: '3D',
      activeVariable: 'tws',
      isStudentMode: false,
    },
  },
  {
    id: 'scene-3',
    sceneNumber: 3,
    title: 'The 2D map',
    subtitle: 'Every region at once, with paired-region arcs',
    caption: 'Scene 3 of 8: The 2D map shows all 215 regions (30 flagship + 185 HydroBASINS Level 3) without the globe hiding half of them, along with the paired-region arcs and a zonal mean profile by latitude band.',
    action: {
      stepIndex: 2,
      basinId: 'BASIN_AMAZON_LOWER',
      cameraTarget: [-55.0, -5.0],
      extrudeRelief: false,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      stripSeasonality: false,
      viewMode: '2D',
      activeVariable: 'runoff',
    },
  },
  {
    id: 'scene-4',
    sceneNumber: 4,
    title: 'Opposite trends in one climate pattern',
    subtitle: 'Lower Amazon and the São Francisco basin',
    caption: 'Scene 4 of 8: Contrasting neighboring South American catchments: Lower Amazon (+0.09 cm/yr, METHODS_DISAGREE under ENSO variability) alongside significant drying in the São Francisco basin (-0.97 cm/yr, AGREE_SIGNIFICANT).',
    action: {
      stepIndex: 3,
      basinId: 'BASIN_AMAZON_LOWER',
      partnerBasinId: 'BASIN_SAO_FRANCISCO',
      cameraTarget: [-55.0, -10.0],
      extrudeRelief: true,
      significanceLock: false,
      openCompare: true,
      openBlockView: false,
      simulatedYear: 2026,
      stripSeasonality: false,
      viewMode: '3D',
    },
  },
  {
    id: 'scene-5',
    sceneNumber: 5,
    title: 'When is a trend real?',
    subtitle: '4-test consensus: Original MK versus Hamed-Rao AR(1)',
    caption: 'Scene 5 of 8: Across 2002–2026, Danube (-0.81 cm/yr, ρ₁ = 0.844, FDR q < 0.001) passes all 4 tests (AGREE_SIGNIFICANT), whereas Lower Amazon (+0.09 cm/yr, ρ₁ = 0.891) fails naive MK (p = 0.040) once Hamed-Rao adjusts n* to 25.5 (p = 0.520, METHODS_DISAGREE).',
    action: {
      stepIndex: 4,
      basinId: 'BASIN_DANUBE',
      cameraTarget: [20.0, 45.0],
      extrudeRelief: false,
      significanceLock: true,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      stripSeasonality: true,
      viewMode: '3D',
    },
  },
  {
    id: 'scene-6',
    sceneNumber: 6,
    title: 'Dual-center GRACE RL06.3 & artifact audit',
    subtitle: 'JPL RL06.3 CRI vs. UT CSR RL06.3 and Case 08',
    caption: 'Scene 6 of 8: Every basin is cross-checked between NASA JPL RL06.3 CRI and UT CSR RL06.3 (190 AGREE, 25 DIVERGE). In West Antarctica (JPL -20.67 vs CSR -25.60 cm/yr, r = 0.9995), Case 08 audits C20/C30 harmonic replacement and why the 11-month 2017–2018 gap is never interpolated.',
    action: {
      stepIndex: 5,
      basinId: 'BASIN_WEST_ANTARCTICA',
      cameraTarget: [-105.0, -74.0],
      extrudeRelief: false,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      stripSeasonality: false,
      viewMode: '3D',
      activeVariable: 'tws',
    },
  },
  {
    id: 'scene-7',
    sceneNumber: 7,
    title: 'Subsurface view and a 2032 projection',
    subtitle: 'Clay compaction and infrastructure strain (illustrative)',
    caption: 'Scene 7 of 8: The Subsurface view (Conceptual Aquifer Illustration) opens from the right-hand Inspect panel as a layered block of California Central Valley down to the upper mantle. At 2032 it illustrates how permanent clay compaction (modelled Terzaghi indicator) could reduce storage and strain dams and aqueducts.',
    action: {
      stepIndex: 6,
      basinId: 'BASIN_CALIFORNIA_CV',
      cameraTarget: [-119.0, 36.0],
      extrudeRelief: true,
      significanceLock: false,
      openCompare: false,
      openBlockView: true,
      simulatedYear: 2032,
      viewMode: '4D',
    },
  },
  {
    id: 'scene-8',
    sceneNumber: 8,
    title: 'Case study: 2015 SE Asia CO plume crisis',
    subtitle: 'El Niño peat dewatering and smoke aloft, October 2015',
    caption: 'Scene 8 of 8: Case 07 pairs Aqua AIRS 500 hPa CO imagery (2015-10-14, >250 ppbv) with 2015 GRACE & NASA POWER drought anomalies and wind streamlines (Field et al., 2016, PNAS). Open it from Tools, then Case studies.',
    action: {
      stepIndex: 7,
      basinId: 'BASIN_IOD_EAST',
      cameraTarget: [106.0, 0.5],
      extrudeRelief: false,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2015,
      activateCase07: true,
      viewMode: '3D',
    },
  },
];

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'intro_student_mode',
    title: '1. Plain or Technical wording',
    subtitle: 'Science for students and researchers',
    description: 'Stratum-4D is built for high-school and college earth science as well as graduate geophysics. In the header of the right panel, the Plain | Technical switch controls whether terms such as GRACE gravity anomaly or storativity come with an everyday explanation.',
    scientificFormula: 'Change in water storage (cm) = gravity-derived mass change ÷ density of water',
    whereToLook: [
      'Right panel header: switch between Plain and Technical.',
      'Right panel, Inspect tab, Statistics: each statistic shows its plain label first and the technical name second.',
    ],
    quizQuestion: 'How do the GRACE-FO twin satellites measure underground water changes?',
    quizOptions: [
      'By measuring micron-scale changes in the distance between them as gravity pulls differently',
      'By photographing underground caves',
    ],
    quizCorrectIndex: 0,
    targetZoneLabel: 'Right panel header: Plain | Technical switch',
    badgeName: 'Recruit Investigator',
    challengePrompt: 'Select Plain in the right panel header, then read the Statistics section in Inspect.',
    cameraPreset: { lat: 36.0, lon: -119.0, zoom: 2.5 },
    action: {
      stepIndex: 0,
      basinId: 'BASIN_CALIFORNIA_CV',
      cameraTarget: [-119.0, 36.0],
      extrudeRelief: false,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      toggleEpochDelta: false,
      viewMode: '3D',
      isStudentMode: true,
      openIntakeWizard: false,
    },
  },
  {
    id: 'intake_wizard',
    title: '2. Start with a question',
    subtitle: 'Landscape types and published benchmarks',
    description: 'Not sure where to begin? The question wizard lets you pick a landscape type (desert, rainforest, estuary, megacity, ice), a symptom and a time period, or load a landmark study such as Famiglietti (2011), Rodell (2018), or Field et al. (2016).',
    scientificFormula: 'Hotspot ranking = top 3 regions sorted by |trend slope| within the selected landscape type',
    whereToLook: [
      'Header, Learn menu: choose Start with a question.',
      'Inside the wizard: choose a published paper to set up the sensors for you.',
    ],
    quizQuestion: 'Which biome archetype best captures closed basins with terminal lake desiccation?',
    quizOptions: ['Desert and arid interior (closed basins)', 'Estuary and river delta'],
    quizCorrectIndex: 0,
    targetZoneLabel: 'Header: Learn, then Start with a question',
    badgeName: 'Hypothesis Architect',
    challengePrompt: 'Open the question wizard and try a guided hypothesis.',
    cameraPreset: { lat: 25.0, lon: -90.0, zoom: 2.6 },
    action: {
      stepIndex: 1,
      basinId: 'BASIN_CALIFORNIA_CV',
      cameraTarget: [-119.0, 36.0],
      extrudeRelief: false,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      viewMode: '3D',
      openIntakeWizard: true,
    },
  },
  {
    id: 'q1_q2_globe',
    title: '3. What and where: 3D relief',
    subtitle: 'Trend size for 215 regions',
    description: 'The map shows 215 regions (30 flagship + 185 HydroBASINS Level 3) raised in proportion to the size of their Theil-Sen trend slope across 294 monthly epochs (2002-04 to 2026-09). Red regions are drying and blue regions are wetting.',
    scientificFormula: 'Theil-Sen slope = median of (y_j - y_i) ÷ (t_j - t_i) over all pairs i < j',
    whereToLook: [
      'Map, top right: open Map options and turn on 3D relief.',
      'Left panel: read the Water-storage trend legend (cm/yr) and the region list sorted by trend size.',
    ],
    quizQuestion: 'Why do we use the non-parametric Theil-Sen estimator instead of simple linear regression alone?',
    quizOptions: [
      'It resists extreme flood and drought outliers (up to a 29.3% breakdown point)',
      'It ignores all data after 2015',
    ],
    quizCorrectIndex: 0,
    targetZoneLabel: 'Map options, then 3D relief',
    targetElementId: 'globe-container',
    badgeName: 'Global Topographer',
    challengePrompt: 'Turn on 3D relief and look at the Indus River Basin (-1.10 cm/yr).',
    cameraPreset: { lat: 30.0, lon: 72.0, zoom: 3.2 },
    action: {
      stepIndex: 2,
      basinId: 'BASIN_INDUS',
      cameraTarget: [72.0, 30.0],
      extrudeRelief: true,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      toggleEpochDelta: false,
      viewMode: '3D',
      openIntakeWizard: false,
    },
  },
  {
    id: 'gibs_delta_anomaly',
    title: '4. Satellite image layers and change since the first year',
    subtitle: 'Comparing two years pixel by pixel',
    description: 'The Variable menu in the left panel adds an image layer from NASA GIBS: surface temperature, rainfall, vegetation greenness, carbon monoxide or nitrogen dioxide. Once a layer is on, Map options, Change since the first year, shows how each pixel differs from the first year of the layer.',
    scientificFormula: 'Change = image value in the chosen year - image value in the first year',
    whereToLook: [
      'Left panel: under Variable, pick an image layer.',
      'Map options: turn on Change since the first year (it needs an image layer).',
    ],
    quizQuestion: 'What does Change since the first year show on the map?',
    quizOptions: [
      'How each pixel of the image layer differs from the first year of that layer',
      'Tomorrow’s cloud cover forecast',
    ],
    quizCorrectIndex: 0,
    targetZoneLabel: 'Left panel Variable menu, then Map options',
    badgeName: 'Spectral Analyst',
    challengePrompt: 'Turn on Change since the first year (add an image layer first if the option is greyed out).',
    action: {
      stepIndex: 3,
      basinId: 'BASIN_INDUS',
      cameraTarget: [72.0, 30.0],
      extrudeRelief: false,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      toggleEpochDelta: true,
      viewMode: '3D',
      openIntakeWizard: false,
    },
  },
  {
    id: 'analytical_map_2d',
    title: '5. The 2D map and zonal profile',
    subtitle: 'All 215 regions in one view',
    description: 'A globe hides half the planet at any moment. Switch to the 2D map to see all 215 regions, trace every paired-region arc without occlusion, and read the zonal mean profile (the average by latitude band) along the right edge.',
    scientificFormula: 'Zonal mean at latitude φ = average of the change in water storage over all longitudes at φ',
    whereToLook: [
      'Header: choose 2D map in the view switch (3D globe | 2D map).',
      'Right edge of the 2D map: the zonal mean profile from 90°N to 90°S.',
    ],
    quizQuestion: 'What is the primary analytical advantage of the 2D Equirectangular Twin?',
    quizOptions: [
      'No region is hidden behind the globe, so all 215 regions and the paired-region arcs are visible at once',
      'It removes the ocean basins from Earth',
    ],
    quizCorrectIndex: 0,
    targetZoneLabel: 'Header view switch: 2D map',
    badgeName: 'Cartographic Analyst',
    challengePrompt: 'Switch to the 2D map and look at the zonal profile.',
    action: {
      stepIndex: 4,
      basinId: 'BASIN_AMAZON_LOWER',
      cameraTarget: [-55.0, -5.0],
      extrudeRelief: false,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      viewMode: '2D',
      openIntakeWizard: false,
    },
  },
  {
    id: 'gis_aoi_lasso',
    title: '6. Draw an area and total its water change',
    subtitle: 'Area-weighted totals and sea-level equivalent',
    description: 'In the Region select tab you can draw an area on the map. Stratum-4D integrates its surface area (km²) and estimates the net mass change in gigatons per year (Gt/yr) and the matching sea-level equivalent (mm/yr). The left panel also holds the water balance across all regions.',
    scientificFormula: 'Area = R² · Δλ · |sin φ2 - sin φ1|   and   1 mm of sea level ≈ 361.8 Gt of water',
    whereToLook: [
      'Right panel: open the Region select tab and use Draw an area, then drag on the map.',
      'Left panel: under Landscape type, expand Water balance across all regions.',
    ],
    quizQuestion: 'How many Gigatons (Gt) of continental freshwater loss equal 1 mm of global sea-level rise?',
    quizOptions: ['~361.8 Gigatons (Gt)', '~10 Gigatons (Gt)'],
    quizCorrectIndex: 0,
    targetZoneLabel: 'Right panel: Region select tab',
    badgeName: 'Geodesy Specialist',
    challengePrompt: 'Return to the 3D globe and look at the continental water balance in the left panel.',
    action: {
      stepIndex: 5,
      basinId: 'BASIN_WEST_ANTARCTICA',
      cameraTarget: [-105.0, -74.0],
      extrudeRelief: true,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      viewMode: '3D',
      openIntakeWizard: false,
    },
  },
  {
    id: 'seasonality_water_budget',
    title: '7. Removing the seasonal cycle',
    subtitle: 'The water balance across observed & reanalysis series',
    description: 'Long-term trends can hide inside big seasonal swings. In the right panel, Inspect, Other variables, turn on the seasonal-cycle removal switch to subtract the 12-month climatology across GRACE TWS, MODIS MOD13Q1 NDVI, NASA POWER (rain, temp, soil), and NASA VEDA LIS (ET, runoff).',
    scientificFormula: 'dS/dt = P - ET - Q   and   y′(t) = y(t) - monthly mean + overall mean',
    whereToLook: [
      'Right panel, Inspect tab, Other variables: turn on seasonal-cycle removal to flatten the yearly swing.',
      'Same section: compare NASA VEDA LIS evapotranspiration (ET) and runoff (Q) against GRACE storage.',
    ],
    quizQuestion: 'In the terrestrial water balance equation dS/dt = P - ET - Q, what does ET represent?',
    quizOptions: [
      'Evapotranspiration: water evaporating from soil and transpiring from plant canopies',
      'Extraterrestrial solar wind',
    ],
    quizCorrectIndex: 0,
    targetZoneLabel: 'Inspect tab, Other variables',
    badgeName: 'Hydrologic Modeler',
    challengePrompt: 'Turn on seasonal-cycle removal and look at NASA VEDA LIS runoff (Q) in Technical mode.',
    action: {
      stepIndex: 6,
      basinId: 'BASIN_CALIFORNIA_CV',
      cameraTarget: [-119.0, 36.0],
      extrudeRelief: true,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      stripSeasonality: true,
      viewMode: '3D',
      activeVariable: 'runoff',
      isStudentMode: false,
      openIntakeWizard: false,
    },
  },
  {
    id: 'cuahsi_fdc_hydrology',
    title: '8. Water years and flow duration curves',
    subtitle: 'Exceedance probability P(Q ≥ q) and CSV export',
    description: 'Hydrologists group data by water year (1 October to 30 September) so winter snow and spring melt stay in one cycle. In Inspect, Other variables, the WY and FDC buttons switch to water years and draw the flow duration curve, which separates flood flow (Q10), median flow (Q50) and drought flow (Q90).',
    scientificFormula: 'P(Q ≥ q) = m ÷ (N + 1) × 100%',
    whereToLook: [
      'Right panel, Inspect tab, Other variables: use WY for water years and FDC for the flow duration curve.',
      'Same toolbar: Export CSV downloads the region’s series, or use Tools > Import CSV for external data.',
    ],
    quizQuestion: 'What does the Q90 threshold on a Flow Duration Curve represent?',
    quizOptions: [
      'Low-flow hydrologic drought margin exceeded 90% of the time (lowest 10% of flows)',
      'Extreme flood peak exceeded only 1% of the time',
    ],
    quizCorrectIndex: 0,
    targetZoneLabel: 'Inspect tab, Other variables: WY, FDC, Export CSV',
    badgeName: 'CUAHSI Hydrologist',
    challengePrompt: 'Select the Yangtze runoff series and try the flow duration curve.',
    action: {
      stepIndex: 7,
      basinId: 'BASIN_YANGTZE',
      cameraTarget: [112.0, 31.0],
      extrudeRelief: true,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      stripSeasonality: false,
      viewMode: '3D',
      activeVariable: 'runoff',
      openIntakeWizard: false,
    },
  },
  {
    id: 'dual_grace_artifact_audit',
    title: '9. Dual-center GRACE RL06.3, 4-test consensus & Case 08',
    subtitle: 'JPL vs. CSR verification and the point probe',
    description: 'Stratum-4D verifies every basin across NASA JPL RL06.3 CRI and UT CSR RL06.3 mascons (190 AGREE, 25 DIVERGE) and runs a 4-test consensus without double pre-whitening. Open Case 08 in Tools > Case studies to inspect how bridging the 11-month 2017–2018 gap or swapping SLR C20/C30 harmonics shifts slopes and p-values. Click any open spot on the map for a live NASA POWER point probe.',
    scientificFormula: 'Δslope = β(JPL RL06.3 CRI) − β(UT CSR RL06.3)   and   4-test consensus (MK, Hamed-Rao, Seasonal MK, OLS AR(1))',
    whereToLook: [
      'Right panel, Inspect tab, Statistics: compare JPL RL06.3 vs. CSR RL06.3 and the 4-Test Consensus Matrix.',
      'Tools menu > Case studies > Case 08: inspect the gap-interpolation and C20/C30 artifact audit.',
    ],
    quizQuestion: 'Why does Stratum-4D preserve the 11-month 2017–2018 GRACE-to-GRACE-FO gap as null instead of linearly interpolating?',
    quizOptions: [
      'Linear interpolation fabricates 11 synthetic points, altering effective sample size n* and deflating p-values',
      'Linear interpolation deletes the seasonal cycle',
    ],
    quizCorrectIndex: 0,
    targetZoneLabel: 'Inspect tab, Statistics: JPL vs. CSR & 4-Test Consensus',
    badgeName: 'Dual-Center Auditor',
    challengePrompt: 'Inspect West Antarctica (JPL -20.67 vs. CSR -25.60 cm/yr, r = 0.9995) and its 4-test matrix.',
    action: {
      stepIndex: 8,
      basinId: 'BASIN_WEST_ANTARCTICA',
      cameraTarget: [-105.0, -74.0],
      extrudeRelief: false,
      significanceLock: false,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      stripSeasonality: false,
      viewMode: '3D',
      activeVariable: 'tws',
      openIntakeWizard: false,
    },
  },
  {
    id: 'q3_dipole',
    title: '10. Opposite trends in one pattern',
    subtitle: 'One driver, contrasting regional trends',
    description: 'One climate driver can affect neighboring regions differently. Over 2002–2026, the Lower Amazon shows a flat/uncertain trajectory (+0.09 cm/yr, METHODS_DISAGREE) under strong ENSO swings, while the São Francisco basin exhibits significant drying (-0.97 cm/yr, AGREE_SIGNIFICANT).',
    scientificFormula: 'sign(trend A) ≠ sign(trend B)   and   partial correlation of A and B given ENSO',
    whereToLook: [
      'Right panel, Inspect tab: choose Compare with its pair (shown when the region has a partner).',
      'Tools menu: Compare paired regions lists curated and auto-discovered pairs in the Region select tab, tagged Opposite signs or Same sign (with Confirmed Anti-Phase Dipole or Paired Regional Contrast in the Compare modal).',
    ],
    quizQuestion: 'What evidence would support the idea that two opposite regional trends share one climate driver?',
    quizOptions: [
      'Opposite slope signs (sign(β_A) ≠ sign(β_B)) coupled with high partial correlation attribution to ENSO/IOD',
      'Both basins having zero slope',
    ],
    quizCorrectIndex: 0,
    targetZoneLabel: 'Inspect tab: Compare with its pair',
    targetElementId: 'dual-compare-btn',
    badgeName: 'Dipole Navigator',
    challengePrompt: 'Open the pair comparison and check the shared ENSO link.',
    cameraPreset: { lat: -10.0, lon: -55.0, zoom: 3.5 },
    action: {
      stepIndex: 9,
      basinId: 'BASIN_AMAZON_LOWER',
      partnerBasinId: 'BASIN_SAO_FRANCISCO',
      cameraTarget: [-55.0, -10.0],
      extrudeRelief: true,
      significanceLock: false,
      openCompare: true,
      openBlockView: false,
      simulatedYear: 2026,
      viewMode: '3D',
      activeVariable: 'tws',
    },
  },
  {
    id: 'q4_red_noise_horizon',
    title: '11. Is the trend significant?',
    subtitle: 'Original MK, Hamed-Rao AR(1) and the 4-test consensus',
    description: 'Month-to-month persistence (ρ₁) shrinks effective sample size n*. Through 2026-09, the Danube Basin (-0.81 cm/yr, ρ₁ = 0.844, n* = 26.2, FDR q < 0.001) passes all four tests (AGREE_SIGNIFICANT). By contrast, Lower Amazon (+0.09 cm/yr, ρ₁ = 0.891) triggers naive MK (p = 0.040) but fails Hamed-Rao (p = 0.520, n* = 25.5), flagging METHODS_DISAGREE.',
    scientificFormula: 'Effective sample size N* = n ÷ VIF   and   4-test consensus (no double pre-whitening)',
    whereToLook: [
      'Left panel: the Significance control (All | Significant | Strong) hides regions that fail FDR q < 0.05 (155/215 pass).',
      'Right panel, Inspect tab, Statistics: compare the 4-Test Consensus Matrix and block-bootstrap 95% CI.',
    ],
    quizQuestion: 'Why does naive Mann-Kendall or OLS regression often produce false-positive trends in climate time series?',
    quizOptions: [
      'It ignores lag-1 autocorrelation (yearly memory), so it overstates the effective sample size N*',
      'It uses too many satellites',
    ],
    quizCorrectIndex: 0,
    targetZoneLabel: 'Left panel: Significance control',
    targetElementId: 'significance-lock-btn',
    badgeName: 'Red-Noise Debunker',
    challengePrompt: 'Choose Significant in the left panel and inspect the Danube 4-test consensus matrix.',
    cameraPreset: { lat: 45.0, lon: 20.0, zoom: 4.0 },
    action: {
      stepIndex: 10,
      basinId: 'BASIN_DANUBE',
      cameraTarget: [20.0, 45.0],
      extrudeRelief: false,
      significanceLock: true,
      openCompare: false,
      openBlockView: false,
      simulatedYear: 2026,
      viewMode: '3D',
    },
  },
  {
    id: 'voxel_cutaway_crisis',
    title: '12. Subsurface view and a case study',
    subtitle: 'Aquifer compaction to 2035 and the October 2015 smoke plume',
    description: 'Open the Subsurface view to explore a layered block and an illustrative scenario of dam shortfall and clay compaction (more than 20 mm/yr) to 2035. Then open Tools, Case studies, Case 7 to follow peat dewatering and a 5,500 m carbon monoxide plume across SE Asia.',
    scientificFormula: 'Skeletal storage coefficient = change in thickness ÷ change in head (inelastic compaction)',
    whereToLook: [
      'Right panel, Inspect tab: open Subsurface (Conceptual Aquifer Illustration).',
      'Tools menu: Case studies, then Case 7.',
    ],
    quizQuestion: 'What happens when aquifer pumping drops hydraulic head below the preconsolidation threshold?',
    quizOptions: [
      'Clay pores collapse inelastically, causing permanent subsidence and lost storage',
      'The aquifer expands upward',
    ],
    quizCorrectIndex: 0,
    targetZoneLabel: 'Inspect tab: Subsurface view',
    targetElementId: 'voxel-view-btn',
    badgeName: 'Master Earth Detective',
    challengePrompt: 'Open the Subsurface view at the year 2032.',
    cameraPreset: { lat: 36.0, lon: -119.0, zoom: 4.5 },
    action: {
      stepIndex: 11,
      basinId: 'BASIN_CALIFORNIA_CV',
      cameraTarget: [-119.0, 36.0],
      extrudeRelief: true,
      significanceLock: false,
      openCompare: false,
      openBlockView: true,
      simulatedYear: 2032,
      viewMode: '4D',
    },
  },
];

export interface GuidedDetectiveTourProps {
  isOpen?: boolean;
  onClose: () => void;
  onSelectStep?: (step: TourStep) => void;
  onApplyStep?: (action: TourStepAction) => void;
  onExecuteMicroChallenge?: (stepIndex: number) => void;
  initialAutoPlay?: boolean;
  onAutoPlayChange?: (active: boolean) => void;
  currentAppState?: {
    isExtruded?: boolean;
    significanceLock?: boolean;
    epochDeltaMode?: boolean;
    compareData?: boolean;
    showBlockView?: boolean;
    activeCaseStudy?: string | null;
    activeLayer?: string;
    simulatedYear?: number;
    stripSeasonality?: boolean;
    viewMode?: '3D' | '2D' | '4D';
    activeVariable?: MonitoredVariable;
    showIntakeWizard?: boolean;
    isStudentMode?: boolean;
  };
}

const SCENE_DURATION_MS = 11250; // 11.25s per scene × 8 scenes = 90s comprehensive walkthrough
const TOTAL_DEMO_MS = DEMO_SCENES.length * SCENE_DURATION_MS;

const CLASSROOM_PHASES = [
  {
    minutes: '0–5 min',
    title: 'Explore & Spot Disagreement',
    detail: 'Switch to Plain mode, open Danube vs. Lower Amazon, and spot where naive vs. memory-adjusted trend tests disagree.',
    jumpStepIdx: 10,
    jumpLabel: 'Jump to Lesson 11',
  },
  {
    minutes: '5–10 min',
    title: 'Split Breakpoint / Dual-Center Check',
    detail: 'Compare NASA JPL RL06.3 CRI vs. UT CSR RL06.3 slopes, check why the 2017–2018 gap stays blank, and test a breakpoint.',
    jumpStepIdx: 8,
    jumpLabel: 'Jump to Lesson 9',
  },
  {
    minutes: '10–15 min',
    title: 'Load Your Own NASA CSV',
    detail: 'Open Tools > Import CSV, load the sample NASA POWER file (or your own), toggle seasonal removal, and compare against a basin.',
    jumpStepIdx: null,
    jumpLabel: null,
  },
] as const;

function buildClassroomLabSheetHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>STRATUM-4D — 15-Minute Classroom Lab Sheet</title>
<style>
  * { box-sizing: border-box; }
  body {
    font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
    color: #111827;
    background: #ffffff;
    max-width: 820px;
    margin: 0 auto;
    padding: 28px 24px 40px;
    line-height: 1.45;
  }
  h1 { font-size: 1.45rem; margin: 0 0 4px; }
  h2 { font-size: 1.05rem; margin: 20px 0 8px; padding-bottom: 4px; border-bottom: 1.5px solid #1f2937; }
  p { margin: 4px 0 8px; font-size: 0.92rem; }
  .subtitle { color: #4b5563; font-size: 0.9rem; margin-bottom: 14px; }
  .meta {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
    border: 1px solid #d1d5db;
    border-radius: 6px;
    padding: 10px 12px;
    margin-bottom: 18px;
    font-size: 0.88rem;
  }
  .meta div { border-bottom: 1px solid #9ca3af; padding-bottom: 10px; color: #374151; }
  .phase {
    border: 1px solid #d1d5db;
    border-radius: 6px;
    padding: 12px 14px;
    margin-bottom: 14px;
    break-inside: avoid;
  }
  .badge {
    display: inline-block;
    background: #f3f4f6;
    border: 1px solid #9ca3af;
    border-radius: 4px;
    font-size: 0.78rem;
    font-weight: 600;
    padding: 2px 7px;
    margin-right: 8px;
  }
  .prompt { margin: 8px 0 4px; font-weight: 600; font-size: 0.9rem; }
  .lines {
    height: 22px;
    border-bottom: 1px dashed #9ca3af;
    margin-bottom: 6px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 8px;
    font-size: 0.86rem;
  }
  th, td {
    border: 1px solid #d1d5db;
    padding: 6px 8px;
    text-align: left;
  }
  th { background: #f3f4f6; font-weight: 600; }
  .note {
    background: #f9fafb;
    border-left: 3px solid #4b5563;
    padding: 8px 12px;
    font-size: 0.84rem;
    color: #374151;
    margin-top: 12px;
  }
  @media print {
    body { padding: 0; max-width: none; }
    .no-print { display: none; }
  }
</style>
</head>
<body>
  <div class="no-print" style="margin-bottom:14px;text-align:right;">
    <button onclick="window.print()" style="padding:6px 12px;border:1px solid #374151;background:#111827;color:#fff;border-radius:4px;cursor:pointer;">Print / Save as PDF</button>
  </div>
  <h1>STRATUM-4D: 15-Minute Classroom Earth-Water Lab</h1>
  <p class="subtitle">Satellite hydrology activity tied to Guided Tour checkpoints and the client-side NASA CSV Workbench.</p>
  <div class="meta">
    <div><strong>Student Name:</strong></div>
    <div><strong>Date / Period:</strong></div>
    <div><strong>Target Basin:</strong></div>
  </div>

  <section class="phase">
    <h2><span class="badge">0–5 min</span>Part 1 — Explore &amp; Spot Disagreement (Lessons 1, 3 &amp; 11)</h2>
    <p>Switch the right panel header to <strong>Plain</strong> mode, turn on <strong>3D relief</strong>, and inspect <strong>Danube Basin</strong> and <strong>Lower Amazon</strong>.</p>
    <p class="prompt">1. Record the typical yearly water-storage change (cm/yr) and 4-check agreement status:</p>
    <table>
      <thead>
        <tr>
          <th>Basin</th>
          <th>Yearly Change (cm/yr)</th>
          <th>4-Check Agreement</th>
          <th>Month-to-month persistence (&rho;<sub>1</sub>)</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>Danube Basin</td><td></td><td></td><td></td></tr>
        <tr><td>Lower Amazon</td><td></td><td></td><td></td></tr>
      </tbody>
    </table>
    <p class="prompt">2. Why can a basic trend test flag a trend as significant when a memory-adjusted test disagrees?</p>
    <div class="lines"></div>
    <div class="lines"></div>
  </section>

  <section class="phase">
    <h2><span class="badge">5–10 min</span>Part 2 — Split Breakpoint &amp; Dual-Center Check (Lessons 9 &amp; 10)</h2>
    <p>Inspect <strong>West Antarctica</strong> (or a basin of your choice) and compare <strong>NASA JPL RL06.3 CRI</strong> against <strong>UT CSR RL06.3</strong>. Then compare two paired basins (e.g. Lower Amazon vs. S&atilde;o Francisco).</p>
    <table>
      <thead>
        <tr>
          <th>Check</th>
          <th>Value Observed</th>
          <th>Agree / Diverge / Notes</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>JPL RL06.3 CRI slope (cm/yr)</td><td></td><td></td></tr>
        <tr><td>UT CSR RL06.3 slope (cm/yr)</td><td></td><td></td></tr>
        <tr><td>Paired-basin trend difference test</td><td></td><td></td></tr>
      </tbody>
    </table>
    <p class="prompt">3. Why does STRATUM-4D leave the 11-month 2017–2018 GRACE-to-GRACE-FO gap blank instead of drawing a straight line across it?</p>
    <div class="lines"></div>
    <div class="lines"></div>
  </section>

  <section class="phase">
    <h2><span class="badge">10–15 min</span>Part 3 — Load Your Own NASA CSV (CSV Workbench)</h2>
    <p>Open <strong>Tools &gt; Import CSV</strong>. Drop a CSV from NASA POWER, Giovanni, AppEEARS, or click <strong>Load sample NASA POWER CSV</strong>.</p>
    <table>
      <thead>
        <tr>
          <th>Diagnostic</th>
          <th>12-Mo Seasonal Cycle Removed</th>
          <th>Raw Series (Seasonal Kept)</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>Column &amp; unit tested</td><td></td><td></td></tr>
        <tr><td>Typical yearly change (Theil-Sen slope)</td><td></td><td></td></tr>
        <tr><td>4-check agreement verdict</td><td></td><td></td></tr>
        <tr><td>Biggest shift year (Pettitt)</td><td></td><td></td></tr>
        <tr><td>Years needed to confirm (Weatherhead)</td><td></td><td></td></tr>
      </tbody>
    </table>
    <p class="prompt">4. Use "Compare against a STRATUM-4D basin" to align your CSV with a basin variable (e.g. water storage, rainfall, or temperature):</p>
    <p style="font-size:0.86rem;">Basin chosen: ______________________ &nbsp; Variable: ____________ &nbsp; Overlap (n): ______ &nbsp; Correlation (r): ______ &nbsp; Trend difference verdict: ________________________</p>
    <p class="prompt">5. One-sentence takeaway (remember: matching swings do not automatically prove cause):</p>
    <div class="lines"></div>
  </section>

  <p class="note">
    <strong>Scientific honesty reminder:</strong> Subsurface 3D cutaway views are conceptual educational illustrations driven by basin-level satellite and modelled indicators — not site-specific borehole surveys or direct InSAR measurements.
  </p>
</body>
</html>`;
}

export function GuidedDetectiveTour({
  isOpen,
  onClose,
  onSelectStep,
  onApplyStep,
  onExecuteMicroChallenge,
  initialAutoPlay = false,
  onAutoPlayChange,
  currentAppState,
}: GuidedDetectiveTourProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});

  // 90s Auto-Play Demonstration Mode State
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(Boolean(initialAutoPlay));
  const [demoSceneIdx, setDemoSceneIdx] = useState<number>(0);
  const [demoElapsedMs, setDemoElapsedMs] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const autoPlayRef = useRef<{ sceneIdx: number }>({ sceneIdx: 0 });
  const elapsedRef = useRef(0);
  const [collapsed, setCollapsed] = useState(false);
  const [classroomMode, setClassroomMode] = useState(false);
  const asideRef = useRef<HTMLElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const wizardOpen = Boolean(currentAppState?.showIntakeWizard);

  const onApplyStepRef = useRef(onApplyStep);
  const onSelectStepRef = useRef(onSelectStep);
  const onAutoPlayChangeRef = useRef(onAutoPlayChange);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onApplyStepRef.current = onApplyStep;
    onSelectStepRef.current = onSelectStep;
    onAutoPlayChangeRef.current = onAutoPlayChange;
    onCloseRef.current = onClose;
  }, [onApplyStep, onSelectStep, onAutoPlayChange, onClose]);

  const launchedAsDemoRef = useRef<boolean>(Boolean(initialAutoPlay));
  const prevInitialAutoPlayRef = useRef<boolean>(false);
  const initiatedFromLessonRef = useRef<boolean>(false);

  const [prevInitialAutoPlayProp, setPrevInitialAutoPlayProp] = useState<boolean>(Boolean(initialAutoPlay));
  if (Boolean(initialAutoPlay) !== prevInitialAutoPlayProp) {
    const nextProp = Boolean(initialAutoPlay);
    setPrevInitialAutoPlayProp(nextProp);
    if (nextProp && !isAutoPlaying) {
      setIsAutoPlaying(true);
      setDemoSceneIdx(0);
      setDemoElapsedMs(0);
      setIsPaused(false);
    }
  }

  useEffect(() => {
    onAutoPlayChangeRef.current?.(isAutoPlaying);
  }, [isAutoPlaying]);

  useEffect(() => {
    if (!prevInitialAutoPlayRef.current && initialAutoPlay) {
      prevInitialAutoPlayRef.current = true;
      if (initiatedFromLessonRef.current) {
        initiatedFromLessonRef.current = false;
        return;
      }
      launchedAsDemoRef.current = true;
      elapsedRef.current = 0;
      autoPlayRef.current.sceneIdx = 0;
      onApplyStepRef.current?.(DEMO_SCENES[0].action);
    } else if (!initialAutoPlay) {
      prevInitialAutoPlayRef.current = false;
      initiatedFromLessonRef.current = false;
    }
  }, [initialAutoPlay]);

  useEffect(() => {
    if (!isAutoPlaying || isPaused) return;

    const interval = setInterval(() => {
      const next = elapsedRef.current + 100;
      if (next >= TOTAL_DEMO_MS) {
        elapsedRef.current = TOTAL_DEMO_MS;
        setDemoElapsedMs(TOTAL_DEMO_MS);
        setIsAutoPlaying(false);
        initiatedFromLessonRef.current = false;
        if (launchedAsDemoRef.current) {
          onCloseRef.current();
        }
        return;
      }
      elapsedRef.current = next;
      setDemoElapsedMs(next);
      const calculatedScene = Math.min(DEMO_SCENES.length - 1, Math.floor(next / SCENE_DURATION_MS));
      if (calculatedScene !== autoPlayRef.current.sceneIdx) {
        autoPlayRef.current.sceneIdx = calculatedScene;
        setDemoSceneIdx(calculatedScene);
        onApplyStepRef.current?.(DEMO_SCENES[calculatedScene].action);
      }
    }, 100);

    return () => clearInterval(interval);
  }, [isAutoPlaying, isPaused]);

  const startAutoPlay = useCallback(() => {
    launchedAsDemoRef.current = false;
    initiatedFromLessonRef.current = true;
    setIsAutoPlaying(true);
    setDemoSceneIdx(0);
    setDemoElapsedMs(0);
    elapsedRef.current = 0;
    setIsPaused(false);
    autoPlayRef.current.sceneIdx = 0;
    onApplyStepRef.current?.(DEMO_SCENES[0].action);
  }, []);

  const jumpToDemoScene = useCallback((idx: number) => {
    const clamped = Math.max(0, Math.min(DEMO_SCENES.length - 1, idx));
    autoPlayRef.current.sceneIdx = clamped;
    setDemoSceneIdx(clamped);
    setDemoElapsedMs(clamped * SCENE_DURATION_MS);
    elapsedRef.current = clamped * SCENE_DURATION_MS;
    onApplyStepRef.current?.(DEMO_SCENES[clamped].action);
  }, []);

  const togglePauseAutoPlay = useCallback(() => {
    setIsPaused((p) => !p);
  }, []);

  const stopAutoPlay = useCallback(() => {
    initiatedFromLessonRef.current = false;
    setIsAutoPlaying(false);
    setIsPaused(false);
    if (launchedAsDemoRef.current) {
      onCloseRef.current();
    }
  }, []);

  // Real-time micro-challenge completion detector across all 12 steps
  const isStepChallengeCompleted = (() => {
    if (completedSteps.includes(currentIndex)) return true;
    if (!currentAppState) return false;
    switch (currentIndex) {
      case 0:
        return Boolean(currentAppState.isStudentMode);
      case 1:
        return Boolean(currentAppState.showIntakeWizard);
      case 2:
        return Boolean(currentAppState.isExtruded);
      case 3:
        return Boolean(currentAppState.epochDeltaMode);
      case 4:
        return currentAppState.viewMode === '2D';
      case 5:
        return currentAppState.viewMode === '3D';
      case 6:
        return Boolean(currentAppState.stripSeasonality);
      case 7:
        return Boolean(currentAppState.activeVariable === 'runoff');
      case 8:
        return Boolean(currentAppState.activeVariable === 'tws' || currentAppState.activeVariable === 'no2');
      case 9:
        return Boolean(currentAppState.compareData);
      case 10:
        return Boolean(currentAppState.significanceLock);
      case 11:
        return Boolean(currentAppState.showBlockView || currentAppState.viewMode === '4D');
      default:
        return false;
    }
  })();

  const isVisible = isOpen ?? true;

  const lessonScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    lessonScrollRef.current?.scrollTo({ top: 0 });
  }, [currentIndex]);

  const effectiveCompletedSteps = useMemo(() => {
    const s = new Set(completedSteps);
    if (isStepChallengeCompleted) {
      s.add(currentIndex);
    }
    return s;
  }, [completedSteps, isStepChallengeCompleted, currentIndex]);

  const handleNext = useCallback(() => {
    if (!completedSteps.includes(currentIndex)) {
      setCompletedSteps((prev) => [...prev, currentIndex]);
    }
    if (currentIndex < TOUR_STEPS.length - 1) {
      setCurrentIndex((prev) => prev + 1);
    } else {
      onCloseRef.current();
    }
  }, [completedSteps, currentIndex]);

  const handlePrev = useCallback(() => {
    if (currentIndex > 0) {
      setCurrentIndex((prev) => prev - 1);
    }
  }, [currentIndex]);

  const handleDownloadLabSheet = useCallback(() => {
    const html = buildClassroomLabSheetHtml();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'stratum4d-classroom-lab-sheet.html';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const lastAppliedLessonRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isVisible) {
      lastAppliedLessonRef.current = null;
      return;
    }
    if (isAutoPlaying || lastAppliedLessonRef.current === currentIndex) {
      return;
    }
    lastAppliedLessonRef.current = currentIndex;
    const step = TOUR_STEPS[currentIndex];
    onSelectStepRef.current?.(step);
    if (step.action) {
      onApplyStepRef.current?.(step.action);
    }
  }, [currentIndex, isVisible, isAutoPlaying]);

  useEffect(() => {
    if (!isVisible || isAutoPlaying) return;
    const targetId = TOUR_STEPS[currentIndex]?.targetElementId;
    if (targetId) {
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        el.classList.add('ring-2', 'ring-focus', 'ring-offset-2', 'ring-offset-canvas');
        const timer = setTimeout(() => {
          el.classList.remove('ring-2', 'ring-focus', 'ring-offset-2', 'ring-offset-canvas');
        }, 3500);
        return () => clearTimeout(timer);
      }
    }
  }, [currentIndex, isVisible, isAutoPlaying]);

  // Move focus into the tour when it opens; give it back to the Learn button when it closes.
  useEffect(() => {
    if (!isVisible) return;
    const opener = document.activeElement as HTMLElement | null;
    return () => {
      const learn = Array.from(document.querySelectorAll<HTMLElement>('header button')).find((b) =>
        /^Learn/.test(b.textContent?.trim() ?? '')
      );
      const target = opener && opener !== document.body && document.contains(opener) ? opener : learn;
      target?.focus?.();
    };
  }, [isVisible]);

  useEffect(() => {
    if (isVisible && !isAutoPlaying && !wizardOpen) nextBtnRef.current?.focus();
  }, [isVisible, isAutoPlaying, wizardOpen]);

  useEffect(() => {
    if (!isVisible) return;
    const onKey = (e: KeyboardEvent) => {
      // Only react when the key is not meant for another control: the page body or the tour card itself.
      const t = e.target as HTMLElement | null;
      if (e.key !== 'Escape' && t && t !== document.body && !asideRef.current?.contains(t)) return;
      if (e.key === 'ArrowRight') {
        if (currentIndex < TOUR_STEPS.length - 1) {
          handleNext();
        } else {
          onCloseRef.current();
        }
      } else if (e.key === 'ArrowLeft' && currentIndex > 0) {
        handlePrev();
      } else if (e.key === 'Escape') {
        if (isAutoPlaying) {
          stopAutoPlay();
        } else {
          onCloseRef.current();
        }
      } else if (e.key === ' ' && isAutoPlaying) {
        e.preventDefault();
        togglePauseAutoPlay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentIndex, isVisible, isAutoPlaying, handleNext, handlePrev, stopAutoPlay, togglePauseAutoPlay]);

  if (!isVisible) return null;

  const step = TOUR_STEPS[currentIndex];
  const progressPct = ((currentIndex + 1) / TOUR_STEPS.length) * 100;
  const currentDemoScene = DEMO_SCENES[demoSceneIdx] || DEMO_SCENES[0];
  const demoTotalPct = Math.min(100, (demoElapsedMs / TOTAL_DEMO_MS) * 100);
  const currentSceneSeconds = Math.min(
    SCENE_DURATION_MS / 1000,
    parseFloat(((demoElapsedMs % SCENE_DURATION_MS) / 1000).toFixed(1))
  );

  const selectedQuizAnswer = quizAnswers[currentIndex];
  const isQuizCorrect = selectedQuizAnswer === step.quizCorrectIndex;

  const handleApplyMicroChallenge = () => {
    if (!completedSteps.includes(currentIndex)) {
      setCompletedSteps((prev) => [...prev, currentIndex]);
    }
    if (step.action) {
      onApplyStepRef.current?.(step.action);
    }
    onExecuteMicroChallenge?.(currentIndex);
  };

  return (
    <>
      {/* 90-second demo: scene caption */}
      {isAutoPlaying && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[60] pointer-events-auto w-full max-w-2xl px-4">
          <section
            aria-label="90-second demo"
            className="popover p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-body font-semibold text-ink-1">90-second demo</h2>
                <span className="tag tnum">
                  Scene {currentDemoScene.sceneNumber} of {DEMO_SCENES.length} ({Math.floor(demoElapsedMs / 1000)}s / 90s)
                </span>
              </div>

              <div className="flex items-center gap-1">
                {DEMO_SCENES.map((sc, i) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => jumpToDemoScene(i)}
                    aria-label={`Scene ${sc.sceneNumber}: ${sc.title}`}
                    aria-current={i === demoSceneIdx ? 'step' : undefined}
                    className={`min-w-6 h-6 px-1 rounded text-micro tnum cursor-pointer border ${
                      i === demoSceneIdx
                        ? 'bg-surface-2 border-line-strong text-ink-1 font-semibold'
                        : 'border-transparent text-ink-3 hover:text-ink-1'
                    }`}
                    title={sc.title}
                  >
                    {sc.sceneNumber}
                  </button>
                ))}
                <button type="button" onClick={togglePauseAutoPlay} className="btn btn-secondary btn-sm ml-1">
                  {isPaused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
                  <span>{isPaused ? 'Resume' : 'Pause'}</span>
                </button>
                <button
                  type="button"
                  onClick={stopAutoPlay}
                  aria-label="Stop the demo"
                  title="Stop the demo (Esc)"
                  className="btn btn-ghost btn-sm px-2"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div
              className="w-full bg-line h-1 rounded-full overflow-hidden"
              role="progressbar"
              aria-label="Demo progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(demoTotalPct)}
            >
              <div className="bg-ink-2 h-full" style={{ width: `${demoTotalPct}%` }} />
            </div>

            <div className="flex flex-col gap-1 text-left" aria-live="polite">
              <div className="flex items-baseline justify-between gap-3 flex-wrap">
                <h3 className="text-body font-semibold text-ink-1">{currentDemoScene.title}</h3>
                <span className="text-caption text-ink-3 tnum">
                  {currentDemoScene.subtitle} ({currentSceneSeconds}s / 11.3s)
                </span>
              </div>
              <p className="text-label text-ink-2 leading-relaxed">{currentDemoScene.caption}</p>
            </div>
          </section>
        </div>
      )}

      {/* Lesson card (hidden while the demo plays; the demo has its own controls) */}
      {!isAutoPlaying && (
      <div
        hidden={wizardOpen}
        className="fixed z-[60] pointer-events-none top-16 left-4 right-4 sm:right-auto sm:left-[304px] sm:w-[26rem]"
      >
        <aside
          ref={asideRef}
          role="dialog"
          aria-modal="false"
          aria-labelledby="guided-tour-title"
          tabIndex={-1}
          className="pointer-events-auto relative w-full max-h-[calc(100vh-11rem)] popover bg-surface-1 flex flex-col overflow-hidden"
        >
          <div className="px-5 py-3 border-b border-line flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <Compass size={18} className="text-ink-2 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-caption text-ink-3 leading-none whitespace-nowrap">Guided tour</p>
                <h2 id="guided-tour-title" className="text-body font-semibold text-ink-1 mt-1 tnum whitespace-nowrap">
                  Lesson {currentIndex + 1} of {TOUR_STEPS.length}
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!isAutoPlaying ? (
                <button type="button" onClick={startAutoPlay} title="Watch the demo (90 seconds)" className="btn btn-secondary btn-sm">
                  <Play size={14} aria-hidden="true" />
                  <span>Watch demo</span>
                </button>
              ) : (
                <button type="button" onClick={togglePauseAutoPlay} className="btn btn-secondary btn-sm">
                  {isPaused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
                  <span>{isPaused ? 'Resume demo' : 'Pause demo'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setCollapsed((c) => !c)}
                aria-label={collapsed ? 'Expand the lesson' : 'Collapse the lesson'}
                aria-expanded={!collapsed}
                className="btn btn-ghost btn-sm px-2"
              >
                {collapsed ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close the tour"
                title="Close the tour (Esc)"
                className="btn btn-ghost btn-sm px-2"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          <p hidden={collapsed} className="px-5 py-2 border-b border-line flex items-center gap-2 text-label text-ink-1 shrink-0">
            <Eye size={14} className="shrink-0 text-ink-2" aria-hidden="true" />
            <span>
              <span className="text-ink-2">Look at: </span>
              {step.targetZoneLabel}
            </span>
          </p>

          <div
            className="w-full bg-line h-1 shrink-0"
            role="progressbar"
            aria-label="Tour progress"
            aria-valuemin={1}
            aria-valuemax={TOUR_STEPS.length}
            aria-valuenow={currentIndex + 1}
          >
            <div className="bg-ink-2 h-1 transition-all duration-300" style={{ width: `${progressPct}%` }} />
          </div>

          {/* Scrollable lesson content: groups are separated by hairlines, not nested boxes */}
          <div ref={lessonScrollRef} hidden={collapsed} className="p-4 sm:p-5 overflow-y-auto flex-1 flex flex-col gap-4">
            <div className="p-2.5 rounded-md border border-line bg-surface-2 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  aria-expanded={classroomMode}
                  onClick={() => setClassroomMode((v) => !v)}
                  className="btn btn-secondary btn-sm"
                >
                  <Clock size={13} aria-hidden="true" />
                  <span>15-Minute Classroom Mode</span>
                  {classroomMode ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadLabSheet}
                  className="btn btn-secondary btn-sm"
                >
                  <Download size={13} aria-hidden="true" />
                  <span>Download Classroom Lab Sheet</span>
                </button>
              </div>
              {classroomMode && (
                <ol className="m-0 p-0 list-none flex flex-col gap-1.5 border-t border-line pt-2 text-caption">
                  {CLASSROOM_PHASES.map((phase) => (
                    <li key={phase.minutes} className="flex flex-col gap-0.5 rounded-md border border-line bg-canvas px-2.5 py-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink-1">
                          <span className="tag mr-1.5 tnum">{phase.minutes}</span>
                          {phase.title}
                        </span>
                        {phase.jumpStepIdx !== null && phase.jumpLabel && (
                          <button
                            type="button"
                            onClick={() => setCurrentIndex(phase.jumpStepIdx)}
                            className="text-micro text-ink-2 hover:text-ink-1 underline cursor-pointer shrink-0"
                          >
                            {phase.jumpLabel}
                          </button>
                        )}
                      </div>
                      <p className="m-0 text-ink-3 leading-snug">{phase.detail}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="tag">{step.subtitle}</span>
                <span className="flex items-center text-caption text-ink-3">
                  <Award className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Unlocks: {step.badgeName}
                </span>
              </div>
              <h3 className="text-title font-semibold text-ink-1">{step.title}</h3>
              <p className="text-body text-ink-2">{step.description}</p>
            </div>

            <div className="pt-3 border-t border-line flex flex-col gap-1">
              <div className="flex items-center gap-1.5 text-caption text-ink-3">
                <BookOpen size={14} aria-hidden="true" />
                <span>Core relation</span>
              </div>
              <p className="text-label text-ink-1 tnum break-words">{step.scientificFormula}</p>
            </div>

            <div className="pt-3 border-t border-line flex flex-col gap-1.5">
              <h4 className="text-label font-semibold text-ink-1 flex items-center gap-1.5">
                <Eye size={14} className="text-ink-2" aria-hidden="true" />
                Where to look on screen
              </h4>
              <ul className="flex flex-col gap-1 text-label text-ink-2">
                {step.whereToLook.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-ink-3" aria-hidden="true">
                      &bull;
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-3 border-t border-line">
              <button
                type="button"
                onClick={handleApplyMicroChallenge}
                className="btn btn-secondary w-full h-auto py-2 flex-col items-start gap-1 whitespace-normal text-left"
              >
                <span className="flex w-full items-center justify-between gap-2 text-caption text-ink-3">
                  <span className="flex items-center gap-1.5">
                    {isStepChallengeCompleted ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                    ) : (
                      <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{isStepChallengeCompleted ? 'Done' : 'Try it'}</span>
                  </span>
                  <span>{isStepChallengeCompleted ? 'Select to apply again' : 'Select to apply'}</span>
                </span>
                <span className="text-label font-normal text-ink-1">{step.challengePrompt}</span>
              </button>
            </div>

            <div className="pt-3 border-t border-line flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-label font-semibold text-ink-1 flex items-center gap-1.5">
                  <HelpCircle size={14} className="text-ink-2" aria-hidden="true" />
                  Quick check
                </h4>
                {selectedQuizAnswer !== undefined && (
                  <span
                    className={`flex items-center gap-1 text-caption ${isQuizCorrect ? 'text-ok' : 'text-ink-2'}`}
                    role="status"
                  >
                    {isQuizCorrect ? (
                      <>
                        <Check size={14} aria-hidden="true" /> Correct
                      </>
                    ) : (
                      <>
                        <X size={14} aria-hidden="true" /> Try the other option
                      </>
                    )}
                  </span>
                )}
              </div>
              <p className="text-label text-ink-1">{step.quizQuestion}</p>
              <div className="flex flex-col gap-1.5">
                {step.quizOptions.map((opt, oIdx) => {
                  const isChosen = selectedQuizAnswer === oIdx;
                  const isCorrectOpt = oIdx === step.quizCorrectIndex;
                  return (
                    <button
                      key={oIdx}
                      type="button"
                      aria-pressed={isChosen}
                      onClick={() =>
                        setQuizAnswers((prev) => ({
                          ...prev,
                          [currentIndex]: oIdx,
                        }))
                      }
                      className={`text-left px-3 py-1.5 rounded-md border text-label cursor-pointer ${
                        isChosen
                          ? isCorrectOpt
                            ? 'bg-surface-2 border-ok text-ink-1'
                            : 'bg-surface-2 border-line-strong text-ink-1'
                          : 'bg-canvas border-line text-ink-2 hover:border-line-strong hover:text-ink-1'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-line flex items-center justify-between gap-3 text-caption text-ink-3">
              <span className="tnum shrink-0">
                Completed: {effectiveCompletedSteps.size} / {TOUR_STEPS.length}
              </span>
              <div className="flex flex-wrap gap-1 justify-end">
                {TOUR_STEPS.map((s, idx) => {
                  const isCurrent = idx === currentIndex;
                  const isDone = effectiveCompletedSteps.has(idx);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setCurrentIndex(idx)}
                      aria-label={`Lesson ${idx + 1}: ${s.title}${isDone ? ' (done)' : ''}`}
                      aria-current={isCurrent ? 'step' : undefined}
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-micro tnum cursor-pointer border ${
                        isCurrent
                          ? 'bg-ink-1 text-canvas border-ink-1 font-semibold'
                          : isDone
                          ? 'bg-surface-2 text-ink-1 border-line-strong'
                          : 'border-line text-ink-3 hover:border-line-strong hover:text-ink-1'
                      }`}
                      title={`${s.badgeName}: ${s.title}`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div hidden={collapsed} className="px-5 py-3 border-t border-line flex items-center justify-between shrink-0">
            <button type="button" onClick={handlePrev} disabled={currentIndex === 0} className="btn btn-ghost">
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Previous</span>
            </button>

            <button ref={nextBtnRef} type="button" onClick={handleNext} className="btn btn-primary">
              <span>{currentIndex === TOUR_STEPS.length - 1 ? 'Finish tour' : 'Next lesson'}</span>
              {currentIndex === TOUR_STEPS.length - 1 ? (
                <CheckCircle2 size={16} aria-hidden="true" />
              ) : (
                <ArrowRight size={16} aria-hidden="true" />
              )}
            </button>
          </div>
        </aside>
      </div>
      )}
    </>
  );
}

export default GuidedDetectiveTour;
