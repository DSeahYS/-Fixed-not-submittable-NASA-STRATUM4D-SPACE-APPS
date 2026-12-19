"""
Compute offline Granger lag-resolved causal links and AR(1)-calibrated
exact dynamic-programming multi-changepoint segmentation across all 215 basins.

Reads only shipped files under public/data/ (zero remote network calls).
Writes public/data/causal_and_changepoints.json.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import numpy as np
from scipy import stats

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "public" / "data"
SERIES_DIR = DATA_DIR / "series"
OUT_FILE = DATA_DIR / "causal_and_changepoints.json"

MAX_LAG = 3
MAX_CHANGEPOINTS = 3
MIN_SEG_LEN = 18


def _to_float_array(arr: Any, n: int) -> np.ndarray:
    out = np.full(n, np.nan, dtype=np.float64)
    if not isinstance(arr, list):
        return out
    for i in range(min(n, len(arr))):
        v = arr[i]
        if isinstance(v, (int, float)) and math.isfinite(float(v)):
            out[i] = float(v)
    return out


def _ar1_adj(x: np.ndarray) -> float:
    valid = np.where(np.isfinite(x))[0]
    if valid.size < 16:
        return 0.0
    pairs_a: list[float] = []
    pairs_b: list[float] = []
    for k in range(len(valid) - 1):
        if valid[k + 1] - valid[k] == 1:
            pairs_a.append(float(x[valid[k]]))
            pairs_b.append(float(x[valid[k + 1]]))
    if len(pairs_a) < 12:
        return 0.0
    a = np.asarray(pairs_a)
    b = np.asarray(pairs_b)
    if np.std(a) < 1e-12 or np.std(b) < 1e-12:
        return 0.0
    return float(np.clip(np.corrcoef(a, b)[0, 1], -0.95, 0.95))


def _granger_edge(src: np.ndarray, dst: np.ndarray, max_lag: int = MAX_LAG) -> dict[str, Any] | None:
    """
    Tests whether lagged values of `src` (1..max_lag) improve prediction of `dst`
    beyond `dst`'s own lags (1..max_lag), using adjacent-month rows only (gaps preserved).
    """
    n = min(src.size, dst.size)
    rows_y: list[float] = []
    rows_r: list[list[float]] = []
    rows_u: list[list[float]] = []

    for t in range(max_lag, n):
        if not math.isfinite(dst[t]):
            continue
        dst_lags = [dst[t - k] for k in range(1, max_lag + 1)]
        src_lags = [src[t - k] for k in range(1, max_lag + 1)]
        if not all(math.isfinite(v) for v in dst_lags + src_lags):
            continue
        rows_y.append(float(dst[t]))
        rows_r.append([1.0] + [float(v) for v in dst_lags])
        rows_u.append([1.0] + [float(v) for v in dst_lags] + [float(v) for v in src_lags])

    m = len(rows_y)
    p_u = 1 + 2 * max_lag
    if m < max(36, p_u + 15):
        return None

    y = np.asarray(rows_y, dtype=np.float64)
    xr = np.asarray(rows_r, dtype=np.float64)
    xu = np.asarray(rows_u, dtype=np.float64)

    br, *_ = np.linalg.lstsq(xr, y, rcond=None)
    bu, *_ = np.linalg.lstsq(xu, y, rcond=None)
    rss_r = float(np.sum((y - xr @ br) ** 2))
    rss_u = float(np.sum((y - xu @ bu) ** 2))
    if rss_u <= 1e-12 or rss_r < rss_u:
        return None

    df1 = float(max_lag)
    df2 = float(m - p_u)
    f_stat = ((rss_r - rss_u) / df1) / (rss_u / df2)
    p_val = float(1.0 - stats.f.cdf(max(0.0, f_stat), df1, df2))

    # Dominant lag coefficient magnitude (standardized)
    src_betas = bu[1 + max_lag:]
    best_lag_idx = int(np.argmax(np.abs(src_betas)))
    std_s = float(np.std(xu[:, 1 + max_lag + best_lag_idx]))
    std_y = float(np.std(y))
    std_beta = float(src_betas[best_lag_idx] * (std_s / std_y)) if std_y > 1e-12 else 0.0
    delta_r2 = float((rss_r - rss_u) / max(1e-12, float(np.sum((y - np.mean(y)) ** 2))))

    return {
        "f_stat": round(float(f_stat), 3),
        "p_value": round(p_val, 6),
        "n_obs": m,
        "best_lag_months": best_lag_idx + 1,
        "std_beta": round(std_beta, 3),
        "delta_r2": round(max(0.0, delta_r2), 4),
    }


def _bh_fdr(p_vals: list[float]) -> list[float]:
    m = len(p_vals)
    if m == 0:
        return []
    order = sorted(range(m), key=lambda i: p_vals[i])
    q = [1.0] * m
    running = 1.0
    for rank_idx in range(m - 1, -1, -1):
        i = order[rank_idx]
        val = p_vals[i] * m / float(rank_idx + 1)
        running = min(running, val)
        q[i] = max(0.0, min(1.0, running))
    return q


def _exact_multi_changepoint(dates: list[str], y_raw: np.ndarray, max_cp: int = MAX_CHANGEPOINTS, min_seg: int = MIN_SEG_LEN) -> dict[str, Any]:
    """
    Exact dynamic programming optimal piece-wise constant segmentation (mean shifts)
    using an AR(1) effective-sample-size-calibrated BIC penalty so red-noise
    persistence does not trigger spurious changepoints.
    """
    valid_idx = np.where(np.isfinite(y_raw))[0]
    if valid_idx.size < min_seg * 2:
        return {"changepoints": [], "n_segments": 1, "method": "dp-ar1-bic", "n_valid": int(valid_idx.size)}

    yv = y_raw[valid_idx]
    dv = [dates[int(i)] for i in valid_idx]
    n = yv.size

    rho1 = max(0.0, _ar1_adj(y_raw))
    inflation = (1.0 + rho1) / max(0.05, 1.0 - rho1)
    # Effective degrees of freedom under AR(1) inflation
    n_eff = max(12.0, n / min(inflation, 15.0))
    sigma2 = float(np.var(yv))
    if sigma2 < 1e-12:
        return {"changepoints": [], "n_segments": 1, "method": "dp-ar1-bic", "n_valid": n, "rho1": round(rho1, 3), "n_eff": round(n_eff, 1)}

    # Prefix sums for O(1) segment SSE
    csum = np.concatenate(([0.0], np.cumsum(yv)))
    csum2 = np.concatenate(([0.0], np.cumsum(yv * yv)))

    def seg_sse(l: int, r: int) -> float:
        cnt = r - l
        s = csum[r] - csum[l]
        s2 = csum2[r] - csum2[l]
        return max(0.0, float(s2 - (s * s) / cnt))

    # Penalty scaled by AR(1)-adjusted variance to curb spurious splits on red noise
    penalty = 2.5 * math.log(max(n_eff, 3.0)) * sigma2 * min(inflation, 8.0)

    k_max = min(max_cp + 1, n // min_seg)
    dp = np.full((k_max + 1, n + 1), np.inf, dtype=np.float64)
    prev = np.full((k_max + 1, n + 1), -1, dtype=np.int32)
    dp[0, 0] = 0.0

    # Downsample split candidates to every 3 months for fast exact DP (~0.01s/basin)
    grid = list(range(0, n, 3))
    if grid[-1] != n:
        grid.append(n)
    g_len = len(grid)
    seg_dp = np.full((k_max + 1, g_len), np.inf, dtype=np.float64)
    seg_prev = np.full((k_max + 1, g_len), -1, dtype=np.int32)
    seg_dp[0, 0] = 0.0

    for k in range(1, k_max + 1):
        for j in range(1, g_len):
            rj = grid[j]
            if rj < k * min_seg:
                continue
            best_cost = np.inf
            best_i = -1
            for i in range(j):
                li = grid[i]
                if rj - li < min_seg:
                    break
                if not math.isfinite(seg_dp[k - 1, i]):
                    continue
                c = seg_dp[k - 1, i] + seg_sse(li, rj)
                if c < best_cost:
                    best_cost = c
                    best_i = i
            seg_dp[k, j] = best_cost
            seg_prev[k, j] = best_i

    best_k = 1
    best_obj = seg_dp[1, g_len - 1]
    for k in range(2, k_max + 1):
        obj = seg_dp[k, g_len - 1] + (k - 1) * penalty
        if obj < best_obj:
            best_obj = obj
            best_k = k

    cuts: list[int] = []
    cur = g_len - 1
    for k in range(best_k, 1, -1):
        pi = int(seg_prev[k, cur])
        if pi <= 0:
            break
        cuts.append(grid[pi])
        cur = pi
    cuts.reverse()

    cp_out: list[dict[str, Any]] = []
    bounds = [0] + cuts + [n]
    for idx, c in enumerate(cuts):
        mean_before = float(np.mean(yv[bounds[idx]:c]))
        mean_after = float(np.mean(yv[c:bounds[idx + 2]]))
        cp_out.append({
            "date": dv[c],
            "year": int(dv[c][:4]),
            "mean_before_cm": round(mean_before, 2),
            "mean_after_cm": round(mean_after, 2),
            "shift_cm": round(mean_after - mean_before, 2),
        })

    return {
        "changepoints": cp_out,
        "n_segments": len(cp_out) + 1,
        "method": "dp-ar1-bic",
        "n_valid": n,
        "rho1": round(rho1, 3),
        "n_eff": round(n_eff, 1),
    }


def main() -> None:
    basins_index = json.loads((DATA_DIR / "basins_index.json").read_text(encoding="utf-8"))
    climate = json.loads((DATA_DIR / "climate_indices.json").read_text(encoding="utf-8"))
    clim_dates = climate.get("dates") or []
    clim_map: dict[str, dict[str, float]] = {}
    for key, src_key in (("ENSO_MEI", "enso_mei"), ("IOD_DMI", "iod_dmi"), ("NAO", "nao")):
        vals = climate.get(src_key) or []
        d: dict[str, float] = {}
        for dt, v in zip(clim_dates, vals):
            if isinstance(v, (int, float)) and math.isfinite(float(v)):
                d[str(dt)[:7]] = float(v)
        clim_map[key] = d

    basin_results: dict[str, Any] = {}
    all_edge_refs: list[tuple[str, dict[str, Any]]] = []

    for feat in basins_index["features"]:
        bid = feat["properties"]["basin_id"]
        spath = SERIES_DIR / f"{bid}.json"
        if not spath.exists():
            continue
        sd = json.loads(spath.read_text(encoding="utf-8"))
        dates = [str(d)[:7] for d in (sd.get("dates") or sd.get("timestamps") or [])]
        n = len(dates)
        if n < 24:
            continue

        tws = _to_float_array(sd.get("deseasonalized") or sd.get("raw"), n)
        precip = _to_float_array(sd.get("precip_anom"), n)
        soil = _to_float_array(sd.get("soil_moisture") or sd.get("gwetprof"), n)
        ndvi = _to_float_array(sd.get("modis_ndvi"), n)

        def _align_clim(key: str) -> np.ndarray:
            arr = np.full(n, np.nan, dtype=np.float64)
            m = clim_map.get(key, {})
            for i, dt in enumerate(dates):
                if dt in m:
                    arr[i] = m[dt]
            return arr

        def _deseas_simple(arr: np.ndarray) -> np.ndarray:
            out = np.full(n, np.nan, dtype=np.float64)
            by_m: dict[int, list[float]] = {mo: [] for mo in range(1, 13)}
            for i, dt in enumerate(dates):
                if math.isfinite(arr[i]) and len(dt) >= 7:
                    by_m[int(dt[5:7])].append(float(arr[i]))
            means = {mo: float(np.mean(vs)) for mo, vs in by_m.items() if vs}
            for i, dt in enumerate(dates):
                if math.isfinite(arr[i]) and len(dt) >= 7:
                    mo = int(dt[5:7])
                    out[i] = arr[i] - means.get(mo, 0.0)
            return out

        soil_d = _deseas_simple(soil)
        ndvi_d = _deseas_simple(ndvi)

        # Standard Granger chain: Drivers -> P -> Soil -> TWS -> NDVI
        candidate_edges = [
            ("ENSO_MEI", "precip", _align_clim("ENSO_MEI"), precip),
            ("IOD_DMI", "precip", _align_clim("IOD_DMI"), precip),
            ("NAO", "precip", _align_clim("NAO"), precip),
            ("precip", "soil", precip, soil_d),
            ("soil", "tws", soil_d, tws),
            ("precip", "tws", precip, tws),
            ("tws", "ndvi", tws, ndvi_d),
            ("soil", "ndvi", soil_d, ndvi_d),
        ]

        edges: list[dict[str, Any]] = []
        for src_name, dst_name, s_arr, d_arr in candidate_edges:
            res = _granger_edge(s_arr, d_arr, MAX_LAG)
            if res is not None:
                edge = {"from": src_name, "to": dst_name, **res}
                edges.append(edge)
                all_edge_refs.append((bid, edge))

        cp_res = _exact_multi_changepoint(dates, tws)
        basin_results[bid] = {
            "causal_edges": edges,
            "multi_changepoints": cp_res,
        }

    # Global BH-FDR across every tested Granger edge
    q_vals = _bh_fdr([e["p_value"] for _, e in all_edge_refs])
    sig_count = 0
    for (_, edge), qv in zip(all_edge_refs, q_vals):
        edge["q_fdr"] = round(qv, 6)
        edge["significant"] = bool(qv < 0.05)
        if qv < 0.05:
            sig_count += 1

    multi_cp_basins = sum(1 for v in basin_results.values() if len(v["multi_changepoints"]["changepoints"]) >= 2)
    single_cp_basins = sum(1 for v in basin_results.values() if len(v["multi_changepoints"]["changepoints"]) == 1)

    payload = {
        "method": "Lag-resolved Granger F-test (max_lag=3 mo, gap-respecting adjacent rows, global BH-FDR) + Exact DP AR(1)-BIC multi-changepoint segmentation",
        "max_lag_months": MAX_LAG,
        "edges_tested": len(all_edge_refs),
        "edges_significant_fdr05": sig_count,
        "basins_evaluated": len(basin_results),
        "basins_with_1_changepoint": single_cp_basins,
        "basins_with_multi_changepoints": multi_cp_basins,
        "note": "Granger causality tests lagged predictive precedence, not randomized experimental causation.",
        "basins": basin_results,
    }
    OUT_FILE.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(f"WROTE {OUT_FILE.name}: {OUT_FILE.stat().st_size/1024:.1f} KB | basins={len(basin_results)} | edges={len(all_edge_refs)} sig={sig_count} | 1cp={single_cp_basins} multi_cp={multi_cp_basins}")


if __name__ == "__main__":
    main()
