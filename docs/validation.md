# STRATUM-4D scientific validation and audit report

This document verifies the STRATUM-4D v3.0 statistical outputs against published GRACE/GRACE-FO literature and audits two common gravimetric processing artifacts. Every metric below comes directly from `public/data/basins_index.json`, `public/data/summary.json`, and `public/data/artifact_audit.json` covering 2002-04 to 2026-09 (294 monthly epochs, 259 valid GRACE/GRACE-FO months, and 35 missing months).

## 1. Five-basin verification against published benchmarks

The table below compares STRATUM-4D basin trends from NASA JPL Tellus RL06.3 CRI and UT CSR RL06.3 mascons against peer-reviewed benchmarks. Reference studies evaluate shorter GRACE or early GRACE-FO windows (for example 2003 to 2010 in Famiglietti et al. 2011 and 2002 to 2016 in Rodell et al. 2018), whereas STRATUM-4D evaluates the full 24.5-year RL06.3 record through 2026-09, which includes post-2016 recovery episodes and multi-year El Nino swings.

| Basin ID | JPL RL06.3 CRI slope (cm/yr) | Sen 95% CI (cm/yr) | Block-boot 95% CI (cm/yr) | UT CSR RL06.3 slope (cm/yr) | Hamed-Rao Z | FDR q | 4-test consensus | Published benchmark and window difference |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `BASIN_CALIFORNIA_CV` | -0.7132 | -0.8191 to -0.6174 | -0.9392 to -0.4658 | -0.3054 (r = 0.9095, AGREE) | -3.4739 | 0.001125 | `AGREE_SIGNIFICANT` | Famiglietti et al. (2011, GRL) documented 20.3 +/- 3.8 km^3/yr groundwater loss over 2003 to 2010 during drought. Extending to 2026-09 averages across the 2017, 2019, and 2023 wet atmospheric-river winters while preserving significant net depletion. |
| `BASIN_INDUS` | -1.0971 | -1.1699 to -1.0271 | -1.2781 to -0.8790 | -0.9005 (r = 0.9873, AGREE) | -4.6044 | 0.000015 | `AGREE_SIGNIFICANT` | Rodell et al. (2009, Nature) and Rodell et al. (2018, Nature) identified northwestern India and the Indus plain as sustained groundwater extraction hotspots across 2002 to 2008 and 2002 to 2016. Both JPL and CSR RL06.3 agree on persistent decline through 2026-09. |
| `BASIN_GANGES_BRAHMAPUTRA` | -1.3335 | -1.4025 to -1.2669 | -1.5045 to -1.1710 | -1.3331 (r = 0.9954, AGREE) | -5.7564 | 0.000000 | `AGREE_SIGNIFICANT` | Rodell et al. (2009, Nature; 54 +/- 9 km^3/yr across northern India) and Rodell et al. (2018, Nature, 2002 to 2016) established severe tube-well aquifer depletion. Across 2002 to 2026, JPL and CSR agree within 0.0004 cm/yr. |
| `BASIN_AMAZON_LOWER` | +0.0920 | +0.0039 to +0.1719 | -0.1631 to +0.3253 | +0.0951 (r = 0.9872, AGREE) | +0.6441 | 0.561268 | `METHODS_DISAGREE` | Tapley et al. (2019, Nature Climate Change) highlighted large ENSO-coupled tropical water storage swings over 2002 to 2017. In our 2002 to 2026 record, naive MK (p = 0.04026) and seasonal MK (p = 0.04487) reject the null, while Hamed-Rao MK (p = 0.51950) and OLS AR(1) (p = 0.96715) show no significant trend once lag-1 autocorrelation (rho1 = 0.891) is accounted for. |
| `BASIN_WEST_ANTARCTICA` | -20.6713 | -20.8493 to -20.4550 | -21.1340 to -20.1734 | -25.6038 (r = 0.9995, AGREE) | -5.7703 | 0.000000 | `AGREE_SIGNIFICANT` | Velicogna et al. (2020, GRL) and Tapley et al. (2019) confirmed accelerating Amundsen Sea mass loss across GRACE and GRACE-FO. The 4.9325 cm/yr offset between JPL (-20.6713) and CSR (-25.6038) reflects CRI coastline filter weighting versus CSR geodesic mascon gridding with near-identical time series (r = 0.9995). |

Key observations from the five-basin check follow.

