"""
Zero-auth USGS NWIS monthly streamflow validation for Stratum-4D.
Fetches parameterCd=00060 (monthly mean discharge in cfs, converted to m^3/s)
for 6 US flagship gauges and correlates against GRACE deseasonalized TWS and VEDA runoff.
"""

from __future__ import annotations

import argparse
from collections import defaultdict
import json
import math
import os
from pathlib import Path
import subprocess
import sys
from typing import Any

import numpy as np
import pandas as pd
import requests

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import stats_engine as se  # noqa: E402

ROOT_DIR = PIPELINE_DIR.parent
CACHE_PATH = PIPELINE_DIR / ".cache" / "usgs" / "usgs_monthly_00060.rdb"
SERIES_DIR = ROOT_DIR / "public" / "data" / "series"
OUTPUT_PATH = ROOT_DIR / "public" / "data" / "usgs_validation.json"

CFS_TO_M3S = 0.0283168466
START_YM = "2002-04"
END_YM = "2026-09"

USGS_GAUGES: dict[str, dict[str, str]] = {
    "BASIN_CALIFORNIA_CV": {
        "site_no": "11447650",
        "station_name": "Sacramento River at Freeport, CA",
    },
    "BASIN_COLORADO": {
        "site_no": "09380000",
        "station_name": "Colorado River at Lees Ferry, AZ",
    },
    "BASIN_MISSISSIPPI_UPPER": {
        "site_no": "07010000",
        "station_name": "Mississippi River at St. Louis, MO",
    },
    "BASIN_MISSISSIPPI_LOWER": {
        "site_no": "07289000",
        "station_name": "Mississippi River at Vicksburg, MS",
    },
    "BASIN_COLUMBIA": {
        "site_no": "14105700",
        "station_name": "Columbia River at The Dalles, OR",
    },
    "BASIN_OHIO": {
        "site_no": "03611500",
        "station_name": "Ohio River at Metropolis, IL",
    },
}


def fetch_or_load_rdb(skip_fetch: bool = False) -> str:
    """Fetch USGS NWIS monthly RDB payload or load from local cache."""
    if CACHE_PATH.exists() and (skip_fetch or CACHE_PATH.stat().st_size > 1000):
        return CACHE_PATH.read_text(encoding="utf-8", errors="ignore")

    if skip_fetch:
        return ""

    sites_param = ",".join(meta["site_no"] for meta in USGS_GAUGES.values())
    url = (
        "https://waterservices.usgs.gov/nwis/stat/?format=rdb"
        f"&sites={sites_param}&statReportType=monthly&statTypeCd=mean&parameterCd=00060"
    )

    text = ""
    try:
        resp = requests.get(
            url,
            headers={"User-Agent": "Stratum4D-NASA-SpaceApps/3.0"},
            timeout=25,
        )
        if resp.status_code == 200 and len(resp.text) > 1000:
            text = resp.text
    except Exception:
        text = ""

    if not text:
        res = subprocess.run(
            ["curl.exe", "-sS", "--retry", "3", "--max-time", "25", url],
            capture_output=True,
            text=True,
            check=True,
        )
        text = res.stdout

    if len(text) <= 1000:
        raise RuntimeError("USGS NWIS returned an unexpectedly small RDB payload.")

    CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = CACHE_PATH.with_suffix(".rdb.tmp")
    tmp_path.write_text(text, encoding="utf-8")
    os.replace(tmp_path, CACHE_PATH)
    return text


