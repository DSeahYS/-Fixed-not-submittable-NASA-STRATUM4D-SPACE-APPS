"""
Compute Triple-Center Gravimetry Ensemble (JPL RL06.3 CRI + UT CSR RL06.3 +
NASA GSFC RL06v2.0 OBP-ICE6GD) across all 215 basins with zero gap filling.

Reads:
  - pipeline/.cache/grace/GSFC.glb_.200204_202609_RL06v2.0_OBP-ICE6GD_HALFDEGREE.nc
  - public/data/basins_index.json
  - public/data/series/{basin_id}.json
Writes:
  - public/data/triple_center_grace.json
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from shapely.geometry import shape
from shapely.prepared import prep
import xarray as xr

import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
import stats_engine as se

ROOT = Path(__file__).resolve().parent.parent
GSFC_NC = ROOT / "pipeline" / ".cache" / "grace" / "GSFC.glb_.200204_202609_RL06v2.0_OBP-ICE6GD_HALFDEGREE.nc"
BASINS_INDEX = ROOT / "public" / "data" / "basins_index.json"
SERIES_DIR = ROOT / "public" / "data" / "series"
OUT_FILE = ROOT / "public" / "data" / "triple_center_grace.json"


def _deseasonalize_by_month(dates: list[str], values: np.ndarray) -> np.ndarray:
    out = np.full_like(values, np.nan, dtype=np.float64)
    by_m: dict[int, list[float]] = {m: [] for m in range(1, 13)}
    for dt, v in zip(dates, values):
        if math.isfinite(float(v)):
            by_m[int(dt[5:7])].append(float(v))
    means = {m: float(np.mean(vs)) for m, vs in by_m.items() if vs}
    for i, (dt, v) in enumerate(zip(dates, values)):
        if math.isfinite(float(v)):
            out[i] = float(v) - means.get(int(dt[5:7]), 0.0)
    return out


def _corr(a: np.ndarray, b: np.ndarray) -> float | None:
    mask = np.isfinite(a) & np.isfinite(b)
    if int(np.sum(mask)) < 24:
        return None
    xa = a[mask] - float(np.mean(a[mask]))
    xb = b[mask] - float(np.mean(b[mask]))
    denom = math.sqrt(float(np.dot(xa, xa)) * float(np.dot(xb, xb)))
    return round(float(np.dot(xa, xb) / denom), 4) if denom > 1e-10 else None


def _agreement_status(jpl: float, csr: float | None, gsfc: float, p_jpl: float, p_csr: float | None, p_gsfc: float) -> str:
    centers = [(jpl, p_jpl < 0.05)]
    if csr is not None:
        centers.append((csr, (p_csr if p_csr is not None else p_jpl) < 0.05))
    centers.append((gsfc, p_gsfc < 0.05))
    signs = [1 if s > 0 else (-1 if s < 0 else 0) for s, _ in centers]
    sigs = [sg for _, sg in centers]
    spread = max(s for s, _ in centers) - min(s for s, _ in centers)
    mean_abs = float(np.mean([abs(s) for s, _ in centers]))
    rel_spread = spread / max(mean_abs, 0.25)

    same_sign = len(set(signs)) == 1
    same_sig = len(set(sigs)) == 1
    if len(centers) == 3 and same_sign and (same_sig or rel_spread < 0.5):
        return "3/3_AGREE"
    if len(centers) == 3:
        pos_cnt = sum(1 for sg in signs if sg > 0)
        neg_cnt = sum(1 for sg in signs if sg < 0)
        if pos_cnt >= 2 or neg_cnt >= 2:
            return "2/3_MAJORITY"
    return "DIVERGE"


def main() -> None:
    if not GSFC_NC.exists():
        raise FileNotFoundError(f"Missing GSFC file: {GSFC_NC}")

    ds = xr.open_dataset(GSFC_NC)
    lats = ds["lat"].values.astype(np.float64)
    lons_raw = ds["lon"].values.astype(np.float64)
    lons = np.where(lons_raw > 180.0, lons_raw - 360.0, lons_raw)
    lon_order = np.argsort(lons)
    lons = lons[lon_order]

    lwe = ds["lwe_thickness"].values[:, :, lon_order].astype(np.float64)
    land_mask = ds["land_mask"].values[:, lon_order].astype(np.float64) > 0.5 if "land_mask" in ds else None
    times = pd.to_datetime(ds["time"].values)
    ym_keys = [f"{t.year:04d}-{t.month:02d}" for t in times]
    ym_to_idx: dict[str, int] = {}
    for idx, ym in enumerate(ym_keys):
        if ym not in ym_to_idx:
            ym_to_idx[ym] = idx
    ds.close()

    # Cosine-latitude area weights grid
    cos_lat = np.cos(np.radians(lats)).clip(min=0.0)
    lon_grid, lat_grid = np.meshgrid(lons, lats)
    weight_grid = np.broadcast_to(cos_lat[:, None], lat_grid.shape)

    basins_index = json.loads(BASINS_INDEX.read_text(encoding="utf-8"))
    results: dict[str, Any] = {}
    counts = {"3/3_AGREE": 0, "2/3_MAJORITY": 0, "DIVERGE": 0}

    for feat in basins_index["features"]:
        props = feat["properties"]
        bid = props["basin_id"]
        geom = shape(feat["geometry"])
        minx, miny, maxx, maxy = geom.bounds

        lat_idx = np.where((lats >= miny - 0.5) & (lats <= maxy + 0.5))[0]
        lon_idx = np.where((lons >= minx - 0.5) & (lons <= maxx + 0.5))[0]
        if lat_idx.size == 0 or lon_idx.size == 0:
            continue

        pg = prep(geom)
        mask_local = np.zeros((lat_idx.size, lon_idx.size), dtype=bool)
        for ii, li in enumerate(lat_idx):
            for jj, lj in enumerate(lon_idx):
                from shapely.geometry import Point
                if pg.contains(Point(float(lons[lj]), float(lats[li]))):
                    mask_local[ii, jj] = True

        # Fall back to nearest single cell for very small island/coastal basins
        if not mask_local.any():
            cx, cy = geom.centroid.x, geom.centroid.y
            nearest_li = int(np.argmin(np.abs(lats - cy)))
            nearest_lj = int(np.argmin(np.abs(lons - cx)))
            lat_idx = np.array([nearest_li])
            lon_idx = np.array([nearest_lj])
            mask_local = np.ones((1, 1), dtype=bool)

        sub_w = weight_grid[np.ix_(lat_idx, lon_idx)] * mask_local
        if land_mask is not None:
            lm_sub = land_mask[np.ix_(lat_idx, lon_idx)]
            if (sub_w * lm_sub).sum() > 0:
                sub_w = sub_w * lm_sub
        w_sum = float(sub_w.sum())
        if w_sum <= 0:
            continue
        sub_lwe = lwe[:, lat_idx, :][:, :, lon_idx]

        # Align strictly to shipped basin series date grid
        spath = SERIES_DIR / f"{bid}.json"
        if not spath.exists():
            continue
        sd = json.loads(spath.read_text(encoding="utf-8"))
        dates = [str(d)[:7] for d in (sd.get("dates") or sd.get("timestamps") or [])]
        dec_years = np.array([int(d[:4]) + (int(d[5:7]) - 1) / 12.0 for d in dates], dtype=np.float64)

        gsfc_raw = np.full(len(dates), np.nan, dtype=np.float64)
        for i, dt in enumerate(dates):
            ti = ym_to_idx.get(dt)
            if ti is None:
                continue
            sl = sub_lwe[ti]
            valid = np.isfinite(sl) & (sub_w > 0)
            if valid.any():
                gsfc_raw[i] = float(np.sum(sl[valid] * sub_w[valid]) / np.sum(sub_w[valid]))

        valid_cnt = int(np.sum(np.isfinite(gsfc_raw)))
        if valid_cnt < 24:
            continue

        gsfc_deseas = _deseasonalize_by_month(dates, gsfc_raw)
        ts_res = se.theil_sen_elapsed(dec_years, gsfc_deseas)
        mk_res = se.mann_kendall_hamed_rao(dec_years, gsfc_deseas)

        jpl_slope = float(props["theil_sen_slope"])
        csr_slope = float(props["csr_theil_sen_slope"]) if isinstance(props.get("csr_theil_sen_slope"), (int, float)) else None
        gsfc_slope = float(ts_res["slope"])

        jpl_raw = np.array([float(v) if isinstance(v, (int, float)) else np.nan for v in (sd.get("raw") or [])], dtype=np.float64)
        csr_raw = np.array([float(v) if isinstance(v, (int, float)) else np.nan for v in (sd.get("csr_raw") or [])], dtype=np.float64)
        jpl_d = _deseasonalize_by_month(dates, jpl_raw) if jpl_raw.size == len(dates) else np.full(len(dates), np.nan)
        csr_d = _deseasonalize_by_month(dates, csr_raw) if csr_raw.size == len(dates) else np.full(len(dates), np.nan)

        slopes = [jpl_slope, gsfc_slope] + ([csr_slope] if csr_slope is not None else [])
        ens_mean = float(np.mean(slopes))
        ens_std = float(np.std(slopes, ddof=1)) if len(slopes) > 1 else 0.0
        ens_range = float(max(slopes) - min(slopes))

        p_jpl = float(props.get("p_value_corrected", 1.0))
        p_gsfc = float(mk_res["p"])
        # Derive CSR significance proxy from existing jpl_csr_agreement when per-center CSR p isn't stored
        p_csr = p_jpl if props.get("jpl_csr_agreement") == "AGREE" else None
        t_consensus = _agreement_status(jpl_slope, csr_slope, gsfc_slope, p_jpl, p_csr, p_gsfc)
        counts[t_consensus] += 1

        results[bid] = {
            "jpl_slope": round(jpl_slope, 4),
            "csr_slope": round(csr_slope, 4) if csr_slope is not None else None,
            "gsfc_slope": round(gsfc_slope, 4),
            "gsfc_ci_low": round(float(ts_res["ci_low"]), 4),
            "gsfc_ci_high": round(float(ts_res["ci_high"]), 4),
            "gsfc_p_hr": round(p_gsfc, 6),
            "gsfc_z_hr": round(float(mk_res["z"]), 4),
            "gsfc_n_valid": valid_cnt,
            "ensemble_mean_slope": round(ens_mean, 4),
            "ensemble_std_cm_yr": round(ens_std, 4),
            "ensemble_range_cm_yr": round(ens_range, 4),
            "r_jpl_gsfc": _corr(jpl_d, gsfc_deseas),
            "r_csr_gsfc": _corr(csr_d, gsfc_deseas),
            "triple_consensus": t_consensus,
        }

    payload = {
        "source": "NASA JPL RL06.3 CRI + UT CSR RL06.3 + NASA GSFC RL06v2.0 OBP-ICE6GD (0.5 deg, 2002-04 to 2026-09)",
        "gsfc_file": GSFC_NC.name,
        "basins_evaluated": len(results),
        "consensus_counts": counts,
        "basins": results,
    }
    OUT_FILE.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(f"WROTE {OUT_FILE.name}: {OUT_FILE.stat().st_size/1024:.1f} KB | basins={len(results)} | counts={counts}")
    for sample in ("BASIN_CALIFORNIA_CV", "BASIN_AMAZON_LOWER", "BASIN_WEST_ANTARCTICA", "BASIN_EAST_ANTARCTICA", "BASIN_INDUS"):
        if sample in results:
            print(f"  {sample}: {results[sample]}")


if __name__ == "__main__":
    main()
