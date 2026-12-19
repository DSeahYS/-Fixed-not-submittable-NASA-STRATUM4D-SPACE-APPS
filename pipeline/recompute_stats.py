"""
Recompute all basin trend statistics from the shipped static series
(`public/data/basins_index.json` + `public/data/series/{basin_id}.json`)
using `stats_engine.py` (NO Yue-Pilon pre-whitening before Hamed-Rao).

Usage:
  python pipeline/recompute_stats.py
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

ROOT = PIPELINE_DIR.parent
PUBLIC_DATA = ROOT / "public" / "data"
INDEX_PATH = PUBLIC_DATA / "basins_index.json"
GEOJSON_PATH = PUBLIC_DATA / "basins.geojson"
SERIES_DIR = PUBLIC_DATA / "series"
SUMMARY_PATH = PUBLIC_DATA / "summary.json"
CLIMATE_PATH = PUBLIC_DATA / "climate_indices.json"


def _write_json_atomic(path: Path, payload: Any, compact: bool = False) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    if compact:
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    else:
        text = json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False)
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def _to_float_array(vals: list[Any]) -> np.ndarray:
    return np.array([float(v) if v is not None else np.nan for v in vals], dtype=np.float64)


def main() -> None:
    index_fc = json.loads(INDEX_PATH.read_text(encoding="utf-8"))
    climate = json.loads(CLIMATE_PATH.read_text(encoding="utf-8"))
    summary = json.loads(SUMMARY_PATH.read_text(encoding="utf-8"))

    c_dates = climate["dates"]
    c_idx = {d[:7]: i for i, d in enumerate(c_dates)}
    drivers = {
        "ENSO_MEI": _to_float_array(climate["enso_mei"]),
        "IOD_DMI": _to_float_array(climate["iod_dmi"]),
        "NAO": _to_float_array(climate["nao"]),
    }

    features = index_fc["features"]
    p_orig_list: list[float] = []
    p_hr_list: list[float] = []
    p_seas_list: list[float] = []
    p_ols_list: list[float] = []
    mk_bundles: list[tuple[dict[str, float], dict[str, float], dict[str, float], dict[str, float], str]] = []
    detrended_by_id: dict[str, tuple[list[str], np.ndarray]] = {}

    redundant_index_keys = (
        "bootstrap_ci_low",
        "bootstrap_ci_high",
        "p_value_seasonal",
        "seasonal_mk_z",
        "seasonal_mk_s",
        "p_value_ols_ar1",
        "ols_slope",
        "ols_t",
        "ols_n_eff",
        "ols_rho1",
        "mann_kendall_tau",
        "bbox",
        "pfaf_id",
        "hybas_region",
        "hybas_id",
        "confidence_tier",
        "valid_months",
        "missing_months",
        "verdict",
        "confidence_pct",
    )
    redundant_tri_keys = ("ndvi_source", "veg_hydro_corr", "ndvi_valid_months", "veda_valid_months")

    for feat in features:
        props = feat["properties"]
        bid = props["basin_id"]
        series_path = SERIES_DIR / f"{bid}.json"
        ts = json.loads(series_path.read_text(encoding="utf-8"))

        dates = ts["dates"]
        decimal_years = np.array(
            [int(d[:4]) + (int(d[5:7]) - 0.5) / 12.0 for d in dates],
            dtype=np.float64,
        )
        deseas = _to_float_array(ts["deseasonalized"])
        csr_raw = _to_float_array(ts.get("csr_raw", [None] * len(dates)))

        ts_res = se.theil_sen_elapsed(decimal_years, deseas)
        slope = ts_res["slope"]
        intercept = ts_res["intercept"]
        boot_low, boot_high = se.moving_block_bootstrap_ci(
            decimal_years, deseas, block_len=12, n_boot=500, seed=42
        )

        mk_orig = se.mann_kendall_original(deseas)
        mk_hr = se.mann_kendall_hamed_rao(decimal_years, deseas)
        mk_seas = se.mann_kendall_seasonal(dates, deseas)
        ols_res = se.ols_ar1_ttest(decimal_years, deseas)
        consensus = se.compute_consensus(mk_orig["p"], mk_hr["p"], mk_seas["p"], ols_res["p"])

        basin_name = props.get("name") or props.get("basin_name") or bid
        props["basin_name"] = basin_name
        props["name"] = basin_name
        props["theil_sen_unit"] = "cm/yr"
        props["source_dataset"] = "GRACE/GRACE-FO JPL RL06.3 CRI + CSR RL06.3"

        props["theil_sen_slope"] = round(slope, 4)
        props["theil_sen_ci_low"] = round(ts_res["ci_low"], 4)
        props["theil_sen_ci_high"] = round(ts_res["ci_high"], 4)
        props["block_boot_ci_low"] = round(boot_low, 4)
        props["block_boot_ci_high"] = round(boot_high, 4)

        props["mann_kendall_s"] = round(mk_hr["s"], 2)
        props["mann_kendall_var_s"] = round(mk_hr["var_s_star"], 2)
        props["mann_kendall_z"] = round(mk_hr["z"], 4)
        props["rho_1_autocorr"] = round(mk_hr["rho1"], 4)
        props["n_star"] = round(mk_hr["n_star"], 2)

        props["p_value_naive"] = round(mk_orig["p"], 6)
        props["p_value_raw"] = round(mk_hr["p"], 6)
        props["p_value_corrected"] = round(mk_hr["p"], 6)
        props["test_consensus"] = consensus

        for k in redundant_index_keys:
            props.pop(k, None)
        tri = props.get("triangulation")
        if isinstance(tri, dict):
            for k in redundant_tri_keys:
                tri.pop(k, None)

        p_orig_list.append(mk_orig["p"])
        p_hr_list.append(mk_hr["p"])
        p_seas_list.append(mk_seas["p"])
        p_ols_list.append(ols_res["p"])
        mk_bundles.append((mk_orig, mk_hr, mk_seas, ols_res, consensus))

        # Recompute CSR slope comparison if csr_raw is present
        seasonal = _to_float_array(ts.get("seasonal", [0.0] * len(dates)))
        csr_deseas = np.where(np.isfinite(csr_raw), csr_raw - seasonal, np.nan)
        if int(np.sum(np.isfinite(csr_deseas))) >= 12:
            csr_ts = se.theil_sen_elapsed(decimal_years, csr_deseas)
            props["csr_theil_sen_slope"] = round(csr_ts["slope"], 4)
            props["jpl_csr_slope_diff"] = round(slope - csr_ts["slope"], 4)

        bp_year, pp = se.pettitt_test(dates, deseas)
        props["breakpoint_year"] = bp_year
        props["pettitt_p"] = round(pp, 4)
        props["is_significant_shift"] = bool(pp < 0.05)

        detrended = np.where(np.isfinite(deseas), deseas - (intercept + slope * decimal_years), np.nan)
        detrended_by_id[bid] = (dates, detrended)

        # Lagged driver attribution on finite overlapping pairs
        best_driver, best_lag, best_r, max_abs_r = "ENSO_MEI", 0, 0.0, -1.0
        for d_name, d_arr in drivers.items():
            for lag in range(13):
                xs, ys = [], []
                for idx_t, (d_str, val) in enumerate(zip(dates, detrended)):
                    if not math.isfinite(val) or idx_t - lag < 0:
                        continue
                    target_ym = dates[idx_t - lag][:7]
                    j = c_idx.get(target_ym)
                    if j is not None and math.isfinite(d_arr[j]):
                        xs.append(d_arr[j])
                        ys.append(val)
                if len(xs) >= 24:
                    xa = np.asarray(xs, dtype=np.float64)
                    ya = np.asarray(ys, dtype=np.float64)
                    xc = xa - float(np.mean(xa))
                    yc = ya - float(np.mean(ya))
                    denom = math.sqrt(float(np.dot(xc, xc)) * float(np.dot(yc, yc)))
                    if denom > 1e-8:
                        r = float(np.dot(xc, yc) / denom)
                        if abs(r) > max_abs_r:
                            max_abs_r = abs(r)
                            best_r = r
                            best_lag = lag
                            best_driver = d_name
        props["optimal_driver"] = best_driver
        props["driver_lag_months"] = int(best_lag)
        props["driver_r"] = round(best_r, 4)

    # BH-FDR across all basins for all 4 tests
    q_orig_vals = se.benjamini_hochberg(p_orig_list)
    qvals = se.benjamini_hochberg(p_hr_list)
    q_seas_vals = se.benjamini_hochberg(p_seas_list)
    q_ols_vals = se.benjamini_hochberg(p_ols_list)
    n_sig = 0
    consensus_counts = {"AGREE_SIGNIFICANT": 0, "AGREE_NOT_SIGNIFICANT": 0, "METHODS_DISAGREE": 0}
    for feat, q_orig, q, q_seas, q_ols, bundle in zip(
        features, q_orig_vals, qvals, q_seas_vals, q_ols_vals, mk_bundles
    ):
        props = feat["properties"]
        qf = float(q)
        props["p_value_fdr"] = round(qf, 6)
        props["significant"] = bool(qf < 0.05)
        if props["significant"]:
            n_sig += 1
        mk_orig, mk_hr, mk_seas, ols_res, consensus = bundle
        props["four_test_consensus"] = se.build_four_test_consensus(
            mk_orig, mk_hr, mk_seas, ols_res, float(q_orig), qf, float(q_seas), float(q_ols), consensus
        )
        consensus_counts[props["test_consensus"]] = consensus_counts.get(props["test_consensus"], 0) + 1

    # Dipole correlations on common finite detrended anomalies
    by_id = {f["properties"]["basin_id"]: f["properties"] for f in features}
    for feat in features:
        props = feat["properties"]
        pid = props.get("dipole_partner_id")
        if not pid or pid not in by_id:
            continue
        da_dates, da = detrended_by_id[props["basin_id"]]
        db_dates, db = detrended_by_id[pid]
        map_a = {d: v for d, v in zip(da_dates, da) if math.isfinite(v)}
        common = [(map_a[d], v) for d, v in zip(db_dates, db) if math.isfinite(v) and d in map_a]
        if len(common) >= 12:
            arr = np.asarray(common, dtype=np.float64)
            aa = arr[:, 0] - float(np.mean(arr[:, 0]))
            bb = arr[:, 1] - float(np.mean(arr[:, 1]))
            denom = math.sqrt(float(np.dot(aa, aa)) * float(np.dot(bb, bb)))
            r_val = float(np.dot(aa, bb) / denom) if denom > 1e-8 else 0.0
        else:
            r_val = 0.0
        props["dipole_r"] = round(r_val, 4)
        partner = by_id[pid]
        opp = (props["theil_sen_slope"] * partner["theil_sen_slope"]) < 0.0
        props["pair_type"] = "confirmed_dipole" if (opp and r_val <= -0.15) else "regional_contrast"

    _write_json_atomic(INDEX_PATH, index_fc, compact=True)
    if GEOJSON_PATH.exists():
        geo_fc = json.loads(GEOJSON_PATH.read_text(encoding="utf-8"))
        for gf in geo_fc.get("features", []):
            g_bid = gf.get("properties", {}).get("basin_id")
            if g_bid in by_id:
                gf["properties"].update(by_id[g_bid])
                gf["properties"]["p_value_raw"] = by_id[g_bid]["p_value_corrected"]
                gf["properties"]["theil_sen_unit"] = "cm/yr"
                gf["properties"]["source_dataset"] = "GRACE/GRACE-FO JPL RL06.3 CRI + CSR RL06.3"
                gf["properties"].pop("bootstrap_ci_low", None)
                gf["properties"].pop("bootstrap_ci_high", None)
        _write_json_atomic(GEOJSON_PATH, geo_fc, compact=True)
    else:
        flagship = [f for f in features if f["properties"].get("is_flagship")]
        _write_json_atomic(GEOJSON_PATH, {"type": "FeatureCollection", "features": flagship}, compact=True)

    summary["basins_total"] = len(features)
    summary["basins_significant"] = n_sig
    summary["basins_inconclusive"] = len(features) - n_sig
    summary["significance_rate_pct"] = round(100.0 * n_sig / len(features), 1)
    summary["consensus_counts"] = consensus_counts
    summary["regime_shifts_detected"] = [
        {
            "basin_id": f["properties"]["basin_id"],
            "name": f["properties"]["name"],
            "breakpoint_year": f["properties"]["breakpoint_year"],
            "pettitt_p": f["properties"]["pettitt_p"],
            "optimal_driver": f["properties"]["optimal_driver"],
            "driver_r": f["properties"]["driver_r"],
        }
        for f in features
        if f["properties"]["is_significant_shift"]
    ]
    for d in summary.get("dipoles_detected", []):
        pa, pb = by_id[d["basin_a"]], by_id[d["basin_b"]]
        d["inverse_correlation_r"] = pa["dipole_r"]
        d["opposing_divergence"] = round(abs(pa["theil_sen_slope"] - pb["theil_sen_slope"]), 3)
        d["pair_type"] = pa.get("pair_type", "regional_contrast")
    _write_json_atomic(SUMMARY_PATH, summary)

    print(
        f"Recomputed {len(features)} basins | significant={n_sig} ({summary['significance_rate_pct']}%) | "
        f"consensus={consensus_counts}",
        flush=True,
    )


if __name__ == "__main__":
    main()