def parse_usgs_rdb(rdb_text: str) -> dict[tuple[str, str], float]:
    """Parse USGS RDB text into (site_no, YYYY-MM) -> monthly mean discharge in m^3/s."""
    buckets: dict[tuple[str, str], list[float]] = defaultdict(list)
    header: list[str] | None = None
    skip_format_line = False
    idx_site = idx_year = idx_month = idx_val = -1

    for raw_line in rdb_text.splitlines():
        line = raw_line.rstrip("\r\n")
        if not line or line.startswith("#"):
            continue
        if header is None:
            header = line.split("\t")
            idx_site = header.index("site_no")
            idx_year = header.index("year_nu")
            idx_month = header.index("month_nu")
            idx_val = header.index("mean_va")
            skip_format_line = True
            continue
        if skip_format_line:
            skip_format_line = False
            continue

        parts = line.split("\t")
        if len(parts) <= max(idx_site, idx_year, idx_month, idx_val):
            continue
        site_no = parts[idx_site].strip()
        year_str = parts[idx_year].strip()
        month_str = parts[idx_month].strip()
        val_str = parts[idx_val].strip()
        if not site_no or not year_str or not month_str or not val_str:
            continue
        try:
            year = int(year_str)
            month = int(month_str)
            val_cfs = float(val_str)
        except ValueError:
            continue
        if not math.isfinite(val_cfs):
            continue
        ym = f"{year:04d}-{month:02d}"
        buckets[(site_no, ym)].append(val_cfs * CFS_TO_M3S)

    return {k: float(np.mean(v)) for k, v in buckets.items()}


def _deseasonalize_by_month(dates: list[str], arr: np.ndarray) -> np.ndarray:
    """Subtract calendar-month mean across finite observations without gap interpolation."""
    out = np.full(len(arr), np.nan, dtype=np.float64)
    months = np.array([int(d[5:7]) for d in dates], dtype=np.int32)
    for m in range(1, 13):
        sel = (months == m) & np.isfinite(arr)
        if np.any(sel):
            out[sel] = arr[sel] - float(np.mean(arr[sel]))
    return out


def _pearson_finite(a: np.ndarray, b: np.ndarray, min_pairs: int) -> float | None:
    mask = np.isfinite(a) & np.isfinite(b)
    if int(np.sum(mask)) < min_pairs:
        return None
    av = a[mask] - float(np.mean(a[mask]))
    bv = b[mask] - float(np.mean(b[mask]))
    denom = math.sqrt(float(np.dot(av, av)) * float(np.dot(bv, bv)))
    if denom <= 1e-12:
        return None
    return float(np.dot(av, bv) / denom)


def _best_lag_grace_corr(
    gauge_deseas: np.ndarray,
    grace_deseas: np.ndarray,
    max_lag: int = 6,
    min_pairs: int = 24,
) -> tuple[float | None, int | None]:
    """Compute optimal lag (0..max_lag months, gauge lags GRACE TWS) Pearson r."""
    n = len(gauge_deseas)
    best_r: float | None = None
    best_lag: int | None = None
    best_abs = -1.0

    for lag in range(0, max_lag + 1):
        if n - lag < min_pairs:
            continue
        grace_slice = grace_deseas[: n - lag]
        gauge_slice = gauge_deseas[lag:]
        r = _pearson_finite(grace_slice, gauge_slice, min_pairs=min_pairs)
        if r is not None and abs(r) > best_abs:
            best_abs = abs(r)
            best_r = r
            best_lag = lag

    if best_r is None:
        return None, None
    return round(best_r, 4), best_lag


def _default_dates() -> list[str]:
    return [t.strftime("%Y-%m") for t in pd.date_range(f"{START_YM}-01", f"{END_YM}-01", freq="MS")]


def _load_basin_series(basin_id: str) -> tuple[list[str], np.ndarray, np.ndarray]:
    series_path = SERIES_DIR / f"{basin_id}.json"
    if not series_path.exists():
        dates = _default_dates()
        nan_arr = np.full(len(dates), np.nan, dtype=np.float64)
        return dates, nan_arr, nan_arr.copy()

    payload = json.loads(series_path.read_text(encoding="utf-8"))
    dates = list(payload.get("dates") or _default_dates())
    deseas = np.array(
        [float(v) if v is not None else np.nan for v in payload.get("deseasonalized", [None] * len(dates))],
        dtype=np.float64,
    )
    runoff = np.array(
        [float(v) if v is not None else np.nan for v in payload.get("runoff", [None] * len(dates))],
        dtype=np.float64,
    )
    return dates, deseas, runoff


