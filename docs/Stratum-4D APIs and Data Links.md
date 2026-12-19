# Stratum-4D Implemented APIs and Data Links

This document lists every API, web service, and external dataset actively used across the **Stratum-4D** frontend and Python data pipeline, including exact endpoints, parameters, and source code locations.

---

## 1. NASA APIs and Datasets

### 1.1 NASA POWER (Prediction Of Worldwide Energy Resources) REST API
* **Official Portal** [https://power.larc.nasa.gov/](https://power.larc.nasa.gov/)
* **API Endpoint** `https://power.larc.nasa.gov/api/temporal/monthly/point`
* **Underlying Models** NASA MERRA-2 and GEOS-5.12.4 reanalysis ($0.5^\circ \times 0.625^\circ$ global grid).
* **Parameters Queried**
  * `T2M` (2-Meter Air Temperature, $^\circ\text{C}$)
  * `PRECTOTCORR` (Bias-Corrected Total Precipitation, $\text{mm/day}$)
  * `GWETROOT` (Root-Zone Soil Wetness fraction, $0\text{--}1$)
  * `GWETPROF` (Profile Soil Moisture fraction, $0\text{--}1$)
  * `RH2M` (2-Meter Relative Humidity, $\%$, used to derive Vapor Pressure Deficit via the Tetens equation)
  * `EVPTRNS` (Evapotranspiration Energy Flux, $\text{MJ/m}^2/\text{day}$)
  * `WS10M` (10-Meter Wind Speed, $\text{m/s}$)
  * `ALLSKY_SFC_SW_DWN` (All-Sky Surface Shortwave Downward Irradiance, $\text{W/m}^2$)
  * `TS` (Earth Skin Temperature / SST proxy, $^\circ\text{C}$)
* **Where Used in Code**
  * `pipeline/process_basins.py` queries eight parameters (`T2M`, `PRECTOTCORR`, `GWETROOT`, `GWETPROF`, `RH2M`, `EVPTRNS`, `WS10M`, `ALLSKY_SFC_SW_DWN`) into `pipeline/.cache/power_v2_{basin_id}.json`.
  * `src/lib/nasaPower.ts` queries `T2M`, `PRECTOTCORR`, `GWETROOT`, `RH2M`, `WS10M`, `ALLSKY_SFC_SW_DWN`, `EVPTRNS`, and `TS` for live 42-year (1984 to 2025) Virtual Station point probes.
  * `src/lib/liveDataHydrator.ts` queries `T2M`, `PRECTOTCORR`, `GWETROOT`, `GWETPROF`, `RH2M`, and `EVPTRNS` for on-demand 2002 to 2025 basin hydration with `localStorage` caching.

---

### 1.2 NASA GIBS (Global Imagery Browse Services) OGC WMS API
* **Official Portal** [https://nasa-gibs.github.io/gibs-api-docs/](https://nasa-gibs.github.io/gibs-api-docs/)
* **API Endpoint** `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi`
* **Satellite Layers Queried**
  * **MODIS Terra** `MODIS_Terra_NDVI_8Day` (8-Day Normalized Difference Vegetation Index)
  * **Aqua AIRS** `AIRS_L3_Carbon_Monoxide_500hPa_Volume_Mixing_Ratio_Daily_Day` with fallback `AIRS_L2_Carbon_Monoxide_500hPa_Volume_Mixing_Ratio_Day` ($500\text{ hPa}$ mid-tropospheric Carbon Monoxide)
  * **GPM IMERG** `GPM_3IMERGDF_06_precipitation` (Daily precipitation rate)
  * **Aura OMI** `OMI_Nitrogen_Dioxide_Tropo_Column` (Tropospheric $\text{NO}_2$ column density)
  * **NOAA-20 VIIRS** `VIIRS_NOAA20_Land_Surface_Temp_Day` (Daytime Land Surface Temperature)
  * **GRACE / GRACE-FO** Liquid Water Equivalent thickness anomaly rasters
* **Where Used in Code**
  * `src/lib/gibs.ts` builds WMS `GetMap` URLs, cadence date snappers, and dual-epoch comparison URLs.
  * `src/components/Globe.tsx` renders 3D WebGL globe texture overlays and the GLSL Dual-Epoch anomaly shader.
  * `src/components/AnalyticalMap2D.tsx` renders the 2D equirectangular canvas overlay.

---

### 1.3 NASA EONET v3 (Earth Observatory Natural Event Tracker) API
* **Official Portal** [https://eonet.gsfc.nasa.gov/docs/v3](https://eonet.gsfc.nasa.gov/docs/v3)
* **API Endpoint** `https://eonet.gsfc.nasa.gov/api/v3/events`
* **Categories Queried** Open global natural hazard events (`wildfires`, `drought`, `severeStorms`, `floods`, `volcanoes`, `dustHaze`).
* **Where Used in Code**
  * `src/lib/eonet.ts` fetches active hazard events and spatially cross-references them against catchment polygons (`enrichEventWithBasinContext`) to flag events inside significantly drying basins ($q < 0.05, \beta_{\text{Sen}} < 0$).
  * `src/components/AutonomousTriageSentinel.tsx` populates the event-overlap alert tab.
  * `src/components/Globe.tsx` and `src/components/AnalyticalMap2D.tsx` render interactive hazard pins on the 3D globe and 2D map.

---

### 1.4 NASA / DLR GRACE and GRACE-FO Mascon Solutions (JPL RL06.3_V4 CRI and UT CSR RL06.3)
* **JPL Official Portal** [https://grace.jpl.nasa.gov/data/get-data/jpl_global_mascons/](https://grace.jpl.nasa.gov/data/get-data/jpl_global_mascons/)
* **UT CSR Download Base** `https://download.csr.utexas.edu/outgoing/grace/RL0603_mascons`
* **Datasets Used**
  * **JPL Tellus RL06.3_V4 CRI Mascons** (`TELLUS_GRAC-GRFO_MASCON_CRI_GRID_RL06.3_V4` with fallback `TELLUS_GRAC-GRFO_MASCON_GRID_RL06.3_V4`, cached as `GRCTellus.JPL.200204_202609...` / `GRCTellus.JPL.*.nc`) fetched via `earthaccess` (NASA Earthdata).
  * **UT CSR RL06.3 Mascons and Components** (`CSR_GRACE_GRACE-FO_RL0603_Mascons_all-corrections.nc` alongside `CSR_GRACE_GRACE-FO_RL0603_Mascons_SLR-C20-component.nc`, `CSR_GRACE_GRACE-FO_RL0603_Mascons_MasconC20-component.nc`, `CSR_GRACE_GRACE-FO_RL0603_Mascons_SLR-C30-component.nc`, and `CSR_GRACE_GRACE-FO_RL0603_Mascons_MasconC30-component.nc`) streamed over HTTPS.
* **Where Used in Code**
  * `pipeline/fetch_grace.py` downloads, validates, and caches JPL RL06.3_V4 CRI and UT CSR RL06.3 NetCDF datasets under `pipeline/.cache/grace/`.
  * `pipeline/process_basins.py` (invoked by `pipeline/build_all.py`) extracts area-weighted catchment averages across 215 basins with zero gap interpolation (preserving missing GRACE/GRACE-FO epochs, including the 11-month 2017 to 2018 gap, as `null`/`NaN`), runs the four-test statistical consensus in `pipeline/stats_engine.py`, and writes `public/data/basins_index.json` (215 basins), per-basin lazy files under `public/data/series/{basin_id}.json`, `public/data/basins.geojson` (30-flagship subset fallback), `public/data/summary.json`, `public/data/climate_indices.json`, `public/data/multi_var_stats.json`, and `public/data/artifact_audit.json`.

---

### 1.5 NASA AppEEARS and ORNL DAAC MODIS MOD13Q1 v061 NDVI
* **AppEEARS API Base** `https://appeears.earthdatacloud.nasa.gov/api` (product `MOD13Q1.061`, layer `_250m_16_days_NDVI`)
* **ORNL DAAC Fallback API** `https://modis.ornl.gov/rst/api/v1/MOD13Q1` (band `250m_16_days_NDVI`)
* **Where Used in Code**
  * `pipeline/fetch_modis_ndvi.py` submits bulk AppEEARS point tasks for non-polar basin centroids (with automatic ORNL DAAC single-point REST fallback when Earthdata credentials are absent or a task times out), aggregates 16-day 250 m NDVI retrievals into monthly `YYYY-MM` means, and caches results in `pipeline/.cache/modis/modis_ndvi_{basin_id}.json`.

---

### 1.6 NASA VEDA STAC and Raster Statistics API
* **VEDA STAC Base** `https://openveda.cloud/api/stac`
* **VEDA Raster Statistics Base** `https://openveda.cloud/api/raster`
* **Collections Queried**
  * `no2-monthly` (monthly OMI tropospheric $\text{NO}_2$ Cloud-Optimized GeoTIFF, $\text{molecules/cm}^2$)
  * `lis-global-da-qs` (Land Information System surface runoff, converted to $\text{mm/month}$)
  * `lis-global-da-evap` (Land Information System evapotranspiration, converted to $\text{mm/month}$)
* **Where Used in Code**
  * `pipeline/fetch_veda.py` caches STAC collection catalogs in `pipeline/.cache/veda/items_{cid}.json`, queries polygon zonal statistics via `POST /collections/{cid}/items/{item_id}/statistics?assets=cog_default`, and caches basin outputs in `pipeline/.cache/veda/veda_{basin_id}.json`.

---

### 1.7 NASA Visible Earth (Blue Marble and Black Marble Base Textures)
* **Official Portal** [https://visibleearth.nasa.gov/](https://visibleearth.nasa.gov/)
* **Assets Used** NASA Blue Marble Next Generation (daytime albedo) and Suomi NPP VIIRS Black Marble (nighttime city lights) equirectangular textures stored in `public/textures/`.
* **Where Used in Code**
  * `src/components/Globe.tsx` and `src/components/globeShaders.ts` blend the textures across the solar twilight terminator using custom GLSL shaders.

---

## 2. Partner and Climate Science Data Feeds

### 2.1 HydroSHEDS HydroBASINS Level 3 Watershed Polygons
* **Data Endpoint** `https://data.hydrosheds.org/file/HydroBASINS/standard/hybas_{reg}_lev03_v1c.zip` across all nine global regions (`af`, `ar`, `as`, `au`, `eu`, `gr`, `na`, `sa`, `si`)
* **Where Used in Code**
  * `pipeline/fetch_hydrobasins.py` downloads Level-3 HydroBASINS shapefiles, reconciles the 30 flagship catchments with HydroBASINS polygons, adds up to 185 non-flagship basins ($\ge 50{,}000\text{ km}^2$) for ~215 total watersheds, and writes `pipeline/.cache/hydrobasins/basins_catalog.json`.
  * `src/lib/basinSeriesLoader.ts` serves the lightweight catalog from `public/data/basins_index.json` and lazy-loads per-basin time series from `public/data/series/{basin_id}.json`.

---

### 2.2 NOAA Physical Sciences Laboratory (PSL) Climate Oscillation Indices
* **Official Portal** [https://psl.noaa.gov/data/climateindices/](https://psl.noaa.gov/data/climateindices/) and [https://psl.noaa.gov/enso/mei/](https://psl.noaa.gov/enso/mei/)
* **Data Endpoints Used**
  * **Multivariate ENSO Index (MEI.v2)** `https://psl.noaa.gov/enso/mei/data/meiv2.data`
  * **Indian Ocean Dipole (DMI)** `https://psl.noaa.gov/gcos_wgsp/Timeseries/Data/dmi.had.long.data`
  * **North Atlantic Oscillation (NAO)** `https://psl.noaa.gov/data/correlation/nao.data`
* **Where Used in Code**
  * `pipeline/process_basins.py` and `pipeline/recompute_stats.py` download, parse, and synchronize the monthly ASCII tables into `public/data/climate_indices.json` and compute lagged driver correlations ($\tau = 0\text{--}12\text{ months}$).
  * `src/components/DualCompareInspector.tsx`, `src/components/MultiSensorStack.tsx`, and `src/components/GISAnalysisPanel.tsx` render El Niño/La Niña reference bands, compute first-order partial correlations $r_{AB \cdot Z}$, and strip cyclical oscillation components.

---

### 2.3 NCEP GFS / NASA MERRA-2 10m Surface Wind Field
* **Official Portal** [https://gmao.gsfc.nasa.gov/reanalysis/MERRA-2/](https://gmao.gsfc.nasa.gov/reanalysis/MERRA-2/)
* **Asset Used** Gridded $u/v$ 10-meter surface wind velocity field (`public/data/wind.json`).
* **Where Used in Code**
  * `src/lib/wind.ts` computes bilinear vector interpolation, zonal mean anomaly ($\Delta U = U - [U]_\phi$), and Lagrangian particle advection.
  * `src/components/Globe.tsx`, `src/components/AnalyticalMap2D.tsx`, and `src/components/VirtualStationProbe.tsx` render animated wind streamlines and the Beaufort wind compass.

---

### 2.4 USGS National Water Information System (NWIS) Streamflow (`parameterCd=00060`)
* **Official Portal** [https://waterservices.usgs.gov/](https://waterservices.usgs.gov/)
* **API Endpoints**
  * Monthly mean discharge statistics (offline validation): `https://waterservices.usgs.gov/nwis/stat/?format=rdb&sites={sites}&statReportType=monthly&statTypeCd=mean&parameterCd=00060`
  * Daily mean discharge values (live point-probe lookup): `https://waterservices.usgs.gov/nwis/dv/?format=rdb&bBox={w},{s},{e},{n}&parameterCd=00060&statCd=00003&startDT={YYYY-01-01}`
* **Where Used in Code**
  * `pipeline/fetch_usgs.py` fetches monthly discharge (cfs converted to $\text{m}^3/\text{s}$) for six US flagship gauges (`11447650`, `09380000`, `07010000`, `07289000`, `14105700`, `03611500`), computes flow duration quantiles and correlations with GRACE TWS and VEDA runoff, and writes `public/data/usgs_validation.json`.
  * `src/lib/usgsLive.ts` queries nearby gauges on demand around a probed coordinate, parses daily RDB tables into monthly $\text{m}^3/\text{s}$ means, and returns live series without requiring authentication.

---

## 3. Auxiliary Geocoding and AI Synthesis APIs

### 3.1 OpenStreetMap Nominatim Geocoding API
* **Official Docs** [https://nominatim.org/release-docs/latest/api/Search/](https://nominatim.org/release-docs/latest/api/Search/)
* **API Endpoint** `https://nominatim.openstreetmap.org/search?format=json&q={query}&limit=5`
* **Where Used in Code**
  * `src/lib/geocoding.ts` and `src/components/OmniboxSearch.tsx` provide live global city and region geocoding when a search query in the `Cmd+K` command palette is not matched by the local basin catalog, case files, or offline landmarks.

---

### 3.2 OpenRouter Chat Completions API (Optional AI Layer)
* **Official Docs** [https://openrouter.ai/docs](https://openrouter.ai/docs)
* **API Endpoint** `https://openrouter.ai/api/v1/chat/completions`
* **Models Configured (`FREE_MODELS` fallback chain in `src/lib/openrouter.ts`)**
  * `nvidia/nemotron-3-ultra-550b-a55b:free`
  * `nvidia/nemotron-3.5-lightning:free`
  * `nvidia/nemotron-3-super-120b-a12b:free`
  * `dots-studio/dots-3-note-preview:free`
* **Where Used in Code**
  * `api/triage.ts` exposes the server-side `/api/triage` proxy reading `OPENROUTER_API_KEY` from the server environment so credentials are never embedded in client JavaScript bundles.
  * `src/lib/openrouter.ts`, `src/components/TrendDetectiveAIModal.tsx`, and `src/components/AutonomousTriageSentinel.tsx` call `/api/triage` first, optionally fall back to a user-supplied BYO key stored only in tab-scoped `sessionStorage` (`stratum4d_openrouter_session_key`), and fall back after 5,000 ms (or when no key is available) to the deterministic statistical template generator.

---

## 4. Reproducible Pipeline Execution

* **One-Command Orchestrator** `python pipeline/build_all.py` runs GRACE/CSR fetch (`fetch_grace.py`), HydroBASINS Level-3 catalog construction (`fetch_hydrobasins.py`), MODIS MOD13Q1 v061 / VIIRS VNP13C2 v002 NDVI fetch (`fetch_modis_ndvi.py`), NASA VEDA STAC/Raster fetch (`fetch_veda.py`), basin processing plus statistical analysis (`process_basins.py`), and USGS NWIS gauge validation (`fetch_usgs.py`).
* **Cached Rebuild Mode** `python pipeline/build_all.py --skip-fetch` rebuilds all `public/data/` outputs from cached raw datasets without remote fetches.
* **Python Dependencies** Listed in `pipeline/requirements.txt` (`numpy`, `scipy`, `pandas`, `xarray`, `netCDF4`, `h5netcdf`, `statsmodels`, `pymannkendall`, `requests`, `earthaccess`, `shapely`, `geopandas`, `matplotlib`, `pytest`).

---

## Quick Copy-Paste List for NASA Space Apps Submission Form

* **NASA / DLR GRACE and GRACE-FO JPL RL06.3_V4 CRI and UT CSR RL06.3 Mascon Solutions** `https://grace.jpl.nasa.gov/data/get-data/jpl_global_mascons/` and `https://download.csr.utexas.edu/outgoing/grace/RL0603_mascons`
* **NASA POWER API (MERRA-2 and GEOS-5 Meteorology/Agroclimatology)** `https://power.larc.nasa.gov/api/temporal/monthly/point`
* **NASA AppEEARS and ORNL DAAC MODIS MOD13Q1 v061 (`_250m_16_days_NDVI`)** `https://appeears.earthdatacloud.nasa.gov/api` and `https://modis.ornl.gov/rst/api/v1/MOD13Q1`
* **NASA VEDA STAC and Raster Statistics API (`no2-monthly`, `lis-global-da-qs`, `lis-global-da-evap`)** `https://openveda.cloud/api/stac` and `https://openveda.cloud/api/raster`
* **NASA GIBS WMS API (MODIS NDVI, AIRS 500hPa CO, GPM IMERG, OMI NO2, VIIRS LST, GRACE LWE)** `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi`
* **NASA EONET v3 API (Earth Observatory Natural Event Tracker)** `https://eonet.gsfc.nasa.gov/api/v3/events`
* **NASA Visible Earth (Blue Marble and Black Marble Global Imagery)** `https://visibleearth.nasa.gov/`
* **HydroSHEDS HydroBASINS Level 3 Global Watersheds** `https://data.hydrosheds.org/file/HydroBASINS/standard/hybas_{reg}_lev03_v1c.zip`
* **NOAA PSL Climate Indices (ENSO MEI.v2, IOD DMI, NAO)** `https://psl.noaa.gov/data/climateindices/`
* **USGS NWIS Streamflow API (`parameterCd=00060`)** `https://waterservices.usgs.gov/nwis/stat/` and `https://waterservices.usgs.gov/nwis/dv/`
