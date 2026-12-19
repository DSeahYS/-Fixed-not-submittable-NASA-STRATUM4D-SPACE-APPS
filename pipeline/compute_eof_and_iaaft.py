"""
Offline reproducible computation of:
  1. IAAFT surrogate-data p-values (Schreiber & Schmitz 1996; Phipson & Smyth 2010)
     for shipped dipole pairs in public/data/summary.json, enforcing confirmed_dipole
     gating strictly on p_eff_r < 0.05 and p_iaaft < 0.05 and anti_phase_driver != None.
  2. Global area-weighted EOF / PCA decomposition (standardized detrended deseasonalized
     TWS anomalies) across all 215 shipped basins, saved to public/data/eof_modes.json.

Zero remote API calls. Reads only shipped public/data/* JSON files.
Run with: python pipeline/compute_eof_and_iaaft.py
"""

from __future__ import annotations

import json
import math
import os
from pathlib import Path
import sys
from typing import Any

import numpy as np

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import stats_engine as se  # noqa: E402

ROOT_DIR = PIPELINE_DIR.parent
PUBLIC_DATA_DIR = ROOT_DIR / "public" / "data"
INDEX_PATH = PUBLIC_DATA_DIR / "basins_index.json"
SERIES_DIR = PUBLIC_DATA_DIR / "series"
SUMMARY_PATH = PUBLIC_DATA_DIR / "summary.json"
EOF_OUTPUT_PATH = PUBLIC_DATA_DIR / "eof_modes.json"

N_SURROGATES = 1000
IAAFT_SEED = 42
MIN_EPOCH_COVERAGE = 0.80
N_EOF_MODES = 3


def _write_json_atomic(path: Path, payload: Any, compact: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    if compact:
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    else:
        text = json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False)
    tmp_path.write_text(text, encoding="utf-8")
    os.replace(tmp_path, path)


def _to_nan_float_array(values: list[Any]) -> np.ndarray:
    arr = np.full(len(values), np.nan, dtype=np.float64)
    for i, v in enumerate(values):
        if v is None:
            continue
        vf = float(v)
        if math.isfinite(vf):
            arr[i] = vf
    return arr


def _load_basin_series_cache(basin_ids: list[str]) -> tuple[list[str], dict[str, dict[str, np.ndarray]]]:
    dates: list[str] = []
    cache: dict[str, dict[str, np.ndarray]] = {}
    for bid in basin_ids:
        payload = json.loads((SERIES_DIR / f"{bid}.json").read_text(encoding="utf-8"))
        if not dates:
            dates = list(payload["dates"])
        deseas = _to_nan_float_array(payload["deseasonalized"])
        trend = _to_nan_float_array(payload["trend_line"])
        detrended = np.where(np.isfinite(deseas) & np.isfinite(trend), deseas - trend, np.nan)
        cache[bid] = {
            "deseasonalized": deseas,
            "detrended": detrended,
        }
    return dates, cache


def _format_auto_dipole_mechanism(entry: dict[str, Any], is_confirmed: bool) -> str:
    slope_a = float(entry["slope_a"])
    slope_b = float(entry["slope_b"])
    n_eff = float(entry["n_eff_r"])
    p_eff = float(entry["p_eff_r"])
    p_iaaft = float(entry["p_iaaft"])
    anti_drv = entry.get("anti_phase_driver")

    if is_confirmed:
        ra = float(entry["anti_phase_r_a"])
        rb = float(entry["anti_phase_r_b"])
        return (
            f"Opposing secular mass trends ({slope_a:+.2f} vs {slope_b:+.2f} cm/yr) "
            f"with anti-phase {anti_drv} teleconnection (r={ra:+.2f}/{rb:+.2f}; "
            f"Bretherton N_eff = {n_eff:.1f}, p_eff = {p_eff:.4f}, p_iaaft = {p_iaaft:.4f})."
        )
    if anti_drv is not None:
        ra = float(entry["anti_phase_r_a"])
        rb = float(entry["anti_phase_r_b"])
        return (
            f"Opposing secular trends ({slope_a:+.2f} vs {slope_b:+.2f} cm/yr) with "
            f"anti-phase {anti_drv} lag response (r={ra:+.2f}/{rb:+.2f}), "
            f"but monthly anti-phase is not significant after persistence/surrogate correction "
            f"(Bretherton N_eff = {n_eff:.1f}, p_eff = {p_eff:.4f}, p_iaaft = {p_iaaft:.4f})."
        )
    return (
        f"Opposing secular trends ({slope_a:+.2f} vs {slope_b:+.2f} cm/yr); "
        f"Bretherton N_eff = {n_eff:.1f}, p_eff = {p_eff:.4f}, p_iaaft = {p_iaaft:.4f}. "
        f"No shared climate driver verified — treat as statistical coincidence / independent forcing."
    )