def _write_json_atomic(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    tmp_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
    os.replace(tmp_path, path)


def build_usgs_validation(skip_fetch: bool = False) -> dict[str, Any]:
    """Build public/data/usgs_validation.json from USGS NWIS monthly streamflow."""
    rdb_text = fetch_or_load_rdb(skip_fetch=skip_fetch)
    monthly_map = parse_usgs_rdb(rdb_text) if rdb_text else {}

    gauges_out: dict[str, Any] = {}
    for basin_id, meta in USGS_GAUGES.items():
        site_no = meta["site_no"]
        dates, grace_deseas, veda_runoff = _load_basin_series(basin_id)
        decimal_years = np.array(
            [int(d[:4]) + (int(d[5:7]) - 0.5) / 12.0 for d in dates],
            dtype=np.float64,
        )

        gauge_m3s = np.array(
            [monthly_map.get((site_no, d[:7]), np.nan) for d in dates],
            dtype=np.float64,
        )
        valid_mask = np.isfinite(gauge_m3s)
        valid_months = int(np.sum(valid_mask))

        # Include all finite monthly m^3/s values >= 2002-04 for the empirical FDC
        fdc_vals_list = [
            val for (s_no, ym), val in sorted(monthly_map.items())
            if s_no == site_no and ym >= START_YM and math.isfinite(val)
        ]
        fdc_vals = np.asarray(fdc_vals_list, dtype=np.float64)

        if valid_months >= 24:
            gauge_deseas = _deseasonalize_by_month(dates, gauge_m3s)
            ts = se.theil_sen_elapsed(decimal_years, gauge_deseas)
            hr = se.mann_kendall_hamed_rao(decimal_years, gauge_deseas)
            ols = se.ols_ar1_ttest(decimal_years, gauge_deseas)
            slope_m3s_yr = round(float(ts["slope"]), 3)
            p_hr = round(float(hr["p"]), 6)
            hr_z = round(float(hr["z"]), 4)
            ols_ar1_p = round(float(ols["p"]), 6)
            r_grace, lag_grace = _best_lag_grace_corr(gauge_deseas, grace_deseas, max_lag=6, min_pairs=24)
        else:
            slope_m3s_yr = None
            p_hr = None
            hr_z = None
            ols_ar1_p = None
            r_grace, lag_grace = None, None

        if len(fdc_vals) > 0:
            mean_m3s = round(float(np.mean(fdc_vals)), 3)
            q10_m3s = round(float(np.percentile(fdc_vals, 90.0)), 3)
            q50_m3s = round(float(np.percentile(fdc_vals, 50.0)), 3)
            q90_m3s = round(float(np.percentile(fdc_vals, 10.0)), 3)
            fdc_curve = [
                {
                    "p_exceed": round(float(p_ex), 2),
                    "discharge_m3s": round(float(np.percentile(fdc_vals, 100.0 - p_ex)), 3),
                }
                for p_ex in np.linspace(0.0, 100.0, 25)
            ]
        else:
            mean_m3s = None
            q10_m3s = None
            q50_m3s = None
            q90_m3s = None
            fdc_curve = []

        r_veda = _pearson_finite(gauge_m3s, veda_runoff, min_pairs=12)
        r_veda_out = round(r_veda, 4) if r_veda is not None else None

        gauges_out[basin_id] = {
            "site_no": site_no,
            "station_name": meta["station_name"],
            "unit": "m³/s",
            "valid_months": valid_months,
            "mean_m3s": mean_m3s,
            "theil_sen_slope_m3s_yr": slope_m3s_yr,
            "p_hr": p_hr,
            "hamed_rao_z": hr_z,
            "ols_ar1_p": ols_ar1_p,
            "q10_m3s": q10_m3s,
            "q50_m3s": q50_m3s,
            "q90_m3s": q90_m3s,
            "fdc_curve": fdc_curve,
            "r_grace": r_grace,
            "lag_grace_months": lag_grace,
            "r_veda_runoff": r_veda_out,
        }

    payload = {
        "source": "USGS NWIS Monthly Statistics (parameterCd=00060)",
        "unit": "m³/s",
        "gauges": gauges_out,
    }
    _write_json_atomic(OUTPUT_PATH, payload)
    print(f"[USGS] Exported {len(gauges_out)} gauge validation records to {OUTPUT_PATH}.", flush=True)
    return payload


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch and validate USGS NWIS monthly streamflow gauges.")
    parser.add_argument("--skip-fetch", action="store_true", help="Read cached RDB file without remote fetch.")
    args = parser.parse_args()
    build_usgs_validation(skip_fetch=args.skip_fetch)


if __name__ == "__main__":
    main()
