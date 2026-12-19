"""
Fetch real 16-day 250m MODIS MOD13Q1 v061 NDVI time series via NASA AppEEARS
bulk point task API (primary) with ORNL DAAC MODIS REST single-point fallback,
and aggregate into monthly YYYY-MM means.

Cache: pipeline/.cache/modis/modis_ndvi_{basin_id}.json
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import csv
import io
import json
import os
from pathlib import Path
import random
import sys
import time
from typing import Any

import numpy as np
import requests
from requests.adapters import HTTPAdapter

APPEEARS_BASE = "https://appeears.earthdatacloud.nasa.gov/api"
APPEEARS_PRODUCT = "MOD13Q1.061"
APPEEARS_LAYER = "_250m_16_days_NDVI"
APPEEARS_TASK_NAME = "stratum4d_modis_ndvi_v1"
APPEEARS_POLL_INTERVAL_S = 15
APPEEARS_TIMEOUT_S = 480  # 8 minutes before graceful flagship fallback

ORNL_MODIS_BASE = "https://modis.ornl.gov/rst/api/v1/MOD13Q1"
NDVI_BAND = "250m_16_days_NDVI"
DEFAULT_SCALE = 0.0001
VALID_RAW_MIN = -2000
VALID_RAW_MAX = 10000
VALID_NDVI_MIN = -0.2
VALID_NDVI_MAX = 1.0
DEFAULT_START_YM = "2002-04"
DEFAULT_END_YM = "2026-09"
MODIS_CHUNK_SIZE = 10
MODIS_MAX_WORKERS = 6

ROOT_DIR = Path(__file__).resolve().parent.parent
CACHE_DIR = Path(__file__).resolve().parent / ".cache" / "modis"
POLAR_SKIP_BASINS = {"BASIN_WEST_ANTARCTICA", "BASIN_EAST_ANTARCTICA"}


def load_dotenv(env_path: Path = ROOT_DIR / ".env") -> None:
    """Load key=value pairs from .env into os.environ without printing values."""
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        if key and not os.environ.get(key):
            os.environ[key] = value


def generate_month_range(start_ym: str = DEFAULT_START_YM, end_ym: str = DEFAULT_END_YM) -> list[str]:
    """Generate inclusive list of YYYY-MM strings from start_ym to end_ym."""
    sy, sm = int(start_ym[:4]), int(start_ym[5:7])
    ey, em = int(end_ym[:4]), int(end_ym[5:7])
    months: list[str] = []
    y, m = sy, sm
    while (y, m) <= (ey, em):
        months.append(f"{y:04d}-{m:02d}")
        m += 1
        if m > 12:
            m = 1
            y += 1
    return months


def _build_session(pool_size: int = 16) -> requests.Session:
    session = requests.Session()
    adapter = HTTPAdapter(pool_connections=pool_size, pool_maxsize=pool_size)
    session.mount("https://", adapter)
    session.headers.update({"User-Agent": "Stratum4D-NASA-SpaceApps/3.0"})
    return session


def _get_json_with_retry(
    session: requests.Session,
    url: str,
    params: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    timeout: int = 30,
    max_retries: int = 5,
) -> tuple[int, dict[str, Any] | None]:
    """Execute GET request with exponential backoff for transient errors/timeouts."""
    last_err: Exception | None = None
    for attempt in range(max_retries):
        try:
            resp = session.get(url, params=params, headers=headers, timeout=timeout)
            if resp.status_code == 200:
                return 200, resp.json()
            if resp.status_code in (400, 404):
                return resp.status_code, None
            if resp.status_code in (429, 500, 502, 503, 504):
                delay = min(30.0, 1.5 * (2**attempt) + random.uniform(0.0, 0.5))
                time.sleep(delay)
                continue
            return resp.status_code, None
        except (requests.RequestException, ValueError) as exc:
            last_err = exc
            delay = min(30.0, 1.5 * (2**attempt) + random.uniform(0.0, 0.5))
            time.sleep(delay)
    if last_err is not None:
        raise RuntimeError(f"MODIS request failed after {max_retries} attempts: {url} ({last_err})")
    raise RuntimeError(f"MODIS request failed after {max_retries} attempts: {url}")


def _write_json_atomic(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    os.replace(tmp_path, path)


def _align_output(
    basin_id: str,
    lon: float,
    lat: float,
    monthly: dict[str, float | None],
    dates: list[str],
    scale: float,
    status: str,
    source: str = "NASA AppEEARS MODIS MOD13Q1 v061",
) -> dict[str, Any]:
    aligned_values = [monthly.get(d[:7], None) for d in dates]
    valid_count = sum(1 for v in aligned_values if v is not None)
    return {
        "basin_id": basin_id,
        "lon": round(float(lon), 4),
        "lat": round(float(lat), 4),
        "source": source,
        "band": NDVI_BAND,
        "scale": scale,
        "status": status,
        "dates": list(dates),
        "values": aligned_values,
        "monthly": monthly,
        "valid_months": valid_count,
        "total_months": len(dates),
    }


def _is_polar(basin: dict[str, Any]) -> bool:
    bid = basin.get("id", "")
    if bid in POLAR_SKIP_BASINS or basin.get("continent") == "Antarctica":
        return True
    centroid = basin.get("centroid")
    if centroid and len(centroid) >= 2:
        return abs(float(centroid[1])) > 65.0
    poly = basin.get("polygon") or []
    if poly:
        lats = [float(pt[1]) for pt in poly]
        return abs(float(np.mean(lats))) > 65.0
    return False


def _basin_centroid(basin: dict[str, Any]) -> tuple[float, float]:
    centroid = basin.get("centroid")
    if centroid and len(centroid) >= 2:
        lon, lat = float(centroid[0]), float(centroid[1])
    else:
        poly_np = np.array(basin["polygon"], dtype=float)
        lon, lat = float(poly_np[:, 0].mean()), float(poly_np[:, 1].mean())
    if lon > 180.0:
        lon -= 360.0
    return round(lon, 4), round(lat, 4)


def _has_valid_cache(basin_id: str) -> dict[str, Any] | None:
    cache_file = CACHE_DIR / f"modis_ndvi_{basin_id}.json"
    if cache_file.exists() and cache_file.stat().st_size > 100:
        try:
            cached = json.loads(cache_file.read_text(encoding="utf-8"))
            if isinstance(cached, dict) and isinstance(cached.get("monthly"), dict):
                return cached
        except Exception:
            return None
    return None


def load_cached_modis_ndvi(
    basin_id: str,
    dates: list[str] | None = None,
) -> dict[str, Any] | None:
    """Load cached MODIS monthly NDVI aligned to `dates`, or return None if absent."""
    full_months = generate_month_range(DEFAULT_START_YM, DEFAULT_END_YM)
    target_dates = list(dates) if dates is not None else full_months
    cached = _has_valid_cache(basin_id)
    if cached is None:
        return None
    return _align_output(
        basin_id=basin_id,
        lon=float(cached.get("lon", 0.0)),
        lat=float(cached.get("lat", 0.0)),
        monthly=cached["monthly"],
        dates=target_dates,
        scale=float(cached.get("scale", DEFAULT_SCALE)),
        status=str(cached.get("status", "cached")),
        source=str(cached.get("source", "NASA AppEEARS MODIS MOD13Q1 v061")),
    )


def fetch_modis_ndvi_for_basin_ornl(
    basin_id: str,
    lon: float,
    lat: float,
    dates: list[str] | None = None,
    force_refresh: bool = False,
) -> dict[str, Any]:
    """
    Fetch (or load cached) monthly aggregated MODIS MOD13Q1 NDVI for a single basin centroid
    via the zero-auth ORNL DAAC MODIS REST API.
    """
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_file = CACHE_DIR / f"modis_ndvi_{basin_id}.json"
    full_months = generate_month_range(DEFAULT_START_YM, DEFAULT_END_YM)
    target_dates = list(dates) if dates is not None else full_months

    if not force_refresh:
        cached = load_cached_modis_ndvi(basin_id, target_dates)
        if cached is not None:
            return cached

    session = _build_session(pool_size=MODIS_MAX_WORKERS + 4)
    try:
        status_code, dates_payload = _get_json_with_retry(
            session,
            f"{ORNL_MODIS_BASE}/dates",
            params={"latitude": f"{lat:.4f}", "longitude": f"{lon:.4f}"},
            timeout=30,
        )

        if status_code in (400, 404) or not dates_payload or not dates_payload.get("dates"):
            empty_monthly = {ym: None for ym in full_months}
            payload = {
                "basin_id": basin_id,
                "lon": round(float(lon), 4),
                "lat": round(float(lat), 4),
                "source": "ORNL DAAC MODIS MOD13Q1 v061",
                "band": NDVI_BAND,
                "scale": DEFAULT_SCALE,
                "status": "no_modis_coverage",
                "valid_months": 0,
                "total_months": len(full_months),
                "monthly": empty_monthly,
            }
            _write_json_atomic(cache_file, payload)
            return _align_output(
                basin_id, lon, lat, empty_monthly, target_dates, DEFAULT_SCALE, "no_modis_coverage",
                source="ORNL DAAC MODIS MOD13Q1 v061",
            )

        avail_dates = [
            d for d in dates_payload["dates"]
            if DEFAULT_START_YM <= d.get("calendar_date", "")[:7] <= DEFAULT_END_YM
        ]
        chunks = [
            avail_dates[i : i + MODIS_CHUNK_SIZE]
            for i in range(0, len(avail_dates), MODIS_CHUNK_SIZE)
        ]

        monthly_buckets: dict[str, list[float]] = {}
        observed_scale = DEFAULT_SCALE
        failed_chunks = 0

        def _fetch_chunk(chunk: list[dict[str, str]]) -> tuple[float, list[tuple[str, float]]]:
            start_modis = chunk[0]["modis_date"]
            end_modis = chunk[-1]["modis_date"]
            code, sub_json = _get_json_with_retry(
                session,
                f"{ORNL_MODIS_BASE}/subset",
                params={
                    "latitude": f"{lat:.4f}",
                    "longitude": f"{lon:.4f}",
                    "band": NDVI_BAND,
                    "startDate": start_modis,
                    "endDate": end_modis,
                    "kmAboveBelow": 0,
                    "kmLeftRight": 0,
                },
                timeout=30,
            )
            if code != 200 or not sub_json:
                return DEFAULT_SCALE, []
            try:
                scale_val = float(sub_json.get("scale", DEFAULT_SCALE))
            except (TypeError, ValueError):
                scale_val = DEFAULT_SCALE
            if scale_val <= 0:
                scale_val = DEFAULT_SCALE

            extracted: list[tuple[str, float]] = []
            for entry in sub_json.get("subset", []):
                cal_date = entry.get("calendar_date", "")
                ym = cal_date[:7]
                if not ym:
                    continue
                for raw_val in entry.get("data", []):
                    if isinstance(raw_val, (int, float)) and VALID_RAW_MIN <= raw_val <= VALID_RAW_MAX:
                        extracted.append((ym, float(raw_val) * scale_val))
            return scale_val, extracted

        with ThreadPoolExecutor(max_workers=MODIS_MAX_WORKERS) as executor:
            futures = {executor.submit(_fetch_chunk, chunk): chunk for chunk in chunks}
            for fut in as_completed(futures):
                try:
                    chunk_scale, rows = fut.result()
                    observed_scale = chunk_scale
                    for ym, val in rows:
                        monthly_buckets.setdefault(ym, []).append(val)
                except Exception:
                    failed_chunks += 1

        monthly: dict[str, float | None] = {}
        for ym in full_months:
            vals = monthly_buckets.get(ym)
            if vals:
                monthly[ym] = round(float(np.mean(vals)), 6)
            else:
                monthly[ym] = None

        valid_months_count = sum(1 for v in monthly.values() if v is not None)
        status = "ok" if valid_months_count > 0 else "no_valid_ndvi_pixels"
        if failed_chunks > 0:
            status = f"{status}_partial_{failed_chunks}_failed_chunks"

        cache_payload = {
            "basin_id": basin_id,
            "lon": round(float(lon), 4),
            "lat": round(float(lat), 4),
            "source": "ORNL DAAC MODIS MOD13Q1 v061",
            "band": NDVI_BAND,
            "scale": observed_scale,
            "status": status,
            "raw_dates_count": len(avail_dates),
            "valid_months": valid_months_count,
            "total_months": len(full_months),
            "monthly": monthly,
        }
        _write_json_atomic(cache_file, cache_payload)
        return _align_output(
            basin_id, lon, lat, monthly, target_dates, observed_scale, status,
            source="ORNL DAAC MODIS MOD13Q1 v061",
        )
    finally:
        session.close()


# Alias preserving backward compatibility
fetch_modis_ndvi_for_basin = fetch_modis_ndvi_for_basin_ornl


def _appeears_login(session: requests.Session, username: str, password: str) -> str:
    resp = session.post(f"{APPEEARS_BASE}/login", auth=(username, password), timeout=30)
    if resp.status_code != 200:
        raise RuntimeError(f"AppEEARS login failed with HTTP {resp.status_code}")
    payload = resp.json()
    token = payload.get("token")
    if not token:
        raise RuntimeError("AppEEARS login response missing bearer token")
    return str(token)


def _find_ndvi_column(fieldnames: list[str]) -> str | None:
    for col in fieldnames:
        if col == APPEEARS_LAYER or col.endswith(APPEEARS_LAYER):
            if "Quality" not in col:
                return col
    for col in fieldnames:
        if "NDVI" in col and "Quality" not in col:
            return col
    return None


def _parse_appeears_csv_to_cache(
    csv_path: Path,
    coord_map: dict[str, tuple[float, float]],
    full_months: list[str],
) -> list[str]:
    """
    Parse AppEEARS point results CSV, detect NDVI scale automatically,
    aggregate to YYYY-MM means, and write per-basin JSON caches.
    Returns list of basin_ids written.
    """
    raw_rows: list[tuple[str, str, float]] = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames:
            raise RuntimeError(f"AppEEARS CSV has no header: {csv_path}")
        ndvi_col = _find_ndvi_column(list(reader.fieldnames))
        id_col = next((c for c in reader.fieldnames if c.strip().lower() == "id"), "ID")
        date_col = next((c for c in reader.fieldnames if c.strip().lower() == "date"), "Date")
        if ndvi_col is None:
            raise RuntimeError(f"NDVI column not found in AppEEARS CSV columns: {reader.fieldnames}")

        for row in reader:
            bid = (row.get(id_col) or "").strip()
            date_str = (row.get(date_col) or "").strip()
            val_str = (row.get(ndvi_col) or "").strip()
            if not bid or len(date_str) < 7 or not val_str:
                continue
            try:
                val = float(val_str)
            except ValueError:
                continue
            if not np.isfinite(val):
                continue
            raw_rows.append((bid, date_str[:7], val))

    if not raw_rows:
        raise RuntimeError("AppEEARS CSV yielded zero numeric NDVI rows")

    # Detect scale automatically: if max abs > 2.0 (ignoring extreme fill values), multiply by 0.0001
    finite_vals = [abs(v) for _, _, v in raw_rows if abs(v) <= 10000.0]
    max_abs = max(finite_vals) if finite_vals else 0.0
    scale_factor = 0.0001 if max_abs > 2.0 else 1.0

    buckets: dict[str, dict[str, list[float]]] = {bid: {} for bid in coord_map}
    raw_counts: dict[str, int] = {bid: 0 for bid in coord_map}

    for bid, ym, raw_v in raw_rows:
        if bid not in buckets:
            continue
        raw_counts[bid] += 1
        scaled_v = raw_v * scale_factor
        if VALID_NDVI_MIN <= scaled_v <= VALID_NDVI_MAX:
            buckets[bid].setdefault(ym, []).append(scaled_v)

    written: list[str] = []
    for bid, (lon, lat) in coord_map.items():
        bm = buckets[bid]
        monthly: dict[str, float | None] = {}
        for ym in full_months:
            vals = bm.get(ym)
            monthly[ym] = round(float(np.mean(vals)), 6) if vals else None
        valid_months = sum(1 for v in monthly.values() if v is not None)
        status = "ok" if valid_months > 0 else "no_valid_ndvi_pixels"
        payload = {
            "basin_id": bid,
            "lon": lon,
            "lat": lat,
            "source": "NASA AppEEARS MODIS MOD13Q1 v061",
            "band": NDVI_BAND,
            "scale": scale_factor,
            "status": status,
            "raw_dates_count": raw_counts[bid],
            "valid_months": valid_months,
            "total_months": len(full_months),
            "monthly": monthly,
        }
        _write_json_atomic(CACHE_DIR / f"modis_ndvi_{bid}.json", payload)
        written.append(bid)

    return written


def run_appeears_bulk(
    jobs: list[tuple[str, float, float, bool]],
    poll_interval_s: int = APPEEARS_POLL_INTERVAL_S,
    timeout_s: int = APPEEARS_TIMEOUT_S,
    resume_task_id: str | None = None,
) -> tuple[bool, list[str]]:
    """
    Submit (or resume) one bulk AppEEARS point task for up to 1000 coordinates, poll until done,
    download MOD13Q1-061-results.csv, and populate per-basin JSON caches.
    Returns (success, populated_basin_ids).
    """
    load_dotenv()
    username = os.environ.get("EARTHDATA_USERNAME", "").strip()
    password = os.environ.get("EARTHDATA_PASSWORD", "").strip()
    if not username or not password:
        print("[AppEEARS] Earthdata credentials unavailable; using ORNL fallback.", flush=True)
        return False, []

    full_months = generate_month_range(DEFAULT_START_YM, DEFAULT_END_YM)
    coord_map: dict[str, tuple[float, float]] = {}
    coordinates_payload: list[dict[str, Any]] = []
    for bid, lon, lat, _is_flagship in jobs[:1000]:
        coord_map[bid] = (lon, lat)
        coordinates_payload.append({"id": bid, "latitude": lat, "longitude": lon})

    task_body = {
        "task_type": "point",
        "task_name": APPEEARS_TASK_NAME,
        "params": {
            "dates": [{"startDate": "04-01-2002", "endDate": "09-30-2026"}],
            "layers": [{"product": APPEEARS_PRODUCT, "layer": APPEEARS_LAYER}],
            "coordinates": coordinates_payload,
        },
    }

    session = _build_session(pool_size=8)
    try:
        token = _appeears_login(session, username, password)
        auth_headers = {"Authorization": f"Bearer {token}"}

        if resume_task_id:
            task_id = resume_task_id
            print(f"[AppEEARS] Resuming bulk point task {task_id} for {len(coordinates_payload)} coordinates.", flush=True)
        else:
            resp = session.post(f"{APPEEARS_BASE}/task", json=task_body, headers=auth_headers, timeout=60)
            if resp.status_code not in (200, 202):
                raise RuntimeError(f"AppEEARS task submission failed: HTTP {resp.status_code} - {resp.text[:300]}")
            task_info = resp.json()
            task_id = task_info.get("task_id")
            if not task_id:
                raise RuntimeError(f"AppEEARS task submission missing task_id: {task_info}")

            print(f"[AppEEARS] Submitted bulk point task {task_id} for {len(coordinates_payload)} coordinates.", flush=True)
            CACHE_DIR.mkdir(parents=True, exist_ok=True)
            _write_json_atomic(
                CACHE_DIR / "appeears_last_task.json",
                {"task_id": task_id, "task_name": APPEEARS_TASK_NAME, "count": len(coordinates_payload)},
            )

        t_start = time.monotonic()
        last_status = ""
        while True:
            elapsed = time.monotonic() - t_start
            if elapsed > timeout_s:
                print(f"[AppEEARS] Task {task_id} exceeded {timeout_s}s timeout (last status={last_status}); falling back.", flush=True)
                return False, []

            code, status_json = _get_json_with_retry(
                session,
                f"{APPEEARS_BASE}/task/{task_id}",
                headers=auth_headers,
                timeout=30,
            )
            if code != 200 or not status_json:
                time.sleep(poll_interval_s)
                continue

            status = str(status_json.get("status", "unknown")).lower()
            if status != last_status or int(elapsed) % 60 < poll_interval_s:
                print(f"[AppEEARS] Task {task_id} status={status} ({elapsed:.0f}s elapsed)", flush=True)
                last_status = status

            if status == "done":
                break
            if status in ("error", "expired", "failed"):
                raise RuntimeError(f"AppEEARS task {task_id} ended with status={status}: {status_json}")
            time.sleep(poll_interval_s)

        code, bundle_json = _get_json_with_retry(
            session,
            f"{APPEEARS_BASE}/bundle/{task_id}",
            headers=auth_headers,
            timeout=60,
        )
        if code != 200 or not bundle_json:
            raise RuntimeError(f"Failed fetching AppEEARS bundle for task {task_id}")

        files = bundle_json.get("files", [])
        csv_file_meta = next(
            (
                f for f in files
                if str(f.get("file_name", "")).endswith("MOD13Q1-061-results.csv")
                or (str(f.get("file_type", "")).lower() == "csv" and "results" in str(f.get("file_name", "")).lower())
            ),
            None,
        )
        if csv_file_meta is None:
            raise RuntimeError(f"MOD13Q1-061-results.csv not found in AppEEARS bundle: {[f.get('file_name') for f in files]}")

        file_id = csv_file_meta["file_id"]
        file_name = Path(str(csv_file_meta["file_name"])).name
        dest_csv = CACHE_DIR / file_name
        tmp_csv = dest_csv.with_suffix(".csv.part")

        print(f"[AppEEARS] Downloading {file_name} (file_id={file_id})...", flush=True)
        with session.get(
            f"{APPEEARS_BASE}/bundle/{task_id}/{file_id}",
            headers=auth_headers,
            stream=True,
            timeout=(30, 180),
        ) as dl_resp:
            dl_resp.raise_for_status()
            with tmp_csv.open("wb") as out_f:
                for chunk in dl_resp.iter_content(chunk_size=262_144):
                    if chunk:
                        out_f.write(chunk)
        os.replace(tmp_csv, dest_csv)

        written = _parse_appeears_csv_to_cache(dest_csv, coord_map, full_months)
        print(f"[AppEEARS] Parsed {dest_csv.name} -> cached {len(written)} basin JSONs.", flush=True)
        return True, written
    except Exception as exc:
        print(f"[AppEEARS ERROR] {exc}", flush=True)
        return False, []
    finally:
        session.close()


def run_viirs_vnp13c2_fallback(
    jobs: list[tuple[str, float, float, bool]],
    max_workers: int = 8,
) -> list[str]:
    """
    Fallback when AppEEARS bulk task times out or fails:
    Stream real NASA VIIRS VNP13C2.002 monthly 0.05-deg CMG HDF5 granules in memory
    via earthaccess + h5py and extract 3x3-neighborhood mean NDVI around each basin centroid.
    """
    import earthaccess
    import h5py

    load_dotenv()
    auth = earthaccess.login(strategy="environment")
    if not getattr(auth, "authenticated", False):
        print("[VIIRS VNP13C2] Earthdata authentication failed; cannot run VIIRS fallback.", flush=True)
        return []

    granules = earthaccess.search_data(
        short_name="VNP13C2",
        temporal=(f"{DEFAULT_START_YM}-01", "2026-09-30"),
    )
    if not granules:
        print("[VIIRS VNP13C2] No granules found.", flush=True)
        return []

    granule_tasks: list[tuple[str, str]] = []
    seen_yms: set[str] = set()
    for g in granules:
        beg = g["umm"]["TemporalExtent"]["RangeDateTime"]["BeginningDateTime"]
        ym = str(beg)[:7]
        if ym in seen_yms or not ("2012-01" <= ym <= DEFAULT_END_YM):
            continue
        links = g.data_links()
        if links:
            seen_yms.add(ym)
            granule_tasks.append((ym, links[0]))

    full_months = generate_month_range(DEFAULT_START_YM, DEFAULT_END_YM)
    coord_map: dict[str, tuple[float, float, int, int]] = {}
    for bid, lon, lat, _ in jobs:
        row = max(0, min(3599, int((90.0 - lat) * 20.0)))
        col = max(0, min(7199, int((lon + 180.0) * 20.0)))
        coord_map[bid] = (lon, lat, row, col)

    session = earthaccess.get_requests_https_session()
    monthly_by_basin: dict[str, dict[str, float | None]] = {
        bid: {ym: None for ym in full_months} for bid in coord_map
    }
    ds_path = "HDFEOS/GRIDS/VIIRS_Grid_monthly_VI_CMG/Data Fields/CMG 0.05 Deg monthly NDVI"

    def _fetch_month(ym: str, url: str) -> tuple[str, dict[str, float | None]]:
        for attempt in range(3):
            try:
                resp = session.get(url, timeout=60)
                if resp.status_code != 200:
                    time.sleep(1.5 * (2**attempt))
                    continue
                with h5py.File(io.BytesIO(resp.content), "r") as hf:
                    arr = hf[ds_path][:]
                out_month: dict[str, float | None] = {}
                for bid, (_lon, _lat, r, c) in coord_map.items():
                    r0, r1 = max(0, r - 1), min(3600, r + 2)
                    c0, c1 = max(0, c - 1), min(7200, c + 2)
                    patch = arr[r0:r1, c0:c1].astype(np.float64) * 0.0001
                    valid = patch[(patch >= VALID_NDVI_MIN) & (patch <= VALID_NDVI_MAX)]
                    if valid.size > 0:
                        out_month[bid] = round(float(np.mean(valid)), 6)
                return ym, out_month
            except Exception:
                time.sleep(1.5 * (2**attempt))
        return ym, {}

    print(
        f"[VIIRS VNP13C2] Extracting {len(granule_tasks)} monthly CMG granules across {len(coord_map)} basins (workers={max_workers})...",
        flush=True,
    )
    completed = 0
    try:
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futs = {pool.submit(_fetch_month, ym, url): ym for ym, url in granule_tasks}
            for fut in as_completed(futs):
                ym, month_vals = fut.result()
                completed += 1
                for bid, val in month_vals.items():
                    monthly_by_basin[bid][ym] = val
                if completed % 30 == 0 or completed == len(granule_tasks):
                    print(f"[VIIRS VNP13C2] {completed}/{len(granule_tasks)} months extracted", flush=True)
    finally:
        session.close()

    written: list[str] = []
    for bid, (lon, lat, _r, _c) in coord_map.items():
        monthly = monthly_by_basin[bid]
        valid_months = sum(1 for v in monthly.values() if v is not None)
        status = "ok" if valid_months > 0 else "no_valid_ndvi_pixels"
        payload = {
            "basin_id": bid,
            "lon": lon,
            "lat": lat,
            "source": "NASA VIIRS VNP13C2 v002 (AppEEARS fallback)",
            "band": "CMG 0.05 Deg monthly NDVI",
            "scale": DEFAULT_SCALE,
            "status": status,
            "raw_dates_count": len(granule_tasks),
            "valid_months": valid_months,
            "total_months": len(full_months),
            "monthly": monthly,
        }
        _write_json_atomic(CACHE_DIR / f"modis_ndvi_{bid}.json", payload)
        written.append(bid)
    print(f"[VIIRS VNP13C2] Cached {len(written)} basin NDVI JSONs.", flush=True)
    return written


def _load_catalog() -> list[dict[str, Any]]:
    pipeline_dir = Path(__file__).resolve().parent
    if str(pipeline_dir) not in sys.path:
        sys.path.insert(0, str(pipeline_dir))
    import fetch_hydrobasins  # type: ignore

    return fetch_hydrobasins.load_or_build_catalog()


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch and cache MODIS MOD13Q1 monthly NDVI via NASA AppEEARS bulk task (ORNL fallback).")
    parser.add_argument("--basins", nargs="*", help="Optional subset of basin IDs to fetch.")
    parser.add_argument("--parallel-basins", type=int, default=2, help="Number of basins to fetch concurrently during ORNL fallback.")
    parser.add_argument("--force", action="store_true", help="Force re-download even if cache exists.")
    parser.add_argument("--ornl-only", action="store_true", help="Skip AppEEARS bulk mode and use ORNL single-point fallback.")
    parser.add_argument("--viirs-fallback", action="store_true", help="Run NASA VIIRS VNP13C2 fallback directly for uncached basins.")
    parser.add_argument("--timeout", type=int, default=APPEEARS_TIMEOUT_S, help="AppEEARS polling timeout in seconds.")
    parser.add_argument("--resume-task", type=str, default=None, help="Resume an existing AppEEARS task_id.")
    args = parser.parse_args()

    catalog = _load_catalog()
    target_set = set(args.basins) if args.basins else None

    uncached_jobs: list[tuple[str, float, float, bool]] = []
    cached_count = 0
    polar_skipped: list[str] = []

    # Prioritize flagship basins first, then HydroBASINS
    ordered_catalog = sorted(catalog, key=lambda b: (not bool(b.get("is_flagship")), str(b.get("id", ""))))
    for basin in ordered_catalog:
        bid = str(basin["id"])
        if target_set is not None and bid not in target_set:
            continue
        if _is_polar(basin):
            polar_skipped.append(bid)
            continue
        if not args.force and _has_valid_cache(bid) is not None:
            cached_count += 1
            continue
        lon, lat = _basin_centroid(basin)
        uncached_jobs.append((bid, lon, lat, bool(basin.get("is_flagship", False))))

    print(
        f"MODIS MOD13Q1 fetch starting: {len(uncached_jobs)} uncached non-polar basins "
        f"(already cached={cached_count}, skipped polar={len(polar_skipped)}).",
        flush=True,
    )
    if not uncached_jobs:
        print("All non-polar target basins already cached.", flush=True)
        return

    t_start = time.time()
    appeears_ok = False
    if not args.ornl_only and not args.viirs_fallback:
        appeears_ok, _ = run_appeears_bulk(uncached_jobs, timeout_s=args.timeout, resume_task_id=args.resume_task)

    if not appeears_ok and not args.ornl_only:
        run_viirs_vnp13c2_fallback(uncached_jobs)

    if not appeears_ok:
        # Graceful fallback: fetch any remaining uncached flagship basins politely via ORNL REST
        remaining_flagships = [
            (bid, lon, lat)
            for bid, lon, lat, is_flagship in uncached_jobs
            if is_flagship and (args.force or _has_valid_cache(bid) is None)
        ]
        if target_set is not None and not remaining_flagships:
            remaining_flagships = [
                (bid, lon, lat)
                for bid, lon, lat, _ in uncached_jobs
                if args.force or _has_valid_cache(bid) is None
            ]
        print(
            f"[Fallback] Running polite ORNL single-point REST for {len(remaining_flagships)} remaining flagship basins...",
            flush=True,
        )
        with ThreadPoolExecutor(max_workers=max(1, args.parallel_basins)) as pool:
            fut_map = {
                pool.submit(fetch_modis_ndvi_for_basin_ornl, bid, lon, lat, None, args.force): bid
                for bid, lon, lat in remaining_flagships
            }
            for idx, fut in enumerate(as_completed(fut_map), start=1):
                bid = fut_map[fut]
                res = fut.result()
                print(
                    f"[ORNL {idx:02d}/{len(remaining_flagships)}] {bid}: "
                    f"valid={res['valid_months']}/{res['total_months']} status={res['status']}",
                    flush=True,
                )

    elapsed = time.time() - t_start
    print(f"MODIS MOD13Q1 fetch pipeline finished in {elapsed:.1f}s.", flush=True)


if __name__ == "__main__":
    main()