- On `BASIN_AMAZON_LOWER`, un-whitened Mann-Kendall produces a false-positive p-value (0.04026) because high monthly persistence (rho1 = 0.8909) reduces the effective sample size from n = 259 to n* = 25.54. The 4-test consensus flags `METHODS_DISAGREE` and the block-bootstrap 95% CI (-0.1631 to +0.3253 cm/yr) brackets zero.
- On `BASIN_CALIFORNIA_CV`, JPL RL06.3 CRI (-0.7132 cm/yr) shows steeper depletion than CSR RL06.3 (-0.3054 cm/yr) while sharing strong temporal correlation (r = 0.9095), consistent with JPL Coastline Resolution Improvement (CRI) reduction of ocean-land leakage along the narrow California coastal boundary.

## 2. 2017 to 2018 GRACE/GRACE-FO gap interpolation bias audit

Between GRACE (2017-06) and GRACE-FO (2018-06), 11 consecutive monthly solutions (2017-07 through 2018-05) are absent. STRATUM-4D preserves these missing epochs as `null` / `NaN` in all statistical tests. The table below reports the empirical effect of linearly interpolating those 11 months in `public/data/artifact_audit.json` (`gap_bias_audit`).

| Basin | Real gaps n | Interpolated n | Real gaps slope (cm/yr) | Interpolated slope (cm/yr) | Real gaps n* | Interpolated n* | Delta n* | Real gaps rho1 | Interpolated rho1 | Real gaps p_hr | Interpolated p_hr |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| California Central Valley Basin (`BASIN_CALIFORNIA_CV`) | 259 | 270 | -0.7132 | -0.7073 | 18.53 | 21.09 | +2.56 | 0.9004 | 0.9079 | 0.000513 | 0.000378 |
| Indus River Basin (`BASIN_INDUS`) | 259 | 270 | -1.0971 | -1.1042 | 17.85 | 18.90 | +1.05 | 0.8818 | 0.8861 | 0.000004 | 0.000002 |
| Ganges-Brahmaputra Basin (`BASIN_GANGES_BRAHMAPUTRA`) | 259 | 270 | -1.3335 | -1.3493 | 26.58 | 23.98 | -2.60 | 0.8411 | 0.8564 | 0.000000 | 0.000000 |
| Lower Amazon / Tapajós Basin (`BASIN_AMAZON_LOWER`) | 259 | 270 | +0.0920 | +0.1020 | 25.54 | 27.57 | +2.03 | 0.8909 | 0.8881 | 0.519500 | 0.480496 |
| West Antarctic Ice Sheet / Amundsen Sea (`BASIN_WEST_ANTARCTICA`) | 259 | 270 | -20.6713 | -20.6840 | 15.34 | 15.90 | +0.56 | 0.9068 | 0.9074 | 0.000000 | 0.000000 |

Linearly bridging the 11-month telemetry gap fabricates 11 synthetic observations (inflating n from 259 to 270), alters effective sample size n* by -2.60 to +2.56, and deflates Hamed-Rao p-values in borderline or moderately significant basins (for example, Central Valley p_hr drops from 0.000513 to 0.000378, and Lower Amazon p_hr drops from 0.519500 to 0.480496 while naive MK p_orig drops from 0.040257 to 0.027259).

## 3. SLR C20/C30 degree-2/3 replacement audit

GRACE gravity solutions replace degree-2 (`C20`) and GRACE-FO degree-3 (`C30`) spherical harmonic coefficients with Satellite Laser Ranging (SLR) estimates. Using `CSR_GRACE_GRACE-FO_RL0603_Mascons_all-corrections.nc` alongside the CSR `SLR-C20`, `MasconC20`, `SLR-C30`, and `MasconC30` component files, `artifact_audit.json` (`slr_c20_c30_audit`) quantifies the impact across five audited basins via Theil-Sen slopes and paired Newey-West HAC regression (`paired_hac_delta_beta`, `paired_hac_p`).

