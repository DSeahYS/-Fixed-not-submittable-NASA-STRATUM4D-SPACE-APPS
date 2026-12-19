# 🌍 Stratum-4D: Planetary Hydro-Climatic Digital Twin & Statistical Trend Detective

[![NASA Space Apps 2026](https://img.shields.io/badge/NASA_Space_Apps_2026-Be_An_Earth_System_Trend_Detective!-0B3D91?style=for-the-badge&logo=nasa&logoColor=white)](https://www.spaceappschallenge.org/)
[![React](https://img.shields.io/badge/React-19.2.8-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0.2-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Three.js WebGL](https://img.shields.io/badge/Three.js-Custom_GLSL_Shaders-000000?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Python Pipeline](https://img.shields.io/badge/Python_3.12+-STL_%7C_Hamed--Rao_%7C_4--Test_Consensus_%7C_FDR-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.scipy.org/)

### Live demo: [stratum-4d.vercel.app](https://stratum-4d.vercel.app)

The app runs in the browser with no login and no API key.

*Hosting note. We tried to redeem the free Space Apps domain from [spaceapps.earth](https://www.spaceapps.earth/), but the one-time passcode email never arrived on any of the addresses we tried. The demo is hosted on Vercel.*

## 30-Second Judge Quick-Check

| Question | Answer in Stratum-4D v3.1 (pipeline `3.0-dual-grace-4test-consensus`) | Proof / Artifact |
| :--- | :--- | :--- |
| **What & where is changing?** | Terrestrial water storage across **215 catchments** (30 flagship + 185 HydroBASINS Level 3) over **294 monthly epochs** (`2002-04-01` to `2026-09-01`, 259 valid GRACE/GRACE-FO months, 35 missing epochs kept as `null`). | [`public/data/basins_index.json`](public/data/basins_index.json), [`public/data/summary.json`](public/data/summary.json) |
| **How much & is it real?** | **155 of 215 basins (72.1%)** pass Benjamini-Hochberg FDR $q < 0.05$; 60 are inconclusive. 4-test consensus (Original MK, Hamed-Rao AR(1) MK, Hirsch-Slack Seasonal MK, OLS AR(1); no double pre-whitening) yields **156 `AGREE_SIGNIFICANT`**, **15 `AGREE_NOT_SIGNIFICANT`**, and **44 `METHODS_DISAGREE`**. | [`pipeline/stats_engine.py`](pipeline/stats_engine.py), [`docs/validation.md`](docs/validation.md) |
| **How is it validated?** | Dual-center GRACE **JPL RL06.3 CRI vs. UT CSR RL06.3** (`190 AGREE`, `25 DIVERGE`), 5 literature benchmarks, 6 USGS NWIS gauges, 85,912-cell GMSL budget (`1.936 mm/yr`, `-700.55 Gt/yr`), Bretherton field significance ($N_{\text{eff}} = 14.76$), shared Python/TypeScript parity fixture, and interactive Case 08 gap and C20/C30 charts. | [`docs/validation.md`](docs/validation.md), [`pipeline/fixtures/stats_parity_golden.json`](pipeline/fixtures/stats_parity_golden.json), [`public/data/artifact_audit.json`](public/data/artifact_audit.json) |
| **What is AI vs. real data?** | **0% AI Earth science data.** Satellite, gauge, and reanalysis series are authentic NASA/NOAA/USGS products with zero synthetic gap interpolation. Claude and Gemini assisted with application and pipeline code. Optional OpenRouter synthesis runs through `/api/triage` (or a tab-only `sessionStorage` BYO key) and is badged `AI-Generated`. | [`Ai Disclosure`](Ai%20Disclosure), [`api/triage.ts`](api/triage.ts), [`src/lib/openrouter.ts`](src/lib/openrouter.ts) |
| **Can I test my own data?** | Yes. Run `python pipeline/build_all.py --skip-fetch` and `pytest pipeline/test_pipeline.py -v`, or open **Import CSV** in the header to deseasonalize and compare a CSV against any basin with Paired Newey-West HAC. | [`pipeline/build_all.py`](pipeline/build_all.py), [`src/components/CsvImporterModal.tsx`](src/components/CsvImporterModal.tsx) |

> **2026 NASA Space Apps Challenge Submission, *"Be An Earth System Trend Detective!"***  
> **Stratum-4D** is a student project (not an official NASA product) pairing a 3D/2D/4D Earth system observatory with non-parametric hydro-climatic trend statistics across 215 catchments.  
> **Data provenance.** Primary gravimetry is **observed** across dual GRACE/GRACE-FO mascon centers (**NASA JPL Tellus RL06.3 CRI** and **UT CSR RL06.3**). Canopy greenness is **observed** from **MODIS MOD13Q1 v061 NDVI** (with VIIRS VNP13C2 v002 fallback). Tropospheric $\text{NO}_2$ is a **satellite retrieval** from **NASA VEDA OMI** (`no2-monthly`). Meteorology, soil moisture, evapotranspiration, and runoff come from **NASA POWER** (MERRA-2 / GEOS-5.12.4) and **NASA VEDA LIS** (`lis-global-da-qs`, `lis-global-da-evap`) **reanalysis**, paired with **NOAA PSL** climate indices (`MEI.v2`, `DMI`, `NAO`), **USGS NWIS** streamflow gauges, **NASA GIBS** imagery, and **NASA EONET v3** events. Only the Terzaghi 1D aquifer compaction metrics ($S_{sk}^*$, `compaction_rate_mm_yr`) are a **modelled indicator** (not InSAR) and are `null` for cryospheric basins.
>
> **AI & Generative Tool Disclosure.** In compliance with NASA Space Apps Challenge guidelines, the team discloses that a majority of the application source code (React/TypeScript frontend components, Three.js/GLSL shader scaffolding, and Python statistical pipeline scripts) was generated and refactored with Anthropic Claude and Google Gemini. Earth science measurements and statistical outputs use 0% generative AI. Full breakdown in [`Ai Disclosure`](Ai%20Disclosure).

---

## What Changed in v3.1

1. **6 "Stats on the Globe" map modes** across a batched 2-draw-call 3D Globe (fill mesh + border line segments in `Globe.tsx`) and 2D Equirectangular Map (`AnalyticalMap2D.tsx`). Switch between `Trend`, `4-Test Consensus`, `JPL vs. CSR`, `Dominant Driver`, `Years to Detect`, and `BIC Regime` directly from the left panel.
2. **Above-the-fold verdicts and regime splitting** in `AnswerPanel.tsx`. Displays 4-Test Consensus and JPL/CSR agreement pills, automatic high-persistence ($\rho_1$) and method-disagreement caveat banners, and a **Split at Breakpoint** toggle that plots separate pre- and post-break trend lines.
3. **Live cross-sensor triangulation** in `TriangulationBadges.tsx`. Computes Pearson correlations against TWS from each basin's actual shipped multi-sensor series, replacing hardcoded basin lists.
4. **Interactive Case 08 artifact audit** in `CaseFilesModal.tsx`. Renders Recharts bar charts comparing 2017–2018 gap-interpolation bias and CSR SLR C20/C30 vs. Mascon C20/C30 harmonic replacement directly from `public/data/artifact_audit.json`.
5. **Global Anomaly & Hazard Table** in `AutonomousTriageSentinel.tsx`. Replaces the earlier heuristic screening score with a sortable, filterable table of basin FDR verdicts, method disagreements, dual-center agreement, and overlapping open NASA EONET v3 hazards.
6. **Hardened live NASA POWER probe and USGS NWIS validation** (`src/lib/nasaPower.ts`, `src/lib/usgsLive.ts`). Uses a 10 s timeout, up to 2 exponential-backoff retries on 429/5xx/network errors, 7-day `localStorage` caching, explicit offline error/retry states with no silent synthetic fallback, Earth skin temperature (`TS`) as an SST proxy, and live USGS NWIS daily-to-monthly gauge parsing.
7. **BYO NASA CSV importer upgrade** (`src/components/CsvImporterModal.tsx`). Adds optional 12-month deseasonalization (`removeSeasonalCycleByMonth`), direct comparison against any of the 215 basins via Paired Newey-West HAC, and Markdown/JSON export.
8. **15-Minute Classroom Mode** (`src/components/GuidedDetectiveTour.tsx`). Adds a structured classroom pacing guide and a downloadable standalone HTML lab worksheet (`stratum4d-classroom-lab-sheet.html`).
9. **5-language i18n and Light/Dark theme toggle** (`src/i18n/`, `src/index.css`). Ships `en`, `zh-TW`, `ja`, `de`, and `fr` dictionaries alongside WCAG AA light (`[data-theme="light"]`) and dark themes.
10. **Security, parity testing, and CI hygiene.** Moves OpenRouter inference behind server-side `/api/triage` (IP rate-limited, reads `OPENROUTER_API_KEY` server-side) with an optional tab-scoped BYO key stored only in `sessionStorage`. Adds shared Python/TypeScript golden parity fixture (`pipeline/fixtures/stats_parity_golden.json`), offline USGS RDB fixture (`pipeline/fixtures/usgs_monthly_sample.rdb`), Rolldown chunk splitting (`vite.config.ts`), `vercel.json` headers/rewrites, and `.github/workflows/ci.yml`.

---

## Executive Summary and Rubric Alignment

Earth system time series are non-stationary, seasonally skewed, and serially correlated. Naive Ordinary Least Squares (OLS) or un-whitened Mann-Kendall tests overstate significance when monthly persistence $\rho_1$ is high (Hamed and Rao 1998). **Stratum-4D** pairs a **Tri-View 4D Digital Twin** (`3D WebGL Globe`, `2D Analytical Equirectangular Map`, and a `4D Stratified Voxel Block Cutaway`) with a reproducible statistical pipeline.

1. **Multi-Sensor Stack, tagged by provenance.** *Observed.* **GRACE / GRACE-FO** dual-center water storage (**JPL RL06.3 CRI** and **UT CSR RL06.3**) and **MODIS MOD13Q1 v061 NDVI** (VIIRS VNP13C2 v002 fallback). *Satellite retrieval.* **NASA VEDA OMI** $\text{NO}_2$. *Reanalysis.* **NASA POWER** (MERRA-2) precipitation, 2 m temperature, humidity, wind, soil wetness, skin temperature (`TS`), and ET, plus **NASA VEDA LIS** surface runoff and evapotranspiration. *Modelled indicator.* Terzaghi 1D aquifer compaction ($S_{sk}^*$, compaction rate, not InSAR, `null` for cryospheric basins).
2. **4-Test Consensus & Autocorrelation-Corrected Trend Detection.** Implements **STL (LOESS)** seasonal decomposition on finite observations only (zero synthetic gap interpolation), a **4-test consensus** (**Original Mann-Kendall**, **Hamed-Rao (1998)** variance-corrected Mann-Kendall $\text{Var}^*(S)$ with no double pre-whitening, **Hirsch-Slack (1982)** Seasonal Mann-Kendall, and **OLS AR(1)** Bartlett $t$-test), **Theil-Sen** median slope ($\beta_{\text{Sen}}$) with Sen's CI and 500-draw moving-block bootstrap CI, **Pettitt (1979)** break-point detection, **Weatherhead et al. (1998)** time-of-emergence horizon ($T_{\text{detect}}$), and global **Benjamini-Hochberg (1995) False Discovery Rate (`FDR`)** control ($\alpha = 0.05$) across all 215 basins.
3. **Teleconnection Attribution, Case 07 & Case 08 Artifact Audit.** Quantifies how planetary oscillations (**NOAA ENSO MEI.v2**, **Indian Ocean Dipole DMI**, and **NAO**) correlate with inter-basin anomalies via lagged cross-correlation ($\tau = 0\text{--}12\text{ mo}$) and first-order partial correlation $r(A,B \cdot Z)$ in the **Dual-Region Compare Inspector**. Includes **Case 07** (the real 2015 Indonesian El Niño peat-fire and 5,500 m Aqua AIRS CO crisis, Field et al. 2016, PNAS) and **Case 08** (interactive Recharts audit of 2017–2018 gap interpolation bias and CSR SLR C20/C30 vs. Mascon C20/C30 harmonic replacement).
4. **Global Anomaly & Hazard Table, AI Summary & CSV Importer.** Lists all 215 basins with their shipped consensus verdicts, dual-center agreement, and overlapping open **NASA EONET v3** wildfire or drought events. An optional summary runs via `/api/triage` (or a tab-only `sessionStorage` BYO key), falling back to a deterministic template filled from shipped statistics. **Import CSV** (`CsvImporterModal.tsx`) ingests external **NASA POWER, Giovanni, AppEEARS, CUAHSI HydroClient, NOAA PSL**, and generic CSV/TSV files with deseasonalization, STRATUM-4D basin comparison via Paired Newey-West HAC, and Markdown/JSON export.

---

## 👥 Team

A team of three, registered with the Singapore local event of the 2026 NASA Space Apps Challenge.

| Member | Role | Affiliation |
| :--- | :--- | :--- |
| **Darren Seah Yong Liang** | AI Software Engineer | NCS Pte Ltd |
| **Dave Seah Yong Sheng** | Visiting Researcher | Nanyang Technological University (NTU) |
| **Danza Seah Ming Zhe** | Computer Science Graduate | National University of Singapore (NUS) |

---

## Interface Tour

*Screenshots below show the workbench layout captured during an earlier layout pass. The live v3.1 app adds the 6 map modes, above-the-fold consensus pills and Split-at-Breakpoint toggle, interactive Case 08 charts, Global Anomaly & Hazard Table, 15-Minute Classroom Mode, 5-language i18n, and Light/Dark themes across all 215 catchments through `2026-09-01`.*

![The first screen of Stratum-4D](screenshots/workbench_first_screen.png)

*The first screen. The left panel holds the variable, the map-mode selector, the colour legend, the significance filter, and the 215 regions (30 flagship + 185 HydroBASINS Level 3). The globe sits in the middle with the timeline under it. The right panel answers the challenge's four questions for the selected region (**what** is changing, **where**, **how much**, and whether it is **significant**).*

---

### 1. The answer first, in plain or technical words

| The same answer in Technical wording | An answer of "Not yet" |
| :---: | :---: |
| ![Answer panel in Technical wording](screenshots/answer_technical.png) | ![A basin whose trend is not significant](screenshots/answer_not_significant.png) |
| *The **Plain \| Technical** switch in the right panel header changes wording, not numbers. Technical mode shows Theil-Sen slope with Sen & block-bootstrap 95% CIs, JPL vs. CSR RL06.3 agreement, the 4-test consensus matrix, Hamed-Rao $Z$, $n^*$, FDR $q$, and Pettitt break year.* | *Non-significant or disagreeing basins (60 of 215 fail FDR $q < 0.05$) are drawn hatched in grey.* |

---

### 2. The statistics and the other variables, one click down

| Statistics (`InspectorStats.tsx`) | Other variables (`MultiSensorStack.tsx`) |
| :---: | :---: |
| ![Statistics section](screenshots/inspect_statistics.png) | ![Other variables section](screenshots/inspect_other_variables.png) |
| *Every statistic keeps a plain-language line under its technical name, covering Theil-Sen slope, Sen & moving-block bootstrap 95% CIs, JPL vs. CSR RL06.3 comparison, 4-test consensus matrix, window sensitivity matrix, FDR $q$, Hamed-Rao $Z$, $n^*$, $\rho_1$, and Pettitt break.* | *Opens by tagging real data provenance across observed GRACE RL06.3 & MODIS MOD13Q1 v061 NDVI, NASA VEDA OMI $\text{NO}_2$, and NASA POWER / VEDA LIS reanalysis.* |

---

### 3. Three views of the same regions

| 2D map (`AnalyticalMap2D.tsx`) | Subsurface view (`StratifiedBlockView.tsx`) |
| :---: | :---: |
| ![2D map](screenshots/view_2d_map.png) | ![Subsurface view](screenshots/view_subsurface.png) |
| *An equirectangular (EPSG:4326) map showing all 215 basins across the same 6 map modes as the 3D globe, plus paired-region arcs.* | *A block cut-away of aquifer layers and ground subsidence under one basin. Compaction is tagged as a conceptual Terzaghi illustration (not InSAR), and extrapolations after 2026 are marked.* |

---

### 4. A question-led start for newcomers

| Welcome card (`shell/WelcomeCard.tsx`) | Start with a question (`DetectiveIntakeWizard.tsx`) |
| :---: | :---: |
| ![Welcome card](screenshots/start_welcome_card.png) | ![Start with a question](screenshots/start_question_wizard.png) |
| *First load offers three ways in. **Start with a question**, **Watch the demo (90s)**, or **Explore on my own**.* | *Three short questions (region type, what is changing, time window) set up the map, variable, and time window. Published studies (Famiglietti et al. 2011, Rodell et al. 2009 and 2018, Field et al. 2016) fill all three steps at once.* |

---

### 5. Guided tour, 15-Minute Classroom Mode, and 90-second demo

| Guided tour, 12 lessons (`GuidedDetectiveTour.tsx`) | 90-second demo, 8 scenes |
| :---: | :---: |
| ![Guided tour](screenshots/learn_guided_tour.png) | ![90-second demo](screenshots/learn_demo.png) |
| *Each lesson says where to look, gives the core relation, sets a small task, and ends with a quick check. Includes **15-Minute Classroom Mode** and a downloadable HTML lab sheet under **Learn > Guided tour**.* | *An automatic walk through 3D relief, removed seasons, the 2D map, paired regions, and the subsurface view with jump buttons for each scene. Open from **Learn > Watch the demo**.* |

---

### 6. Interface map and case studies

| Interface map (`StartupOnboardingOverlay.tsx`) | Case studies (`CaseFilesModal.tsx`) |
| :---: | :---: |
| ![Interface map](screenshots/learn_interface_map.png) | ![Case studies](screenshots/case_studies.png) |
| *Explains every screen region from the top bar to the right panel. Open anytime from **Learn > Interface map**.* | *8 cases including Case 07 (real 2015 Indonesian El Niño peat-fire and CO crisis) and Case 08 (interactive Recharts Artifact Audit). Open from **Tools > Case studies**.* |

---

### 7. Compare two regions, or all 215

| Compare two regions (`DualCompareInspector.tsx`) | Compare all basins (`UltimateDashboard.tsx`) |
| :---: | :---: |
| ![Compare two regions](screenshots/compare_pair.png) | ![Compare all basins](screenshots/compare_all_basins.png) |
| *Yangtze and Yellow River preset pair. Each region gets its own Theil-Sen trend and Mann-Kendall $Z$; the middle column shows $r(A,B)$ and partial correlation controlled for ENSO (MEI) or IOD (DMI).* | *155 of 215 basins significant at FDR $q < 0.05$ (72.1%) and 60 inconclusive, ranked by basin and plotted against Mann-Kendall $Z$. Colour follows FDR status rather than uncorrected $Z = \pm 1.96$.* |

---

### 8. Probe any point, search anything

| Point probe, NASA POWER 1984 to 2025 (`VirtualStationProbe.tsx`) | Search (`OmniboxSearch.tsx`) |
| :---: | :---: |
| ![Point probe](screenshots/probe_point.png) | ![Search](screenshots/search_palette.png) |
| *Click any spot outside the 215 basins to fetch 42 years of monthly NASA POWER data (1984 to 2025) including `TS` skin temperature, with 10 s timeout, retries, 7-day `localStorage` cache, and explicit offline error/retry.* | *`Ctrl K` (or `Cmd K`) searches regions, places, and commands. Selecting a result flies the globe there.* |

---

### 9. Draw an area, ask the analyst

| Region select (`GISAnalysisPanel.tsx`) | Ask the analyst (`TrendDetectiveAIModal.tsx`) |
| :---: | :---: |
| ![Region select](screenshots/region_select_box.png) | ![Ask the analyst](screenshots/ask_analyst.png) |
| *Drag a box on the map. Counts overlapping regions, sums estimated annual water-storage change, and reports WGS84 bounds.* | *Dossier built from shipped statistics, tagged **Hypotheses, not proof**. Calls `/api/triage` (or an optional tab-only `sessionStorage` BYO key) and otherwise displays the labelled deterministic template. Exports to Markdown.* |

---

### 10. NASA GIBS imagery layers on the globe

| Rainfall (GPM IMERG) | Land temperature (VIIRS) | Water storage map (GRACE / GRACE-FO) |
| :---: | :---: | :---: |
| ![Rainfall layer](screenshots/layer_rainfall.png) | ![Land temperature layer](screenshots/layer_land_temperature.png) | ![Water storage layer](screenshots/layer_grace_water_storage.png) |
| *Precipitation rate, 0.1 to more than 25 mm/h* | *Daytime land surface temperature, −20 to +50 °C* | *Equivalent water thickness anomaly, −20 to +20 cm* |

*The **Variable** menu draws NASA GIBS imagery over the globe, while the left panel shows the layer name, imagery date, and colour scale. Imagery layers are visual only and are not consumed by the trend statistics.*

---

## 🔬 Scientific Methodology & Statistical Architecture

### 1. Six-Stage Non-Parametric Trend Pipeline (`pipeline/build_all.py`, `pipeline/stats_engine.py`, `src/lib/statistics.ts`)

`python pipeline/build_all.py --skip-fetch` deterministically rebuilds `public/data/summary.json`, `public/data/basins_index.json`, `public/data/basins.geojson`, `public/data/artifact_audit.json`, and per-basin `public/data/series/<ID>.json` files from cached raw NetCDF and API payloads in `pipeline/.cache/`. `pipeline/fixtures/stats_parity_golden.json` locks numerical parity between Python (`stats_engine.py`) and TypeScript (`src/lib/statistics.ts`) across real basins and synthetic cases.

Every basin series $Y_t$ ($t = 1, \dots, 294$ monthly epochs from `2002-04-01` to `2026-09-01`, with 259 valid GRACE/GRACE-FO months and 35 `null` gaps preserved with zero synthetic interpolation) and every live NASA POWER probe (`1984` to `2025`) passes through the same estimators.

1. **STL Seasonal-Trend Decomposition (LOESS) on Finite Observations.** Extracts the periodic 12-month cycle $S_t$ only across finite epochs (leaving missing GRACE months as `null`) to isolate deseasonalized anomalies $A_t = Y_t - S_t$.
2. **4-Test Consensus (No Double Pre-Whitening).** Evaluates four complementary tests without applying Yue-Pilon pre-whitening before Hamed-Rao.
   - **Original Mann-Kendall** (un-whitened baseline)
   - **Hamed-Rao (1998) Modified Mann-Kendall** adjusting variance $\text{Var}^*(S)$ across significant autocorrelation lags $\rho_k$ to derive effective sample size $n^*$:
     $$\frac{n}{n^*} = 1 + \frac{2}{n(n-1)(n-2)} \sum_{k=1}^{n-1} (n-k)(n-k-1)(n-k-2)\rho_k$$
   - **Hirsch-Slack (1982) Seasonal Mann-Kendall**
   - **OLS linear trend with AR(1) Bartlett effective sample size $t$-test**
   Across all 215 basins, consensus totals are **156 `AGREE_SIGNIFICANT`**, **15 `AGREE_NOT_SIGNIFICANT`**, and **44 `METHODS_DISAGREE`**.
3. **Theil-Sen Slope & Dual Confidence Intervals.** Computes the non-parametric median pairwise slope $\beta_{\text{Sen}} = \text{median}\left(\frac{x_j - x_i}{t_j - t_i}\right)$ on real elapsed decimal years alongside Sen's CI and a 500-draw moving-block bootstrap 95% CI, cross-verified against **UT CSR RL06.3** (**190 `AGREE`**, **25 `DIVERGE`**).
4. **Pettitt (1979) Structural Break & Weatherhead (1998) Horizon.** Locates regime shifts via the Mann-Whitney $U_{t,T}$ statistic (supporting Split-at-Breakpoint rendering in `AnswerPanel.tsx`) and computes the **Weatherhead Detection Horizon** ($T_{\text{detect}}$, in years):
   $$T_{\text{detect}} \approx \left( \frac{3.3 \, \sigma_N}{\vert{}\beta\vert{}} \sqrt{\frac{1+\phi}{1-\phi}} \right)^{2/3}$$
5. **Benjamini-Hochberg (1995) Global FDR & Field Significance.** Controls false discoveries across all **215 simultaneous basin tests** by enforcing $p_{(k)} \le \frac{k}{m}\alpha$ ($\alpha = 0.05$). **155 of 215 basins (72.1%)** pass at $q < 0.05$; 60 do not. Bretherton spatial field significance gives $N_{\text{eff}} = 14.76$.

---

### 2. Multi-Sensor Stack & Provenance (`MultiSensorStack.tsx`, `TriangulationBadges.tsx`)

| Sensor Channel | Source | Provenance | Physical Unit & Mechanics |
| :--- | :--- | :--- | :--- |
| **Water storage (TWS)** | **NASA JPL RL06.3 CRI** & **UT CSR RL06.3** GRACE/GRACE-FO mascons | **Observed** | $\text{cm}$ water thickness anomaly (rate in cm/yr; 259 valid months, zero gap interpolation) |
| **Vegetation index (NDVI)** | **MODIS MOD13Q1 v061** via NASA AppEEARS / ORNL DAAC (VIIRS VNP13C2 v002 fallback) | **Observed** | Monthly basin-mean NDVI (`null` outside vegetation coverage) |
| **Tropospheric $\text{NO}_2$** | **NASA VEDA OMI** (`no2-monthly`) | **Satellite retrieval** | $\times 10^{15}\text{ molec/cm}^2$ |
| **Precipitation** | **NASA POWER** (MERRA-2 / GEOS-5.12.4) `PRECTOTCORR` | **Reanalysis** | $\text{mm/month}$ |
| **Root & profile soil wetness** | **NASA POWER** `GWETROOT` & `GWETPROF` | **Reanalysis** | Dimensionless wetness fraction ($0\text{--}1$) |
| **Air / skin temperature & VPD** | **NASA POWER** `T2M`, `TS` (SST proxy in point probe), and humidity-derived VPD | **Reanalysis** | $^\circ\text{C}$ and $\text{kPa}$ |
| **Evapotranspiration & runoff** | **NASA POWER** `EVPTRNS` & **NASA VEDA LIS** (`lis-global-da-evap`, `lis-global-da-qs`) | **Reanalysis** | $\text{mm/month}$ |
| **Streamflow validation** | **USGS NWIS** daily-to-monthly discharge (`fetch_usgs.py`, `src/lib/usgsLive.ts`) | **Observed** | $\text{m}^3/\text{s}$ (6 benchmark gauges + live parser with offline RDB fixture) |
| **Aquifer subsidence** | **Terzaghi 1D compaction** from GRACE slope and clay fraction | **Modelled indicator** (not InSAR) | $\text{mm/yr}$, $S_{sk}^*$ (`null` for cryospheric basins) |

* **TriangulationBadges.tsx** calculates real Pearson correlations and $p$-values between each basin's TWS series and its shipped sensor streams (zero hardcoded basin lists).
* **CSV Importer** (`CsvImporterModal.tsx`) ingests NASA POWER, Giovanni, AppEEARS, CUAHSI HydroClient, NOAA PSL, or generic CSV/TSV files, optionally strips the 12-month seasonal cycle (`removeSeasonalCycleByMonth`), compares against any shipped basin with **Paired Newey-West HAC**, and exports Markdown or JSON audit reports.

---

### 3. Teleconnection Dipoles & Shared Process Attribution (`DualCompareInspector.tsx`)

Selecting any curated or auto-discovered dipole pair in **Paired regions** or `Shift + Clicking` two basins opens the **Dual-Region Compare Inspector**, featuring bivariate phase-space ellipses, mirrored $\pm Z$ butterfly timelines, lagged cross-correlation against **NOAA ENSO MEI.v2** and **IOD DMI** ($\tau = 0\text{--}12\text{ mo}$), and first-order partial correlation:
$$r_{AB \cdot Z} = \frac{r_{AB} - r_{AZ(\tau)} \, r_{BZ(\tau)}}{\sqrt{1 - r_{AZ(\tau)}^2}\sqrt{1 - r_{BZ(\tau)}^2}}$$
These quantify shared statistical association with climate modes rather than causal proof.

---

### 4. Live NASA POWER Probe, Case 07 & Case 08 Artifact Audit

* **Virtual Station Probe (`VirtualStationProbe.tsx`, `src/lib/nasaPower.ts`).** Queries `T2M`, `PRECTOTCORR`, `GWETROOT`, `RH2M`, `WS10M`, `ALLSKY_SFC_SW_DWN`, `EVPTRNS`, and `TS` (`1984–2025`) with a 10 s timeout, up to 2 exponential-backoff retries on 429/5xx/network failures, and a 7-day `localStorage` cache. Over offline or failed requests, the UI reports the explicit error and retry button rather than inventing synthetic values.
* **Global Anomaly & Hazard Table (`AutonomousTriageSentinel.tsx`).** Replaces the earlier heuristic score with a sortable, filterable table of all 215 basins (FDR significance, 4-test disagreement, dual-center agreement, and overlapping open **NASA EONET v3** events).
* **Case 07 (2015 Indonesian El Niño Peat-Fire & 5,500 m CO Plume).** Combines real **NASA Aqua AIRS** 500 hPa CO imagery (`2015-10-14`, $> 250\text{ ppbv}$), 2015 GRACE TWS and NASA POWER drought anomalies, and **Field et al. (2016), PNAS** (`doi:10.1073/pnas.1524888113`).
* **Case 08 (Artifact Audit, `public/data/artifact_audit.json`).** Interactive Recharts charts compare (a) interpolating the 11-month `2017-07` to `2018-05` GRACE/GRACE-FO gap ($n = 259 \to 270$) vs. retaining `null` gaps, and (b) CSR SLR C20/C30 vs. Mascon C20/C30 harmonic replacement across polar ice sheets with paired Newey-West HAC statistics.

---

### 5. Ecological Phase Portrait & Barystatic Sea-Level Ledger

* **EcologicalPhasePortrait.tsx** plots `GRACE LWE` vs. observed `MODIS MOD13Q1 v061 NDVI` split into Early (`2002–2012`) and Recent (`2014–2026`) $1\sigma$ covariance ellipses.
* **Global Mass Ledger (`EarthClassSidebar.tsx`, `public/data/summary.json`).** Aggregates 85,912 non-overlapping land cells against a $361.8 \times 10^6\text{ km}^2$ ocean area, yielding **`-700.55 Gt/yr`** net terrestrial mass trend (**`1.936 mm/yr`** barystatic GMSL equivalent, 95% CI `[1.899, 1.978]`).

---

## 🚀 Quick Start & Security Model

### Prerequisites
* **Node.js** `22+` (CI uses Node 22; Vite 8 requires `^20.19.0 || >=22.12.0`) and `npm`
* *(Optional, to rebuild statistics)* **Python** `3.12+` with `pipeline/requirements.txt`

### 1. Clone & Install
```bash
git clone https://github.com/DSeahYS/NASA-STRATUM4D-SPACE-APPS.git
cd NASA-STRATUM4D-SPACE-APPS
npm ci
```

### 2. Optional AI Configuration (No Secret in Client Bundles)
Stratum-4D runs with zero API keys. When no key is configured, `src/lib/openrouter.ts` falls back to a deterministic template labelled `"Template summary (no AI model connected)"`.

* **Production / Vercel proxy (`api/triage.ts`).** Set `OPENROUTER_API_KEY` as a server-side environment variable in Vercel (never prefixed with `VITE_`). Requests from the browser hit `POST /api/triage`, which applies per-IP rate limiting (20 requests per 10 minutes) and never embeds the key in the JavaScript bundle.
* **Optional tab-only BYO key.** Users can paste a personal OpenRouter key inside the Ask modal. It is stored solely in `sessionStorage` (`stratum4d_openrouter_session_key`) for the active browser tab, never written to `localStorage`, and never included in builds.

### 3. Run Locally
```bash
npm run dev
```
Open `http://localhost:5173` (or the port printed by Vite).

### 4. Verify Frontend & Statistical Pipeline
```bash
# Lint TypeScript/React codebase (oxlint)
npm run lint

# Run Vitest unit & Python/TypeScript parity tests
npm test

# Type-check (tsc -b) and build production bundle with Rolldown chunk splitting
npm run build

# Rebuild shipped v3.0 data products deterministically from pipeline/.cache/
python pipeline/build_all.py --skip-fetch

# Run Python statistical engine, parity golden fixture, and data contract tests
pytest pipeline/test_pipeline.py -v
```

GitHub Actions (`.github/workflows/ci.yml`) runs the `frontend` job (`npm ci`, `npm run lint`, `npm run build`, `npm test` on Node 22) and the `pipeline` job (`pytest pipeline/test_pipeline.py -v` on Python 3.12, plus advisory `ruff` and `pyright` baselines) on every push and pull request targeting `main` or `stable`.

---

## Frozen Judge Deployment

To prevent live judging links from shifting during evaluation, pin production judging to a dedicated `stable` branch or immutable git tag on Vercel.

1. Cut a verified release commit on `main` after CI passes:
   ```bash
   git checkout main
   git pull origin main
   git tag -a v3.1.0-judging -m "Frozen NASA Space Apps judging build"
   git push origin v3.1.0-judging
   git checkout -B stable v3.1.0-judging
   git push -u origin stable
   ```
2. In Vercel Project Settings, configure **Domains** so the judging alias (for example `stratum-4d.vercel.app`) points to the deployment created from the `stable` branch (or promote a single immutable deployment generated from `v3.1.0-judging` and disable auto-promotion on that domain).
3. Keep post-deadline experiments on feature branches or `main` without pushing to `stable`. `vercel.json` serves SPA routes via `/((?!api/|data/|assets/).*)`, adds security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`), sets immutable 1-year caching on `/assets/*`, and sets 1-hour caching with `stale-while-revalidate=86400` on `/data/*`.

---

## 🏛️ Project Directory Structure

```text
Stratum-4D/
├── .github/workflows/ci.yml         # CI for frontend (Node 22) and pipeline (Python 3.12)
├── api/
│   └── triage.ts                    # Rate-limited server-side OpenRouter proxy (/api/triage)
├── pipeline/                        # Scientific data pipeline & statistical validation
│   ├── .cache/                      # Cached raw GRACE NetCDFs, MODIS, VEDA, POWER & NOAA payloads
│   ├── fixtures/
│   │   ├── stats_parity_golden.json # Shared Python <-> TypeScript statistical parity fixture
│   │   └── usgs_monthly_sample.rdb  # Offline USGS NWIS daily RDB parsing fixture
│   ├── build_all.py                 # End-to-end deterministic orchestrator (--skip-fetch supported)
│   ├── stats_engine.py              # STL, 4-test consensus, Theil-Sen + block bootstrap, Pettitt, BH-FDR
│   ├── fetch_grace.py               # JPL RL06.3 CRI + UT CSR RL06.3 mascons & SLR C20/C30 fetcher
│   ├── fetch_hydrobasins.py         # HydroBASINS Level 3 + 30 flagship polygon merger (215 basins)
│   ├── fetch_modis_ndvi.py          # MODIS MOD13Q1 v061 & VIIRS VNP13C2 v002 NDVI fetcher
│   ├── fetch_veda.py                # NASA VEDA STAC/Raster client (NO2, LIS runoff, LIS ET)
│   ├── fetch_usgs.py                # USGS NWIS monthly streamflow gauge ground-truth validator
│   ├── recompute_stats.py           # Reproduces derived statistics from shipped series
│   ├── process_basins.py            # Active 215-basin aggregator & statistical runner
│   ├── print_dipoles.py             # Climatic dipole teleconnection invariant audit script
│   └── test_pipeline.py             # Pytest suite for statistical engine, parity & data contracts
├── public/
│   ├── data/
│   │   ├── basins_index.json        # 215 basins (30 flagship + 185 HydroBASINS L3) polygons & stats
│   │   ├── basins.geojson           # Lightweight 30-flagship subset fallback GeoJSON
│   │   ├── series/                  # Per-basin lazy-loaded 294-epoch multi-sensor JSON series
│   │   ├── artifact_audit.json      # Case 08 2017–2018 gap bias & SLR C20/C30 harmonic audit
│   │   ├── climate_indices.json     # Synchronized NOAA ENSO MEI.v2, IOD DMI, and NAO indices
│   │   ├── multi_var_stats.json     # Precomputed multi-sensor stats & BIC regime diagnostics (215 basins)
│   │   ├── summary.json             # Global metadata, mass ledger (1.936 mm/yr), field sig & dipoles
│   │   ├── usgs_validation.json     # 6-gauge USGS NWIS discharge vs. GRACE & VEDA LIS validation
│   │   └── wind.json                # GFS / MERRA-2 10m surface wind vector field
│   └── textures/                    # NASA Blue Marble (Day) & Black Marble (Night) textures
├── docs/
│   └── validation.md                # 5-basin literature benchmark & Case 08 artifact audit report
├── screenshots/                     # Interface tour screenshots
├── src/
│   ├── components/
│   │   ├── Globe.tsx                # Batched 2-draw-call Three.js + GLSL 3D globe (6 map modes)
│   │   ├── globeShaders.ts          # GLSL twilight terminator, Δ-anomaly & hatching shaders
│   │   ├── AnalyticalMap2D.tsx      # 2D Equirectangular map (6 map modes, dipole arcs, theme-aware)
│   │   ├── AnswerPanel.tsx          # Above-the-fold verdict, consensus pills, caveats & Split-at-Breakpoint
│   │   ├── AutonomousTriageSentinel.tsx # Global Anomaly & Hazard Table (EONET v3) & AI summary
│   │   ├── CaseFilesModal.tsx       # 8 dossiers incl. Case 07 & interactive Recharts Case 08 audit
│   │   ├── CsvImporterModal.tsx     # BYO CSV importer, deseasonalization, Newey-West HAC & MD/JSON export
│   │   ├── GuidedDetectiveTour.tsx  # 12 lessons, 90s demo, 15-Minute Classroom Mode & lab sheet export
│   │   ├── TriangulationBadges.tsx  # Live cross-sensor TWS correlations & evidence checklist
│   │   ├── VirtualStationProbe.tsx  # NASA POWER probe (1984–2025), TS skin temp & explicit offline retry
│   │   └── shell/                   # Header, Learn/Tools menus, LeftPanel, MapOptions, Timeline, dialogs
│   ├── i18n/
│   │   ├── I18nContext.tsx          # Locale context provider
│   │   └── translations.ts          # 5-language dictionaries (en, zh-TW, ja, de, fr)
│   ├── lib/
│   │   ├── statistics.ts            # Theil-Sen, 4-test consensus, Hamed-Rao, Pettitt, BIC, BH-FDR, HAC
│   │   ├── nasaPower.ts             # NASA POWER client (10s timeout, retries, 7-day cache, TS proxy)
│   │   ├── usgsLive.ts              # Live USGS NWIS daily RDB parser & monthly aggregator
│   │   ├── openrouter.ts            # /api/triage client + sessionStorage BYO key + template fallback
│   │   ├── csvParser.ts             # Auto-detecting multi-format CSV/TSV parser
│   │   └── exportArtifacts.ts       # Verdict Card SVG/PNG, Python script & lab worksheet exports
│   ├── theme/colors.ts              # Data palette tokens shared across 2D/3D views
│   ├── App.tsx                      # Main orchestrator, three-view switcher & URL deep-link sync
│   └── index.css                    # Dark & WCAG AA light ([data-theme="light"]) design tokens
├── tsconfig.app.json                # Strict browser-only TS config (excludes *.test.ts/tsx)
├── tsconfig.node.json               # Node TS config covering vite.config.ts and api/
├── vercel.json                      # SPA rewrite, security headers & /assets, /data cache rules
├── vite.config.ts                   # Vite 8 Rolldown chunk splitting (three, recharts, react)
└── package.json                     # Dependencies & scripts
```

---

## 🛰️ NASA & Partner Data Sources

* **NASA / DLR GRACE & GRACE-FO Mascon Solutions (JPL RL06.3 CRI & UT CSR RL06.3).** Liquid Water Equivalent (`LWE`) terrestrial water storage anomalies across 294 monthly epochs (`2002-04-01` to `2026-09-01`), plus CSR SLR/Mascon `C20`/`C30` files.
* **MODIS MOD13Q1 v061 & VIIRS VNP13C2 v002.** Observed monthly basin NDVI via NASA AppEEARS and ORNL DAAC REST.
* **NASA VEDA STAC / Raster Collections.** Tropospheric $\text{NO}_2$ (`no2-monthly`), Land Information System (LIS) surface runoff (`lis-global-da-qs`), and LIS evapotranspiration (`lis-global-da-evap`).
* **NASA POWER (MERRA-2 / GEOS-5.12.4).** Global monthly reanalysis meteorology sampled per basin (`2002–2025`) and via the live 1984–2025 point probe (`T2M`, `TS`, `PRECTOTCORR`, `GWETROOT`, `GWETPROF`, `EVPTRNS`, `RH2M`, `WS10M`, `ALLSKY_SFC_SW_DWN`).
* **USGS NWIS.** Monthly and daily streamflow discharge validation (`00060`).
* **HydroBASINS Level 3 + 30 Flagship Basins.** 215 global catchment boundaries (`basins_total = 215`, `basins_flagship = 30`).
* **NASA GIBS & NASA EONET v3.** Global raster WMS imagery layers (including `2015-10-14` Aqua AIRS 500 hPa CO for Case 07) and open hazard events.
* **NOAA Physical Sciences Laboratory (PSL).** Multivariate ENSO Index (`MEI.v2`), Indian Ocean Dipole (`DMI`), and North Atlantic Oscillation (`NAO`).
* **Modelled indicator.** Only the Terzaghi 1D aquifer compaction metrics ($S_{sk}^*$, `compaction_rate_mm_yr`) are modelled rather than measured by InSAR, and are set to `null` for cryospheric basins.

---

## 📚 Key Peer-Reviewed References Implemented in Code

1. **Hamed, K. H., & Rao, A. R. (1998).** *A modified Mann-Kendall trend test for autocorrelated data.* Journal of Hydrology, 204(1–4), 182–196.
2. **Hirsch, R. M., Slack, J. R., & Smith, R. A. (1982).** *Techniques of trend analysis for monthly water quality data.* Water Resources Research, 18(1), 107–121.
3. **Benjamini, Y., & Hochberg, Y. (1995).** *Controlling the false discovery rate: a practical and powerful approach to multiple testing.* Journal of the Royal Statistical Society, Series B, 57(1), 289–300.
4. **Pettitt, A. N. (1979).** *A non-parametric approach to the change-point problem.* Applied Statistics, 28(2), 126–135.
5. **Weatherhead, E. C., et al. (1998).** *Factors affecting the detection of trends: Statistical considerations and applications to environmental data.* Journal of Geophysical Research, Atmospheres, 103(D14), 17149–17161.
6. **Rodell, M., Famiglietti, J. S., Wiese, D. N., Reager, J. T., Beaudoing, H. K., Landerer, F. W., & Lo, M. H. (2018).** *Emerging trends in global freshwater availability.* Nature, 557(7707), 651–659.
7. **Field, R. D., et al. (2016).** *Indonesian fire activity and smoke pollution in 2015 show persistent nonlinear sensitivity to El Niño-induced drought.* Proceedings of the National Academy of Sciences, 113(33), 9204–9209 (`doi:10.1073/pnas.1524888113`).