def update_summary_iaaft(
    summary: dict[str, Any],
    series_cache: dict[str, dict[str, np.ndarray]],
) -> dict[str, Any]:
    for entry in summary.get("dipoles_detected", []):
        ba, bb = str(entry["basin_a"]), str(entry["basin_b"])
        res = se.iaaft_surrogate_pair_test(
            series_cache[ba]["detrended"],
            series_cache[bb]["detrended"],
            n_surrogates=N_SURROGATES,
            seed=IAAFT_SEED,
        )
        entry["p_iaaft"] = round(float(res["p_iaaft"]), 6)

    auto_dipoles = summary.get("auto_discovered_dipoles", [])
    for entry in auto_dipoles:
        ba, bb = str(entry["basin_a"]), str(entry["basin_b"])
        res = se.iaaft_surrogate_pair_test(
            series_cache[ba]["detrended"],
            series_cache[bb]["detrended"],
            n_surrogates=N_SURROGATES,
            seed=IAAFT_SEED,
        )
        p_iaaft = float(res["p_iaaft"])
        entry["p_iaaft"] = round(p_iaaft, 6)

        p_eff = float(entry["p_eff_r"])
        anti_drv = entry.get("anti_phase_driver")
        is_confirmed = bool(p_eff < 0.05 and p_iaaft < 0.05 and anti_drv is not None)
        entry["pair_type"] = "confirmed_dipole" if is_confirmed else "statistical_anti_phase"
        entry["mechanism"] = _format_auto_dipole_mechanism(entry, is_confirmed)

    summary["featured_confirmed_dipole"] = auto_dipoles[0] if auto_dipoles else None
    return summary


def _decimal_year(ym: str) -> float:
    return int(ym[:4]) + (int(ym[5:7]) - 0.5) / 12.0


