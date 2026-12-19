"""
Scientific Multi-Sensor Triangulation & Autocorrelation-Corrected Pipeline for Stratum-4D.
NASA Space Apps Challenge 2026: Be An Earth System Trend Detective!

Pipeline v3.0:
  - 215 global basins (30 flagship + 185 HydroBASINS Level-3)
  - Dual-solution GRACE/GRACE-FO extraction: JPL RL06.3 CRI + CSR RL06.3
  - Zero gap interpolation: missing GRACE months (including 2017-07..2018-05) remain NaN/null
  - 4-test statistical consensus without double pre-whitening (stats_engine.py):
      1. Original Mann-Kendall
      2. Hamed-Rao (1998) Modified Mann-Kendall + BH-FDR
      3. Hirsch-Slack (1982) Seasonal Mann-Kendall
      4. OLS with AR(1) Bartlett effective sample size t-test
  - Real NASA POWER meteorology (power_v2_{basin_id}.json), AppEEARS/ORNL MODIS MOD13Q1 NDVI,
    NASA VEDA STAC/Raster (NO2, LIS runoff, LIS evaporation), and NOAA MEI.v2 / DMI / NAO.
  - Case 08 Artifact Audit (gap interpolation bias & CSR SLR vs Mascon C20/C30 sensitivity).
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import math
import os
from pathlib import Path
import random
import re
import sys
import time
from typing import Any

from matplotlib.path import Path as MplPath
import numpy as np
import pandas as pd
import requests
from requests.adapters import HTTPAdapter
from scipy import stats
from shapely.geometry import Polygon as ShapelyPolygon
from statsmodels.tsa.seasonal import STL
import xarray as xr

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import fetch_grace  # noqa: E402
import fetch_hydrobasins  # noqa: E402
import fetch_modis_ndvi  # noqa: E402
import fetch_veda  # noqa: E402
import stats_engine as se  # noqa: E402

ROOT_DIR = PIPELINE_DIR.parent
CACHE_DIR = PIPELINE_DIR / ".cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)

PUBLIC_DATA_DIR = ROOT_DIR / "public" / "data"
OUTPUT_INDEX = PUBLIC_DATA_DIR / "basins_index.json"
OUTPUT_SERIES_DIR = PUBLIC_DATA_DIR / "series"
OUTPUT_GEOJSON = PUBLIC_DATA_DIR / "basins.geojson"
OUTPUT_SUMMARY = PUBLIC_DATA_DIR / "summary.json"
OUTPUT_CLIMATE_INDICES = PUBLIC_DATA_DIR / "climate_indices.json"
OUTPUT_ARTIFACT_AUDIT = PUBLIC_DATA_DIR / "artifact_audit.json"
OUTPUT_MULTI_VAR = PUBLIC_DATA_DIR / "multi_var_stats.json"

MULTI_VAR_META: dict[str, dict[str, str]] = {
    "precip": {
        "label": "Precipitation Anomaly",
        "unit": "mm/mo/yr",
        "source": "NASA POWER MERRA-2 (PRECTOTCORR)",
    },
    "temp": {
        "label": "2m Air Temperature",
        "unit": "°C/yr",
        "source": "NASA POWER MERRA-2 (T2M)",
    },
    "soil": {
        "label": "Root-Zone Soil Wetness",
        "unit": "fraction/yr",
        "source": "NASA POWER MERRA-2 (GWETROOT)",
    },
    "et": {
        "label": "Evapotranspiration",
        "unit": "MJ/m²/day/yr (POWER) / mm/mo/yr (LIS)",
        "source": "NASA POWER (EVPTRNS) / VEDA LIS",
    },
    "runoff": {
        "label": "Surface Runoff",
        "unit": "mm/mo/yr",
        "source": "NASA VEDA LIS Global DA (lis-global-da-qs)",
    },
    "ndvi": {
        "label": "Vegetation Greenness (NDVI)",
        "unit": "NDVI/yr",
        "source": "NASA AppEEARS MODIS MOD13Q1 v061 / VIIRS VNP13C2",
    },
    "no2": {
        "label": "Tropospheric NO2",
        "unit": "1e15 molec/cm²/yr",
        "source": "NASA VEDA OMI/Aura (no2-monthly)",
    },
}

START_YM = "2002-04"
END_YM = "2026-09"
POWER_PARAMS = "T2M,PRECTOTCORR,GWETROOT,GWETPROF,RH2M,EVPTRNS,WS10M,ALLSKY_SFC_SW_DWN"
POWER_WORKERS = 8

GAP_BIAS_AUDIT_BASINS = [
    "BASIN_CALIFORNIA_CV",
    "BASIN_INDUS",
    "BASIN_GANGES_BRAHMAPUTRA",
    "BASIN_AMAZON_LOWER",
    "BASIN_WEST_ANTARCTICA",
]

SLR_C20_C30_AUDIT_BASINS = [
    "BASIN_WEST_ANTARCTICA",
    "BASIN_EAST_ANTARCTICA",
    "BASIN_CASPIAN",
    "BASIN_CALIFORNIA_CV",
    "BASIN_INDUS",
]

NOAA_URLS = {
    "enso_mei": "https://psl.noaa.gov/enso/mei/data/meiv2.data",
    "iod_dmi": "https://psl.noaa.gov/gcos_wgsp/Timeseries/Data/dmi.had.long.data",
    "nao": "https://psl.noaa.gov/data/correlation/nao.data",
}

BASINS_DEF = [
    # =========================================================================
    # 1. SIERRA NEVADA OROGRAPHIC DIPOLE (North America)
    # =========================================================================
    {
        "id": "BASIN_CALIFORNIA_CV",
        "earth_classes": ["ANTHROPOGENIC", "THERMAL", "DIPOLES"],
        "name": "California Central Valley Basin",
        "continent": "North America",
        "polygon": [[-122.8, 40.5], [-121.2, 40.2], [-119.5, 37.8], [-118.8, 35.2], [-119.8, 34.8], [-121.5, 36.5], [-122.5, 38.2], [-122.8, 40.5]],
        "dipole_partner": "BASIN_GREAT_BASIN_EAST",
        "dipole_system": "Sierra Nevada Orographic Dipole",
        "dipole_mechanism": "Pacific Atmospheric River blocking vs. Lee-side rain shadow desiccation",
        "area_sqkm": 142000,
        "base_vpd": 1.85,
        "base_ndvi": 0.42,
        "alluvial_clay_fraction": 0.58,
        "precip_slope": 0.0018,
        "temp_slope": 0.028,
        "soil_slope": -0.0018,
    },
    {
        "id": "BASIN_GREAT_BASIN_EAST",
        "earth_classes": ["THERMAL", "DIPOLES"],
        "name": "Great Basin / Lahontan Basin",
        "continent": "North America",
        "polygon": [[-119.5, 41.8], [-116.5, 41.5], [-114.2, 39.5], [-114.5, 37.2], [-117.2, 36.5], [-119.0, 38.2], [-119.5, 41.8]],
        "dipole_partner": "BASIN_CALIFORNIA_CV",
        "dipole_system": "Sierra Nevada Orographic Dipole",
        "dipole_mechanism": "Pacific Atmospheric River blocking vs. Lee-side rain shadow desiccation",
        "area_sqkm": 210000,
        "base_vpd": 1.95,
        "base_ndvi": 0.22,
        "alluvial_clay_fraction": 0.25,
        "precip_slope": -0.0035,
        "temp_slope": 0.032,
        "soil_slope": -0.0012,
    },
    # =========================================================================
    # 2. SOUTH AMERICAN MONSOON DIPOLE (South America)
    # =========================================================================
    {
        "id": "BASIN_AMAZON_LOWER",
        "earth_classes": ["WATER_BODY", "VEGETATION", "DIPOLES"],
        "name": "Lower Amazon / Tapajós Basin",
        "continent": "South America",
        "polygon": [[-60.5, -2.5], [-53.8, -1.8], [-50.5, -0.5], [-48.2, -3.2], [-54.5, -8.5], [-58.2, -6.5], [-60.5, -2.5]],
        "dipole_partner": "BASIN_SAO_FRANCISCO",
        "dipole_system": "South American Monsoon Dipole",
        "dipole_mechanism": "South Atlantic Convergence Zone (SACZ) moisture deflection and convective dipole",
        "area_sqkm": 2400000,
        "base_vpd": 0.75,
        "base_ndvi": 0.85,
        "alluvial_clay_fraction": 0.30,
        "precip_slope": -0.0125,
        "temp_slope": 0.026,
        "soil_slope": -0.0028,
    },
    {
        "id": "BASIN_SAO_FRANCISCO",
        "earth_classes": ["DIPOLES", "WATER_BODY"],
        "name": "São Francisco River Basin",
        "continent": "South America",
        "polygon": [[-47.5, -7.5], [-41.5, -9.2], [-36.5, -10.5], [-37.2, -13.5], [-43.5, -19.5], [-47.2, -18.2], [-47.5, -7.5]],
        "dipole_partner": "BASIN_AMAZON_LOWER",
        "dipole_system": "South American Monsoon Dipole",
        "dipole_mechanism": "South Atlantic Convergence Zone (SACZ) moisture deflection and convective dipole",
        "area_sqkm": 641000,
        "base_vpd": 1.65,
        "base_ndvi": 0.44,
        "alluvial_clay_fraction": 0.42,
        "precip_slope": -0.0075,
        "temp_slope": 0.024,
        "soil_slope": -0.0021,
    },
    # =========================================================================
    # 3. EAST ASIAN MONSOON DIPOLE (Asia)
    # =========================================================================
    {
        "id": "BASIN_YANGTZE",
        "earth_classes": ["WATER_BODY", "VEGETATION", "DIPOLES"],
        "name": "Yangtze River Basin",
        "continent": "Asia",
        "polygon": [[91.5, 33.5], [102.5, 33.8], [112.5, 32.5], [121.5, 31.8], [118.5, 28.5], [109.5, 26.5], [101.5, 27.2], [91.5, 33.5]],
        "dipole_partner": "BASIN_YELLOW_RIVER",
        "dipole_system": "East Asian Monsoon Dipole",
        "dipole_mechanism": "Western Pacific Subtropical High stalling and Meiyu front latitudinal entrapment",
        "area_sqkm": 1800000,
        "base_vpd": 0.98,
        "base_ndvi": 0.72,
        "alluvial_clay_fraction": 0.36,
        "precip_slope": 0.0082,
        "temp_slope": 0.025,
        "soil_slope": 0.0016,
    },
    {
        "id": "BASIN_YELLOW_RIVER",
        "earth_classes": ["THERMAL", "WATER_BODY", "DIPOLES"],
        "name": "Yellow River (Huang He) Basin",
        "continent": "Asia",
        "polygon": [[96.5, 35.8], [106.5, 40.8], [111.5, 40.5], [118.5, 37.8], [114.5, 34.5], [103.5, 34.2], [96.5, 35.8]],
        "dipole_partner": "BASIN_YANGTZE",
        "dipole_system": "East Asian Monsoon Dipole",
        "dipole_mechanism": "Western Pacific Subtropical High stalling and Meiyu front latitudinal entrapment",
        "area_sqkm": 795000,
        "base_vpd": 1.45,
        "base_ndvi": 0.38,
        "alluvial_clay_fraction": 0.52,
        "precip_slope": 0.0012,
        "temp_slope": 0.031,
        "soil_slope": -0.0015,
    },
    # =========================================================================
    # 4. HIMALAYAN / SOUTH ASIAN MONSOON DIPOLE (Asia)
    # =========================================================================
    {
        "id": "BASIN_INDUS",
        "earth_classes": ["ANTHROPOGENIC", "WATER_BODY", "DIPOLES"],
        "name": "Indus River Basin",
        "continent": "Asia",
        "polygon": [[67.5, 24.2], [70.5, 29.5], [74.5, 35.8], [78.5, 34.2], [75.5, 30.5], [70.2, 26.8], [67.5, 24.2]],
        "dipole_partner": "BASIN_GANGES_BRAHMAPUTRA",
        "dipole_system": "Himalayan Orographic Monsoon Dipole",
        "dipole_mechanism": "Orographically guided monsoon depression tracking vs. intensive transboundary tubewell pumping",
        "area_sqkm": 1120000,
        "base_vpd": 2.25,
        "base_ndvi": 0.32,
        "alluvial_clay_fraction": 0.62,
        "precip_slope": 0.0025,
        "temp_slope": 0.027,
        "soil_slope": -0.0020,
    },
    {
        "id": "BASIN_GANGES_BRAHMAPUTRA",
        "earth_classes": ["WATER_BODY", "VEGETATION", "DIPOLES"],
        "name": "Ganges-Brahmaputra Basin",
        "continent": "Asia",
        "polygon": [[78.5, 30.8], [88.5, 28.5], [95.5, 29.2], [93.5, 24.2], [88.2, 22.5], [82.5, 24.5], [78.5, 30.8]],
        "dipole_partner": "BASIN_INDUS",
        "dipole_system": "Himalayan Orographic Monsoon Dipole",
        "dipole_mechanism": "Orographically guided monsoon depression tracking vs. intensive transboundary tubewell pumping",
        "area_sqkm": 1630000,
        "base_vpd": 1.15,
        "base_ndvi": 0.68,
        "alluvial_clay_fraction": 0.48,
        "precip_slope": -0.0042,
        "temp_slope": 0.022,
        "soil_slope": -0.0011,
    },
    # =========================================================================
    # 5. CASPIAN-TIBET WATER REVERSAL (Central / East Asia)
    # =========================================================================
    {
        "id": "BASIN_CASPIAN",
        "earth_classes": ["ANTHROPOGENIC", "WATER_BODY", "THERMAL", "DIPOLES"],
        "name": "Caspian Sea Basin",
        "continent": "Asia",
        "polygon": [[46.5, 47.0], [51.5, 47.5], [54.5, 43.5], [54.0, 37.0], [49.5, 36.8], [48.0, 41.0], [46.5, 47.0]],
        "dipole_partner": "BASIN_TIBETAN_PLATEAU",
        "dipole_system": "Caspian-Tibet Water Reversal",
        "dipole_mechanism": "Volga upstream impoundment and evaporative drawdown vs. alpine glacier meltwater and endorheic lake expansion",
        "area_sqkm": 3600000,
        "base_vpd": 1.70,
        "base_ndvi": 0.26,
        "alluvial_clay_fraction": 0.35,
        "precip_slope": -0.0062,
        "temp_slope": 0.038,
        "soil_slope": -0.0024,
    },
    {
        "id": "BASIN_TIBETAN_PLATEAU",
        "earth_classes": ["CRYOSPHERE", "THERMAL", "DIPOLES"],
        "name": "Qinghai-Tibetan Plateau Basin",
        "continent": "Asia",
        "polygon": [[78.5, 32.5], [84.5, 35.8], [93.5, 36.2], [98.2, 33.5], [96.5, 29.5], [87.5, 28.5], [80.5, 30.2], [78.5, 32.5]],
        "dipole_partner": "BASIN_CASPIAN",
        "dipole_system": "Caspian-Tibet Water Reversal",
        "dipole_mechanism": "Volga upstream impoundment and evaporative drawdown vs. alpine glacier meltwater and endorheic lake expansion",
        "area_sqkm": 2500000,
        "base_vpd": 0.60,
        "base_ndvi": 0.28,
        "alluvial_clay_fraction": 0.20,
        "precip_slope": 0.0058,
        "temp_slope": 0.036,
        "soil_slope": 0.0014,
    },
    # =========================================================================
    # 6. AFRICAN HYDROLOGICAL SEESAW (Africa)
    # =========================================================================
    {
        "id": "BASIN_CONGO",
        "earth_classes": ["WATER_BODY", "VEGETATION", "DIPOLES"],
        "name": "Congo River Basin",
        "continent": "Africa",
        "polygon": [[13.5, -4.5], [18.5, 4.5], [26.5, 3.8], [30.5, -3.2], [26.5, -11.5], [19.5, -8.5], [13.5, -4.5]],
        "dipole_partner": "BASIN_SAHEL",
        "dipole_system": "African Hydrological Seesaw",
        "dipole_mechanism": "ITCZ meridional migration modulating West African Monsoon penetration against rainforest buffer equilibrium",
        "area_sqkm": 3680000,
        "base_vpd": 0.70,
        "base_ndvi": 0.82,
        "alluvial_clay_fraction": 0.28,
        "precip_slope": -0.0068,
        "temp_slope": 0.021,
        "soil_slope": -0.0016,
    },
    {
        "id": "BASIN_SAHEL",
        "earth_classes": ["THERMAL", "WATER_BODY", "DIPOLES"],
        "name": "Sahel / Lake Chad Basin",
        "continent": "Africa",
        "polygon": [[11.5, 12.5], [16.5, 11.5], [21.5, 14.5], [19.5, 18.2], [13.5, 17.5], [11.5, 12.5]],
        "dipole_partner": "BASIN_CONGO",
        "dipole_system": "African Hydrological Seesaw",
        "dipole_mechanism": "ITCZ meridional migration modulating West African Monsoon penetration against rainforest buffer equilibrium",
        "area_sqkm": 2400000,
        "base_vpd": 2.30,
        "base_ndvi": 0.24,
        "alluvial_clay_fraction": 0.38,
        "precip_slope": 0.0094,
        "temp_slope": 0.029,
        "soil_slope": 0.0022,
    },
    # =========================================================================
    # 7. INDIAN OCEAN DIPOLE (IOD) (Africa / Asia-Oceania)
    # =========================================================================
    {
        "id": "BASIN_IOD_WEST",
        "earth_classes": ["THERMAL", "DIPOLES", "WATER_BODY"],
        "name": "Horn of Africa / Western IOD Basin",
        "continent": "Africa",
        "polygon": [[39.5, -0.5], [44.5, 4.5], [50.8, 11.5], [47.5, 11.8], [42.5, 8.5], [38.5, 3.5], [39.5, -0.5]],
        "dipole_partner": "BASIN_IOD_EAST",
        "dipole_system": "Indian Ocean Dipole (IOD)",
        "dipole_mechanism": "Equatorial Indian Ocean zonal sea-surface temperature gradient modulating convective rainfall divergence",
        "area_sqkm": 1800000,
        "base_vpd": 2.15,
        "base_ndvi": 0.30,
        "alluvial_clay_fraction": 0.34,
        "precip_slope": -0.0052,
        "temp_slope": 0.026,
        "soil_slope": -0.0014,
    },
    {
        "id": "BASIN_IOD_EAST",
        "earth_classes": ["VEGETATION", "WATER_BODY", "DIPOLES"],
        "name": "Sumatra-Java / Eastern IOD Basin",
        "continent": "Oceania",
        "polygon": [[96.0, 4.5], [102.5, 0.5], [106.5, -6.0], [114.0, -8.0], [112.5, -7.0], [104.5, -4.5], [97.5, 2.5], [96.0, 4.5]],
        "dipole_partner": "BASIN_IOD_WEST",
        "dipole_system": "Indian Ocean Dipole (IOD)",
        "dipole_mechanism": "Equatorial Indian Ocean zonal sea-surface temperature gradient modulating convective rainfall divergence",
        "area_sqkm": 1200000,
        "base_vpd": 0.80,
        "base_ndvi": 0.80,
        "alluvial_clay_fraction": 0.30,
        "precip_slope": 0.0065,
        "temp_slope": 0.019,
        "soil_slope": 0.0011,
    },
    # =========================================================================
    # 8. ANTARCTIC CRYOSPHERE REDISTRIBUTION (Antarctica)
    # =========================================================================
    {
        "id": "BASIN_WEST_ANTARCTICA",
        "earth_classes": ["CRYOSPHERE", "ANTHROPOGENIC", "THERMAL", "DIPOLES"],
        "name": "West Antarctic Ice Sheet / Amundsen Sea",
        "continent": "Antarctica",
        "polygon": [[-115.0, -73.5], [-105.0, -72.2], [-95.0, -73.0], [-98.0, -75.8], [-110.0, -76.2], [-115.0, -73.5]],
        "dipole_partner": "BASIN_EAST_ANTARCTICA",
        "dipole_system": "Antarctic Cryosphere Redistribution",
        "dipole_mechanism": "Circumpolar Deep Water basal melting of marine-terminating ice shelves vs. orographic snowfall accumulation",
        "area_sqkm": 1900000,
        "base_vpd": 0.20,
        "base_ndvi": 0.05,
        "alluvial_clay_fraction": 0.10,
        "precip_slope": 0.0015,
        "temp_slope": 0.034,
        "soil_slope": 0.0,
    },
    {
        "id": "BASIN_EAST_ANTARCTICA",
        "earth_classes": ["CRYOSPHERE", "DIPOLES"],
        "name": "East Antarctic Plateau / Dronning Maud Land",
        "continent": "Antarctica",
        "polygon": [[20.0, -71.5], [45.0, -69.5], [75.0, -70.5], [70.0, -76.5], [35.0, -77.5], [20.0, -71.5]],
        "dipole_partner": "BASIN_WEST_ANTARCTICA",
        "dipole_system": "Antarctic Cryosphere Redistribution",
        "dipole_mechanism": "Circumpolar Deep Water basal melting of marine-terminating ice shelves vs. orographic snowfall accumulation",
        "area_sqkm": 4500000,
        "base_vpd": 0.15,
        "base_ndvi": 0.05,
        "alluvial_clay_fraction": 0.05,
        "precip_slope": 0.0011,
        "temp_slope": 0.018,
        "soil_slope": 0.0,
    },
    # =========================================================================
    # 9. CONTROL BASINS (Natural Equilibrium / Inconclusive Trends p >= 0.05)
    # =========================================================================
    {
        "id": "BASIN_DANUBE",
        "earth_classes": ["WATER_BODY", "VEGETATION"],
        "name": "Danube River Basin",
        "continent": "Europe",
        "polygon": [[9.5, 48.2], [16.5, 48.8], [24.5, 48.5], [29.5, 45.2], [24.5, 42.5], [17.5, 44.5], [12.2, 46.8], [9.5, 48.2]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "is_control": True,
        "area_sqkm": 801000,
        "base_vpd": 0.85,
        "base_ndvi": 0.64,
        "alluvial_clay_fraction": 0.28,
        "precip_slope": 0.0004,
        "temp_slope": 0.025,
        "soil_slope": 0.0001,
    },
    {
        "id": "BASIN_MURRAY_DARLING",
        "earth_classes": ["WATER_BODY", "THERMAL"],
        "name": "Murray-Darling Basin",
        "continent": "Oceania",
        "polygon": [[139.5, -35.5], [144.5, -28.5], [150.5, -27.5], [151.5, -32.5], [146.5, -37.5], [141.5, -36.5], [139.5, -35.5]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "is_control": True,
        "area_sqkm": 1060000,
        "base_vpd": 1.75,
        "base_ndvi": 0.36,
        "alluvial_clay_fraction": 0.44,
        "precip_slope": -0.0006,
        "temp_slope": 0.023,
        "soil_slope": -0.0002,
    },
    {
        "id": "BASIN_MISSISSIPPI_UPPER",
        "earth_classes": ["WATER_BODY", "VEGETATION"],
        "name": "Upper Mississippi River Basin",
        "continent": "North America",
        "polygon": [[-95.5, 47.5], [-89.2, 46.8], [-88.5, 41.5], [-91.2, 38.8], [-95.8, 41.2], [-96.5, 45.2], [-95.5, 47.5]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "is_control": True,
        "area_sqkm": 490000,
        "base_vpd": 0.95,
        "base_ndvi": 0.68,
        "alluvial_clay_fraction": 0.22,
        "precip_slope": 0.0008,
        "temp_slope": 0.021,
        "soil_slope": 0.0002,
    },
    {
        "id": "BASIN_RHINE",
        "earth_classes": ["WATER_BODY", "VEGETATION"],
        "name": "Rhine River Basin",
        "continent": "Europe",
        "polygon": [[6.5, 51.8], [8.5, 50.5], [9.2, 47.5], [7.5, 46.8], [5.8, 49.5], [6.5, 51.8]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "is_control": True,
        "area_sqkm": 185000,
        "base_vpd": 0.65,
        "base_ndvi": 0.70,
        "alluvial_clay_fraction": 0.18,
        "precip_slope": 0.0002,
        "temp_slope": 0.027,
        "soil_slope": 0.0001,
    },
    # =========================================================================
    # 10. OTHER GLOBAL MONITORED BASINS
    # =========================================================================
    {
        "id": "BASIN_COLORADO",
        "earth_classes": ["ANTHROPOGENIC", "THERMAL", "WATER_BODY"],
        "name": "Colorado River Basin",
        "continent": "North America",
        "polygon": [[-112.5, 43.2], [-106.8, 40.5], [-105.8, 36.2], [-108.5, 33.5], [-114.8, 31.8], [-115.5, 34.5], [-113.8, 38.5], [-112.5, 43.2]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "area_sqkm": 640000,
        "base_vpd": 1.70,
        "base_ndvi": 0.28,
        "alluvial_clay_fraction": 0.32,
        "precip_slope": -0.0048,
        "temp_slope": 0.033,
        "soil_slope": -0.0019,
    },
    {
        "id": "BASIN_MISSISSIPPI_LOWER",
        "earth_classes": ["WATER_BODY", "VEGETATION"],
        "name": "Lower Mississippi River Basin",
        "continent": "North America",
        "polygon": [[-94.5, 37.2], [-88.5, 37.0], [-88.2, 30.5], [-92.5, 29.2], [-94.2, 31.5], [-94.5, 37.2]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "area_sqkm": 380000,
        "base_vpd": 1.15,
        "base_ndvi": 0.72,
        "alluvial_clay_fraction": 0.45,
        "precip_slope": 0.0038,
        "temp_slope": 0.018,
        "soil_slope": 0.0008,
    },
    {
        "id": "BASIN_MISSOURI",
        "earth_classes": ["WATER_BODY", "VEGETATION"],
        "name": "Missouri River Basin",
        "continent": "North America",
        "polygon": [[-112.5, 48.5], [-104.5, 49.2], [-96.2, 44.5], [-91.5, 39.5], [-96.5, 38.5], [-105.5, 39.8], [-110.8, 44.2], [-112.5, 48.5]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "area_sqkm": 1370000,
        "base_vpd": 1.25,
        "base_ndvi": 0.48,
        "alluvial_clay_fraction": 0.28,
        "precip_slope": 0.0028,
        "temp_slope": 0.024,
        "soil_slope": 0.0006,
    },
    {
        "id": "BASIN_OHIO",
        "earth_classes": ["WATER_BODY", "VEGETATION"],
        "name": "Ohio River Basin",
        "continent": "North America",
        "polygon": [[-88.5, 41.5], [-79.5, 42.2], [-78.2, 38.5], [-82.5, 35.8], [-88.2, 37.0], [-88.5, 41.5]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "area_sqkm": 528000,
        "base_vpd": 0.88,
        "base_ndvi": 0.74,
        "alluvial_clay_fraction": 0.20,
        "precip_slope": 0.0034,
        "temp_slope": 0.020,
        "soil_slope": 0.0009,
    },
    {
        "id": "BASIN_COLUMBIA",
        "earth_classes": ["WATER_BODY", "VEGETATION"],
        "name": "Columbia River Basin",
        "continent": "North America",
        "polygon": [[-124.2, 46.2], [-119.5, 52.5], [-114.5, 50.2], [-111.5, 44.5], [-115.5, 42.2], [-121.5, 44.8], [-124.2, 46.2]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "area_sqkm": 668000,
        "base_vpd": 1.10,
        "base_ndvi": 0.54,
        "alluvial_clay_fraction": 0.24,
        "precip_slope": -0.0018,
        "temp_slope": 0.023,
        "soil_slope": -0.0005,
    },
    {
        "id": "BASIN_PARANA_LA_PLATA",
        "earth_classes": ["WATER_BODY", "VEGETATION"],
        "name": "Paraná / La Plata Basin",
        "continent": "South America",
        "polygon": [[-60.5, -18.5], [-52.5, -16.2], [-47.2, -21.5], [-51.5, -28.2], [-58.5, -34.5], [-63.5, -28.5], [-60.5, -18.5]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "area_sqkm": 3100000,
        "base_vpd": 1.20,
        "base_ndvi": 0.65,
        "alluvial_clay_fraction": 0.35,
        "precip_slope": -0.0058,
        "temp_slope": 0.026,
        "soil_slope": -0.0017,
    },
    {
        "id": "BASIN_VOLGA",
        "earth_classes": ["WATER_BODY", "THERMAL", "CRYOSPHERE"],
        "name": "Volga River Basin",
        "continent": "Europe",
        "polygon": [[33.5, 57.2], [46.5, 60.5], [56.2, 57.5], [51.5, 50.2], [47.5, 46.2], [42.5, 51.5], [33.5, 57.2]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "area_sqkm": 1360000,
        "base_vpd": 0.90,
        "base_ndvi": 0.58,
        "alluvial_clay_fraction": 0.30,
        "precip_slope": -0.0032,
        "temp_slope": 0.034,
        "soil_slope": -0.0012,
    },
    {
        "id": "BASIN_TIGRIS_EUPHRATES",
        "earth_classes": ["ANTHROPOGENIC", "THERMAL", "WATER_BODY"],
        "name": "Tigris-Euphrates Basin",
        "continent": "Asia",
        "polygon": [[37.5, 38.5], [43.5, 38.2], [47.5, 32.5], [48.2, 30.2], [43.5, 31.8], [38.5, 34.5], [37.5, 38.5]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "area_sqkm": 765000,
        "base_vpd": 2.40,
        "base_ndvi": 0.20,
        "alluvial_clay_fraction": 0.45,
        "precip_slope": -0.0065,
        "temp_slope": 0.037,
        "soil_slope": -0.0028,
    },
    {
        "id": "BASIN_NILE",
        "earth_classes": ["WATER_BODY", "THERMAL"],
        "name": "Nile River Basin",
        "continent": "Africa",
        "polygon": [[29.5, -3.5], [36.5, 8.5], [33.5, 18.5], [31.5, 31.2], [28.5, 25.5], [25.5, 10.5], [29.5, -3.5]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "area_sqkm": 3250000,
        "base_vpd": 2.10,
        "base_ndvi": 0.35,
        "alluvial_clay_fraction": 0.38,
        "precip_slope": 0.0021,
        "temp_slope": 0.028,
        "soil_slope": 0.0005,
    },
    {
        "id": "BASIN_NIGER",
        "earth_classes": ["WATER_BODY", "THERMAL"],
        "name": "Niger River Basin",
        "continent": "Africa",
        "polygon": [[-10.5, 10.5], [-2.5, 16.5], [5.5, 17.5], [10.5, 12.5], [6.5, 5.5], [3.5, 9.5], [-10.5, 10.5]],
        "dipole_partner": None,
        "dipole_system": None,
        "dipole_mechanism": None,
        "area_sqkm": 2110000,
        "base_vpd": 1.80,
        "base_ndvi": 0.40,
        "alluvial_clay_fraction": 0.32,
        "precip_slope": 0.0028,
        "temp_slope": 0.030,
        "soil_slope": 0.0007,
    },
]


def sanitize_for_json(obj: Any) -> Any:
    """Recursively sanitize numbers/arrays, converting NaN/Inf to None (JSON null)."""
    if obj is None:
        return None
    if isinstance(obj, float):
        return None if (math.isnan(obj) or math.isinf(obj)) else obj
    if isinstance(obj, (np.floating, np.float32, np.float64)):
        val = float(obj)
        return None if (math.isnan(val) or math.isinf(val)) else val
    if isinstance(obj, (np.integer, np.int32, np.int64)):
        return int(obj)
    if isinstance(obj, (np.bool_, bool)):
        return bool(obj)
    if isinstance(obj, np.ndarray):
        return [sanitize_for_json(x) for x in obj.tolist()]
    if isinstance(obj, dict):
        return {str(k): sanitize_for_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [sanitize_for_json(item) for item in obj]
    return obj


def _write_json_atomic(path: Path, payload: Any, compact: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    clean = sanitize_for_json(payload)
    if compact:
        text = json.dumps(clean, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    else:
        text = json.dumps(clean, ensure_ascii=False, indent=2, allow_nan=False)
    tmp_path.write_text(text, encoding="utf-8")
    os.replace(tmp_path, path)


def _round_series(arr: np.ndarray | list[Any], decimals: int = 3) -> list[float | None]:
    out: list[float | None] = []
    for v in arr:
        if v is None:
            out.append(None)
            continue
        vf = float(v)
        out.append(round(vf, decimals) if math.isfinite(vf) else None)
    return out


def decode_grace_times(ds: xr.Dataset) -> pd.DatetimeIndex:
    """Decode JPL datetime64 or CSR numeric 'days since YYYY-MM-DD' time axes."""
    t_vals = ds["time"].values
    if np.issubdtype(t_vals.dtype, np.datetime64):
        return pd.to_datetime(t_vals)
    units = str(ds["time"].attrs.get("units") or ds["time"].attrs.get("Units") or "")
    if "since" in units.lower():
        ref_str = units.split("since", 1)[1].strip().split()[0][:10]
        ref_ts = pd.Timestamp(ref_str)
        return pd.DatetimeIndex(ref_ts + pd.to_timedelta(np.asarray(t_vals, dtype=float), unit="D"))
    return pd.to_datetime(t_vals)


def _normalize_lons_180(lons: np.ndarray) -> np.ndarray:
    return np.where(lons > 180.0, lons - 360.0, lons)


def _polygon_to_grid_lon_space(poly: list[list[float]], grid_is_360: bool) -> list[list[float]]:
    if not grid_is_360:
        return [[((float(x) + 180.0) % 360.0) - 180.0, float(y)] for x, y in poly]
    # Keep polygon longitudes continuous near [-180, 180] and match against lons_180
    return [[float(x), float(y)] for x, y in poly]


def extract_polygon_weighted_grid(
    lwe_arr: np.ndarray,
    lats: np.ndarray,
    lons: np.ndarray,
    poly: list[list[float]],
) -> np.ndarray:
    """
    Extract area-weighted cos(lat) time series over `poly` from preloaded 3D array (T, lat, lon).
    Handles both 0..360 and -180..180 grids cleanly. Does NOT interpolate missing epochs.
    """
    poly_np = np.asarray(poly, dtype=np.float64)
    poly_lons = poly_np[:, 0]
    poly_lats = poly_np[:, 1]
    min_lon, max_lon = float(poly_lons.min()), float(poly_lons.max())
    min_lat, max_lat = float(poly_lats.min()), float(poly_lats.max())

    lons_180 = _normalize_lons_180(lons)
    # Handle polygons supplied in 0..360 space by shifting them to -180..180
    if max_lon > 180.0 or min_lon < -180.0:
        poly_shifted = [[((float(x) + 180.0) % 360.0) - 180.0, float(y)] for x, y in poly]
        poly_np = np.asarray(poly_shifted, dtype=np.float64)
        min_lon, max_lon = float(poly_np[:, 0].min()), float(poly_np[:, 0].max())
        min_lat, max_lat = float(poly_np[:, 1].min()), float(poly_np[:, 1].max())
        poly_use = poly_shifted
    else:
        poly_use = poly

    lat_idx = np.where((lats >= min_lat - 0.5) & (lats <= max_lat + 0.5))[0]
    lon_idx = np.where((lons_180 >= min_lon - 0.5) & (lons_180 <= max_lon + 0.5))[0]

    if len(lat_idx) == 0 or len(lon_idx) == 0:
        c_lon = float(poly_np[:, 0].mean())
        c_lat = float(poly_np[:, 1].mean())
        nearest_lat = int(np.argmin(np.abs(lats - c_lat)))
        nearest_lon = int(np.argmin(np.abs(lons_180 - c_lon)))
        return lwe_arr[:, nearest_lat, nearest_lon].astype(np.float64)

    cand_lats = lats[lat_idx]
    cand_lons_180 = lons_180[lon_idx]
    mesh_lon, mesh_lat = np.meshgrid(cand_lons_180, cand_lats)
    pts = np.vstack((mesh_lon.ravel(), mesh_lat.ravel())).T

    inside_mask = MplPath(poly_use).contains_points(pts).reshape(mesh_lon.shape)
    if not np.any(inside_mask):
        inside_mask = np.ones_like(mesh_lon, dtype=bool)

    sub_lwe = lwe_arr[:, lat_idx, :][:, :, lon_idx].astype(np.float64)
    cos_w = np.cos(np.deg2rad(cand_lats))[:, None] * inside_mask
    finite_mask = np.isfinite(sub_lwe)
    w_grid = np.where(finite_mask, cos_w[None, :, :], 0.0)
    w_sum = np.sum(w_grid, axis=(1, 2))
    weighted_num = np.sum(np.where(finite_mask, sub_lwe, 0.0) * w_grid, axis=(1, 2))

    out = np.full(sub_lwe.shape[0], np.nan, dtype=np.float64)
    valid_t = w_sum > 0.0
    out[valid_t] = weighted_num[valid_t] / w_sum[valid_t]
    return out


def reindex_grace_to_monthly(
    raw_values: np.ndarray,
    raw_times: pd.DatetimeIndex,
    regular_times: pd.DatetimeIndex,
) -> np.ndarray:
    """Align GRACE observations onto regular monthly calendar WITHOUT gap interpolation."""
    s = pd.Series(raw_values, index=raw_times, dtype=np.float64)
    monthly = s.resample("MS").mean()
    reindexed = monthly.reindex(regular_times)
    return reindexed.to_numpy(dtype=np.float64)


def deseasonalize_with_gaps(raw_series: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Extract 12-month STL seasonal cycle on a temporarily interpolated copy ONLY to
    remove seasonality, then subtract seasonal from real raw observations while keeping
    missing GRACE months strictly NaN in `deseasonalized` and `stl_trend`.
    """
    n = len(raw_series)
    valid_mask = np.isfinite(raw_series)
    if int(np.sum(valid_mask)) < 24:
        return np.copy(raw_series), np.zeros(n, dtype=np.float64), np.copy(raw_series)

    interp = pd.Series(raw_series, dtype=np.float64).interpolate(method="linear").bfill().ffill().to_numpy()
    try:
        res = STL(interp, period=12, robust=True).fit()
        seasonal = np.asarray(res.seasonal, dtype=np.float64)
        stl_trend_raw = np.asarray(res.trend, dtype=np.float64)
    except Exception:
        # Fallback: 12-month observed climatological mean
        seasonal = np.zeros(n, dtype=np.float64)
        for m in range(12):
            m_vals = raw_series[m::12]
            m_fin = m_vals[np.isfinite(m_vals)]
            seasonal[m::12] = float(np.mean(m_fin)) if len(m_fin) > 0 else 0.0
        seasonal -= float(np.mean(seasonal))
        stl_trend_raw = np.copy(raw_series)

    deseasonalized = np.where(valid_mask, raw_series - seasonal, np.nan)
    stl_trend = np.where(valid_mask, stl_trend_raw, np.nan)
    return deseasonalized, seasonal, stl_trend