| Basin | CSR all-corrections slope (cm/yr) | CSR Mascon-C20/C30 slope (cm/yr) | Slope diff (cm/yr) | Paired HAC delta-beta (cm/yr) | Paired HAC p-value | C20/C30 RMS diff (cm) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| West Antarctic Ice Sheet / Amundsen Sea (`BASIN_WEST_ANTARCTICA`) | -25.6038 | -25.6447 | +0.0410 | +0.0374 | 0.000000 | 0.562 |
| East Antarctic Plateau / Dronning Maud Land (`BASIN_EAST_ANTARCTICA`) | +1.1838 | +1.1467 | +0.0371 | +0.0351 | 0.000000 | 0.546 |
| Caspian Sea Basin (`BASIN_CASPIAN`) | -5.4985 | -5.5049 | +0.0064 | +0.0100 | 0.000000 | 0.152 |
| California Central Valley Basin (`BASIN_CALIFORNIA_CV`) | -0.3054 | -0.3148 | +0.0094 | +0.0099 | 0.000000 | 0.178 |
| Indus River Basin (`BASIN_INDUS`) | -0.9005 | -0.9092 | +0.0087 | +0.0099 | 0.000003 | 0.195 |

The C20/C30 harmonic replacement produces a 0.546 to 0.562 cm RMS difference in polar basins and a 0.152 to 0.195 cm RMS difference in mid-latitude basins. Although the linear trend shift is small (+0.0064 to +0.0410 cm/yr), the systematic difference is statistically detectable under paired Newey-West HAC testing (p <= 0.000003 across all five basins), confirming the importance of retaining standard SLR degree-2/3 replacements in high-latitude mass balance studies.

## 4. Multi-sensor provenance and reproducibility summary

All 215 basins in `public/data/summary.json` and `public/data/basins_index.json` are generated deterministically by the STRATUM-4D v3.0 pipeline (`3.0-dual-grace-4test-consensus`).

### Dataset provenance

- Primary gravimetry uses NASA JPL Tellus RL06.3 CRI mascons and UT CSR RL06.3 mascons (plus CSR SLR and Mascon C20/C30 component grids) over `2002-04-01` to `2026-09-01` (294 epochs, zero synthetic gap filling).
- Vegetation greenness uses MODIS MOD13Q1 v061 via NASA AppEEARS and ORNL DAAC REST, with VIIRS VNP13C2 v002 fallback where MOD13Q1 is unavailable.
- Hydro-meteorological covariates use NASA POWER (MERRA-2 / GEOS-5.12.4) for precipitation, air temperature, humidity, wind, and evapotranspiration flux, plus NASA VEDA STAC/Raster collections (`no2-monthly`, `lis-global-da-qs`, `lis-global-da-evap`).
- Catchment boundaries combine 30 flagship basins with HydroBASINS Level 3 polygons across 215 watersheds (`basins_total = 215`, `basins_flagship = 30`).
- Climate oscillation drivers use NOAA PSL MEI.v2 (ENSO), DMI (IOD), and NAO monthly indices.

### Global summary counts

- Total basins evaluated is 215 (`basins_flagship = 30`), with 155 basins significant under Benjamini-Hochberg FDR control at `q < 0.05` (`72.1%`) and 60 basins inconclusive.
- Four-test consensus counts (Original MK, Hamed-Rao MK, Hirsch-Slack Seasonal MK, and OLS with AR(1) Bartlett correction) are 156 `AGREE_SIGNIFICANT`, 15 `AGREE_NOT_SIGNIFICANT`, and 44 `METHODS_DISAGREE`.
- Dual-center GRACE agreement counts (JPL RL06.3 CRI vs UT CSR RL06.3) are 190 `AGREE` and 25 `DIVERGE`.

## 5. Non-overlapping gridded mass ledger & barystatic sea-level budget

Using the `land_mask == 1` non-overlapping 0.5° cells from `GRCTellus.JPL.200204_202609.GLO.RL06.3M.MSCNv04CRI.nc` (`85,912` land cells, `146,854,047.1 km^2`), `public/data/summary.json` (`global_mass_ledger`) integrates exact spherical-cell mass anomalies (Gt) across 8 mutually exclusive land regions and converts net terrestrial water loss into barystatic Global Mean Sea Level equivalent over an ocean area of `361.8 x 10^6 km^2`.

