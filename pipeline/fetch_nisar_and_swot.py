"""
Fetch real NASA/ISRO NISAR L-band SAR catalog availability (GUNW unwrapped
interferograms & SME2 soil moisture) via zero-auth ASF DAAC Search API, plus
verified SWOT Hydrocron Reach water surface elevation (WSE) time series.

Does NOT fabricate displacement values: NISAR entries record real granule
metadata and ASF download URLs so researchers can inspect actual L-band passes.
Writes public/data/nisar_catalog.json and public/data/swot_hydrocron.json.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
OUT_NISAR = ROOT / "public" / "data" / "nisar_catalog.json"
OUT_SWOT = ROOT / "public" / "data" / "swot_hydrocron.json"

NISAR_HOTSPOTS: list[dict[str, Any]] = [
    {"basin_id": "BASIN_CALIFORNIA_CV", "label": "California Central Valley", "bbox": (-122.5, 35.0, -118.5, 40.0)},
    {"basin_id": "BASIN_INDUS", "label": "Indus River Basin", "bbox": (71.0, 29.0, 76.0, 33.0)},
    {"basin_id": "BASIN_GANGES_BRAHMAPUTRA", "label": "Ganges-Brahmaputra Plain", "bbox": (78.0, 25.0, 84.0, 29.0)},
    {"basin_id": "BASIN_COLORADO", "label": "Colorado River Basin", "bbox": (-115.0, 32.5, -110.0, 37.5)},
    {"basin_id": "BASIN_TIGRIS_EUPHRATES", "label": "Tigris-Euphrates Basin", "bbox": (42.0, 31.0, 47.0, 36.0)},
    {"basin_id": "BASIN_CASPIAN", "label": "Caspian Sea Coastal Plain", "bbox": (48.0, 38.0, 53.0, 43.0)},
]

# Verified zero-auth SWOT Hydrocron Reach IDs (tested HTTP 200 with valid WSE observations)
VERIFIED_SWOT_REACHES: list[dict[str, str]] = [
    {"basin_id": "BASIN_MISSISSIPPI_LOWER", "reach_id": "74230900011", "label": "Lower Mississippi Reach (SWORD v16)"},
    {"basin_id": "BASIN_AMAZON_LOWER", "reach_id": "62291000011", "label": "Amazon Mainstem Reach (SWORD v16)"},
]


def _get_json(url: str, timeout: int = 20) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "STRATUM-4D/3.2"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_nisar_catalog() -> dict[str, Any]:
    hotspots_out: dict[str, Any] = {}
    for hs in NISAR_HOTSPOTS:
        w, s, e, n = hs["bbox"]
        poly = f"POLYGON(({w}+{s},{e}+{s},{e}+{n},{w}+{n},{w}+{s}))"
        gunw_url = (
            "https://api.daac.asf.alaska.edu/services/search/param"
            f"?platform=NISAR&processingLevel=GUNW&intersectsWith={poly}&maxResults=12&output=json"
        )
        sme2_url = (
            "https://api.daac.asf.alaska.edu/services/search/param"
            f"?platform=NISAR&processingLevel=SME2&intersectsWith={poly}&maxResults=6&output=json"
        )
        gunw_items: list[dict[str, Any]] = []
        sme2_count = 0
        try:
            raw = _get_json(gunw_url)
            arr = raw[0] if raw and isinstance(raw[0], list) else raw
            for g in (arr or [])[:12]:
                gunw_items.append({
                    "granule_name": g.get("granuleName") or g.get("fileName"),
                    "start_time": g.get("startTime"),
                    "stop_time": g.get("stopTime"),
                    "flight_direction": g.get("flightDirection"),
                    "path_number": g.get("track") or g.get("pathNumber"),
                    "url": g.get("downloadUrl"),
                })
        except Exception as exc:
            print(f"NISAR GUNW err {hs['basin_id']}: {exc}")

        try:
            raw2 = _get_json(sme2_url)
            arr2 = raw2[0] if raw2 and isinstance(raw2[0], list) else raw2
            sme2_count = len(arr2 or [])
        except Exception as exc:
            print(f"NISAR SME2 err {hs['basin_id']}: {exc}")

        hotspots_out[hs["basin_id"]] = {
            "label": hs["label"],
            "gunw_sample_count": len(gunw_items),
            "sme2_sample_count": sme2_count,
            "latest_gunw_time": gunw_items[0]["start_time"] if gunw_items else None,
            "granules": gunw_items[:6],
        }
        print(f"NISAR {hs['basin_id']}: GUNW={len(gunw_items)} SME2={sme2_count}")

    payload = {
        "source": "NASA/ISRO NISAR via ASF DAAC Search API (zero-auth catalog metadata)",
        "note": "Catalog availability of real L2 GUNW unwrapped interferograms and L3 SME2 soil moisture granules. Displacement time series require Earthdata granule download and InSAR stacking; no displacement values are fabricated.",
        "hotspots": hotspots_out,
    }
    OUT_NISAR.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload


def fetch_swot_hydrocron() -> dict[str, Any]:
    reaches_out: dict[str, Any] = {}
    for entry in VERIFIED_SWOT_REACHES:
        rid = entry["reach_id"]
        url = (
            "https://soto.podaac.earthdatacloud.nasa.gov/hydrocron/v1/timeseries"
            f"?feature=Reach&feature_id={rid}&start_time=2023-07-01T00:00:00Z&end_time=2026-12-31T00:00:00Z"
            "&output=geojson&fields=reach_id,time_str,wse,width,slope,dschg_c"
        )
        try:
            d = _get_json(url, timeout=25)
            feats = d.get("results", {}).get("geojson", {}).get("features", [])
            obs: list[dict[str, Any]] = []
            for f in feats:
                p = f.get("properties") or {}
                ts = str(p.get("time_str") or "")
                wse_raw = str(p.get("wse") or "")
                if not ts or ts == "no_data" or wse_raw in ("", "no_data", "-999999999999.0"):
                    continue
                try:
                    wse = float(wse_raw)
                except ValueError:
                    continue
                if not math.isfinite(wse):
                    continue
                width_raw = str(p.get("width") or "")
                q_raw = str(p.get("dschg_c") or "")
                width = float(width_raw) if width_raw not in ("", "no_data", "-999999999999.0") else None
                dschg = float(q_raw) if q_raw not in ("", "no_data", "-999999999999.0") else None
                obs.append({
                    "date": ts[:10],
                    "wse_m": round(wse, 3),
                    "width_m": round(width, 1) if width is not None and math.isfinite(width) else None,
                    "discharge_m3s": round(dschg, 2) if dschg is not None and math.isfinite(dschg) else None,
                })
            obs.sort(key=lambda r: r["date"])
            wse_vals = [r["wse_m"] for r in obs]
            reaches_out[entry["basin_id"]] = {
                "reach_id": rid,
                "label": entry["label"],
                "n_observations": len(obs),
                "wse_min_m": round(min(wse_vals), 3) if wse_vals else None,
                "wse_max_m": round(max(wse_vals), 3) if wse_vals else None,
                "discharge_available": any(r["discharge_m3s"] is not None for r in obs),
                "observations": obs,
            }
            print(f"SWOT {entry['basin_id']} ({rid}): n={len(obs)} range=({min(wse_vals):.2f}, {max(wse_vals):.2f}) m")
        except Exception as exc:
            print(f"SWOT err {entry['basin_id']} ({rid}): {exc}")

    payload = {
        "source": "NASA/CNES SWOT L2 HR RiverSP via PO.DAAC Hydrocron API",
        "note": "Real pass-level Water Surface Elevation (WSE, meters). May 2025 marks the SWOT Version C -> Version D processing transition (see artifactRegistry.ts).",
        "reaches": reaches_out,
    }
    OUT_SWOT.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return payload


if __name__ == "__main__":
    fetch_nisar_catalog()
    fetch_swot_hydrocron()
