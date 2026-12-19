"""
Fetch real NASA VEDA STAC + Raster Statistics telemetry for basins:
  - no2-monthly (monthly OMI tropospheric NO2 COG; cached raw in molecules/cm2,
    divided by 1e15 once in pipeline/process_basins.py so --skip-fetch never double-divides)
  - lis-global-da-qs (surface runoff, kg m-2 s-1 -> mm/month via * 86400 * 30.4375)
  - lis-global-da-evap (evapotranspiration, kg m-2 s-1 -> mm/month via * 86400 * 30.4375)

Caches:
  - STAC item catalogs: pipeline/.cache/veda/items_{cid}.json
  - Basin statistics:  pipeline/.cache/veda/veda_{basin_id}.json
"""

from __future__ import annotations

import argparse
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

import requests
from requests.adapters import HTTPAdapter

VEDA_STAC_BASE = "https://openveda.cloud/api/stac"
VEDA_RASTER_BASE = "https://openveda.cloud/api/raster"
SECONDS_PER_MONTH = 86400.0 * 30.4375
VEDA_MAX_WORKERS = 10

COLLECTIONS: dict[str, dict[str, Any]] = {
    # Stored raw in molecules/cm2 to match existing pipeline/.cache/veda/*.json files;
    # process_basins._load_veda_series converts to 1e15 molec/cm2 once on load.
    "no2-monthly": {"scale": 1.0, "unit": "molecules/cm2"},
    "lis-global-da-qs": {"scale": SECONDS_PER_MONTH, "unit": "mm/month"},
    "lis-global-da-evap": {"scale": SECONDS_PER_MONTH, "unit": "mm/month"},
}

FLAGSHIP_FULL_MONTHLY_BASINS = {
    "BASIN_CALIFORNIA_CV",
    "BASIN_AMAZON_LOWER",
    "BASIN_INDUS",
    "BASIN_CASPIAN",
}

CACHE_DIR = Path(__file__).resolve().parent / ".cache" / "veda"


def _build_session(pool_size: int = 16) -> requests.Session:
    session = requests.Session()
    adapter = HTTPAdapter(pool_connections=pool_size, pool_maxsize=pool_size)
    session.mount("https://", adapter)
    session.headers.update({"User-Agent": "Stratum4D-NASA-SpaceApps/2.2"})
    return session