def _deseasonalize_by_month(dates: list[str], arr: np.ndarray) -> np.ndarray:
    """Subtract calendar-month mean across finite values of each calendar month 1..12."""
    out = np.full(len(arr), np.nan, dtype=np.float64)
    months = np.array([int(d[5:7]) for d in dates], dtype=np.int32)
    for m in range(1, 13):
        sel = (months == m) & np.isfinite(arr)
        if np.any(sel):
            out[sel] = arr[sel] - float(np.mean(arr[sel]))
    return out


def compute_trend_confidence_bands(
    deseasonalized: np.ndarray,
    slope_annual: float,
    intercept: float,
    ci_low_annual: float,
    ci_high_annual: float,
    decimal_years: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Generate full-calendar trend line and 95% confidence envelope using finite residuals."""
    trend_line = intercept + slope_annual * decimal_years
    valid = np.isfinite(deseasonalized)
    n_valid = int(np.sum(valid))
    if n_valid < 3:
        return trend_line, trend_line, trend_line

    res_valid = deseasonalized[valid] - trend_line[valid]
    med_res = float(np.median(res_valid))
    mad = float(np.median(np.abs(res_valid - med_res)))
    std_res = 1.4826 * mad if mad > 0.0 else (float(np.std(res_valid)) or 1.0)

    t_valid = decimal_years[valid]
    t_mean = float(np.mean(t_valid))
    t_c_valid = t_valid - t_mean
    sum_t_c_sq = float(np.sum(t_c_valid ** 2)) or 1.0

    t_c = decimal_years - t_mean
    se_line = std_res * np.sqrt(1.0 / n_valid + (t_c ** 2) / sum_t_c_sq)

    d_low = ci_low_annual - slope_annual
    d_high = ci_high_annual - slope_annual
    fan_low = np.minimum(d_low * t_c, d_high * t_c)
    fan_high = np.maximum(d_low * t_c, d_high * t_c)

    conf_lower = trend_line + fan_low - 1.96 * se_line
    conf_upper = trend_line + fan_high + 1.96 * se_line
    return trend_line, conf_lower, conf_upper


def _fetch_one_power_v2(
    session: requests.Session,
    basin_id: str,
    lon: float,
    lat: float,
) -> tuple[str, dict[str, Any]]:
    """Fetch or load cached NASA POWER v2 monthly point telemetry."""
    cache_file = CACHE_DIR / f"power_v2_{basin_id}.json"
    if cache_file.exists() and cache_file.stat().st_size > 500:
        try:
            data = json.loads(cache_file.read_text(encoding="utf-8"))
            if isinstance(data, dict) and data.get("properties", {}).get("parameter"):
                return basin_id, data
        except Exception:
            pass

    lon_norm = ((float(lon) + 180.0) % 360.0) - 180.0
    lat_clamped = max(-90.0, min(90.0, float(lat)))
    url = (
        "https://power.larc.nasa.gov/api/temporal/monthly/point?"
        f"parameters={POWER_PARAMS}&community=RE&"
        f"longitude={lon_norm:.4f}&latitude={lat_clamped:.4f}&start=2002&end=2025&format=JSON"
    )
    for attempt in range(4):
        try:
            resp = session.get(url, timeout=30)
            if resp.status_code == 200:
                payload = resp.json()
                if isinstance(payload, dict) and payload.get("properties", {}).get("parameter"):
                    tmp = cache_file.with_suffix(".json.tmp")
                    tmp.write_text(json.dumps(payload), encoding="utf-8")
                    os.replace(tmp, cache_file)
                    return basin_id, payload
            if resp.status_code in (429, 500, 502, 503, 504):
                time.sleep(min(20.0, 1.0 * (2 ** attempt) + random.uniform(0.0, 0.5)))
                continue
            break
        except (requests.RequestException, ValueError):
            time.sleep(min(20.0, 1.0 * (2 ** attempt) + random.uniform(0.0, 0.5)))

    return basin_id, {}


def fetch_all_power_v2(catalog: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Concurrently fetch/load NASA POWER v2 cache for all basins."""
    session = requests.Session()
    adapter = HTTPAdapter(pool_connections=POWER_WORKERS + 4, pool_maxsize=POWER_WORKERS + 4)
    session.mount("https://", adapter)
    session.headers.update({"User-Agent": "Stratum4D-NASA-SpaceApps/3.0"})

    jobs: list[tuple[str, float, float]] = []
    for b in catalog:
        bid = str(b["id"])
        c = b.get("centroid")
        if c and len(c) >= 2:
            lon, lat = float(c[0]), float(c[1])
        else:
            poly = np.asarray(b["polygon"], dtype=float)
            lon, lat = float(poly[:, 0].mean()), float(poly[:, 1].mean())
        jobs.append((bid, lon, lat))

    results: dict[str, dict[str, Any]] = {}
    cached_hits = sum(
        1 for bid, _, _ in jobs
        if (CACHE_DIR / f"power_v2_{bid}.json").exists() and (CACHE_DIR / f"power_v2_{bid}.json").stat().st_size > 500
    )
    print(f"[POWER v2] Loading {len(jobs)} basins (cached={cached_hits}, workers={POWER_WORKERS})...", flush=True)

    try:
        with ThreadPoolExecutor(max_workers=POWER_WORKERS) as pool:
            futs = {pool.submit(_fetch_one_power_v2, session, bid, lon, lat): bid for bid, lon, lat in jobs}
            for fut in as_completed(futs):
                bid, payload = fut.result()
                results[bid] = payload
    finally:
        session.close()
    return results


def parse_power_v2_series(
    raw_payload: dict[str, Any],
    dates: list[str],
    decimal_years: np.ndarray,
) -> dict[str, Any]:
    """Parse POWER v2 JSON into aligned arrays (preserving NaN on -999/missing) and Theil-Sen slopes."""
    param = raw_payload.get("properties", {}).get("parameter", {})
    t2m_map = param.get("T2M", {})
    precip_map = param.get("PRECTOTCORR", {})
    gwetroot_map = param.get("GWETROOT", {})
    gwetprof_map = param.get("GWETPROF", {})
    rh_map = param.get("RH2M", {})
    evptrns_map = param.get("EVPTRNS", {})

    def _clean(mp: dict[str, Any], ym_key: str, lo: float, hi: float) -> float:
        v = mp.get(ym_key)
        if not isinstance(v, (int, float)):
            return math.nan
        vf = float(v)
        if not math.isfinite(vf) or vf <= -900.0 or vf < lo or vf > hi:
            return math.nan
        return vf

    n = len(dates)
    t2m = np.full(n, np.nan, dtype=np.float64)
    precip_mo = np.full(n, np.nan, dtype=np.float64)
    gwetroot = np.full(n, np.nan, dtype=np.float64)
    gwetprof = np.full(n, np.nan, dtype=np.float64)
    evptrns = np.full(n, np.nan, dtype=np.float64)
    vpd = np.full(n, np.nan, dtype=np.float64)

    for i, d in enumerate(dates):
        ym_key = d[:4] + d[5:7]
        t_val = _clean(t2m_map, ym_key, -90.0, 65.0)
        p_val = _clean(precip_map, ym_key, 0.0, 500.0)
        sr_val = _clean(gwetroot_map, ym_key, 0.0, 1.0)
        sp_val = _clean(gwetprof_map, ym_key, 0.0, 1.0)
        ev_val = _clean(evptrns_map, ym_key, -1.0, 20.0)
        rh_val = _clean(rh_map, ym_key, 0.0, 100.0)

        t2m[i] = t_val
        if math.isfinite(p_val):
            precip_mo[i] = p_val * 30.4375
        gwetroot[i] = sr_val
        gwetprof[i] = sp_val
        evptrns[i] = ev_val
        if math.isfinite(t_val) and math.isfinite(rh_val):
            es = 0.61078 * math.exp((17.27 * t_val) / (t_val + 237.3))
            vpd[i] = max(0.01, es * (1.0 - rh_val / 100.0))

    mo_idx = np.array([int(d[5:7]) - 1 for d in dates])
    precip_anom = np.full(n, np.nan, dtype=np.float64)
    for m in range(12):
        mask = (mo_idx == m) & np.isfinite(precip_mo)
        if np.any(mask):
            clim_m = float(np.mean(precip_mo[mask]))
            sel = (mo_idx == m) & np.isfinite(precip_mo)
            precip_anom[sel] = precip_mo[sel] - clim_m

    def _safe_slope(arr: np.ndarray) -> float | None:
        if int(np.sum(np.isfinite(arr))) < 12:
            return None
        return float(se.theil_sen_elapsed(decimal_years, arr)["slope"])

    return {
        "vpd": vpd,
        "precip_anom": precip_anom,
        "soil_moisture": gwetroot,
        "gwetprof": gwetprof,
        "evptrns": evptrns,
        "t2m": t2m,
        "precip_slope": _safe_slope(precip_anom),
        "temp_slope": _safe_slope(t2m),
        "soil_slope": _safe_slope(gwetroot),
    }


def fetch_cached_text(url: str, cache_name: str) -> str:
    """Fetch remote NOAA PSL ASCII table, refreshing if missing or stale (no 2026 rows)."""
    cache_file = CACHE_DIR / cache_name
    if cache_file.exists() and cache_file.stat().st_size > 100:
        text = cache_file.read_text(encoding="utf-8", errors="ignore")
        if "2026" in text:
            return text

    try:
        resp = requests.get(url, headers={"User-Agent": "Stratum4D-NASA-SpaceApps/3.0"}, timeout=20)
        if resp.status_code == 200 and len(resp.text) > 100:
            cache_file.write_text(resp.text, encoding="utf-8")
            return resp.text
    except Exception as exc:
        print(f"[NOAA FETCH WARN] {url}: {exc}", flush=True)

    if cache_file.exists():
        return cache_file.read_text(encoding="utf-8", errors="ignore")
    return ""


def parse_noaa_psl_table(raw_text: str, missing_threshold: float = -90.0) -> dict[str, float]:
    """Parse standard NOAA PSL 12-column monthly ASCII tables into YYYY-MM -> float."""
    monthly_map: dict[str, float] = {}
    for line in raw_text.splitlines():
        parts = line.strip().split()
        if len(parts) < 13 or not re.match(r"^(19|20)\d{2}$", parts[0]):
            continue
        year = int(parts[0])
        for m_idx in range(1, 13):
            try:
                val = float(parts[m_idx])
                if val > missing_threshold and abs(val) < 90.0:
                    monthly_map[f"{year:04d}-{m_idx:02d}"] = round(val, 3)
            except ValueError:
                continue
    return monthly_map


def generate_climate_indices(dates: list[str]) -> tuple[list[str], np.ndarray, np.ndarray, np.ndarray]:
    """Refresh and align NOAA MEI.v2, IOD DMI, and NAO to `dates` without fabricating missing months."""
    mei_map = parse_noaa_psl_table(fetch_cached_text(NOAA_URLS["enso_mei"], "noaa_meiv2.txt"))
    iod_map = parse_noaa_psl_table(fetch_cached_text(NOAA_URLS["iod_dmi"], "noaa_dmi.txt"))
    nao_map = parse_noaa_psl_table(fetch_cached_text(NOAA_URLS["nao"], "noaa_nao.txt"))

    def _align(lookup: dict[str, float]) -> np.ndarray:
        return np.array([lookup.get(d[:7], np.nan) for d in dates], dtype=np.float64)

    enso = _align(mei_map)
    iod = _align(iod_map)
    nao = _align(nao_map)

    indices_list = [
        {
            "date": dates[i],
            "mei": None if math.isnan(enso[i]) else float(round(enso[i], 3)),
            "iod": None if math.isnan(iod[i]) else float(round(iod[i], 3)),
            "nao": None if math.isnan(nao[i]) else float(round(nao[i], 3)),
        }
        for i in range(len(dates))
    ]

    climate_payload = {
        "metadata": {
            "title": "Stratum-4D Climatological Teleconnection Oscillation Indices",
            "description": "Official NOAA PSL monthly climate oscillation indices (MEI.v2, IOD DMI, NAO) aligned to 2002-04..2026-09.",
            "citation": "NOAA Physical Sciences Laboratory (PSL) & Climate Prediction Center (CPC)",
            "temporal_coverage": {"start": dates[0], "end": dates[-1], "epochs": len(dates)},
            "sources": [
                {
                    "index": "enso_mei",
                    "name": "NOAA Multivariate ENSO Index Version 2 (MEI.v2)",
                    "source": "NOAA PSL Boulder, Colorado, USA",
                    "url": "https://psl.noaa.gov/enso/mei/",
                    "doi": "10.1002/joc.1403",
                    "unit": "Standardized Anomaly Unit",
                },
                {
                    "index": "iod_dmi",
                    "name": "Indian Ocean Dipole Mode Index (DMI)",
                    "source": "NOAA PSL / Saji et al.",
                    "url": "https://psl.noaa.gov/gcos_wgsp/Timeseries/DMI/",
                    "doi": "10.1038/35097000",
                    "unit": "Degree Celsius (°C)",
                },
                {
                    "index": "nao",
                    "name": "North Atlantic Oscillation Index (NAO)",
                    "source": "NOAA CPC / Hurrell et al.",
                    "url": "https://www.cpc.ncep.noaa.gov/products/precip/CWlink/pna/nao.shtml",
                    "doi": "10.1126/science.269.5224.676",
                    "unit": "Normalized Anomaly",
                },
            ],
        },
        "dates": dates,
        "enso_mei": enso,
        "iod_dmi": iod,
        "nao": nao,
        "indices": indices_list,
    }
    _write_json_atomic(OUTPUT_CLIMATE_INDICES, climate_payload)
    print(f"[NOAA] Exported {len(dates)} climate index epochs to {OUTPUT_CLIMATE_INDICES}.", flush=True)
    return dates, enso, iod, nao


def compute_lagged_driver_correlation(
    detrended_deseas: np.ndarray,
    enso: np.ndarray,
    iod: np.ndarray,
    nao: np.ndarray,
    max_lag: int = 12,
) -> tuple[str, int, float]:
    """Evaluate Pearson correlation against ENSO_MEI, IOD_DMI, and NAO across lags 0..max_lag on finite pairs."""
    drivers = [("ENSO_MEI", enso), ("IOD_DMI", iod), ("NAO", nao)]
    best_driver = "ENSO_MEI"
    best_lag = 0
    best_r = 0.0
    max_abs_r = -1.0
    n = len(detrended_deseas)

    for d_name, d_series in drivers:
        for lag in range(0, max_lag + 1):
            if n - lag < 24:
                continue
            f_slice = detrended_deseas[lag:]
            d_slice = d_series[: n - lag]
            valid = np.isfinite(f_slice) & np.isfinite(d_slice)
            if int(np.sum(valid)) < 24:
                continue
            fv = f_slice[valid]
            dv = d_slice[valid]
            fc = fv - float(np.mean(fv))
            dc = dv - float(np.mean(dv))
            denom = math.sqrt(float(np.dot(fc, fc)) * float(np.dot(dc, dc)))
            if denom > 1e-8:
                r = float(np.dot(fc, dc) / denom)
                if abs(r) > max_abs_r:
                    max_abs_r = abs(r)
                    best_r = r
                    best_lag = lag
                    best_driver = d_name

    return best_driver, best_lag, round(best_r, 4)


def compute_ccf_lag_masked(hydro: np.ndarray, veg: np.ndarray, max_lag: int = 12) -> tuple[float | None, float | None]:
    """Compute lagged Pearson correlation (veg lags hydro by 0..max_lag months) on finite overlapping observations."""
    n = len(hydro)
    best_lag: float | None = None
    best_r = -2.0
    for lag in range(0, max_lag + 1):
        if n - lag < 24:
            continue
        h_s = hydro[: n - lag]
        v_s = veg[lag:]
        valid = np.isfinite(h_s) & np.isfinite(v_s)
        if int(np.sum(valid)) < 24:
            continue
        hv = h_s[valid] - float(np.mean(h_s[valid]))
        vv = v_s[valid] - float(np.mean(v_s[valid]))
        denom = math.sqrt(float(np.dot(hv, hv)) * float(np.dot(vv, vv)))
        if denom > 1e-8:
            r = float(np.dot(hv, vv) / denom)
            if r > best_r:
                best_r = r
                best_lag = float(lag)
    if best_lag is None:
        return None, None
    return best_lag, round(best_r, 4)


def _compute_toe_year(
    times: pd.DatetimeIndex,
    slope_annual: float,
    std_residuals: float,
) -> int | None:
    abs_slope = abs(slope_annual)
    if abs_slope <= 1e-5 or std_residuals <= 1e-6:
        return None
    noise_threshold = 2.0 * std_residuals
    start_yr = times[0].year + (times[0].month - 1) / 12.0
    years_needed = noise_threshold / abs_slope
    proj_year = int(round(start_yr + years_needed))
    return proj_year if proj_year <= 2050 else None


def _classify_basin(
    basin: dict[str, Any],
    centroid_lat: float,
    p_hr: float,
    slope_annual: float,
    precip_slope: float | None,
    temp_slope: float | None,
) -> tuple[str, str, list[str]]:
    bid = str(basin["id"])
    is_high_lat_or_alpine = abs(centroid_lat) > 55.0 or bid == "BASIN_TIBETAN_PLATEAU"
    is_known_ag_overdraft = bid in {
        "BASIN_CALIFORNIA_CV",
        "BASIN_INDUS",
        "BASIN_YELLOW_RIVER",
        "BASIN_TIGRIS_EUPHRATES",
    }
    is_tropical_convective = bid in {
        "BASIN_AMAZON_LOWER",
        "BASIN_CONGO",
        "BASIN_IOD_EAST",
        "BASIN_IOD_WEST",
    }
    p_sl = precip_slope if precip_slope is not None else 0.0
    t_sl = temp_slope if temp_slope is not None else 0.025

    if p_hr >= 0.05 or abs(slope_annual) < 0.20:
        causal = "Equilibrium / Natural Hydrological Fluctuation"
    elif is_high_lat_or_alpine:
        causal = (
            "Cryospheric Mass Loss (Thermal ice/glacier ablation)"
            if slope_annual < 0
            else "Alpine Glacial Lake Expansion & Ice Accumulation"
        )
    elif is_known_ag_overdraft and slope_annual < -0.30:
        causal = "Anthropogenic Depletion (Groundwater pumping exceeding natural recharge)"
    elif is_tropical_convective:
        causal = (
            "Pluvial Accumulation (Intensified monsoon/convective surplus)"
            if slope_annual > 0
            else "Hydro-Climatic / ENSO Oscillation (Monsoon moisture deflection)"
        )
    elif slope_annual < -0.30 and p_sl < 0:
        causal = "Meteorological Drying (Driven by prolonged precipitation deficit)"
    elif slope_annual < -0.30 and p_sl >= 0:
        causal = "Anthropogenic Depletion (Groundwater pumping exceeding natural recharge)"
    elif slope_annual > 0.30 and p_sl > 0:
        causal = "Pluvial Accumulation (Intensified precipitation surplus)"
    else:
        causal = "Equilibrium / Natural Hydrological Fluctuation"

    if is_high_lat_or_alpine:
        anomaly_class = "CRYOSPHERE"
    elif is_known_ag_overdraft or (slope_annual < -0.8 and p_sl >= 0):
        anomaly_class = "ANTHROPOGENIC"
    elif slope_annual < -0.8 and p_hr < 0.05:
        anomaly_class = "CRITICAL_DRYING"
    elif slope_annual > 0.8 and p_hr < 0.05:
        anomaly_class = "WETTING_SURPLUS"
    elif t_sl > 0.035:
        anomaly_class = "THERMAL"
    else:
        anomaly_class = "WATER_BODY"

    earth_classes = list(basin.get("earth_classes") or [])
    if not earth_classes:
        if is_high_lat_or_alpine:
            earth_classes = ["CRYOSPHERE"]
        elif anomaly_class in ("ANTHROPOGENIC", "THERMAL"):
            earth_classes = [anomaly_class, "WATER_BODY"]
        else:
            earth_classes = ["WATER_BODY"]

    return causal, anomaly_class, earth_classes


def _load_veda_series(basin_id: str, dates: list[str]) -> tuple[np.ndarray, np.ndarray, np.ndarray, int]:
    """Load real cached VEDA collections aligned to `dates` (NaN if uncached/missing)."""
    n = len(dates)
    nan_arr = np.full(n, np.nan, dtype=np.float64)
    cache_file = fetch_veda.CACHE_DIR / f"veda_{basin_id}.json"
    if not cache_file.exists() or cache_file.stat().st_size <= 50:
        return nan_arr.copy(), nan_arr.copy(), nan_arr.copy(), 0
    try:
        payload = json.loads(cache_file.read_text(encoding="utf-8"))
        cols = payload.get("collections", {})
    except Exception:
        return nan_arr.copy(), nan_arr.copy(), nan_arr.copy(), 0

    def _to_arr(cid: str) -> np.ndarray:
        mp = cols.get(cid, {})
        return np.array(
            [float(mp[d[:7]]) if (d[:7] in mp and mp[d[:7]] is not None) else np.nan for d in dates],
            dtype=np.float64,
        )

    no2 = _to_arr("no2-monthly")
    finite_no2 = no2[np.isfinite(no2)]
    if finite_no2.size > 0 and float(np.median(np.abs(finite_no2))) > 1e6:
        # Cached VEDA no2-monthly files store raw molecules/cm2; scale once to 1e15 molec/cm2.
        no2 = no2 / 1e15
    qs = _to_arr("lis-global-da-qs")
    evap = _to_arr("lis-global-da-evap")
    valid_cnt = int(np.sum(np.isfinite(no2)) + np.sum(np.isfinite(qs)) + np.sum(np.isfinite(evap)))
    return no2, qs, evap, valid_cnt


def _extract_grace_catalog_series(
    nc_path: Path,
    catalog: list[dict[str, Any]],
    regular_times: pd.DatetimeIndex,
    label: str,
) -> dict[str, np.ndarray]:
    """Extract and monthly-align LWE for all basins in `catalog` from one GRACE NetCDF."""
    print(f"[GRACE] Loading {label}: {nc_path.name} ...", flush=True)
    with xr.open_dataset(nc_path) as ds:
        raw_times = decode_grace_times(ds)
        lats = ds["lat"].values.astype(np.float64)
        lons = ds["lon"].values.astype(np.float64)
        lwe_arr = ds["lwe_thickness"].values

    out: dict[str, np.ndarray] = {}
    for b in catalog:
        bid = str(b["id"])
        raw = extract_polygon_weighted_grid(lwe_arr, lats, lons, b["polygon"])
        out[bid] = reindex_grace_to_monthly(raw, raw_times, regular_times)
    print(f"[GRACE] Extracted {len(out)} basins from {label}.", flush=True)
    return out


def _compute_artifact_audit(
    catalog: list[dict[str, Any]],
    jpl_series: dict[str, np.ndarray],
    csr_series: dict[str, np.ndarray],
    regular_times: pd.DatetimeIndex,
    dates: list[str],
    decimal_years: np.ndarray,
    grace_paths: dict[str, Path],
) -> dict[str, Any]:
    """Compute Case 08 Artifact Audit: Gap Interpolation Bias & CSR SLR vs Mascon C20/C30."""
    by_id = {str(b["id"]): b for b in catalog}

    # 1. Gap Interpolation Bias Audit (5 flagship basins)
    gap_mask = np.array([("2017-07" <= d <= "2018-05") for d in dates], dtype=bool)
    gap_bias_audit: list[dict[str, Any]] = []
    for bid in GAP_BIAS_AUDIT_BASINS:
        if bid not in by_id or bid not in jpl_series:
            continue
        raw = jpl_series[bid]
        deseas_real, seasonal, _ = deseasonalize_with_gaps(raw)

        # Interpolate ONLY across the 2017-07..2018-05 inter-mission gap
        raw_interp = pd.Series(raw, dtype=np.float64).interpolate(method="linear")
        raw_gap_filled = np.where(gap_mask, raw_interp.to_numpy(), raw)
        deseas_gap_filled = np.where(np.isfinite(raw_gap_filled), raw_gap_filled - seasonal, np.nan)

        ts_r = se.theil_sen_elapsed(decimal_years, deseas_real)
        mk0_r = se.mann_kendall_original(deseas_real)
        hr_r = se.mann_kendall_hamed_rao(decimal_years, deseas_real)
        ols_r = se.ols_ar1_ttest(decimal_years, deseas_real)

        ts_g = se.theil_sen_elapsed(decimal_years, deseas_gap_filled)
        mk0_g = se.mann_kendall_original(deseas_gap_filled)
        hr_g = se.mann_kendall_hamed_rao(decimal_years, deseas_gap_filled)
        ols_g = se.ols_ar1_ttest(decimal_years, deseas_gap_filled)

        gap_bias_audit.append({
            "basin_id": bid,
            "name": by_id[bid]["name"],
            "missing_months_real": int(np.sum(~np.isfinite(deseas_real))),
            "gap_months_interpolated": int(np.sum(gap_mask & np.isfinite(deseas_gap_filled))),
            "real_gaps": {
                "n": int(np.sum(np.isfinite(deseas_real))),
                "theil_sen_slope": round(ts_r["slope"], 4),
                "ci_low": round(ts_r["ci_low"], 4),
                "ci_high": round(ts_r["ci_high"], 4),
                "p_orig": round(mk0_r["p"], 6),
                "p_hr": round(hr_r["p"], 6),
                "p_ols": round(ols_r["p"], 6),
                "n_star": round(hr_r["n_star"], 2),
                "rho1": round(hr_r["rho1"], 4),
            },
            "interpolated_2017_2018": {
                "n": int(np.sum(np.isfinite(deseas_gap_filled))),
                "theil_sen_slope": round(ts_g["slope"], 4),
                "ci_low": round(ts_g["ci_low"], 4),
                "ci_high": round(ts_g["ci_high"], 4),
                "p_orig": round(mk0_g["p"], 6),
                "p_hr": round(hr_g["p"], 6),
                "p_ols": round(ols_g["p"], 6),
                "n_star": round(hr_g["n_star"], 2),
                "rho1": round(hr_g["rho1"], 4),
            },
            "slope_diff_cm_yr": round(ts_g["slope"] - ts_r["slope"], 4),
            "n_star_diff": round(hr_g["n_star"] - hr_r["n_star"], 2),
            "rho1_diff": round(hr_g["rho1"] - hr_r["rho1"], 4),
        })

    # 2. SLR C20/C30 vs Mascon C20/C30 Sensitivity Audit (5 basins)
    audit_catalog = [by_id[bid] for bid in SLR_C20_C30_AUDIT_BASINS if bid in by_id]
    slr_c20_m = _extract_grace_catalog_series(grace_paths["slr_c20"], audit_catalog, regular_times, "CSR SLR-C20")
    mascon_c20_m = _extract_grace_catalog_series(grace_paths["mascon_c20"], audit_catalog, regular_times, "CSR Mascon-C20")
    slr_c30_m = _extract_grace_catalog_series(grace_paths["slr_c30"], audit_catalog, regular_times, "CSR SLR-C30")
    mascon_c30_m = _extract_grace_catalog_series(grace_paths["mascon_c30"], audit_catalog, regular_times, "CSR Mascon-C30")

    slr_c20_c30_audit: list[dict[str, Any]] = []
    for b in audit_catalog:
        bid = str(b["id"])
        csr_all = csr_series[bid]
        c20_delta = np.where(
            np.isfinite(slr_c20_m[bid]) & np.isfinite(mascon_c20_m[bid]),
            mascon_c20_m[bid] - slr_c20_m[bid],
            0.0,
        )
        # SLR-C30 applies only to GRACE-FO (>= 2018-06); pre-2018-06 all-corrections retains MasconC30
        c30_delta = np.where(
            np.isfinite(slr_c30_m[bid]) & np.isfinite(mascon_c30_m[bid]),
            mascon_c30_m[bid] - slr_c30_m[bid],
            0.0,
        )
        csr_mascon_c2030 = np.where(np.isfinite(csr_all), csr_all + c20_delta + c30_delta, np.nan)

        deseas_all, _, _ = deseasonalize_with_gaps(csr_all)
        deseas_swap, _, _ = deseasonalize_with_gaps(csr_mascon_c2030)

        ts_all = se.theil_sen_elapsed(decimal_years, deseas_all)
        ts_swap = se.theil_sen_elapsed(decimal_years, deseas_swap)
        hr_all = se.mann_kendall_hamed_rao(decimal_years, deseas_all)
        hr_swap = se.mann_kendall_hamed_rao(decimal_years, deseas_swap)
        hac = se.paired_newey_west_hac(decimal_years, deseas_all, decimal_years, deseas_swap)

        slr_c20_c30_audit.append({
            "basin_id": bid,
            "name": b["name"],
            "csr_all_corrections": {
                "theil_sen_slope": round(ts_all["slope"], 4),
                "ci_low": round(ts_all["ci_low"], 4),
                "ci_high": round(ts_all["ci_high"], 4),
                "p_hr": round(hr_all["p"], 6),
            },
            "csr_mascon_c20_c30": {
                "theil_sen_slope": round(ts_swap["slope"], 4),
                "ci_low": round(ts_swap["ci_low"], 4),
                "ci_high": round(ts_swap["ci_high"], 4),
                "p_hr": round(hr_swap["p"], 6),
            },
            "slope_diff_cm_yr": round(ts_all["slope"] - ts_swap["slope"], 4),
            "paired_hac_delta_beta": round(hac["delta_beta"], 4),
            "paired_hac_p": round(hac["p"], 6),
            "c20_c30_rms_cm": round(float(np.sqrt(np.mean((c20_delta + c30_delta)[np.isfinite(csr_all)] ** 2))), 3),
        })

    return {
        "audit_version": "case-08-artifact-audit-v1",
        "description": "Quantitative audit of 2017-2018 GRACE/GRACE-FO gap interpolation bias and degree-2/3 (C20/C30) SLR vs Mascon replacement.",
        "gap_bias_audit": gap_bias_audit,
        "slr_c20_c30_audit": slr_c20_c30_audit,
    }


def _compute_gridded_mass_ledger(
    jpl_nc_path: Path,
    regular_times: pd.DatetimeIndex,
    decimal_years: np.ndarray,
) -> dict[str, Any]:
    """Compute exact non-overlapping gridded JPL mascon mass trends (Gt/yr) & barystatic GMSL (mm/yr)."""
    with xr.open_dataset(jpl_nc_path) as ds:
        raw_times = decode_grace_times(ds)
        lats = ds["lat"].values.astype(np.float64)
        lons = ds["lon"].values.astype(np.float64)
        land_raw = ds["land_mask"].values
        lwe_arr = ds["lwe_thickness"].values.astype(np.float64)

    dlat = abs(float(lats[1] - lats[0]))
    dlon = abs(float(lons[1] - lons[0]))
    earth_r_km = 6371.0088
    area_row_km2 = (
        (earth_r_km ** 2)
        * math.radians(dlon)
        * np.abs(np.sin(np.radians(lats + dlat / 2.0)) - np.sin(np.radians(lats - dlat / 2.0)))
    )
    area_2d = np.broadcast_to(area_row_km2[:, None], (len(lats), len(lons))).copy()

    land_mask = (land_raw > 0.5) if land_raw.ndim == 2 else (land_raw[0] > 0.5)
    lons_180 = _normalize_lons_180(lons)
    lat_2d, lon_2d = np.meshgrid(lats, lons_180, indexing="ij")

    m_ant = land_mask & (lat_2d <= -60.0)
    m_grn = land_mask & (~m_ant) & (lat_2d >= 59.0) & (lon_2d >= -74.0) & (lon_2d <= -10.0)
    m_na = land_mask & (~m_ant) & (~m_grn) & (lat_2d > 12.0) & (lon_2d >= -170.0) & (lon_2d <= -50.0)
    m_sa = land_mask & (~m_ant) & (~m_grn) & (~m_na) & (lat_2d <= 12.0) & (lat_2d > -60.0) & (lon_2d >= -85.0) & (lon_2d <= -30.0)
    m_eur = land_mask & (~m_ant) & (~m_grn) & (~m_na) & (~m_sa) & (lat_2d >= 35.0) & (lon_2d >= -12.0) & (lon_2d <= 60.0)
    m_afr = land_mask & (~m_ant) & (~m_grn) & (~m_na) & (~m_sa) & (~m_eur) & (lat_2d >= -35.0) & (lat_2d < 35.0) & (lon_2d >= -20.0) & (lon_2d <= 52.0)
    m_oce = land_mask & (~m_ant) & (~m_grn) & (~m_na) & (~m_sa) & (~m_eur) & (~m_afr) & (lat_2d >= -50.0) & (lat_2d <= 0.0) & (lon_2d >= 110.0) & (lon_2d <= 180.0)
    m_asia = land_mask & ~(m_ant | m_grn | m_na | m_sa | m_eur | m_afr | m_oce)

    dates_reg = [t.strftime("%Y-%m") for t in regular_times]

    def _eval_mask(mask: np.ndarray) -> dict[str, Any]:
        sub = lwe_arr[:, mask]
        fin = np.isfinite(sub)
        cell_areas = area_2d[mask]
        mass_raw = np.sum(np.where(fin, sub * cell_areas[None, :] * 1e-5, 0.0), axis=1)
        mass_raw = np.where(np.any(fin, axis=1), mass_raw, np.nan)
        mass_monthly = reindex_grace_to_monthly(mass_raw, raw_times, regular_times)
        deseas = _deseasonalize_by_month(dates_reg, mass_monthly)
        ts = se.theil_sen_elapsed(decimal_years, deseas)
        hr = se.mann_kendall_hamed_rao(decimal_years, deseas)
        return {
            "cells": int(np.sum(mask)),
            "area_km2": round(float(np.sum(cell_areas)), 1),
            "slope_gt_yr": round(float(ts["slope"]), 2),
            "ci_low_gt_yr": round(float(ts["ci_low"]), 2),
            "ci_high_gt_yr": round(float(ts["ci_high"]), 2),
            "gmsl_mm_yr": round(-float(ts["slope"]) / 361.8, 3),
            "gmsl_ci_mm_yr": [
                round(-float(ts["ci_high"]) / 361.8, 3),
                round(-float(ts["ci_low"]) / 361.8, 3),
            ],
            "hamed_rao_z": round(float(hr["z"]), 4),
            "p_hr": round(float(hr["p"]), 6),
            "n_valid": int(np.sum(np.isfinite(deseas))),
        }

    region_masks = {
        "Antarctica": m_ant,
        "Greenland": m_grn,
        "North America": m_na,
        "South America": m_sa,
        "Europe": m_eur,
        "Africa": m_afr,
        "Oceania": m_oce,
        "Asia": m_asia,
    }
    regions_out = {name: _eval_mask(mask) for name, mask in region_masks.items()}
    global_all = _eval_mask(land_mask)
    global_no_ice = _eval_mask(land_mask & ~(m_ant | m_grn))

    # Cell-level trend summary across land cells with >= 60 valid months
    land_cell_areas = area_2d[land_mask]
    mass_land = lwe_arr[:, land_mask] * (land_cell_areas[None, :] * 1e-5)
    mass_land_monthly = (
        pd.DataFrame(mass_land, index=raw_times)
        .resample("MS")
        .mean()
        .reindex(regular_times)
        .to_numpy(dtype=np.float64)
    )
    months_reg = np.array([t.month for t in regular_times], dtype=np.int32)
    deseas_cells = np.full_like(mass_land_monthly, np.nan)
    for m in range(1, 13):
        r_sel = months_reg == m
        block = mass_land_monthly[r_sel, :]
        col_means = np.nanmean(block, axis=0)
        deseas_cells[r_sel, :] = block - col_means[None, :]

    valid_counts = np.sum(np.isfinite(deseas_cells), axis=0)
    eval_mask = valid_counts >= 60
    common_rows = np.all(np.isfinite(deseas_cells[:, eval_mask]), axis=1) if np.any(eval_mask) else np.zeros(len(regular_times), dtype=bool)
    n_common = int(np.sum(common_rows))

    n_land_cells = int(np.sum(land_mask))
    cell_slopes = np.full(n_land_cells, np.nan, dtype=np.float64)
    fast_mask = eval_mask & (valid_counts == n_common) & (n_common >= 60)

    if np.any(fast_mask):
        t_c = decimal_years[common_rows]
        i_idx, j_idx = np.triu_indices(n_common, k=1)
        inv_dt = 1.0 / (t_c[j_idx] - t_c[i_idx])
        fast_indices = np.where(fast_mask)[0]
        y_fast = deseas_cells[common_rows, :][:, fast_indices].T
        batch_size = 1000
        fast_slopes = np.empty(len(fast_indices), dtype=np.float64)
        for start in range(0, len(fast_indices), batch_size):
            end = min(len(fast_indices), start + batch_size)
            yb = y_fast[start:end]
            pairwise = (yb[:, j_idx] - yb[:, i_idx]) * inv_dt[None, :]
            fast_slopes[start:end] = np.median(pairwise, axis=1)
        cell_slopes[fast_indices] = fast_slopes

    rem_indices = np.where(eval_mask & ~fast_mask)[0]
    for ci in rem_indices:
        cell_slopes[ci] = se.theil_sen_elapsed(decimal_years, deseas_cells[:, ci])["slope"]

    evaluated_slopes = cell_slopes[eval_mask]
    gain_gt_yr = float(np.sum(evaluated_slopes[evaluated_slopes > 0.0]))
    loss_gt_yr = float(np.sum(evaluated_slopes[evaluated_slopes < 0.0]))
    net_gt_yr = float(np.sum(evaluated_slopes))

    return {
        "source": jpl_nc_path.name,
        "ocean_area_10_6_km2": 361.8,
        "land_cells_total": n_land_cells,
        "land_area_km2": round(float(np.sum(land_cell_areas)), 1),
        "gmsl_mm_yr": global_all["gmsl_mm_yr"],
        "gmsl_ci_mm_yr": global_all["gmsl_ci_mm_yr"],
        "net_mass_trend_gt_yr": global_all["slope_gt_yr"],
        "regions": regions_out,
        "aggregates": {
            "Global Land (All Non-Overlapping)": global_all,
            "Global Land (Excl. Antarctica & Greenland)": global_no_ice,
        },
        "cell_level_summary": {
            "gain_gt_yr": round(gain_gt_yr, 2),
            "loss_gt_yr": round(loss_gt_yr, 2),
            "net_gt_yr": round(net_gt_yr, 2),
            "land_cells_evaluated": int(np.sum(eval_mask)),
            "land_area_km2": round(float(np.sum(land_cell_areas[eval_mask])), 1),
        },
    }


def _compute_field_significance(
    raw_records: list[dict[str, Any]],
    q_values: np.ndarray,
) -> dict[str, Any]:
    """Compute Bretherton N_spatial, Livezey-Chen (1983) field significance, and 1,000-draw MC check."""
    x_mat = np.vstack([r["_detrended_anomalies"] for r in raw_records])
    r_mat = pd.DataFrame(x_mat.T).corr().to_numpy(dtype=np.float64)
    r_mat = np.nan_to_num(r_mat, nan=0.0)
    np.fill_diagonal(r_mat, 1.0)
    r_mat = 0.5 * (r_mat + r_mat.T)

    evals, vecs = np.linalg.eigh(r_mat)
    evals_pos = np.maximum(0.0, evals)
    denom_sq = float(np.sum(evals_pos ** 2))
    n_spatial_eff = float((np.sum(evals_pos) ** 2) / denom_sq) if denom_sq > 1e-12 else 1.0
    n_eff_int = max(1, int(round(n_spatial_eff)))

    n_basins = len(raw_records)
    f_fdr = float(np.sum(np.asarray(q_values) < 0.05) / n_basins)
    f_local = float(sum(1 for r in raw_records if r["_mk_hr"]["p"] < 0.05) / n_basins)

    k_crit = int(stats.binom.isf(0.05, n_eff_int, 0.05)) + 1
    crit_fraction = k_crit / n_eff_int
    p_livezey_chen = float(stats.binom.sf(max(0, int(round(f_local * n_eff_int)) - 1), n_eff_int, 0.05))

    factor = vecs * np.sqrt(evals_pos)[None, :]
    row_norms = np.linalg.norm(factor, axis=1, keepdims=True)
    factor = factor / np.where(row_norms > 1e-12, row_norms, 1.0)
    rng = np.random.default_rng(42)
    z_corr = factor @ rng.standard_normal((n_basins, 1000))
    z_crit = float(stats.norm.ppf(0.975))
    sim_fracs = np.mean(np.abs(z_corr) > z_crit, axis=0)
    mc_p_field = float(np.mean(sim_fracs >= f_local))

    return {
        "n_basins": n_basins,
        "n_spatial_eff": round(n_spatial_eff, 2),
        "local_sig_fraction": round(f_local, 4),
        "fdr_sig_fraction": round(f_fdr, 4),
        "livezey_chen_crit_fraction": round(crit_fraction, 4),
        "livezey_chen_p": round(p_livezey_chen, 6),
        "mc_field_p": round(mc_p_field, 4),
        "field_significant": bool(f_local > crit_fraction and p_livezey_chen < 0.05),
    }


def _haversine_km(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    """Great-circle Haversine distance in kilometers between two (lon, lat) centroids."""
    r_earth = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2.0) ** 2
    return 2.0 * r_earth * math.asin(min(1.0, math.sqrt(a)))


def _best_lagged_driver_map(
    detrended_deseas: np.ndarray,
    drivers: list[tuple[str, np.ndarray]],
    max_lag: int = 12,
) -> dict[str, tuple[int, float]]:
    """Compute best lagged Pearson (lag, r) for each climate index on finite overlaps."""
    n = len(detrended_deseas)
    out: dict[str, tuple[int, float]] = {}
    for d_name, d_series in drivers:
        best_lag = 0
        best_r = 0.0
        max_abs = -1.0
        for lag in range(0, max_lag + 1):
            if n - lag < 24:
                continue
            f_s = detrended_deseas[lag:]
            d_s = d_series[: n - lag]
            valid = np.isfinite(f_s) & np.isfinite(d_s)
            if int(np.sum(valid)) < 24:
                continue
            fv = f_s[valid] - float(np.mean(f_s[valid]))
            dv = d_s[valid] - float(np.mean(d_s[valid]))
            denom = math.sqrt(float(np.dot(fv, fv)) * float(np.dot(dv, dv)))
            if denom > 1e-8:
                r = float(np.dot(fv, dv) / denom)
                if abs(r) > max_abs:
                    max_abs = abs(r)
                    best_r = r
                    best_lag = lag
        out[d_name] = (best_lag, best_r)
    return out


def _bretherton_pair_stats(
    anom_a: np.ndarray,
    anom_b: np.ndarray,
) -> dict[str, Any]:
    """Compute overlapping Pearson r, lag-1 autocorrelations, Bretherton (1999) N_eff, and two-sided p_eff."""
    valid = np.isfinite(anom_a) & np.isfinite(anom_b)
    n_valid = int(np.sum(valid))
    if n_valid < 3:
        return {
            "n_valid": n_valid,
            "r": 0.0,
            "rho1_a": 0.0,
            "rho1_b": 0.0,
            "n_eff_r": float(max(0, n_valid)),
            "p_eff_r": 1.0,
        }

    aa = anom_a[valid] - float(np.mean(anom_a[valid]))
    bb = anom_b[valid] - float(np.mean(anom_b[valid]))
    denom = math.sqrt(float(np.dot(aa, aa)) * float(np.dot(bb, bb)))
    r = float(np.dot(aa, bb) / denom) if denom > 1e-8 else 0.0
    r = max(-1.0, min(1.0, r))

    idx = np.flatnonzero(valid)
    adj = (idx[1:] - idx[:-1]) == 1

    def _lag1(x: np.ndarray) -> float:
        if int(np.sum(adj)) >= 12:
            x0, x1 = x[:-1][adj], x[1:][adj]
        elif len(x) >= 3:
            x0, x1 = x[:-1], x[1:]
        else:
            return 0.0
        if float(np.std(x0)) <= 1e-12 or float(np.std(x1)) <= 1e-12:
            return 0.0
        c = float(np.corrcoef(x0, x1)[0, 1])
        return c if math.isfinite(c) else 0.0

    rho1_a = _lag1(aa)
    rho1_b = _lag1(bb)
    prod = max(-0.99, min(0.99, rho1_a * rho1_b))
    n_eff = max(3.0, min(float(n_valid), float(n_valid) * (1.0 - prod) / (1.0 + prod)))
    df = max(1.0, n_eff - 2.0)
    if abs(r) >= 1.0 - 1e-12:
        p_eff = 0.0
    else:
        t_stat = abs(r) * math.sqrt(df / max(1e-12, 1.0 - r * r))
        p_eff = float(2.0 * (1.0 - stats.t.cdf(t_stat, df)))

    return {
        "n_valid": n_valid,
        "r": r,
        "rho1_a": rho1_a,
        "rho1_b": rho1_b,
        "n_eff_r": n_eff,
        "p_eff_r": p_eff,
    }


def _discover_opposite_trend_dipoles(
    raw_records: list[dict[str, Any]],
    q_values: np.ndarray,
    decimal_years: np.ndarray,
    deseasonalized_by_id: dict[str, np.ndarray],
    enso: np.ndarray,
    iod: np.ndarray,
    nao: np.ndarray,
    max_pairs: int = 8,
) -> list[dict[str, Any]]:
    """
    Scan all 215 basins for genuine opposing-trend teleconnection dipoles:
      - opposite trend signs (slope_A * slope_B < 0)
      - both individually significant (q_fdr < 0.05) or high-magnitude significant (p_hr < 0.05 & |slope| >= 0.5)
      - >= 800 km centroid separation
      - negative detrended cross-correlation (r < -0.15) OR anti-phase teleconnection response (ENSO/IOD/NAO)
      - paired Newey-West HAC p < 0.01
    Returns top `max_pairs` distinct high-contrast pairs sorted by composite dipole strength.
    """
    drivers = [("ENSO_MEI", enso), ("IOD_DMI", iod), ("NAO", nao)]
    eligible: list[tuple[dict[str, Any], float, dict[str, tuple[int, float]]]] = []
    for rec, qv in zip(raw_records, q_values):
        qf = float(qv)
        p_hr = float(rec["_mk_hr"]["p"])
        slope = float(rec["theil_sen_slope"])
        if abs(slope) < 0.2:
            continue
        if qf < 0.05 or (p_hr < 0.05 and abs(slope) >= 0.5):
            drv_map = _best_lagged_driver_map(rec["_detrended_anomalies"], drivers, max_lag=12)
            eligible.append((rec, qf, drv_map))

    neg_list = [item for item in eligible if item[0]["theil_sen_slope"] < 0.0]
    pos_list = [item for item in eligible if item[0]["theil_sen_slope"] > 0.0]

    candidates: list[tuple[float, dict[str, Any]]] = []
    for rec_a, q_a, drv_a in neg_list:
        bid_a = rec_a["id"]
        lon_a, lat_a = float(rec_a["centroid"][0]), float(rec_a["centroid"][1])
        anom_a = rec_a["_detrended_anomalies"]
        deseas_a = deseasonalized_by_id[bid_a]
        slope_a = float(rec_a["theil_sen_slope"])

        for rec_b, q_b, drv_b in pos_list:
            bid_b = rec_b["id"]
            lon_b, lat_b = float(rec_b["centroid"][0]), float(rec_b["centroid"][1])
            dist_km = _haversine_km(lon_a, lat_a, lon_b, lat_b)
            if dist_km < 800.0:
                continue

            anom_b = rec_b["_detrended_anomalies"]
            bst = _bretherton_pair_stats(anom_a, anom_b)
            if bst["n_valid"] < 24:
                continue
            detrended_r = float(bst["r"])
            rho1_a = float(bst["rho1_a"])
            rho1_b = float(bst["rho1_b"])
            n_eff_r = float(bst["n_eff_r"])
            p_eff_r = float(bst["p_eff_r"])

            anti_drv: str | None = None
            anti_ra = 0.0
            anti_rb = 0.0
            anti_score = 0.0
            for d_name, _, in drivers:
                la, ra = drv_a[d_name]
                lb, rb = drv_b[d_name]
                if ra * rb < 0.0 and abs(ra) >= 0.20 and abs(rb) >= 0.20 and abs(la - lb) <= 6:
                    sc = math.sqrt(abs(ra * rb))
                    if sc > anti_score:
                        anti_score = sc
                        anti_drv = d_name
                        anti_ra = ra
                        anti_rb = rb

            if detrended_r >= -0.15 and anti_drv is None:
                continue

            deseas_b = deseasonalized_by_id[bid_b]
            hac = se.paired_newey_west_hac(decimal_years, deseas_a, decimal_years, deseas_b)
            if float(hac["p"]) >= 0.01:
                continue

            iaaft = se.iaaft_surrogate_pair_test(anom_a, anom_b, n_surrogates=1000, seed=42)
            p_iaaft = float(iaaft["p_iaaft"])

            slope_b = float(rec_b["theil_sen_slope"])
            bal = min(abs(slope_a), abs(slope_b))
            div = abs(slope_a - slope_b)
            inv_r = max(0.0, -detrended_r)
            is_curated = (rec_a.get("dipole_partner_id") == bid_b) or (rec_b.get("dipole_partner_id") == bid_a)
            strength = (
                40.0 * inv_r
                + 15.0 * anti_score
                + 25.0 * min(1.0, bal / 1.5)
                + 20.0 * min(1.0, div / 5.0)
                + (10.0 if is_curated else 0.0)
            )
            dipole_strength = min(100.0, max(0.0, round(strength, 1)))

            is_confirmed_dipole = bool(p_eff_r < 0.05 and p_iaaft < 0.05 and anti_drv is not None)
            pair_type = "confirmed_dipole" if is_confirmed_dipole else "statistical_anti_phase"

            if is_curated and rec_a.get("dipole_system"):
                sys_name = str(rec_a["dipole_system"])
            else:
                sys_name = f"{rec_a['name']} vs. {rec_b['name']}"

            if is_confirmed_dipole:
                if is_curated and rec_a.get("dipole_mechanism"):
                    mech = str(rec_a["dipole_mechanism"])
                else:
                    mech = (
                        f"Opposing secular mass trends ({slope_a:+.2f} vs {slope_b:+.2f} cm/yr) "
                        f"with anti-phase {anti_drv} teleconnection (r={anti_ra:+.2f}/{anti_rb:+.2f}; "
                        f"Bretherton N_eff = {n_eff_r:.1f}, p_eff = {p_eff_r:.4f}, p_iaaft = {p_iaaft:.4f})."
                    )
            elif anti_drv is not None:
                mech = (
                    f"Opposing secular trends ({slope_a:+.2f} vs {slope_b:+.2f} cm/yr) with "
                    f"anti-phase {anti_drv} lag response (r={anti_ra:+.2f}/{anti_rb:+.2f}), "
                    f"but monthly anti-phase is not significant after persistence/surrogate correction "
                    f"(Bretherton N_eff = {n_eff_r:.1f}, p_eff = {p_eff_r:.4f}, p_iaaft = {p_iaaft:.4f})."
                )
            else:
                mech = (
                    f"Opposing secular trends ({slope_a:+.2f} vs {slope_b:+.2f} cm/yr); "
                    f"Bretherton N_eff = {n_eff_r:.1f}, p_eff = {p_eff_r:.4f}, p_iaaft = {p_iaaft:.4f}. "
                    f"No shared climate driver verified — treat as statistical coincidence / independent forcing."
                )

            entry: dict[str, Any] = {
                "system": sys_name,
                "basin_a": bid_a,
                "basin_b": bid_b,
                "name_a": rec_a["name"],
                "name_b": rec_b["name"],
                "continent_a": rec_a["continent"],
                "continent_b": rec_b["continent"],
                "slope_a": round(slope_a, 4),
                "slope_b": round(slope_b, 4),
                "q_fdr_a": round(q_a, 6),
                "q_fdr_b": round(q_b, 6),
                "opposing_divergence": round(div, 3),
                "detrended_r": round(detrended_r, 4),
                "inverse_correlation_r": round(detrended_r, 4),
                "rho1_a": round(rho1_a, 4),
                "rho1_b": round(rho1_b, 4),
                "n_eff_r": round(n_eff_r, 1),
                "p_eff_r": round(p_eff_r, 6),
                "p_iaaft": round(p_iaaft, 6),
                "p_hac": round(float(hac["p"]), 6),
                "hac_delta_beta": round(float(hac["delta_beta"]), 4),
                "distance_km": round(dist_km, 1),
                "anti_phase_driver": anti_drv,
                "anti_phase_r_a": round(anti_ra, 4) if anti_drv else None,
                "anti_phase_r_b": round(anti_rb, 4) if anti_drv else None,
                "dipole_strength": dipole_strength,
                "pair_type": pair_type,
                "mechanism": mech,
            }
            candidates.append((strength, entry))

    candidates.sort(key=lambda item: item[0], reverse=True)
    selected: list[dict[str, Any]] = []
    used_basins: set[str] = set()
    for _, entry in candidates:
        ba = entry["basin_a"]
        bb = entry["basin_b"]
        if ba in used_basins or bb in used_basins:
            continue
        used_basins.add(ba)
        used_basins.add(bb)
        selected.append(entry)
        if len(selected) >= max_pairs:
            break
    return selected


def main() -> None:
    t_pipeline_start = time.time()
    fetch_grace.load_dotenv()

    catalog = fetch_hydrobasins.load_or_build_catalog()
    grace_paths = fetch_grace.get_grace_paths()

    regular_times = pd.date_range(f"{START_YM}-01", f"{END_YM}-01", freq="MS")
    dates = [t.strftime("%Y-%m") for t in regular_times]
    n_times = len(dates)
    decimal_years = np.array([t.year + (t.month - 0.5) / 12.0 for t in regular_times], dtype=np.float64)
    print(f"Calendar: {n_times} monthly epochs ({dates[0]} .. {dates[-1]}) across {len(catalog)} basins.", flush=True)

    # 1. NOAA climate indices refreshed through 2026
    _, enso, iod, nao = generate_climate_indices(dates)

    # 2. Extract JPL RL06.3 CRI and CSR RL06.3 Mascon series (NO gap interpolation)
    jpl_series = _extract_grace_catalog_series(grace_paths["jpl"], catalog, regular_times, "JPL RL06.3 CRI")
    csr_series = _extract_grace_catalog_series(grace_paths["csr"], catalog, regular_times, "CSR RL06.3")

    # 3. Fetch/load NASA POWER v2 meteorology concurrently
    power_raw_map = fetch_all_power_v2(catalog)

    # 4. Process every basin with stats_engine (no pre-whitening before Hamed-Rao)
    OUTPUT_SERIES_DIR.mkdir(parents=True, exist_ok=True)
    raw_records: list[dict[str, Any]] = []
    multi_var_basins: dict[str, dict[str, Any]] = {}
    model_diagnostics: dict[str, Any] = {}
    deseasonalized_by_id: dict[str, np.ndarray] = {}
    p_orig_list: list[float] = []
    p_hr_list: list[float] = []
    p_seas_list: list[float] = []
    p_ols_list: list[float] = []

    for idx, basin in enumerate(catalog, start=1):
        bid = str(basin["id"])
        poly = basin["polygon"]
        poly_np = np.asarray(poly, dtype=np.float64)
        min_lon, min_lat = float(poly_np[:, 0].min()), float(poly_np[:, 1].min())
        max_lon, max_lat = float(poly_np[:, 0].max()), float(poly_np[:, 1].max())
        centroid_raw = basin.get("centroid")
        if centroid_raw and len(centroid_raw) >= 2:
            c_lon, c_lat = round(float(centroid_raw[0]), 4), round(float(centroid_raw[1]), 4)
        else:
            c_lon, c_lat = round(float(poly_np[:, 0].mean()), 4), round(float(poly_np[:, 1].mean()), 4)
        centroid = [c_lon, c_lat]
        bbox = [round(min_lon, 3), round(min_lat, 3), round(max_lon, 3), round(max_lat, 3)]

        jpl_raw = jpl_series[bid]
        csr_raw = csr_series[bid]

        deseasonalized, seasonal, stl_trend = deseasonalize_with_gaps(jpl_raw)
        csr_deseasonalized, _, _ = deseasonalize_with_gaps(csr_raw)

        # Theil-Sen on real elapsed decimal years (finite observations only)
        ts = se.theil_sen_elapsed(decimal_years, deseasonalized)
        slope_annual = ts["slope"]
        intercept = ts["intercept"]
        ci_low = ts["ci_low"]
        ci_high = ts["ci_high"]

        boot_low, boot_high = se.moving_block_bootstrap_ci(
            decimal_years, deseasonalized, block_len=12, n_boot=500, seed=42
        )

        # 4-test statistical suite on un-whitened deseasonalized observations
        mk_orig = se.mann_kendall_original(deseasonalized)
        mk_hr = se.mann_kendall_hamed_rao(decimal_years, deseasonalized)
        mk_seas = se.mann_kendall_seasonal(dates, deseasonalized)
        ols_res = se.ols_ar1_ttest(decimal_years, deseasonalized)
        consensus = se.compute_consensus(mk_orig["p"], mk_hr["p"], mk_seas["p"], ols_res["p"])
        p_orig_list.append(mk_orig["p"])
        p_hr_list.append(mk_hr["p"])
        p_seas_list.append(mk_seas["p"])
        p_ols_list.append(ols_res["p"])

        # JPL vs CSR comparison
        csr_ts = se.theil_sen_elapsed(decimal_years, csr_deseasonalized)
        csr_slope = csr_ts["slope"]
        slope_diff = slope_annual - csr_slope
        both_valid = np.isfinite(deseasonalized) & np.isfinite(csr_deseasonalized)
        if int(np.sum(both_valid)) >= 12:
            ja = deseasonalized[both_valid] - float(np.mean(deseasonalized[both_valid]))
            ca = csr_deseasonalized[both_valid] - float(np.mean(csr_deseasonalized[both_valid]))
            denom = math.sqrt(float(np.dot(ja, ja)) * float(np.dot(ca, ca)))
            jpl_csr_r = float(np.dot(ja, ca) / denom) if denom > 1e-8 else 0.0
        else:
            jpl_csr_r = 0.0

        same_sign = (slope_annual * csr_slope > 0.0) or (abs(slope_annual) < 0.05 and abs(csr_slope) < 0.05)
        jpl_csr_agree = "AGREE" if (same_sign and abs(slope_diff) <= max(0.5, 0.25 * abs(slope_annual))) else "DIVERGE"

        trend_line, conf_lower, conf_upper = compute_trend_confidence_bands(
            deseasonalized, slope_annual, intercept, ci_low, ci_high, decimal_years
        )

        valid_deseas_mask = np.isfinite(deseasonalized)
        res_valid = deseasonalized[valid_deseas_mask] - trend_line[valid_deseas_mask]
        std_res = float(np.std(res_valid)) if len(res_valid) > 1 else 1.0
        snr = float(abs(slope_annual) / (std_res or 1.0))
        toe_year = _compute_toe_year(regular_times, slope_annual, std_res)

        detrended_deseas = np.where(valid_deseas_mask, deseasonalized - trend_line, np.nan)
        deseasonalized_by_id[bid] = deseasonalized
        bp_year, pettitt_p = se.pettitt_test(dates, deseasonalized)
        bic_diag = se.fit_trend_regime_bic(decimal_years, deseasonalized)
        diag_entry: dict[str, Any] = {
            "rho1": round(float(mk_hr["rho1"]), 4),
            "pettitt_bp_year": int(bp_year),
            "pettitt_p": round(float(pettitt_p), 4),
        }
        if bic_diag is not None:
            diag_entry.update(bic_diag)
        model_diagnostics[bid] = diag_entry
        optimal_driver, driver_lag, driver_r = compute_lagged_driver_correlation(
            detrended_deseas, enso, iod, nao, max_lag=12
        )

        # Hydrate NASA POWER v2, MODIS NDVI, VEDA
        power_data = parse_power_v2_series(power_raw_map.get(bid, {}), dates, decimal_years)

        modis_res = fetch_modis_ndvi.load_cached_modis_ndvi(bid, dates)
        if modis_res is not None and isinstance(modis_res.get("values"), list):
            modis_ndvi_arr = np.array(
                [float(v) if v is not None else np.nan for v in modis_res["values"]],
                dtype=np.float64,
            )
            ndvi_source = modis_res.get("source", "NASA AppEEARS MODIS MOD13Q1 v061")
        else:
            modis_ndvi_arr = np.full(n_times, np.nan, dtype=np.float64)
            ndvi_source = "unavailable_or_polar"
        ndvi_valid_months = int(np.sum(np.isfinite(modis_ndvi_arr)))

        no2_arr, runoff_arr, evap_lis_arr, veda_valid_months = _load_veda_series(bid, dates)

        # Multi-variable 4-test consensus across 7 hydro-climatic & biogeophysical channels
        et_arr = power_data["evptrns"] if int(np.sum(np.isfinite(power_data["evptrns"]))) >= 24 else evap_lis_arr
        et_unit = "MJ/m²/day/yr" if et_arr is power_data["evptrns"] else "mm/mo/yr"
        et_source = (
            "NASA POWER MERRA-2 (EVPTRNS)"
            if et_arr is power_data["evptrns"]
            else "NASA VEDA LIS Global DA (lis-global-da-evap)"
        )
        channel_inputs: dict[str, tuple[np.ndarray, str, str]] = {
            "precip": (power_data["precip_anom"], MULTI_VAR_META["precip"]["unit"], MULTI_VAR_META["precip"]["source"]),
            "temp": (power_data["t2m"], MULTI_VAR_META["temp"]["unit"], MULTI_VAR_META["temp"]["source"]),
            "soil": (power_data["soil_moisture"], MULTI_VAR_META["soil"]["unit"], MULTI_VAR_META["soil"]["source"]),
            "et": (et_arr, et_unit, et_source),
            "runoff": (runoff_arr, MULTI_VAR_META["runoff"]["unit"], MULTI_VAR_META["runoff"]["source"]),
            "ndvi": (modis_ndvi_arr, MULTI_VAR_META["ndvi"]["unit"], ndvi_source),
            "no2": (no2_arr, MULTI_VAR_META["no2"]["unit"], MULTI_VAR_META["no2"]["source"]),
        }
        basin_mv: dict[str, Any] = {}
        for var_key, (var_arr, var_unit, var_source) in channel_inputs.items():
            n_val_v = int(np.sum(np.isfinite(var_arr)))
            if n_val_v >= 24:
                deseas_v = _deseasonalize_by_month(dates, var_arr)
                ts_v = se.theil_sen_elapsed(decimal_years, deseas_v)
                mk0_v = se.mann_kendall_original(deseas_v)
                hr_v = se.mann_kendall_hamed_rao(decimal_years, deseas_v)
                seas_v = se.mann_kendall_seasonal(dates, deseas_v)
                ols_v = se.ols_ar1_ttest(decimal_years, deseas_v)
                cons_v = se.compute_consensus(mk0_v["p"], hr_v["p"], seas_v["p"], ols_v["p"])
                slope_ndigits = 6 if var_key == "no2" else 5
                basin_mv[var_key] = {
                    "slope": round(float(ts_v["slope"]), slope_ndigits),
                    "ci_low": round(float(ts_v["ci_low"]), slope_ndigits),
                    "ci_high": round(float(ts_v["ci_high"]), slope_ndigits),
                    "z": round(float(hr_v["z"]), 4),
                    "p_hr": round(float(hr_v["p"]), 5),
                    "_raw_p_hr": float(hr_v["p"]),
                    "q_fdr": None,
                    "significant": False,
                    "consensus": cons_v,
                    "n_valid": n_val_v,
                    "n_star": round(float(hr_v["n_star"]), 2),
                    "unit": var_unit,
                    "source": var_source,
                }
            else:
                basin_mv[var_key] = None
        multi_var_basins[bid] = basin_mv

        # Grounded triangulation metrics from real GRACE, POWER, MODIS, and VEDA
        tws_vpd_mask = np.isfinite(jpl_raw) & np.isfinite(power_data["vpd"])
        if int(np.sum(tws_vpd_mask)) >= 12:
            jr = jpl_raw[tws_vpd_mask]
            vp = power_data["vpd"][tws_vpd_mask]
            tws_norm = (jr - float(np.mean(jr))) / (float(np.std(jr)) or 1.0)
            vpd_norm = (vp - float(np.mean(vp))) / (float(np.std(vp)) or 1.0)
            chi_hydro: float | None = round(float(np.mean(tws_norm - 0.5 * vpd_norm)), 3)
        else:
            chi_hydro = None

        tau_lag, veg_corr = compute_ccf_lag_masked(jpl_raw, modis_ndvi_arr, max_lag=12)
        if tau_lag is not None:
            veg_resilience: float | None = round(float(min(1.0, max(0.05, (tau_lag / 4.0) * (1.0 + (slope_annual / 5.0))))), 3)
        else:
            veg_resilience = None

        precip_slope = round(power_data["precip_slope"], 4) if power_data["precip_slope"] is not None else None
        temp_slope = round(power_data["temp_slope"], 4) if power_data["temp_slope"] is not None else None
        soil_slope = round(power_data["soil_slope"], 4) if power_data["soil_slope"] is not None else None

        causal_attr, anomaly_class, earth_classes = _classify_basin(
            basin, c_lat, mk_hr["p"], slope_annual, precip_slope, temp_slope
        )

        is_cryosphere = (
            ("CRYOSPHERE" in earth_classes)
            or (anomaly_class == "CRYOSPHERE")
            or (basin.get("continent") == "Antarctica")
            or (abs(c_lat) >= 60.0)
        )

        clay_frac = float(basin.get("alluvial_clay_fraction", 0.25))
        if is_cryosphere:
            compaction_rate = None
            s_sk_norm = None
            irreversible_subsidence = False
        elif slope_annual < -0.2:
            depletion = abs(slope_annual)
            inelastic_factor = min(1.0, max(0.0, (depletion - 0.2) / 1.0))
            s_ske = 0.0004 + 0.0004 * clay_frac
            s_skv = (0.0018 + 0.0036 * clay_frac) * inelastic_factor
            s_sk_raw = s_ske + s_skv
            s_sk_norm = round(min(3.0, s_sk_raw / 0.002), 3)
            head_drop_m = depletion * 3.5
            compaction_rate = round(min(65.0, head_drop_m * s_sk_raw * 1000.0), 1)
            irreversible_subsidence = bool(s_sk_norm >= 1.0 and compaction_rate >= 15.0)
        else:
            s_ske = 0.0004 + 0.0004 * clay_frac
            s_sk_norm = round(s_ske / 0.002, 3)
            compaction_rate = 0.0
            irreversible_subsidence = False

        # Write per-basin time series JSON (full 294 monthly grid, null on missing months)
        series_payload = {
            "basin_id": bid,
            "dates": dates,
            "timestamps": dates,
            "raw": _round_series(jpl_raw, 3),
            "csr_raw": _round_series(csr_raw, 3),
            "deseasonalized": _round_series(deseasonalized, 3),
            "seasonal": _round_series(seasonal, 3),
            "stl_seasonal": _round_series(seasonal, 3),
            "trend_line": _round_series(trend_line, 3),
            "stl_trend": _round_series(stl_trend, 3),
            "conf_lower": _round_series(conf_lower, 3),
            "conf_upper": _round_series(conf_upper, 3),
            "modis_ndvi": _round_series(modis_ndvi_arr, 4),
            "atmospheric_vpd": _round_series(power_data["vpd"], 3),
            "precip_anom": _round_series(power_data["precip_anom"], 2),
            "soil_moisture": _round_series(power_data["soil_moisture"], 3),
            "gwetprof": _round_series(power_data["gwetprof"], 3),
            "evptrns": _round_series(power_data["evptrns"], 4),
            "t2m": _round_series(power_data["t2m"], 2),
            "no2": _round_series(no2_arr, 4),
            "runoff": _round_series(runoff_arr, 3),
            "evap_lis": _round_series(evap_lis_arr, 3),
        }
        _write_json_atomic(OUTPUT_SERIES_DIR / f"{bid}.json", series_payload, compact=True)

        poly_3dec = [[round(float(pt[0]), 3), round(float(pt[1]), 3)] for pt in poly]
        # Simplify dense HydroBASINS polygons for compact basins_index.json (< 500 KB)
        try:
            sp = ShapelyPolygon(poly)
            if not sp.is_valid:
                sp = sp.buffer(0)
            simp = sp.simplify(0.6, preserve_topology=True)
            if simp.geom_type == "MultiPolygon":
                simp = max(simp.geoms, key=lambda g: g.area)
            poly_compact = [[round(float(x), 2), round(float(y), 2)] for x, y in simp.exterior.coords]
            if len(poly_compact) < 4:
                poly_compact = [[round(float(pt[0]), 2), round(float(pt[1]), 2)] for pt in poly]
        except Exception:
            poly_compact = [[round(float(pt[0]), 2), round(float(pt[1]), 2)] for pt in poly]
        valid_months_grace = int(np.sum(np.isfinite(jpl_raw)))

        raw_records.append({
            "id": bid,
            "name": basin["name"],
            "continent": basin["continent"],
            "polygon_3dec": poly_3dec,
            "polygon_compact": poly_compact,
            "centroid": centroid,
            "bbox": bbox,
            "area_sqkm": round(float(basin["area_sqkm"]), 2),
            "is_flagship": bool(basin.get("is_flagship", False)),
            "is_control": bool(basin.get("is_control", False)),
            "hybas_id": basin.get("hybas_id"),
            "pfaf_id": basin.get("pfaf_id"),
            "hybas_region": basin.get("hybas_region"),
            "earth_classes": earth_classes,
            "valid_months": valid_months_grace,
            "missing_months": n_times - valid_months_grace,
            "theil_sen_slope": round(slope_annual, 4),
            "theil_sen_ci_low": round(ci_low, 4),
            "theil_sen_ci_high": round(ci_high, 4),
            "block_boot_ci_low": round(boot_low, 4),
            "block_boot_ci_high": round(boot_high, 4),
            "mann_kendall_z": round(mk_hr["z"], 4),
            "mann_kendall_s": round(mk_hr["s"], 2),
            "mann_kendall_var_s": round(mk_hr["var_s_star"], 2),
            "rho_1_autocorr": round(mk_hr["rho1"], 4),
            "n_star": round(mk_hr["n_star"], 2),
            "p_value_naive": round(mk_orig["p"], 6),
            "p_value_raw": round(mk_hr["p"], 6),
            "p_value_corrected": round(mk_hr["p"], 6),
            "_mk_orig": mk_orig,
            "_mk_hr": mk_hr,
            "_mk_seas": mk_seas,
            "_ols_res": ols_res,
            "test_consensus": consensus,
            "signal_to_noise_ratio": round(snr, 3),
            "csr_theil_sen_slope": round(csr_slope, 4),
            "jpl_csr_slope_diff": round(slope_diff, 4),
            "jpl_csr_r": round(jpl_csr_r, 4),
            "jpl_csr_agreement": jpl_csr_agree,
            "precip_slope": precip_slope,
            "temp_slope": temp_slope,
            "soil_slope": soil_slope,
            "causal_attribution": causal_attr,
            "anomaly_class": anomaly_class,
            "triangulation": {
                "chi_hydro_evap_ratio": chi_hydro,
                "seasonal_lag_months": tau_lag,
                "veg_hydro_corr": veg_corr,
                "vegetation_resilience_score": veg_resilience,
                "buffer_collapsed": bool(tau_lag is not None and tau_lag <= 1.0 and slope_annual < -0.5),
                "ndvi_valid_months": ndvi_valid_months,
                "ndvi_source": ndvi_source,
                "veda_valid_months": veda_valid_months,
                "skeletal_storativity_s_sk": s_sk_norm,
                "compaction_rate_mm_yr": round(compaction_rate, 1) if compaction_rate is not None else None,
                "irreversible_subsidence": irreversible_subsidence,
            },
            "dipole_partner_id": basin.get("dipole_partner"),
            "dipole_system": basin.get("dipole_system"),
            "dipole_mechanism": basin.get("dipole_mechanism"),
            "breakpoint_year": bp_year,
            "time_of_emergence_year": toe_year,
            "pettitt_p": round(pettitt_p, 4),
            "is_significant_shift": bool(pettitt_p < 0.05),
            "optimal_driver": optimal_driver,
            "driver_lag_months": int(driver_lag),
            "driver_r": driver_r,
            "_detrended_anomalies": detrended_deseas,
        })

        if idx % 50 == 0 or idx == len(catalog):
            print(f"[Stats] Processed {idx}/{len(catalog)} basins...", flush=True)

    # 5. Benjamini-Hochberg FDR across all 215 basins for all 4 tests
    q_orig_vals = se.benjamini_hochberg(p_orig_list)
    q_values = se.benjamini_hochberg(p_hr_list)
    q_seas_vals = se.benjamini_hochberg(p_seas_list)
    q_ols_vals = se.benjamini_hochberg(p_ols_list)
    by_id = {rec["id"]: rec for rec in raw_records}

    # 5b. Per-variable Benjamini-Hochberg FDR across all evaluated basins
    multi_var_summary: dict[str, dict[str, int]] = {}
    for var_key in MULTI_VAR_META:
        eval_bids = [bid for bid, mv in multi_var_basins.items() if mv.get(var_key) is not None]
        if eval_bids:
            p_vec = [multi_var_basins[bid][var_key].pop("_raw_p_hr") for bid in eval_bids]
            q_vec = se.benjamini_hochberg(p_vec)
            sig_cnt = 0
            disagree_cnt = 0
            for bid, q_v in zip(eval_bids, q_vec):
                entry = multi_var_basins[bid][var_key]
                is_sig_v = bool(float(q_v) < 0.05)
                entry["q_fdr"] = round(float(q_v), 5)
                entry["significant"] = is_sig_v
                if is_sig_v:
                    sig_cnt += 1
                if entry["consensus"] == "METHODS_DISAGREE":
                    disagree_cnt += 1
            multi_var_summary[var_key] = {
                "basins_evaluated": len(eval_bids),
                "basins_significant": sig_cnt,
                "methods_disagree": disagree_cnt,
            }
        else:
            multi_var_summary[var_key] = {
                "basins_evaluated": 0,
                "basins_significant": 0,
                "methods_disagree": 0,
            }
    _write_json_atomic(
        OUTPUT_MULTI_VAR,
        {
            "variables": MULTI_VAR_META,
            "basins": multi_var_basins,
            "model_diagnostics": model_diagnostics,
        },
        compact=True,
    )

    # 6. Curated 8 dipole pairs correlation & honest classification
    dipoles_summary: list[dict[str, Any]] = []
    seen_pairs: set[tuple[str, str]] = set()
    for rec in raw_records:
        pid = rec.get("dipole_partner_id")
        if not pid or pid not in by_id:
            continue
        partner = by_id[pid]
        anom_a = rec["_detrended_anomalies"]
        anom_b = partner["_detrended_anomalies"]
        bst = _bretherton_pair_stats(anom_a, anom_b)
        r_val = float(bst["r"]) if bst["n_valid"] >= 12 else 0.0

        d_ab = abs(rec["theil_sen_slope"] - partner["theil_sen_slope"])
        inv_r = max(0.0, -r_val)
        div_term = min(1.0, d_ab / 3.5)
        dipole_strength = min(100.0, max(0.0, 50.0 * inv_r + 50.0 * div_term))
        opposite_signs = (rec["theil_sen_slope"] * partner["theil_sen_slope"]) < 0.0
        pair_type = "confirmed_dipole" if (opposite_signs and r_val <= -0.15) else "regional_contrast"

        rec["dipole_r"] = round(r_val, 4)
        rec["dipole_strength"] = round(dipole_strength, 1)
        rec["pair_type"] = pair_type

        pair_key = tuple(sorted((rec["id"], pid)))
        if pair_key not in seen_pairs:
            seen_pairs.add(pair_key)
            iaaft_cur = se.iaaft_surrogate_pair_test(anom_a, anom_b, n_surrogates=1000, seed=42)
            dipoles_summary.append({
                "system": rec["dipole_system"],
                "basin_a": rec["id"],
                "basin_b": pid,
                "upwind": rec["id"],
                "downwind": pid,
                "inverse_correlation_r": round(r_val, 4),
                "rho1_a": round(float(bst["rho1_a"]), 4),
                "rho1_b": round(float(bst["rho1_b"]), 4),
                "n_eff_r": round(float(bst["n_eff_r"]), 1),
                "p_eff_r": round(float(bst["p_eff_r"]), 6),
                "p_iaaft": round(float(iaaft_cur["p_iaaft"]), 6),
                "opposing_divergence": round(d_ab, 3),
                "dipole_strength": round(dipole_strength, 1),
                "pair_type": pair_type,
                "mechanism": rec["dipole_mechanism"],
            })

    # 6b. 215-basin Opposite-Trend Dipole Scanner
    auto_discovered_dipoles = _discover_opposite_trend_dipoles(
        raw_records, q_values, decimal_years, deseasonalized_by_id, enso, iod, nao, max_pairs=8
    )
    featured_confirmed_dipole = auto_discovered_dipoles[0] if auto_discovered_dipoles else None

    # 7. Build lightweight index features (without time_series)
    index_features: list[dict[str, Any]] = []
    flagship_features: list[dict[str, Any]] = []
    significant_count = 0
    inconclusive_count = 0
    consensus_counts = {"AGREE_SIGNIFICANT": 0, "AGREE_NOT_SIGNIFICANT": 0, "METHODS_DISAGREE": 0}
    jpl_csr_counts = {"AGREE": 0, "DIVERGE": 0}

    for rec, q_orig, q_val, q_seas, q_ols in zip(
        raw_records, q_orig_vals, q_values, q_seas_vals, q_ols_vals
    ):
        qf = float(q_val)
        is_sig = bool(qf < 0.05)
        if is_sig:
            significant_count += 1
        else:
            inconclusive_count += 1

        consensus_counts[rec["test_consensus"]] = consensus_counts.get(rec["test_consensus"], 0) + 1
        jpl_csr_counts[rec["jpl_csr_agreement"]] = jpl_csr_counts.get(rec["jpl_csr_agreement"], 0) + 1

        four_test = se.build_four_test_consensus(
            rec["_mk_orig"],
            rec["_mk_hr"],
            rec["_mk_seas"],
            rec["_ols_res"],
            float(q_orig),
            qf,
            float(q_seas),
            float(q_ols),
            rec["test_consensus"],
        )
        tri = rec["triangulation"]
        compact_triangulation = {
            "chi_hydro_evap_ratio": tri["chi_hydro_evap_ratio"],
            "seasonal_lag_months": tri["seasonal_lag_months"],
            "vegetation_resilience_score": tri["vegetation_resilience_score"],
            "buffer_collapsed": tri["buffer_collapsed"],
            "skeletal_storativity_s_sk": tri["skeletal_storativity_s_sk"],
            "compaction_rate_mm_yr": tri["compaction_rate_mm_yr"],
            "irreversible_subsidence": tri["irreversible_subsidence"],
        }

        index_props: dict[str, Any] = {
            "basin_id": rec["id"],
            "basin_name": rec["name"],
            "name": rec["name"],
            "continent": rec["continent"],
            "centroid": [round(float(rec["centroid"][0]), 2), round(float(rec["centroid"][1]), 2)],
            "area_sqkm": rec["area_sqkm"],
            "is_flagship": rec["is_flagship"],
            "is_control": rec["is_control"],
            "earth_classes": rec["earth_classes"],
            "theil_sen_slope": rec["theil_sen_slope"],
            "theil_sen_ci_low": rec["theil_sen_ci_low"],
            "theil_sen_ci_high": rec["theil_sen_ci_high"],
            "theil_sen_unit": "cm/yr",
            "block_boot_ci_low": rec["block_boot_ci_low"],
            "block_boot_ci_high": rec["block_boot_ci_high"],
            "source_dataset": "GRACE/GRACE-FO JPL RL06.3 CRI + CSR RL06.3",
            "mann_kendall_z": rec["mann_kendall_z"],
            "mann_kendall_s": rec["mann_kendall_s"],
            "mann_kendall_var_s": rec["mann_kendall_var_s"],
            "rho_1_autocorr": rec["rho_1_autocorr"],
            "n_star": rec["n_star"],
            "p_value_naive": rec["p_value_naive"],
            "p_value_raw": rec["p_value_corrected"],
            "p_value_corrected": rec["p_value_corrected"],
            "p_value_fdr": round(qf, 6),
            "test_consensus": rec["test_consensus"],
            "four_test_consensus": four_test,
            "significant": is_sig,
            "signal_to_noise_ratio": rec["signal_to_noise_ratio"],
            "csr_theil_sen_slope": rec["csr_theil_sen_slope"],
            "jpl_csr_slope_diff": rec["jpl_csr_slope_diff"],
            "jpl_csr_r": rec["jpl_csr_r"],
            "jpl_csr_agreement": rec["jpl_csr_agreement"],
            "precip_slope": rec["precip_slope"],
            "temp_slope": rec["temp_slope"],
            "soil_slope": rec["soil_slope"],
            "causal_attribution": rec["causal_attribution"],
            "anomaly_class": rec["anomaly_class"],
            "triangulation": compact_triangulation,
            "breakpoint_year": rec["breakpoint_year"],
            "time_of_emergence_year": rec["time_of_emergence_year"],
            "pettitt_p": rec["pettitt_p"],
            "is_significant_shift": rec["is_significant_shift"],
            "optimal_driver": rec["optimal_driver"],
            "driver_lag_months": rec["driver_lag_months"],
            "driver_r": rec["driver_r"],
        }
        if rec.get("dipole_partner_id"):
            index_props["dipole_partner_id"] = rec["dipole_partner_id"]
            index_props["dipole_system"] = rec["dipole_system"]
            index_props["dipole_r"] = rec.get("dipole_r")
            index_props["dipole_strength"] = rec.get("dipole_strength")
            index_props["pair_type"] = rec.get("pair_type")
            index_props["dipole_mechanism"] = rec["dipole_mechanism"]

        compact_bbox = [round(float(x), 2) for x in rec["bbox"]]
        index_feature = {
            "type": "Feature",
            "id": rec["id"],
            "bbox": compact_bbox,
            "geometry": {"type": "Polygon", "coordinates": [rec["polygon_compact"]]},
            "properties": index_props,
        }
        index_features.append(index_feature)

        if rec["is_flagship"]:
            flagship_props = {
                **index_props,
                "centroid": rec["centroid"],
                "bbox": rec["bbox"],
                "valid_months": rec["valid_months"],
                "missing_months": rec["missing_months"],
                "triangulation": tri,
                "area_km2": rec["area_sqkm"],
                "is_negative_control": rec["is_control"],
                "trend_category": rec["anomaly_class"],
                "sensor": "GRACE/GRACE-FO JPL RL06.3 CRI + CSR RL06.3 + MODIS MOD13Q1 + NASA POWER + VEDA",
                "variable": "Liquid Water Equivalent Thickness (lwe_thickness)",
                "unit": "cm/yr",
                "theil_sen_unit": "cm/yr",
                "period": [f"{START_YM}-01", f"{END_YM}-01"],
                "provenance": {
                    "source": "NASA JPL Tellus RL06.3 CRI + UT CSR RL06.3 Mascons + MODIS/VIIRS + NASA POWER + VEDA",
                    "processing_pipeline": "Stratum-4D Scientific Multi-Sensor Pipeline v3.0",
                    "temporal_range": f"{START_YM} to {END_YM}",
                    "series_path": f"/data/series/{rec['id']}.json",
                },
            }
            flagship_features.append({
                "type": "Feature",
                "id": rec["id"],
                "bbox": rec["bbox"],
                "geometry": {"type": "Polygon", "coordinates": [rec["polygon_3dec"]]},
                "properties": flagship_props,
            })

    index_collection = {
        "type": "FeatureCollection",
        "metadata": {
            "source": "NASA JPL Tellus RL06.3 CRI + UT CSR RL06.3 Mascons + MODIS/VIIRS + NASA POWER + VEDA",
            "processing_pipeline": "Stratum-4D Scientific Multi-Sensor Pipeline v3.0",
            "variable": "Liquid Water Equivalent Thickness (lwe_thickness)",
            "unit": "cm/year",
            "period": [f"{START_YM}-01", f"{END_YM}-01"],
            "series_template": "/data/series/{basin_id}.json",
        },
        "features": index_features,
    }
    _write_json_atomic(OUTPUT_INDEX, index_collection, compact=True)
    # Lightweight 30-basin fallback GeoJSON (no embedded time_series)
    _write_json_atomic(OUTPUT_GEOJSON, {"type": "FeatureCollection", "features": flagship_features}, compact=True)

    # 8. Case 08 Artifact Audit
    audit_payload = _compute_artifact_audit(
        catalog, jpl_series, csr_series, regular_times, dates, decimal_years, grace_paths
    )
    _write_json_atomic(OUTPUT_ARTIFACT_AUDIT, audit_payload)

    # 8b. Exact non-overlapping gridded JPL mascon mass ledger & spatial field significance
    print("[Ledger] Computing exact non-overlapping JPL mascon mass ledger & GMSL...", flush=True)
    global_mass_ledger = _compute_gridded_mass_ledger(grace_paths["jpl"], regular_times, decimal_years)
    field_significance = _compute_field_significance(raw_records, q_values)

    # 9. Summary metadata
    summary_payload = {
        "pipeline_version": "3.0-dual-grace-4test-consensus",
        "dataset": "GRACE/GRACE-FO JPL RL06.3 CRI + CSR RL06.3 + MODIS MOD13Q1 + NASA POWER + NASA VEDA",
        "variable": "Liquid Water Equivalent Thickness (lwe_thickness)",
        "unit": "cm/year",
        "temporal_range": [f"{START_YM}-01", f"{END_YM}-01"],
        "epochs_processed": n_times,
        "basins_total": len(index_features),
        "basins_flagship": len(flagship_features),
        "basins_significant": significant_count,
        "basins_inconclusive": inconclusive_count,
        "significance_rate_pct": round((significant_count / len(index_features)) * 100.0, 1),
        "fdr_threshold": 0.05,
        "consensus_counts": consensus_counts,
        "jpl_csr_agreement_counts": jpl_csr_counts,
        "multi_var_summary": multi_var_summary,
        "global_mass_ledger": global_mass_ledger,
        "field_significance": field_significance,
        "methodology": {
            "gap_handling": "Zero synthetic interpolation; missing GRACE months preserved as null",
            "decomposition": "12-month STL seasonal extraction applied only to finite observations",
            "trend_tests": [
                "Original Mann-Kendall (un-whitened)",
                "Hamed-Rao (1998) Modified Mann-Kendall Var*(S) (no double pre-whitening)",
                "Hirsch-Slack (1982) Seasonal Mann-Kendall",
                "OLS linear trend with AR(1) Bartlett effective sample size t-test",
            ],
            "slope_estimator": "Theil-Sen on real elapsed decimal years with Sen's CI + 500-draw moving-block bootstrap CI",
            "fdr_control": "Benjamini-Hochberg (1995) False Discovery Rate Control across 215 basins",
            "dual_grace_audit": "JPL RL06.3 CRI vs CSR RL06.3 cross-verification + Case 08 C20/C30 & gap-bias audit",
        },
        "dipoles_detected": dipoles_summary,
        "auto_discovered_dipoles": auto_discovered_dipoles,
        "featured_confirmed_dipole": featured_confirmed_dipole,
        "regime_shifts_detected": [
            {
                "basin_id": rec["id"],
                "name": rec["name"],
                "breakpoint_year": rec["breakpoint_year"],
                "pettitt_p": rec["pettitt_p"],
                "optimal_driver": rec["optimal_driver"],
                "driver_r": rec["driver_r"],
            }
            for rec in raw_records
            if rec["is_significant_shift"]
        ],
    }
    _write_json_atomic(OUTPUT_SUMMARY, summary_payload)

    elapsed = time.time() - t_pipeline_start
    idx_kb = OUTPUT_INDEX.stat().st_size / 1024.0
    print(
        f"\n=== Stratum-4D Pipeline v3.0 Complete in {elapsed:.1f}s ===\n"
        f"Basins: {len(index_features)} | Significant (FDR q<0.05): {significant_count} | "
        f"Consensus: {consensus_counts} | JPL/CSR: {jpl_csr_counts}\n"
        f"basins_index.json: {idx_kb:.1f} KB | series/*.json: {len(index_features)} files",
        flush=True,
    )


if __name__ == "__main__":
    main()
