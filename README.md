# 🌍 Stratum-4D: Planetary Hydro-Climatic Digital Twin & Trend Detective

[![NASA Space Apps 2026](https://img.shields.io/badge/NASA_Space_Apps_2026-Be_An_Earth_System_Trend_Detective!-0B3D91?style=for-the-badge&logo=nasa&logoColor=white)](https://www.spaceappschallenge.org/)
[![Post-Submission Revision](https://img.shields.io/badge/Status-Post--Submission_Fix_(Unscored)-555555?style=for-the-badge)](#about-this-repository)
[![React](https://img.shields.io/badge/React-19.2.8-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0.2-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Three.js WebGL](https://img.shields.io/badge/Three.js-2_Draw--Call_GLSL_Globe-000000?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Python Pipeline](https://img.shields.io/badge/Python_3.12+-Triple--GRACE_%7C_IAAFT_%7C_EOF_%7C_Granger-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.scipy.org/)

> **About this repository.** This is the post-submission fixed revision of our 2026 NASA Space Apps Challenge project (*"Be An Earth System Trend Detective!"*), published after the deadline as a clean engineering reference. It is not the graded submission, and it fixes the narrative drift, scientific caveats, visualization bugs, and multi-mission gaps found during post-hackathon review.
>
> **Vercel deployment:** [fixed-not-submittable-nasa-stratum4d-space-apps-nqh0w153h.vercel.app](https://fixed-not-submittable-nasa-stratum4d-space-apps-nqh0w153h.vercel.app/?basin=BASIN_CALIFORNIA_CV) *(currently behind Vercel Deployment Protection for logged-out requests; disable Deployment Protection or link the public production alias in Vercel Project Settings for open access).*

---

## Quick Verification Snapshot

| Question | Current State (`v3.1 + Wave C`, pipeline `3.0-dual-grace-4test-consensus`) | Verified Artifact |
| :--- | :--- | :--- |
| **What & where is changing?** | Terrestrial water storage across **215 catchments** (30 flagship + 185 HydroBASINS Level 3) over **294 monthly epochs** (`2002-04-01` to `2026-09-01`, 259 valid GRACE/GRACE-FO months, 35 missing epochs retained as `null`). | [`public/data/basins_index.json`](public/data/basins_index.json), [`public/data/summary.json`](public/data/summary.json) |
| **How much & is it real?** | **155 of 215 basins (72.1%)** pass Benjamini-Hochberg FDR $q < 0.05$; 60 do not. 4-test consensus (Original MK, Hamed-Rao AR(1) MK, Hirsch-Slack Seasonal MK, OLS AR(1); no double pre-whitening) gives **156 `AGREE_SIGNIFICANT`**, **15 `AGREE_NOT_SIGNIFICANT`**, and **44 `METHODS_DISAGREE`**. | [`pipeline/stats_engine.py`](pipeline/stats_engine.py), [`docs/validation.md`](docs/validation.md) |
| **How do gravity centers agree?** | Triple-center ensemble across **JPL RL06.3 CRI**, **UT CSR RL06.3**, and **NASA GSFC RL06v2.0 OBP-ICE6GD** across all 215 basins: **163 `3/3_AGREE`**, **52 `2/3_MAJORITY`**, **0 `DIVERGE`**. Earlier dual-center JPL vs. CSR audit remains exported (`190 AGREE`, `25 DIVERGE`). | [`public/data/triple_center_grace.json`](public/data/triple_center_grace.json), [`pipeline/compute_triple_center_grace.py`](pipeline/compute_triple_center_grace.py) |
| **What new 2026 missions & causal checks shipped?** | Zero-auth **SWOT Hydrocron Reach D WSE** (`Lower Mississippi`, `n = 176`; `Lower Amazon`, `n = 110`), **NISAR L2 GUNW / L3 SME2 ASF DAAC catalog** (6 overdraft hotspots, catalog-only), **Granger causal F-tests** (1,652 tested edges, 412 BH-FDR `q < 0.05`), **DP AR(1)-BIC multi-changepoints** (173 single-break, 14 multi-break), **Global EOF/PCA** (`38.79%` variance across PC1 to PC3), and **IAAFT surrogate dipole gating** (2 confirmed dipoles, 6 demoted to `statistical_anti_phase`). | [`public/data/swot_hydrocron.json`](public/data/swot_hydrocron.json), [`public/data/nisar_catalog.json`](public/data/nisar_catalog.json), [`public/data/causal_and_changepoints.json`](public/data/causal_and_changepoints.json), [`public/data/eof_modes.json`](public/data/eof_modes.json) |
| **What is AI vs. real Earth data?** | **0% AI Earth science data.** Satellite, gauge, and reanalysis series are real NASA/NOAA/USGS products with zero synthetic gap interpolation. Claude and Gemini assisted with application and pipeline code ([`Ai Disclosure`](Ai%20Disclosure)). Optional OpenRouter summaries route through `/api/triage` (or a tab-only `sessionStorage` BYO key) with a deterministic numeric verifier and provenance chips. | [`Ai Disclosure`](Ai%20Disclosure), [`api/triage.ts`](api/triage.ts), [`src/lib/numericGuardrail.ts`](src/lib/numericGuardrail.ts) |
| **Test & build gates** | `oxlint` 0 errors (23 pre-existing warnings), `vitest` **76/76** (9 files, including Python/TS golden parity), `tsc -b && vite build` exit 0, `pytest` **19/19** (including 4 Wave C data contract tests), `esbuild api/triage.ts` exit 0, Playwright verification clean. | [`.github/workflows/ci.yml`](.github/workflows/ci.yml), [`pipeline/test_pipeline.py`](pipeline/test_pipeline.py) |

---

## Visual Tour (Current Fixed Build)

Every screenshot below was captured directly from the verified `v3.1 + Wave C` build (`215` basins, `2002–2026`, dark theme; light theme is also supported via the header toggle). No legacy `30`-basin or `2024` captures remain in `screenshots/`.

### 1. Primary Workbenches (3D Globe & 2D Map)

![3D WebGL Globe in dark mode showing all 215 basins in 2 draw calls with California Central Valley selected](screenshots/workbench_first_screen.png)

*Default dark workbench. All 215 catchments render in **2 batched WebGL draw calls** (fill mesh + border line segments via GPU `DataTexture` lookup). The right panel answers the four challenge questions above the fold with `4/4 agree sig.`, `3/3 centers`, automatic high-persistence ($\rho_1 = 0.900$) caveats, and a **Split at Breakpoint** chart toggle.*

| 3D Globe · Triple-center spread | 2D Map · Triple-center spread |
| :---: | :---: |
| ![3D globe colored by triple-center GRACE spread with Lower Amazon caveats](screenshots/globe_3d_triple_spread.png) | ![2D equirectangular map colored by triple-center GRACE spread](screenshots/map2d_triple_spread_dark.png) |
| *3D globe with `Triple-center spread` mode. Lower Amazon shows `Methods disagree`, `3/3 centers`, and both statistical caveat banners.* | *2D equirectangular map colored by trend SD across JPL, CSR, and GSFC (`<0.15`, `0.15–0.5`, `>0.5 cm/yr`), with polar ice margins showing the largest inter-center spread.* |

| California Central Valley · `3/3 centers` pill | Lower Amazon · Honest non-significance |
| :---: | :---: |
| ![California Central Valley AnswerPanel with 4/4 agree sig. and 3/3 centers pills](screenshots/answer_triple_center_cv.png) | ![Lower Amazon AnswerPanel with Methods disagree and persistence caveat banners](screenshots/answer_lower_amazon_caveats.png) |
| *Significant basin (`-0.71 cm/yr`, FDR `q = 0.001`) with `4/4 agree sig.` and `3/3 centers` pills above the fold.* | *High-persistence basin (`ρ₁ = 0.891`): naive MK (`p = 0.0403`) looks significant, but Hamed-Rao (`p* = 0.5195`) removes significance.* |

---

### 2. Triple-Center Gravimetry, Granger Causal Links & Multi-Changepoints

| Triple-Center Gravimetry Ensemble (`JPL + CSR + GSFC`) | Granger Causal Links & DP AR(1)-BIC Multi-Changepoints |
| :---: | :---: |
| ![Triple-Center Gravimetry Ensemble strip in InspectorStats](screenshots/triple_center_ensemble.png) | ![Granger Causal Links and Multi-Changepoints panels in InspectorStats](screenshots/granger_causal_changepoints.png) |
| *Side-by-side slopes across JPL RL06.3 (`-0.713`), CSR RL06.3 (`-0.305`), and GSFC RL06v2.0 (`-0.957 cm/yr`), ensemble mean ± SD, range, and pairwise correlations.* | *Lag-resolved Granger F-tests filtered by global BH-FDR (`q < 0.05`, tested as predictive precedence, not randomized causation) alongside DP AR(1)-BIC changepoint chips (`2013-04: -11.5 cm`).* |

---

### 3. 2026 NASA Missions: SWOT Hydrocron WSE & NISAR Catalog

| NISAR L-Band SAR Catalog (ASF DAAC) | SWOT Hydrocron River WSE & Water-Balance Residual |
| :---: | :---: |
| ![NISAR L-Band SAR catalog card tagged Catalog only](screenshots/nisar_sar_catalog.png) | ![SWOT Hydrocron River WSE sparkline and water-balance residual](screenshots/swot_hydrocron_dark.png) |
| *Real zero-auth ASF DAAC metadata for 6 overdraft hotspots (12 L2 `GUNW` interferograms + 6 L3 `SME2` granules per hotspot). Explicitly badged **`Catalog only (not stacked InSAR)`**.* | *Real pass-level Reach D water surface elevation (`n = 176`, `-12.52` to `28.99 m`) on Lower Mississippi with `vC→vD` May 2025 transition marker, 3 explicit evenly spaced date ticks, and `Water-Balance Residual` card above.* |

---

### 4. Global EOF/PCA Modes & IAAFT Surrogate Dipole Gating

| EOF Mode 1 (`17.7% var.`) on 2D Map | PC1 / PC2 / PC3 Time Series (`38.8%` cumulative var.) |
| :---: | :---: |
| ![2D map colored by EOF Mode 1 loading](screenshots/map2d_eof1.png) | ![Global EOF PC1 PC2 PC3 Recharts line plot](screenshots/eof_pc_chart.png) |
| *Area-weighted correlation SVD across 215 basins × 259 valid epochs (`0` isolated nulls filled; never used for trend tests).* | *PC1 (`17.66%`), PC2 (`12.59%`, ENSO `r = -0.454`), and PC3 (`8.54%`) across `2002-04` to `2026-09`.* |

![Auto-discovered dipoles gated by Bretherton N_eff and IAAFT surrogates](screenshots/dipoles_iaaft_demotion.png)

*Earlier red-noise false positives like **Svalbard vs. Lake Rukwa** (9,657 km apart) are now demoted to **`Anti-phase (no driver)`** using Bretherton $N_{\text{eff}}$ and 1,000-draw phase-randomized IAAFT surrogates (`p_iaaft = 0.1768`). Only **2** pairs remain `confirmed_dipole`: `NW Greenland Ice vs. Sumatra-Java` (`p_iaaft = 0.0030`) and `Dniester-Bug vs. Omo-Turkana Rift` (`p_iaaft = 0.0450`).*

---

### 5. Data-Integrity Caveats, Whiplash Diagnostics & Case 08 Artifact Audit

| Sparse VEDA Coverage Notice (NO₂ `4/215`) | MODIS NDVI Single-Centroid-Pixel Caveat |
| :---: | :---: |
| ![Tropospheric NO2 sparse coverage warning on 3D globe](screenshots/no2_sparse_notice.png) | ![MODIS NDVI single centroid pixel caveat on 3D globe](screenshots/ndvi_scale_notice.png) |
| *When selecting sparse VEDA variables (`no2`, `runoff`: 4/215 full monthly basins), a notice explains that dark slate means no monthly record, not zero change. NO₂ values are scaled cleanly in `1e15 molec/cm²/yr`.* | *Flags upfront that shipped MODIS MOD13Q1 v061 NDVI samples a single 250 m centroid pixel (or 3×3 0.05° VIIRS patch) rather than a polygon-weighted basin mean.* |

| Mission Artifact Notes & Sonification | Extremes, Seasonal Splits & Exports |
| :---: | :---: |
| ![Mission artifact notes and Listen to trend button](screenshots/whiplash_artifacts_listen.png) | ![Whiplash metrics, reproducible exports, and Global Anomaly & Hazard Table entry](screenshots/whiplash_exports_panel.png) |
| *Web Audio `Listen to trend` sonification paired with automatic annotations from `artifactRegistry.ts` (2017–2018 GRACE gap, Terra/Aqua drift / MODIS→VIIRS handoff).* | *10th/50th/90th quantile slopes, wet vs. dry season splits, one-click `Verdict Card PNG`, `Copy Python`, `Lab Worksheet`, `Conceptual Aquifer Illustration`, and the `Global Anomaly & Hazard Table`.* |

| Dynamic Case Studies (`2002–2026`) | Case 08 Artifact Audit (Interactive Recharts) |
| :---: | :---: |
| ![Case studies modal displaying dynamically computed v3.1 metrics](screenshots/case_studies_dynamic.png) | ![Case 08 degree-2/3 harmonic swap bar charts and sensitivity table](screenshots/case08_c20_c30_audit.png) |
| *All 8 case dossiers read live values from `allBasins` (Lower Amazon `+0.09 cm/yr`, São Francisco `-0.97 cm/yr`, West Antarctica `-20.67 cm/yr`, Caspian `-5.69 cm/yr`).* | *Compares CSR SLR C20/C30 vs. Mascon C20/C30 harmonic replacement (`+0.037` to `+0.041 cm/yr` polar shifts, RMS `0.55–0.56 cm`) and 2017–2018 gap-interpolation bias.* |

---

### 6. Dual Compare, Water Budget & BYO CSV Importer

| Dual-Region Compare | Global Water Budget to 2035 |
| :---: | :---: |
| ![Dual Compare Inspector for Sierra Nevada pair](screenshots/dual_compare.png) | ![Tab 5 global water budget with +1.936 mm/yr GMSL](screenshots/water_budget_2035.png) |
| *Paired comparison with scatter regression, ENSO/IOD phase shading, and Paired Newey-West HAC slope-difference test.* | *Non-overlapping 85,912-cell JPL land-mask ledger: `-700.55 Gt/yr` net trend (`+1.936 mm/yr` GMSL, 95% CI `[1.899, 1.978]`) with extrapolated 95% confidence band.* |

| BYO NASA CSV Importer (`CsvImporterModal.tsx`) | Ask the Analyst · Provenance & Guardrail |
| :---: | :---: |
| ![BYO NASA CSV Importer with 4-check agreement table and window sensitivity matrix](screenshots/csv_importer.png) | ![Ask the analyst modal with provenance chips and template summary badge](screenshots/ask_analyst.png) |
| *In-browser deseasonalization, 4-check agreement (clean `adj. p < 0.001` formatting), 3×3 window sensitivity matrix, STRATUM-4D basin comparison via Paired Newey-West HAC, and Markdown/JSON export.* | *Deterministic provenance chips (`GRACE/GRACE-FO`, `CSR RL06.3`, `β`, `q`, `n*`, `BP`, `Driver`), explicit `Template summary (no AI model connected)` label, and optional tab-only `sessionStorage` API key.* |

---

### 7. Honesty on Failure, Education, i18n & Responsive Layouts

| Live Probe Offline Error & Retry (No Fabrication) | Conceptual Aquifer Illustration (Demoted & Labelled) |
| :---: | :---: |
| ![Virtual Station Probe showing HTTP 503 error and Retry NASA POWER button](screenshots/probe_offline_error_retry.png) | ![StratifiedBlockView clearly labelled Conceptual Aquifer Illustration](screenshots/view_subsurface.png) |
| *When NASA POWER returns HTTP 503/429 or times out (10 s timeout, 2 retries), the probe shows an explicit error and retry button rather than substituting random data.* | *Moved out of the top header view switcher and explicitly labelled as an educational schematic (not a borehole survey or direct InSAR), removing fabricated reservoir/crop percentages.* |

| 5-Language i18n (`zh-TW` Traditional Chinese) | 15-Minute Classroom Mode |
| :---: | :---: |
| ![Traditional Chinese 2D consensus map with translated legend](screenshots/map2d_zhtw_consensus.png) | ![Guided tour with 15-Minute Classroom Mode and downloadable HTML lab sheet](screenshots/learn_classroom_mode.png) |
| *Full `en`, `zh-TW`, `ja`, `de`, and `fr` translations (`164` keys each) including map mode labels and legends.* | *Three 5-minute guided blocks inside the scrollable lesson panel plus a standalone downloadable HTML lab worksheet (`stratum4d-classroom-lab-sheet.html`).* |

| Tablet `768px` (Zero Header Clipping) | Mobile `390px` (Auto-Collapsed Drawers) |
| :---: | :---: |
| ![Tablet 768px responsive layout](screenshots/responsive_tablet_768.png) | ![Mobile 390px responsive layout with clean timeline](screenshots/responsive_mobile_390.png) |
| *Responsive header wrapping keeps every control visible at `768px` with drawers auto-collapsed.* | *Clean stacked header, mobile welcome card, and non-overlapping timeline controls at `390px`.* |

---

### 8. NASA GIBS Imagery Overlays on the 3D Globe

| Rainfall (GPM IMERG) | Land Temperature (VIIRS) | Water Storage Map (GRACE / GRACE-FO) |
| :---: | :---: | :---: |
| ![GPM IMERG rainfall overlay on 3D globe](screenshots/layer_rainfall.png) | ![VIIRS daytime land surface temperature overlay on 3D globe](screenshots/layer_land_temperature.png) | ![GRACE/GRACE-FO equivalent water thickness overlay on 3D globe](screenshots/layer_grace_water_storage.png) |
| *GPM IMERG precipitation rate (`15 Feb 2026`, `0.1 mm/h` to `>25 mm/h`).* | *NOAA-20 VIIRS daytime land surface temperature (`15 Feb 2026`, `-20°C` to `+50°C`).* | *GRACE / GRACE-FO equivalent water thickness anomaly (`1 Feb 2026`, `-20 cm` to `+20 cm`).* |

*The **Satellite imagery overlay** switch in the left panel is decoupled from the **Variable** trend selector, so passive GIBS WMS imagery is never mistaken for computed trend statistics.*

---

## Key Upgrades Implemented Over the Original Submission

1. **Coherence and bug fixes.** Unified 3D Globe, 2D Map, and sidebar on all 215 basins; fixed monthly cadence defaults (`monthsPerStep = 1`); synced Case 07 AIRS CO date (`2015-10-14`); preserved `null` slots in `nasaPower.ts` instead of phase-shifting missing months; bumped 2024 caps to 2026; fixed `NO₂` `1e15` scaling across 28 series files and `multi_var_stats.json`; separated `EVPTRNS` (`MJ/m²/day`) and `evap_lis` (`mm/month`) onto dual Y-axes; fixed `AGREE_SIGNIFICANT` / `AGREE_NOT_SIGNIFICANT` hover tooltips and the West vs. East Antarctica featured-pair hint; fixed light-theme Recharts tooltips, strokes, and Tab 5 `ciLow` mask; fixed `p = <` formatting typos across all panels and exports.
2. **Frontier statistics & SME critique fixes.** Added IAAFT surrogate dipole gating (demoting 6 uncoupled pairs), global EOF/PCA (`eof_modes.json`), quantile/whiplash trends (`calculateWhiplashMetrics`), water-balance residual attribution (`waterBalance.ts`), Mission Artifact Registry (`artifactRegistry.ts`), Granger causal F-tests with global BH-FDR, DP AR(1)-BIC multi-changepoints, and deterministic numeric verification for LLM summaries (`numericGuardrail.ts`).
3. **2026 NASA mission integration.** Added real **NASA GSFC RL06v2.0** for triple-center gravimetry (`JPL + CSR + GSFC`), real zero-auth **SWOT Hydrocron Reach D WSE** (`Lower Mississippi` and `Lower Amazon` with explicit May 2025 `vC→vD` markers and fixed 3-tick sparkline X-axis), and real zero-auth **NISAR ASF DAAC** L2 `GUNW` / L3 `SME2` catalog entries for 6 overdraft hotspots.
4. **UX restraint, accessibility & security.** Batched 215-basin 3D globe into 2 WebGL draw calls with rAF pause when hidden or under modals; added Web Audio `Listen to trend` sonification and collapsible accessible data tables; added 5-locale i18n and WCAG AA light/dark themes; added 15-Minute Classroom Mode + downloadable HTML worksheet; routed optional OpenRouter calls through rate-limited `/api/triage` (`OPENROUTER_API_KEY` server-side) with tab-only `sessionStorage` BYO fallback and zero client-bundled secrets.

---

## Known Limitations & Deferred Work

Documented honestly from direct local measurements during this build:

- **SWOT L4 Discharge & GRDC-Caravan bulk archives.** Continent archives for `SWOT_L4_HR_DAWG_SOS_DISCHARGE_V3` measure `4.2–9.5 GB` each, and `GRDC-Caravan` MultiMet zips on Zenodo measure `8.3–26.1 GB` each. Tested Hydrocron reaches returned `wse` cleanly while `dschg_c` returned `-999999999999.0` sentinels, so discharge is marked `Discharge n/a` and `Runoff Q unobserved (missing)` in `Water-Balance Residual`.
- **Sparse VEDA coverage (`4/215`).** Full monthly VEDA extraction across all 215 basins requires ~120,000 API calls (~1.3 s/call). `pipeline/fetch_veda.py --all-basins` supports batch backfill.
- **NISAR catalog-only & MODIS single-centroid pixel.** Full InSAR displacement stacking requires downloading large `.h5` granules via Earthdata; MOD13C2 polygon-weighted NDVI extraction is not yet executed. Both caveats are displayed directly in the UI.
- **Toolchains not installed locally.** `cargo`, `wasm-pack`, `duckdb`, `ruff`, and `pyright` are absent in this environment, so Rust-WASM, DuckDB-WASM, and WebGPU streaming were not built. (`ruff` and `pyright` run as advisory steps in CI.)
- **External GIBS overlays.** Live NASA GIBS WMS layers (`precipitation`, `surface-temp`, `grace-ewt`, `ndvi`, `AIRS_CO_500HPA`, `OMI_NO2`) fetch directly from `gibs.earthdata.nasa.gov` and take a few seconds to render over the globe depending on network latency.

---

## Quick Start

### Prerequisites
- **Node.js** `22+` (Vite 8 requires `^20.19.0 || >=22.12.0`) and `npm`
- *(Optional, for rebuilding statistics)* **Python** `3.12+` with `pipeline/requirements.txt`

### Run Locally
```bash
git clone https://github.com/DSeahYS/-Fixed-not-submittable-NASA-STRATUM4D-SPACE-APPS.git
cd -Fixed-not-submittable-NASA-STRATUM4D-SPACE-APPS
npm ci
npm run dev
```

Open `http://localhost:5173`. No login and no API key are required.

### Optional AI Proxy Configuration
Copy `.env.example` only if running the Vercel serverless function (`api/triage.ts`):
- Set `OPENROUTER_API_KEY` server-side (never `VITE_`-prefixed).
- Without a key, **Ask the analyst** renders the deterministic template filled strictly from shipped JSON statistics. Users may also supply a temporary key stored only in tab-scoped `sessionStorage`.

### Verification Commands
```bash
npm run lint
npm test
npx tsc -b
npm run build
pytest pipeline/test_pipeline.py -v
```

Latest verified results on this revision:

| Check | Result |
| :--- | :--- |
| `npm run lint` (`oxlint`) | Exit `0` (`0` errors, `23` pre-existing warnings) |
| `npm test` (`vitest run`) | Exit `0` (`9/9` files, `76/76` tests passed) |
| `npx tsc -b && npm run build` | Exit `0` (`672 ms`) |
| `pytest pipeline/test_pipeline.py` | Exit `0` (`19/19` passed) |
| `esbuild api/triage.ts --bundle --platform=node --format=esm` | Exit `0` (`9.7 kb`) |
| Playwright dark & light verification (`verify_wave_c.py`) | Exit `0`, `DRAW_CALLS=2`, `FAILED_LOCAL=[]`, `PAGE_ERRORS=[]` |

---

## Team

A team of three from the Singapore local event of the 2026 NASA Space Apps Challenge.

| Member | Role | Affiliation |
| :--- | :--- | :--- |
| **Darren Seah Yong Liang** | AI Software Engineer | NCS Pte Ltd |
| **Dave Seah Yong Sheng** | Visiting Researcher | Nanyang Technological University (NTU) |
| **Danza Seah Ming Zhe** | Computer Science Graduate | National University of Singapore (NUS) |

---

## Directory Structure

```text
.
├── .github/workflows/ci.yml               # Frontend (Node 22) + Python (3.12) CI
├── api/triage.ts                          # Rate-limited OpenRouter proxy + numeric verifier
├── docs/
│   ├── Stratum-4D APIs and Data Links.md  # API & data-link catalog
│   └── validation.md                      # Literature benchmarks & Case 08 audit
├── pipeline/
│   ├── build_all.py                       # Orchestrator (--skip-fetch supported)
│   ├── stats_engine.py                    # STL, 4-test consensus, Hamed-Rao, IAAFT, BH-FDR
│   ├── compute_triple_center_grace.py     # JPL + CSR + GSFC RL06v2.0 ensemble
│   ├── compute_eof_and_iaaft.py           # Area-weighted EOF/PCA + IAAFT dipole gating
│   ├── compute_causal_and_changepoints.py # Granger F-tests + DP AR(1)-BIC changepoints
│   ├── fetch_nisar_and_swot.py            # Zero-auth NISAR catalog & SWOT Hydrocron WSE
│   ├── fetch_veda.py                      # VEDA STAC/Raster client (--all-basins ready)
│   ├── fetch_usgs.py                      # USGS NWIS monthly gauge validator
│   ├── fixtures/                          # Shared Python/TS golden parity & USGS RDB fixtures
│   └── test_pipeline.py                   # 19 pytest statistical, parity & contract tests
├── public/data/
│   ├── basins_index.json                  # 215 basins (30 flagship + 185 HydroBASINS L3)
│   ├── series/                            # 215 lazy-loaded 294-epoch multi-sensor JSONs
│   ├── summary.json                       # Global ledger (1.936 mm/yr), field sig, dipoles
│   ├── triple_center_grace.json           # 215-basin JPL/CSR/GSFC ensemble
│   ├── causal_and_changepoints.json       # Granger edges & multi-changepoints (215 basins)
│   ├── eof_modes.json                     # PC1-PC3 loadings & time series
│   ├── nisar_catalog.json                 # 6-hotspot NISAR ASF DAAC catalog
│   ├── swot_hydrocron.json                # SWOT Reach D WSE (Mississippi & Amazon)
│   ├── artifact_audit.json                # Case 08 gap bias & SLR C20/C30 sensitivity
│   ├── climate_indices.json               # NOAA MEI.v2, DMI, NAO
│   ├── multi_var_stats.json               # Precomputed multi-sensor stats & BIC regimes
│   └── usgs_validation.json               # 6-gauge USGS NWIS cross-validation
├── screenshots/                           # Fresh verified v3.1 + Wave C screenshots
├── src/
│   ├── components/                        # Globe, AnalyticalMap2D, AnswerPanel, TriangulationBadges, ...
│   ├── i18n/                              # 5 locales (en, zh-TW, ja, de, fr; 164 keys each)
│   ├── lib/                               # statistics, waterBalance, artifactRegistry, numericGuardrail, ...
│   └── theme/colors.ts                    # Theme-aware CSS variable chart & data palette tokens
├── Ai Disclosure                          # Transparent AI assistance disclosure
├── vercel.json                            # SPA rewrites, security headers, caching
└── vite.config.ts                         # Vite 8 Rolldown chunk splitting
```

---

## Key Data Sources & Peer-Reviewed Methods

- **GRACE / GRACE-FO Mascons:** NASA JPL RL06.3 CRI, UT CSR RL06.3 (plus SLR/Mascon `C20`/`C30`), and NASA GSFC RL06v2.0 OBP-ICE6GD (`2002-04` to `2026-09`).
- **2026 Missions:** NASA/CNES SWOT L2 HR RiverSP via PO.DAAC Hydrocron API; NASA/ISRO NISAR L2 `GUNW` and L3 `SME2` metadata via ASF DAAC Search API (catalog-only).
- **Multi-Sensor & Ground Truth:** MODIS MOD13Q1 v061 / VIIRS VNP13C2 v002 NDVI, NASA VEDA OMI NO₂ (`1e15 molec/cm²`), NASA VEDA LIS runoff/ET, NASA POWER MERRA-2 meteorology (`EVPTRNS` in `MJ/m²/day`, `TS` skin temperature), USGS NWIS daily-to-monthly streamflow, NOAA PSL climate indices (`MEI.v2`, `DMI`, `NAO`), NASA GIBS WMS imagery, and NASA EONET v3 open hazards.
- **Core Methods:** Hamed & Rao (1998) modified Mann-Kendall; Hirsch, Slack & Smith (1982) Seasonal MK; Benjamini & Hochberg (1995) FDR; Pettitt (1979) changepoint; Weatherhead et al. (1998) detection horizon; Schreiber & Schmitz (1996) IAAFT surrogates; Phipson & Smyth (2010) exact permutation $p$-values; Bretherton et al. (1999) effective spatial/temporal DOF; Field et al. (2016) 2015 Indonesian peat-fire crisis (`doi:10.1073/pnas.1524888113`).