def _write_json_atomic(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    os.replace(tmp_path, path)


def _extract_item_date(feature: dict[str, Any]) -> str | None:
    props = feature.get("properties") or {}
    dt = props.get("datetime") or props.get("start_datetime") or props.get("end_datetime")
    if isinstance(dt, str) and len(dt) >= 10 and re.match(r"^\d{4}-\d{2}-\d{2}", dt):
        return dt[:10]
    item_id = str(feature.get("id", ""))
    m_ymd = re.search(r"(20\d{2}|19\d{2})(\d{2})(\d{2})", item_id)
    if m_ymd:
        return f"{m_ymd.group(1)}-{m_ymd.group(2)}-{m_ymd.group(3)}"
    m_ym = re.search(r"(20\d{2}|19\d{2})(\d{2})", item_id)
    if m_ym:
        return f"{m_ym.group(1)}-{m_ym.group(2)}-15"
    return None


def load_or_fetch_collection_items(
    cid: str,
    force_refresh: bool = False,
    session: requests.Session | None = None,
) -> dict[str, str]:
    """
    Inspect `/api/stac/collections/{cid}/items?limit=500` following pagination `next`
    links and cache the sorted `(YYYY-MM, item_id)` map in `items_{cid}.json`.
    For daily collections (e.g., LIS), selects the representative item closest to the 15th
    of each month.
    """
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_file = CACHE_DIR / f"items_{cid}.json"

    if not force_refresh and cache_file.exists() and cache_file.stat().st_size > 100:
        try:
            cached = json.loads(cache_file.read_text(encoding="utf-8"))
            if isinstance(cached, dict) and isinstance(cached.get("map"), dict) and cached["map"]:
                return cached["map"]
        except Exception:
            pass

    own_session = session is None
    sess = session or _build_session(pool_size=4)
    try:
        url: str | None = f"{VEDA_STAC_BASE}/collections/{cid}/items?limit=500"
        total_items = 0
        # Map YYYY-MM -> (distance_from_day_15, date_str, item_id)
        best_per_month: dict[str, tuple[int, str, str]] = {}

        while url:
            resp = sess.get(url, timeout=45)
            resp.raise_for_status()
            data = resp.json()
            features = data.get("features", [])
            total_items += len(features)

            for feat in features:
                item_id = feat.get("id")
                date_str = _extract_item_date(feat)
                if not item_id or not date_str:
                    continue
                ym = date_str[:7]
                day = int(date_str[8:10]) if len(date_str) >= 10 else 15
                dist = abs(day - 15)
                prev = best_per_month.get(ym)
                if prev is None or dist < prev[0]:
                    best_per_month[ym] = (dist, date_str, item_id)

            next_links = [
                lnk["href"]
                for lnk in data.get("links", [])
                if lnk.get("rel") == "next" and lnk.get("href")
            ]
            url = next_links[0] if next_links else None

        sorted_items = sorted((ym, vals[2]) for ym, vals in best_per_month.items())
        ym_map = {ym: iid for ym, iid in sorted_items}
        payload = {
            "collection": cid,
            "total_stac_items": total_items,
            "monthly_count": len(sorted_items),
            "start_ym": sorted_items[0][0] if sorted_items else None,
            "end_ym": sorted_items[-1][0] if sorted_items else None,
            "items": [{"ym": ym, "item_id": iid} for ym, iid in sorted_items],
            "map": ym_map,
        }
        _write_json_atomic(cache_file, payload)
        return ym_map
    finally:
        if own_session:
            sess.close()


def _to_geojson_feature(polygon: list[list[float]]) -> dict[str, Any]:
    ring = [list(pt) for pt in polygon]
    if ring and ring[0] != ring[-1]:
        ring.append(ring[0])
    return {
        "type": "Feature",
        "geometry": {"type": "Polygon", "coordinates": [ring]},
        "properties": {},
    }


def _polygon_max_lat(polygon: list[list[float]]) -> float:
    return max(float(pt[1]) for pt in polygon)


def _post_item_stat(
    session: requests.Session,
    cid: str,
    item_id: str,
    feature: dict[str, Any],
    scale: float,
    max_retries: int = 4,
) -> float | None:
    url = f"{VEDA_RASTER_BASE}/collections/{cid}/items/{item_id}/statistics?assets=cog_default"
    for attempt in range(max_retries):
        try:
            resp = session.post(url, json=feature, timeout=30)
            if resp.status_code == 200:
                body = resp.json()
                mean_val = (
                    body.get("properties", {})
                    .get("statistics", {})
                    .get("cog_default_b1", {})
                    .get("mean")
                )
                if mean_val is None:
                    return None
                val = float(mean_val) * scale
                if math.isnan(val) or math.isinf(val):
                    return None
                return val
            if resp.status_code in (400, 404, 422):
                return None
            if resp.status_code in (429, 500, 502, 503, 504):
                time.sleep(min(20.0, 0.75 * (2**attempt) + random.uniform(0.0, 0.3)))
                continue
            return None
        except (requests.RequestException, ValueError, TypeError):
            time.sleep(min(20.0, 0.75 * (2**attempt) + random.uniform(0.0, 0.3)))
    return None


def fetch_veda_for_basin(
    basin_id: str,
    polygon: list[list[float]],
    dates: list[str] | None = None,
    items_by_collection: dict[str, dict[str, str]] | None = None,
    force_refresh: bool = False,
) -> dict[str, Any]:
    """
    Fetch (or load cached) monthly VEDA statistics for a basin polygon across
    `no2-monthly`, `lis-global-da-qs`, and `lis-global-da-evap`.

    Missing, out-of-extent, or unqueried months are stored as `None`.
    """
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_file = CACHE_DIR / f"veda_{basin_id}.json"

    catalog = items_by_collection
    if catalog is None:
        catalog = {cid: load_or_fetch_collection_items(cid) for cid in COLLECTIONS}

    if dates is None:
        all_yms = sorted({ym for mp in catalog.values() for ym in mp.keys()})
        target_dates = all_yms
    else:
        target_dates = list(dates)

    target_yms = sorted({d[:7] for d in target_dates})

    existing_collections: dict[str, dict[str, float | None]] = {cid: {} for cid in COLLECTIONS}
    if not force_refresh and cache_file.exists() and cache_file.stat().st_size > 50:
        try:
            cached = json.loads(cache_file.read_text(encoding="utf-8"))
            if isinstance(cached, dict) and isinstance(cached.get("collections"), dict):
                for cid in COLLECTIONS:
                    if isinstance(cached["collections"].get(cid), dict):
                        existing_collections[cid] = dict(cached["collections"][cid])
        except Exception:
            pass

    max_lat = _polygon_max_lat(polygon)
    # LIS global domain ends at -59.98 deg latitude; polar basins strictly below -60 have 0 pixels.
    lis_in_domain = max_lat >= -60.0

    tasks: list[tuple[str, str, str, float]] = []
    for cid, meta in COLLECTIONS.items():
        if cid.startswith("lis-") and not lis_in_domain:
            for ym in target_yms:
                existing_collections[cid].setdefault(ym, None)
            continue
        ym_map = catalog[cid]
        for ym in target_yms:
            if ym in existing_collections[cid]:
                continue
            item_id = ym_map.get(ym)
            if item_id is None:
                continue
            tasks.append((cid, ym, item_id, float(meta["scale"])))

    if tasks:
        feature = _to_geojson_feature(polygon)
        session = _build_session(pool_size=VEDA_MAX_WORKERS + 4)
        try:
            with ThreadPoolExecutor(max_workers=VEDA_MAX_WORKERS) as executor:
                fut_map = {
                    executor.submit(_post_item_stat, session, cid, iid, feature, scale): (cid, ym)
                    for cid, ym, iid, scale in tasks
                }
                for fut in as_completed(fut_map):
                    cid, ym = fut_map[fut]
                    existing_collections[cid][ym] = fut.result()
        finally:
            session.close()

        sorted_collections = {
            cid: {k: existing_collections[cid][k] for k in sorted(existing_collections[cid].keys())}
            for cid in COLLECTIONS
        }
        cache_payload = {
            "basin_id": basin_id,
            "source": "NASA VEDA STAC + TiTiler Raster Statistics API",
            "units": {cid: meta["unit"] for cid, meta in COLLECTIONS.items()},
            "queried_months": {cid: len(sorted_collections[cid]) for cid in COLLECTIONS},
            "valid_months": {
                cid: sum(1 for v in sorted_collections[cid].values() if v is not None)
                for cid in COLLECTIONS
            },
            "collections": sorted_collections,
        }
        _write_json_atomic(cache_file, cache_payload)
        existing_collections = sorted_collections

    aligned_series = {
        cid: [existing_collections[cid].get(d[:7], None) for d in target_dates]
        for cid in COLLECTIONS
    }
    valid_counts = {
        cid: sum(1 for v in aligned_series[cid] if v is not None)
        for cid in COLLECTIONS
    }
    return {
        "basin_id": basin_id,
        "dates": target_dates,
        "collections": aligned_series,
        "monthly": existing_collections,
        "valid_counts": valid_counts,
        "total_dates": len(target_dates),
    }


def _load_basins_def(all_basins: bool = False) -> list[dict[str, Any]]:
    pipeline_dir = Path(__file__).resolve().parent
    if str(pipeline_dir) not in sys.path:
        sys.path.insert(0, str(pipeline_dir))
    if all_basins:
        import fetch_hydrobasins  # type: ignore
        return fetch_hydrobasins.load_or_build_catalog()
    import process_basins  # type: ignore
    return process_basins.BASINS_DEF


def _select_annual_dates(catalog: dict[str, dict[str, str]]) -> list[str]:
    """Select one representative month per year (July, or nearest available month) across full catalog extent."""
    all_yms = sorted({ym for mp in catalog.values() for ym in mp.keys()})
    by_year: dict[str, list[str]] = {}
    for ym in all_yms:
        by_year.setdefault(ym[:4], []).append(ym)
    selected: list[str] = []
    for yr in sorted(by_year.keys()):
        months = by_year[yr]
        target = f"{yr}-07"
        if target in months:
            selected.append(target)
        else:
            # Prefer mid-year (e.g. August 2002 for LIS start)
            selected.append(min(months, key=lambda ym: abs(int(ym[5:7]) - 7)))
    return selected


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch and cache NASA VEDA STAC/Raster monthly statistics.")
    parser.add_argument(
        "--mode",
        choices=["flagship", "full"],
        default="flagship",
        help="'flagship': full monthly on 4 flagship basins + annual full-extent across remaining 26 basins (<3 min); 'full': all available months for all 30 basins.",
    )
    parser.add_argument(
        "--all-basins",
        action="store_true",
        help="Disable the 4-basin FLAGSHIP_FULL_MONTHLY_BASINS throttle and extract full monthly VEDA statistics across all 215 basins.",
    )
    parser.add_argument("--basins", nargs="*", help="Optional subset of basin IDs.")
    parser.add_argument("--parallel-basins", type=int, default=4, help="Basins to process concurrently.")
    parser.add_argument("--force", action="store_true", help="Force re-fetch ignoring basin cache.")
    args = parser.parse_args()

    t_start = time.time()
    print("Loading NASA VEDA STAC item catalogs...", flush=True)
    catalog: dict[str, dict[str, str]] = {}
    for cid in COLLECTIONS:
        t0 = time.time()
        catalog[cid] = load_or_fetch_collection_items(cid)
        yms = sorted(catalog[cid].keys())
        print(
            f"  {cid}: {len(yms)} monthly items ({yms[0]} .. {yms[-1]}) in {time.time()-t0:.1f}s",
            flush=True,
        )

    all_yms = sorted({ym for mp in catalog.values() for ym in mp.keys()})
    annual_yms = _select_annual_dates(catalog)

    basins_def = _load_basins_def(all_basins=args.all_basins)
    target_set = set(args.basins) if args.basins else None
    jobs: list[tuple[str, list[list[float]], list[str], str]] = []
    for basin in basins_def:
        bid = basin["id"]
        if target_set is not None and bid not in target_set:
            continue
        if args.all_basins or args.mode == "full" or bid in FLAGSHIP_FULL_MONTHLY_BASINS or target_set is not None:
            jobs.append((bid, basin["polygon"], all_yms, "full_monthly"))
        else:
            jobs.append((bid, basin["polygon"], annual_yms, "annual_midyear"))

    print(
        f"Fetching VEDA statistics for {len(jobs)} basins (mode={args.mode}, all_basins={args.all_basins}, parallel_basins={args.parallel_basins}, workers_per_basin={VEDA_MAX_WORKERS})...",
        flush=True,
    )

    results: list[tuple[str, str, dict[str, int]]] = []
    with ThreadPoolExecutor(max_workers=max(1, args.parallel_basins)) as pool:
        fut_map = {
            pool.submit(fetch_veda_for_basin, bid, poly, dates, catalog, args.force): (bid, mode_tag)
            for bid, poly, dates, mode_tag in jobs
        }
        for idx, fut in enumerate(as_completed(fut_map), start=1):
            bid, mode_tag = fut_map[fut]
            res = fut.result()
            vc = res["valid_counts"]
            results.append((bid, mode_tag, vc))
            print(
                f"[{idx:02d}/{len(jobs)}] {bid} ({mode_tag}): "
                f"no2={vc['no2-monthly']}, qs={vc['lis-global-da-qs']}, evap={vc['lis-global-da-evap']}",
                flush=True,
            )

    elapsed = time.time() - t_start
    print(f"VEDA fetch complete in {elapsed:.1f}s across {len(results)} basins.", flush=True)


if __name__ == "__main__":
    main()