| Region / Aggregate | Land cells | Area (km^2) | Mass trend (Gt/yr) | 95% Sen CI (Gt/yr) | Barystatic GMSL (mm/yr) | Hamed-Rao Z | p_hr |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `Global Land (All Non-Overlapping)` | 85,912 | 146,854,047.1 | -700.55 | -715.48 to -687.15 | +1.936 (+1.899 to +1.978) | -7.1606 | 0.000000 |
| `Global Land (Excl. Antarctica & Greenland)` | 58,408 | 131,719,129.5 | -283.88 | -295.50 to -273.23 | +0.785 (+0.755 to +0.817) | -7.6597 | 0.000000 |
| `Antarctica` | 24,308 | 12,397,435.2 | -124.85 | -129.01 to -120.87 | +0.345 | -4.9776 | 0.000001 |
| `Greenland` | 3,196 | 2,737,482.4 | -289.75 | -294.67 to -285.01 | +0.801 | -5.8105 | 0.000000 |
| `North America` | 11,754 | 21,454,308.4 | -152.72 | -159.48 to -145.48 | +0.422 | -5.2093 | 0.000000 |
| `South America` | 6,214 | 17,918,460.7 | -38.68 | -45.55 to -32.30 | +0.107 | -3.3620 | 0.000774 |
| `Europe` | 6,958 | 12,871,546.4 | -136.40 | -140.37 to -132.33 | +0.377 | -6.0936 | 0.000000 |
| `Africa` | 11,261 | 32,861,635.6 | +90.19 | +82.44 to +97.39 | -0.249 | +3.8202 | 0.000133 |
| `Oceania` | 3,341 | 9,332,511.3 | +18.23 | +14.34 to +21.60 | -0.050 | +2.3317 | 0.019717 |
| `Asia` | 18,880 | 37,280,667.1 | -59.26 | -65.01 to -53.74 | +0.164 | -4.7776 | 0.000002 |

Cell-level Theil-Sen integration across all `85,912` evaluated land cells yields `+470.07 Gt/yr` gross mass gain, `-1182.95 Gt/yr` gross mass loss, and `-712.88 Gt/yr` net cell-level mass balance.

## 6. Spatial field significance (Bretherton N_spatial & Livezey-Chen)

To confirm that the 215-basin significance rate is not an artifact of spatial cross-correlation across neighboring watersheds, `public/data/summary.json` (`field_significance`) computes the Bretherton et al. (1999) effective spatial degrees of freedom from the `(215, 294)` detrended anomaly correlation eigenvalues, alongside a Livezey-Chen (1983) binomial test and a 1,000-draw correlated Gaussian Monte Carlo check (`seed = 42`):

- `n_basins = 215`, `n_spatial_eff = 14.76`
- `local_sig_fraction = 0.7395` (`fdr_sig_fraction = 0.7209`)
- `livezey_chen_crit_fraction = 0.2000`, `livezey_chen_p = 0.0`, `mc_field_p = 0.0`, `field_significant = true`

## 7. USGS NWIS in-situ streamflow ground-truth validation

`public/data/usgs_validation.json` validates GRACE deseasonalized TWS anomalies and NASA VEDA LIS runoff against zero-auth USGS NWIS monthly mean discharge (`parameterCd=00060`, converted from cfs to `m^3/s`) across 6 US flagship river gauges:

| Basin ID | USGS Site | Station Name | Valid months | Mean (m^3/s) | Slope (m^3/s/yr) | p_hr | Q10 / Q50 / Q90 (m^3/s) | r_grace (lag mo) | r_veda_runoff |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `BASIN_CALIFORNIA_CV` | `11447650` | Sacramento River at Freeport, CA | 162 | 551.129 | -23.633 | 0.013758 | 1020.511 / 434.664 / 248.721 | +0.5984 (0) | +0.3661 |
| `BASIN_COLORADO` | `09380000` | Colorado River at Lees Ferry, AZ | 290 | 335.972 | -1.526 | 0.153448 | 419.118 / 328.475 / 238.292 | +0.4248 (0) | -0.1855 |
| `BASIN_MISSISSIPPI_UPPER` | `07010000` | Mississippi River at St. Louis, MO | 294 | 6482.720 | +17.944 | 0.766362 | 12101.204 / 5531.696 / 2605.093 | +0.7136 (0) | +0.2621 |
| `BASIN_MISSISSIPPI_LOWER` | `07289000` | Mississippi River at Vicksburg, MS | 200 | 20918.773 | -159.031 | 0.487033 | 34690.969 / 19251.208 / 9233.274 | +0.6089 (0) | +0.4605 |
| `BASIN_COLUMBIA` | `14105700` | Columbia River at The Dalles, OR | 283 | 4802.805 | -18.441 | 0.273566 | 7941.743 / 4040.814 / 2745.148 | +0.6402 (0) | +0.7648 |
| `BASIN_OHIO` | `03611500` | Ohio River at Metropolis, IL | 153 | 8427.910 | -133.082 | 0.181450 | 15309.786 / 7543.608 / 2341.407 | +0.5347 (0) | -0.1640 |