def _build_mode_label(
    mode_num: int,
    loadings_map: dict[str, float],
    meta_by_id: dict[str, dict[str, Any]],
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    ordered = sorted(loadings_map.items(), key=lambda kv: kv[1], reverse=True)
    top_pos = ordered[:3]
    top_neg = ordered[-3:][::-1]

    pos_names = ", ".join(meta_by_id[bid]["name"] for bid, _ in top_pos[:2])
    neg_names = ", ".join(meta_by_id[bid]["name"] for bid, _ in top_neg[:2])
    label = f"EOF{mode_num}: +{pos_names} vs. −{neg_names}"

    pos_info = [
        {"basin_id": bid, "name": meta_by_id[bid]["name"], "loading": val}
        for bid, val in top_pos
    ]
    neg_info = [
        {"basin_id": bid, "name": meta_by_id[bid]["name"], "loading": val}
        for bid, val in top_neg
    ]
    return label, pos_info, neg_info


def compute_eof_modes(
    basin_features: list[dict[str, Any]],
    dates: list[str],
    series_cache: dict[str, dict[str, np.ndarray]],
) -> dict[str, Any]:
    basin_ids = [str(f["properties"]["basin_id"]) for f in basin_features]
    meta_by_id = {
        str(f["properties"]["basin_id"]): {
            "name": str(f["properties"]["name"]),
            "continent": str(f["properties"]["continent"]),
            "lat": float(f["properties"]["centroid"][1]),
            "lon": float(f["properties"]["centroid"][0]),
        }
        for f in basin_features
    }

    n_total_epochs = len(dates)
    n_basins = len(basin_ids)
    raw_mat = np.full((n_total_epochs, n_basins), np.nan, dtype=np.float64)
    for j, bid in enumerate(basin_ids):
        raw_mat[:, j] = series_cache[bid]["deseasonalized"]

    epoch_coverage = np.mean(np.isfinite(raw_mat), axis=1)
    valid_epoch_mask = epoch_coverage >= MIN_EPOCH_COVERAGE
    valid_indices = np.flatnonzero(valid_epoch_mask)
    dates_valid = [dates[int(i)] for i in valid_indices]
    t_valid = np.array([_decimal_year(d) for d in dates_valid], dtype=np.float64)

    sub_mat = raw_mat[valid_epoch_mask, :]
    n_epochs = len(dates_valid)
    isolated_nulls_filled = int(np.sum(~np.isfinite(sub_mat)))

    x_weighted = np.zeros((n_epochs, n_basins), dtype=np.float64)
    weights = np.array(
        [math.sqrt(max(0.05, math.cos(math.radians(meta_by_id[bid]["lat"])))) for bid in basin_ids],
        dtype=np.float64,
    )

    for j in range(n_basins):
        col = sub_mat[:, j]
        fin = np.isfinite(col)
        if int(np.sum(fin)) < 2:
            continue
        t_f = t_valid[fin]
        y_f = col[fin]
        tc = t_f - float(np.mean(t_f))
        s_tt = float(np.dot(tc, tc))
        yc = y_f - float(np.mean(y_f))
        if s_tt > 1e-12:
            slope = float(np.dot(tc, yc) / s_tt)
            y_det = yc - slope * tc
        else:
            y_det = yc
        y_det = y_det - float(np.mean(y_det))
        sd = float(np.std(y_det, ddof=0))
        if sd > 1e-12:
            col_std = np.zeros(n_epochs, dtype=np.float64)
            col_std[fin] = y_det / sd
            x_weighted[:, j] = col_std * weights[j]

    u, s_vals, vt = np.linalg.svd(x_weighted, full_matrices=False)
    var_sq = s_vals ** 2
    total_var = float(np.sum(var_sq))

    modes: list[dict[str, Any]] = []
    for k in range(N_EOF_MODES):
        u_k = u[:, k].copy()
        v_k = vt[k, :].copy()
        # Deterministic sign convention: largest-magnitude loading is positive.
        max_idx = int(np.argmax(np.abs(v_k)))
        if v_k[max_idx] < 0.0:
            u_k = -u_k
            v_k = -v_k

        var_pct = (float(var_sq[k]) / total_var * 100.0) if total_var > 1e-12 else 0.0
        pc_raw = u_k * float(s_vals[k])
        pc_c = pc_raw - float(np.mean(pc_raw))
        pc_sd = float(np.std(pc_c, ddof=0))
        pc_norm = pc_c / pc_sd if pc_sd > 1e-12 else np.zeros_like(pc_c)

        v_max = float(np.max(np.abs(v_k)))
        v_norm = v_k / v_max if v_max > 1e-12 else np.zeros_like(v_k)
        loadings_map = {
            basin_ids[j]: round(float(max(-1.0, min(1.0, v_norm[j]))), 4)
            for j in range(n_basins)
        }
        label, top_pos, top_neg = _build_mode_label(k + 1, loadings_map, meta_by_id)

        modes.append({
            "mode": k + 1,
            "label": label,
            "variance_explained_pct": round(var_pct, 2),
            "pc_series": [round(float(val), 4) for val in pc_norm],
            "loadings": loadings_map,
            "top_positive_basins": top_pos,
            "top_negative_basins": top_neg,
        })

    return {
        "method": "area_weighted_correlation_svd",
        "note": "SVD anomaly matrix uses valid epochs (>=80% coverage) with 0-mean fill for isolated nulls; never used for trend tests",
        "weighting": "sqrt(max(0.05, cos(radians(lat)))) on linearly detrended, unit-variance deseasonalized TWS anomalies",
        "loadings_normalization": "EOF right singular vector normalized to [-1, 1] by max absolute loading; deterministic sign (max-abs loading > 0)",
        "n_basins": n_basins,
        "n_epochs": n_epochs,
        "total_epochs_input": n_total_epochs,
        "dropped_epochs": n_total_epochs - n_epochs,
        "isolated_nulls_filled": isolated_nulls_filled,
        "dates": dates_valid,
        "modes": modes,
    }


def main() -> None:
    index_fc = json.loads(INDEX_PATH.read_text(encoding="utf-8"))
    basin_features = index_fc["features"]
    basin_ids = [str(f["properties"]["basin_id"]) for f in basin_features]

    dates, series_cache = _load_basin_series_cache(basin_ids)
    summary = json.loads(SUMMARY_PATH.read_text(encoding="utf-8"))
    summary = update_summary_iaaft(summary, series_cache)
    _write_json_atomic(SUMMARY_PATH, summary)

    eof_payload = compute_eof_modes(basin_features, dates, series_cache)
    _write_json_atomic(EOF_OUTPUT_PATH, eof_payload)

    print("=== Updated summary.json auto_discovered_dipoles ===")
    for d in summary["auto_discovered_dipoles"]:
        print(
            f"  {d['system']} | driver={d['anti_phase_driver']} | "
            f"p_eff_r={d['p_eff_r']:.6f} | p_iaaft={d['p_iaaft']:.6f} | pair_type={d['pair_type']}"
        )

    print("\n=== Updated summary.json dipoles_detected (curated 8) ===")
    for d in summary["dipoles_detected"]:
        print(
            f"  {d['system']} | p_eff_r={d['p_eff_r']:.6f} | p_iaaft={d['p_iaaft']:.6f} | pair_type={d['pair_type']}"
        )

    print(
        f"\n=== EOF Modes (n_basins={eof_payload['n_basins']}, n_epochs={eof_payload['n_epochs']}, "
        f"dropped={eof_payload['dropped_epochs']}, isolated_nulls={eof_payload['isolated_nulls_filled']}) ==="
    )
    total_top3 = 0.0
    for m in eof_payload["modes"]:
        total_top3 += m["variance_explained_pct"]
        print(f"  Mode {m['mode']}: {m['variance_explained_pct']:.2f}% | {m['label']}")
    print(f"  Cumulative top-3 variance: {total_top3:.2f}%")


if __name__ == "__main__":
    main()