### Reproduction and verification commands

Run the full data fetch and statistical build, or rebuild directly from cached raw NetCDF and API payloads, then execute both the Python statistical suite and the TypeScript test suite.

```bash
# Full end-to-end fetch and build (requires NASA Earthdata credentials for AppEEARS/earthaccess)
python pipeline/build_all.py

# Deterministic offline rebuild from cached raw datasets in pipeline/.cache/
python pipeline/build_all.py --skip-fetch

# Python statistical engine and output contract tests
pytest pipeline/test_pipeline.py -v

# Frontend TypeScript statistical and CSV parser unit tests
npm test
```

## 8. P2/P3 methodological upgrades (AR(1) Pettitt correction, BIC regime diagnostics, dipole scanner, geographic naming)

1. **Annual-Mean Pettitt AR(1) Correction (`stats_engine.pettitt_test`)**: Raw monthly GRACE TWS residuals exhibit strong lag-1 autocorrelation (`rho1 ~ 0.80` to `0.94`), causing monthly Pettitt tests to suffer a `96.0%` false-positive rate on stationary `phi = 0.88` red noise (`n = 294`). Aggregating multi-observation-per-year series (`n >= 48`) to calendar-year means (`>= 6` years, preferring years with `>= 3` observations) reduces stationary `phi = 0.88` false positives to `7.5%`, restores non-significant `pettitt_p` on stationary high-persistence basins (`BASIN_AMAZON_LOWER`: `p = 0.4838`, `rho1 = 0.8909`; `BASIN_MISSISSIPPI_UPPER`: `p = 0.3627`, `rho1 = 0.9361`), and preserves true multi-year shifts (`BASIN_CALIFORNIA_CV`: `2012`, `p = 0.0006`; `BASIN_MURRAY_DARLING`: `2009`, `p = 0.0165`; post-2014/2016 European drying in `BASIN_DANUBE` `p = 0.0006` and `BASIN_RHINE` `p = 0.0004`). Total detected shifts drop to `165 / 215` basins.
2. **BIC Trend-Regime Diagnostics (`stats_engine.fit_trend_regime_bic`)**: Compares Gaussian log-likelihood BIC across `null` (`k = 2`), `linear` (`k = 3`), single interior `step` (`k = 4`, minimum `max(6, int(0.15 * n))` points per side), and `quadratic` (`k = 4`) models on deseasonalized TWS anomalies. Across all 215 basins exported in `public/data/multi_var_stats.json` (`model_diagnostics`), regimes classify as `100` `abrupt_step` (e.g. `BASIN_CALIFORNIA_CV` step `2013.29`, `-11.506 cm`, `delta_bic_step_vs_linear = 50.12`), `89` `accelerating_trend` (e.g. `BASIN_WEST_ANTARCTICA` `-0.1839 cm/yr^2`, `delta_bic_quad_vs_linear = 40.51`), `25` `steady_trend` (e.g. `BASIN_RHINE`), and `1` `stable_or_noisy`.
3. **215-Basin Opposite-Trend Dipole Scanner (`_discover_opposite_trend_dipoles`)**: Scans all 215 watersheds for statistically significant opposing secular trends (`sign(slope_A) != sign(slope_B)`), `>= 800 km` centroid separation, `paired_newey_west_hac` `p_hac < 0.01`, and either inverse detrended correlation (`detrended_r < -0.15`) or anti-phase lag-12 teleconnection coupling against NOAA `MEI.v2`, `IOD_DMI`, and `NAO`. Exports top 8 distinct pairs in `public/data/summary.json` (`auto_discovered_dipoles`), led by `featured_confirmed_dipole`: `BASIN_WEST_ANTARCTICA` (`-20.6713 cm/yr`) vs. `BASIN_EAST_ANTARCTICA` (`+1.4275 cm/yr`, `detrended_r = -0.4791`, `3,512.0 km`, `p_hac = 0.0`).
4. **HydroBASINS Level 3 Geographic Naming (`fetch_hydrobasins.py`)**: Replaces all 185 `{Continent} Basin #{hybas_id}` placeholders with unique, curated geographic watershed names (`<= 21` chars, cap `22` chars) via `(region, centroid)` gazetteer matching and directional collision resolution (`N`/`S`/`E`/`W`/`C`). Zero `"Basin #"` strings remain, and `public/data/basins_index.json` stays compact at `483,895` bytes (`< 500,000` bytes).
