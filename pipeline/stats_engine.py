"""
Pure-math statistical engine for Stratum-4D Hydrological Trend Detection.
Used by process_basins.py, recompute_stats.py, and test_pipeline.py.

All estimators handle missing observations (None / NaN) natively without
synthetic gap interpolation or double pre-whitening.
"""

from __future__ import annotations

import math
from typing import Any, Sequence

import numpy as np
from scipy import stats


def _filter_finite_pairs(years: Sequence[Any], values: Sequence[Any]) -> tuple[np.ndarray, np.ndarray]:
    """Return sorted 1D float64 arrays (t, y) keeping only finite pairs."""
    pairs: list[tuple[float, float]] = []
    for t_raw, y_raw in zip(years, values):
        if t_raw is None or y_raw is None:
            continue
        try:
            tf = float(t_raw)
            yf = float(y_raw)
        except (TypeError, ValueError):
            continue
        if math.isfinite(tf) and math.isfinite(yf):
            pairs.append((tf, yf))
    if not pairs:
        return np.empty(0, dtype=np.float64), np.empty(0, dtype=np.float64)
    pairs.sort(key=lambda p: p[0])
    arr = np.asarray(pairs, dtype=np.float64)
    return arr[:, 0], arr[:, 1]


def _filter_finite_1d(values: Sequence[Any]) -> np.ndarray:
    """Return 1D float64 array preserving chronological order, dropping None/NaN/Inf."""
    out: list[float] = []
    for v in values:
        if v is None:
            continue
        try:
            vf = float(v)
        except (TypeError, ValueError):
            continue
        if math.isfinite(vf):
            out.append(vf)
    return np.asarray(out, dtype=np.float64)


def _tie_corrected_mk_var(y: np.ndarray) -> float:
    """Tie-corrected Mann-Kendall variance Var(S)."""
    n = len(y)
    if n < 2:
        return 1.0
    _, counts = np.unique(y, return_counts=True)
    tie_term = float(np.sum(counts * (counts - 1) * (2 * counts + 5)))
    var_s = (n * (n - 1) * (2 * n + 5) - tie_term) / 18.0
    return max(1e-12, float(var_s))


def _mk_s_stat(y: np.ndarray) -> float:
    """Compute Mann-Kendall S statistic on finite 1D array y."""
    n = len(y)
    if n < 2:
        return 0.0
    i_idx, j_idx = np.triu_indices(n, k=1)
    return float(np.sum(np.sign(y[j_idx] - y[i_idx])))


def _mk_z_and_p(s: float, var_s: float) -> tuple[float, float]:
    """Continuity-corrected Mann-Kendall Z and two-sided p-value."""
    if var_s <= 0.0:
        return 0.0, 1.0
    sd = math.sqrt(var_s)
    if s > 0.0:
        z = (s - 1.0) / sd
    elif s < 0.0:
        z = (s + 1.0) / sd
    else:
        z = 0.0
    p = float(2.0 * stats.norm.sf(abs(z)))
    return float(z), min(1.0, max(0.0, p))


def theil_sen_elapsed(
    years: Sequence[Any],
    values: Sequence[Any],
) -> dict[str, float]:
    """
    Pairwise Theil-Sen median slope on real elapsed decimal years (dt > 1e-6),
    with Sen's (1968) analytical 95% confidence interval using tie-aware Var(S).
    """
    t, y = _filter_finite_pairs(years, values)
    n = len(y)
    if n < 3:
        intercept = float(np.median(y)) if n > 0 else 0.0
        return {"slope": 0.0, "intercept": intercept, "ci_low": 0.0, "ci_high": 0.0}

    i_idx, j_idx = np.triu_indices(n, k=1)
    dt = t[j_idx] - t[i_idx]
    valid_dt = dt > 1e-6
    if not np.any(valid_dt):
        intercept = float(np.median(y))
        return {"slope": 0.0, "intercept": intercept, "ci_low": 0.0, "ci_high": 0.0}

    slopes = (y[j_idx[valid_dt]] - y[i_idx[valid_dt]]) / dt[valid_dt]
    slopes.sort()
    m = len(slopes)
    slope = float(np.median(slopes))
    intercept = float(np.median(y - slope * t))

    var_s = _tie_corrected_mk_var(y)
    z_crit = float(stats.norm.ppf(0.975))
    c_alpha = z_crit * math.sqrt(var_s)

    m1 = (m - c_alpha) / 2.0
    m2 = (m + c_alpha) / 2.0
    idx_low = max(0, min(m - 1, int(math.floor(m1))))
    idx_high = max(0, min(m - 1, int(math.ceil(m2)) - 1))
    if idx_high < idx_low:
        idx_high = idx_low

    ci_low = min(slope, float(slopes[idx_low]))
    ci_high = max(slope, float(slopes[idx_high]))
    return {
        "slope": slope,
        "intercept": intercept,
        "ci_low": ci_low,
        "ci_high": ci_high,
    }


def mann_kendall_original(values: Sequence[Any]) -> dict[str, float]:
    """Standard Mann-Kendall test with tie-corrected Var(S) and no pre-whitening."""
    y = _filter_finite_1d(values)
    n = len(y)
    if n < 3:
        return {"s": 0.0, "tau": 0.0, "var_s": 1.0, "z": 0.0, "p": 1.0}

    s = _mk_s_stat(y)
    var_s = _tie_corrected_mk_var(y)
    z, p = _mk_z_and_p(s, var_s)
    tau = float(s / (0.5 * n * (n - 1)))
    return {"s": s, "tau": tau, "var_s": var_s, "z": z, "p": p}


def mann_kendall_hamed_rao(
    years: Sequence[Any],
    values: Sequence[Any],
) -> dict[str, float]:
    """
    Hamed & Rao (1998) Modified Mann-Kendall test on un-whitened valid observations.
    Detrends via Theil-Sen on real elapsed years, ranks residuals, and inflates Var(S)
    using statistically significant rank autocorrelations (lags k = 1..min(12, n-2)).
    """
    t, y = _filter_finite_pairs(years, values)
    n = len(y)
    if n < 4:
        return {
            "s": 0.0,
            "tau": 0.0,
            "var_s": 1.0,
            "var_s_star": 1.0,
            "n_star": float(max(1, n)),
            "rho1": 0.0,
            "z": 0.0,
            "p": 1.0,
        }

    s = _mk_s_stat(y)
    var_s = _tie_corrected_mk_var(y)
    tau = float(s / (0.5 * n * (n - 1)))

    ts = theil_sen_elapsed(t, y)
    residuals = y - (ts["intercept"] + ts["slope"] * t)

    ranks = stats.rankdata(residuals)
    rank_dev = ranks - (n + 1.0) / 2.0
    rank_var = float(np.dot(rank_dev, rank_dev))

    max_k = min(12, n - 2)
    crit_val = 1.96 / math.sqrt(n)
    eta_sum = 0.0
    rho1 = 0.0

    if rank_var > 1e-12:
        den = rank_var / n
        for k in range(1, max_k + 1):
            num = float(np.dot(rank_dev[:-k], rank_dev[k:])) / (n - k)
            rho_k = num / den if den > 1e-12 else 0.0
            if k == 1:
                rho1 = float(rho_k)
            if abs(rho_k) > crit_val:
                weight = (n - k) * (n - k - 1) * (n - k - 2)
                eta_sum += weight * rho_k

    eta = max(1.0, 1.0 + (2.0 / (n * (n - 1) * (n - 2))) * eta_sum)
    var_s_star = var_s * eta
    n_star = max(3.0, float(n) / eta)
    z, p = _mk_z_and_p(s, var_s_star)

    return {
        "s": s,
        "tau": tau,
        "var_s": var_s,
        "var_s_star": float(var_s_star),
        "n_star": float(n_star),
        "rho1": float(rho1),
        "z": z,
        "p": p,
    }


def _extract_month(date_val: Any) -> int:
    if hasattr(date_val, "month"):
        return int(date_val.month)
    s = str(date_val)
    if len(s) >= 7 and s[4] == "-":
        return int(s[5:7])
    raise ValueError(f"Cannot extract calendar month from date: {date_val!r}")


def mann_kendall_seasonal(
    dates: Sequence[Any],
    values: Sequence[Any],
) -> dict[str, float]:
    """
    Hirsch & Slack (1982) Seasonal Mann-Kendall test across the 12 calendar months
    on un-whitened finite observations.
    """
    buckets: dict[int, list[float]] = {m: [] for m in range(1, 13)}
    for d, v in zip(dates, values):
        if v is None:
            continue
        try:
            vf = float(v)
        except (TypeError, ValueError):
            continue
        if not math.isfinite(vf):
            continue
        m = _extract_month(d)
        buckets[m].append(vf)

    s_total = 0.0
    var_total = 0.0
    for m in range(1, 13):
        ym_vals = np.asarray(buckets[m], dtype=np.float64)
        if len(ym_vals) < 2:
            continue
        s_total += _mk_s_stat(ym_vals)
        var_total += _tie_corrected_mk_var(ym_vals)

    if var_total <= 0.0:
        return {"s": 0.0, "z": 0.0, "p": 1.0}

    z, p = _mk_z_and_p(s_total, var_total)
    return {"s": float(s_total), "z": z, "p": p}


def ols_ar1_ttest(
    years: Sequence[Any],
    values: Sequence[Any],
) -> dict[str, float]:
    """
    OLS linear trend t-test adjusted for lag-1 AR(1) residual autocorrelation
    using Bartlett effective sample size n_eff = n * (1 - rho1) / (1 + rho1).
    """
    t, y = _filter_finite_pairs(years, values)
    n = len(y)
    if n < 4:
        return {"slope": 0.0, "se": 0.0, "t": 0.0, "p": 1.0, "rho1": 0.0, "n_eff": float(max(1, n))}

    t_mean = float(np.mean(t))
    y_mean = float(np.mean(y))
    t_c = t - t_mean
    s_tt = float(np.dot(t_c, t_c))
    if s_tt <= 1e-12:
        return {"slope": 0.0, "se": 0.0, "t": 0.0, "p": 1.0, "rho1": 0.0, "n_eff": float(n)}

    slope = float(np.dot(t_c, y - y_mean) / s_tt)
    intercept = y_mean - slope * t_mean
    resid = y - (intercept + slope * t)

    r_c = resid - float(np.mean(resid))
    denom = float(np.dot(r_c, r_c))
    if denom > 1e-12:
        rho1 = float(np.dot(r_c[:-1], r_c[1:]) / denom)
    else:
        rho1 = 0.0
    rho1 = max(0.0, min(0.90, rho1))

    vif = (1.0 + rho1) / (1.0 - rho1)
    n_eff = max(3.0, float(n) * (1.0 - rho1) / (1.0 + rho1))

    s2 = float(np.dot(resid, resid)) / max(1, n - 2)
    se = math.sqrt(max(0.0, (s2 / s_tt) * vif))
    t_stat = slope / se if se > 1e-12 else 0.0
    df = max(1.0, n_eff - 2.0)
    p = float(2.0 * stats.t.sf(abs(t_stat), df=df))

    return {
        "slope": float(slope),
        "se": float(se),
        "t": float(t_stat),
        "p": min(1.0, max(0.0, p)),
        "rho1": float(rho1),
        "n_eff": float(n_eff),
    }


def benjamini_hochberg(pvals: Sequence[Any]) -> np.ndarray:
    """Standard Benjamini-Hochberg step-up FDR control returning q-values clamped <= 1.0."""
    p = np.asarray([float(x) if x is not None else 1.0 for x in pvals], dtype=np.float64)
    n = len(p)
    if n == 0:
        return np.empty(0, dtype=np.float64)
    p = np.clip(np.nan_to_num(p, nan=1.0), 0.0, 1.0)
    order = np.argsort(p)
    ranked_p = p[order]
    q_sorted = ranked_p * n / (np.arange(1, n + 1, dtype=np.float64))
    q_sorted = np.minimum.accumulate(q_sorted[::-1])[::-1]
    qvals = np.empty(n, dtype=np.float64)
    qvals[order] = np.minimum(q_sorted, 1.0)
    return qvals


def moving_block_bootstrap_ci(
    years: Sequence[Any],
    values: Sequence[Any],
    block_len: int = 12,
    n_boot: int = 500,
    seed: int = 42,
) -> tuple[float, float]:
    """
    Residual moving-block bootstrap 95% CI for Theil-Sen slope.
    Resamples contiguous blocks of length `block_len` from Theil-Sen residuals
    and adds them back to the deterministic trend line so secular trend and ENSO
    clustering are preserved.
    """
    t, y = _filter_finite_pairs(years, values)
    n = len(y)
    if n < 3:
        return 0.0, 0.0

    ts = theil_sen_elapsed(t, y)
    slope = ts["slope"]
    intercept = ts["intercept"]
    residuals = y - (intercept + slope * t)

    i_idx, j_idx = np.triu_indices(n, k=1)
    dt = t[j_idx] - t[i_idx]
    valid_dt = dt > 1e-6
    if not np.any(valid_dt):
        return slope, slope
    ii = i_idx[valid_dt]
    jj = j_idx[valid_dt]
    inv_dt = 1.0 / dt[valid_dt]

    bl = max(1, min(int(block_len), n))
    max_start = n - bl + 1
    k_blocks = int(math.ceil(n / bl))
    rng = np.random.default_rng(seed)

    boot_slopes = np.empty(n_boot, dtype=np.float64)
    offsets = np.arange(bl)
    for b in range(n_boot):
        starts = rng.integers(0, max_start, size=k_blocks)
        idx = (starts[:, None] + offsets[None, :]).ravel()[:n]
        r_boot = residuals[idx]
        # Identity: ((trend_j + r_j) - (trend_i + r_i)) / dt = slope + (r_j - r_i) / dt
        boot_slopes[b] = slope + float(np.median((r_boot[jj] - r_boot[ii]) * inv_dt))

    ci_low = float(np.percentile(boot_slopes, 2.5))
    ci_high = float(np.percentile(boot_slopes, 97.5))
    return ci_low, ci_high


def _extract_year(d: Any) -> int:
    if hasattr(d, "year"):
        return int(d.year)
    return int(str(d)[:4])


def pettitt_test(
    dates: Sequence[Any],
    values: Sequence[Any],
) -> tuple[int, float]:
    """
    Vectorized Pettitt (1979) non-parametric change-point test on finite values.
    For multi-observation-per-year series with >= 48 finite observations, aggregates
    to calendar-year means first so strong monthly AR(1) persistence (rho1 ~ 0.85-0.91)
    does not trigger spurious breakpoints. Returns (breakpoint_year, pettitt_p) with p >= 1e-4.
    """
    valid_dates: list[Any] = []
    valid_vals: list[float] = []
    for d, v in zip(dates, values):
        if v is None:
            continue
        try:
            vf = float(v)
        except (TypeError, ValueError):
            continue
        if math.isfinite(vf):
            valid_dates.append(d)
            valid_vals.append(vf)

    n = len(valid_vals)
    if n < 4:
        yr = _extract_year(dates[0]) if dates else 2002
        return yr, 1.0

    if n >= 48:
        year_buckets: dict[int, list[float]] = {}
        for d, vf in zip(valid_dates, valid_vals):
            year_buckets.setdefault(_extract_year(d), []).append(vf)

        if any(len(vs) > 1 for vs in year_buckets.values()):
            sorted_years = sorted(year_buckets.keys())
            years_ge3 = [yr for yr in sorted_years if len(year_buckets[yr]) >= 3]
            annual_years = years_ge3 if len(years_ge3) >= 6 else sorted_years
            if len(annual_years) >= 6:
                annual_y = np.asarray(
                    [float(np.mean(year_buckets[yr])) for yr in annual_years],
                    dtype=np.float64,
                )
                n_a = len(annual_y)
                sign_mat = np.sign(annual_y[:, None] - annual_y[None, :])
                u = np.cumsum(np.sum(sign_mat, axis=1))[:-1]
                bp_idx = int(np.argmax(np.abs(u)))
                k_max = float(abs(u[bp_idx]))
                p_val = 2.0 * math.exp(-6.0 * (k_max ** 2) / (n_a ** 3 + n_a ** 2))
                p_val = max(1e-4, min(1.0, p_val))
                return int(annual_years[bp_idx]), float(p_val)

    y = np.asarray(valid_vals, dtype=np.float64)
    sign_mat = np.sign(y[:, None] - y[None, :])
    row_sums = np.sum(sign_mat, axis=1)
    u = np.cumsum(row_sums)[:-1]
    k = int(np.argmax(np.abs(u)))
    k_max = float(abs(u[k]))
    p = 2.0 * math.exp(-6.0 * (k_max ** 2) / (n ** 3 + n ** 2))
    p = max(1e-4, min(1.0, p))

    bp_year = _extract_year(valid_dates[k])
    return bp_year, float(p)


def paired_newey_west_hac(
    years_a: Sequence[Any],
    vals_a: Sequence[Any],
    years_b: Sequence[Any],
    vals_b: Sequence[Any],
) -> dict[str, float]:
    """
    Paired difference trend test D_t = y_a(t) - y_b(t) on common valid epochs
    with Newey-West Bartlett HAC standard errors (lag L = int(4 * (n/100)^(2/9))).
    """
    map_a: dict[float, float] = {}
    for t_raw, v_raw in zip(years_a, vals_a):
        if t_raw is None or v_raw is None:
            continue
        try:
            tf, vf = round(float(t_raw), 4), float(v_raw)
        except (TypeError, ValueError):
            continue
        if math.isfinite(tf) and math.isfinite(vf):
            map_a[tf] = vf

    common: list[tuple[float, float]] = []
    for t_raw, v_raw in zip(years_b, vals_b):
        if t_raw is None or v_raw is None:
            continue
        try:
            tf, vf = round(float(t_raw), 4), float(v_raw)
        except (TypeError, ValueError):
            continue
        if math.isfinite(tf) and math.isfinite(vf) and tf in map_a:
            common.append((tf, map_a[tf] - vf))

    common.sort(key=lambda item: item[0])
    n = len(common)
    if n < 4:
        return {
            "delta_beta": 0.0,
            "se": 0.0,
            "t": 0.0,
            "p": 1.0,
            "ci_low": 0.0,
            "ci_high": 0.0,
            "n": float(n),
            "lag": 0.0,
        }

    arr = np.asarray(common, dtype=np.float64)
    t = arr[:, 0]
    d = arr[:, 1]

    t_c = t - float(np.mean(t))
    d_mean = float(np.mean(d))
    s_tt = float(np.dot(t_c, t_c))
    if s_tt <= 1e-12:
        return {
            "delta_beta": 0.0,
            "se": 0.0,
            "t": 0.0,
            "p": 1.0,
            "ci_low": 0.0,
            "ci_high": 0.0,
            "n": float(n),
            "lag": 0.0,
        }

    delta_beta = float(np.dot(t_c, d - d_mean) / s_tt)
    intercept = d_mean - delta_beta * float(np.mean(t))
    resid = d - (intercept + delta_beta * t)

    score = t_c * resid
    omega = float(np.dot(score, score))
    lag = max(1, min(n - 1, int(4.0 * ((n / 100.0) ** (2.0 / 9.0)))))
    for l_idx in range(1, lag + 1):
        w = 1.0 - (l_idx / (lag + 1.0))
        gamma_l = float(np.dot(score[l_idx:], score[:-l_idx]))
        omega += 2.0 * w * gamma_l

    df = max(1, n - 2)
    dof_adj = float(n) / float(df)
    var_beta = dof_adj * max(0.0, omega) / (s_tt ** 2)
    se = math.sqrt(var_beta)
    t_stat = delta_beta / se if se > 1e-12 else 0.0
    p = float(2.0 * stats.t.sf(abs(t_stat), df=df))
    t_crit = float(stats.t.ppf(0.975, df=df))
    ci_low = delta_beta - t_crit * se
    ci_high = delta_beta + t_crit * se

    return {
        "delta_beta": float(delta_beta),
        "se": float(se),
        "t": float(t_stat),
        "p": min(1.0, max(0.0, p)),
        "ci_low": float(ci_low),
        "ci_high": float(ci_high),
        "n": float(n),
        "lag": float(lag),
    }


def compute_consensus(
    p_orig: float,
    p_hr: float,
    p_seas: float,
    p_ols: float,
    alpha: float = 0.05,
) -> str:
    """
    4-test methodological consensus across Original MK, Hamed-Rao MMK,
    Seasonal MK, and AR(1)-adjusted OLS t-test.
    """
    pvals = [float(p_orig), float(p_hr), float(p_seas), float(p_ols)]
    if all(p < alpha for p in pvals):
        return "AGREE_SIGNIFICANT"
    if all(p >= alpha for p in pvals):
        return "AGREE_NOT_SIGNIFICANT"
    return "METHODS_DISAGREE"


def build_four_test_consensus(
    mk0: dict[str, float],
    hr: dict[str, float],
    seas: dict[str, float],
    ols: dict[str, float],
    q_orig: float,
    q_hr: float,
    q_seas: float,
    q_ols: float,
    consensus: str,
    alpha: float = 0.05,
) -> dict[str, Any]:
    """Build the frontend-aligned four_test_consensus payload for one basin."""
    return {
        "mk_original": {
            "z": round(float(mk0["z"]), 4),
            "p": round(float(mk0["p"]), 5),
            "q": round(float(q_orig), 5),
            "significant": bool(q_orig < alpha),
        },
        "mk_hamed_rao": {
            "z": round(float(hr["z"]), 4),
            "p": round(float(hr["p"]), 5),
            "q": round(float(q_hr), 5),
            "n_star": round(float(hr["n_star"]), 2),
            "significant": bool(q_hr < alpha),
        },
        "mk_seasonal": {
            "z": round(float(seas["z"]), 4),
            "p": round(float(seas["p"]), 5),
            "q": round(float(q_seas), 5),
            "significant": bool(q_seas < alpha),
        },
        "ols_ar1": {
            "slope": round(float(ols["slope"]), 4),
            "t": round(float(ols["t"]), 4),
            "p": round(float(ols["p"]), 5),
            "q": round(float(q_ols), 5),
            "rho1": round(float(ols["rho1"]), 4),
            "significant": bool(q_ols < alpha),
        },
        "consensus": consensus,
        "methods_disagree": bool(consensus == "METHODS_DISAGREE"),
    }


def fit_trend_regime_bic(
    t_years: Sequence[Any],
    y: Sequence[Any],
) -> dict[str, Any] | None:
    """
    Compare 4 temporal regime models via Gaussian log-likelihood BIC:
      - null (k=2): constant mean
      - linear (k=3): OLS linear trend on centered years
      - step (k=4): best interior step split leaving >= max(6, int(0.15*n)) points per side
      - quadratic (k=4): OLS quadratic a + b*t_c + c*t_c^2 on centered years
    Returns None if fewer than 24 finite pairs exist.
    delta_bic_*_vs_linear = bic_linear - bic_model (positive => model improves over linear).
    """
    t, y_arr = _filter_finite_pairs(t_years, y)
    n = len(y_arr)
    if n < 24:
        return None

    t_c = t - float(np.mean(t))
    ln_n = math.log(n)

    def _gauss_bic(rss: float, k_params: int) -> float:
        sigma2 = max(rss / n, 1e-12)
        return float(n * math.log(sigma2) + k_params * ln_n)

    y_mean = float(np.mean(y_arr))
    rss_null = float(np.sum((y_arr - y_mean) ** 2))
    bic_null = _gauss_bic(rss_null, 2)

    s_tt = float(np.dot(t_c, t_c))
    if s_tt > 1e-12:
        slope_lin = float(np.dot(t_c, y_arr - y_mean) / s_tt)
        rss_linear = float(np.sum((y_arr - (y_mean + slope_lin * t_c)) ** 2))
    else:
        rss_linear = rss_null
    bic_linear = _gauss_bic(rss_linear, 3)

    min_side = max(6, int(0.15 * n))
    best_s = min_side
    best_rss_step = float("inf")
    best_mu_left = y_mean
    best_mu_right = y_mean

    csum = np.cumsum(y_arr)
    csum2 = np.cumsum(y_arr * y_arr)
    total_sum = float(csum[-1])
    total_sum2 = float(csum2[-1])
    for s in range(min_side, n - min_side + 1):
        n_l = s
        n_r = n - s
        sum_l = float(csum[s - 1])
        sum_r = total_sum - sum_l
        rss_l = float(csum2[s - 1]) - (sum_l * sum_l) / n_l
        rss_r = (total_sum2 - float(csum2[s - 1])) - (sum_r * sum_r) / n_r
        rss_s = max(0.0, rss_l + rss_r)
        if rss_s < best_rss_step:
            best_rss_step = rss_s
            best_s = s
            best_mu_left = sum_l / n_l
            best_mu_right = sum_r / n_r

    bic_step = _gauss_bic(best_rss_step, 4)
    step_year = round(float(t[best_s]), 2)
    step_magnitude = float(best_mu_right - best_mu_left)

    def _ols_slope(t_seg: np.ndarray, y_seg: np.ndarray) -> float:
        if len(t_seg) < 2:
            return 0.0
        tc = t_seg - float(np.mean(t_seg))
        denom = float(np.dot(tc, tc))
        if denom <= 1e-12:
            return 0.0
        return float(np.dot(tc, y_seg - float(np.mean(y_seg))) / denom)

    pre_slope = _ols_slope(t[:best_s], y_arr[:best_s])
    post_slope = _ols_slope(t[best_s:], y_arr[best_s:])

    design = np.column_stack([np.ones(n, dtype=np.float64), t_c, t_c * t_c])
    coef, _, _, _ = np.linalg.lstsq(design, y_arr, rcond=None)
    y_quad = design @ coef
    rss_quad = float(np.sum((y_arr - y_quad) ** 2))
    bic_quadratic = _gauss_bic(rss_quad, 4)
    quadratic_accel = float(2.0 * coef[2])

    bics = {
        "null": bic_null,
        "linear": bic_linear,
        "step": bic_step,
        "quadratic": bic_quadratic,
    }
    best_model = min(bics, key=lambda name: bics[name])
    regime_map = {
        "step": "abrupt_step",
        "quadratic": "accelerating_trend",
        "linear": "steady_trend",
        "null": "stable_or_noisy",
    }

    return {
        "best_model": best_model,
        "bic_null": round(bic_null, 2),
        "bic_linear": round(bic_linear, 2),
        "bic_step": round(bic_step, 2),
        "bic_quadratic": round(bic_quadratic, 2),
        "delta_bic_step_vs_linear": round(bic_linear - bic_step, 2),
        "delta_bic_quad_vs_linear": round(bic_linear - bic_quadratic, 2),
        "quadratic_accel_cm_yr2": round(quadratic_accel, 4),
        "step_year": step_year,
        "step_magnitude": round(step_magnitude, 3),
        "pre_slope": round(pre_slope, 4),
        "post_slope": round(post_slope, 4),
        "regime_label": regime_map[best_model],
    }


def _to_float_nan_array(values: Sequence[Any]) -> np.ndarray:
    """Convert sequence possibly containing None/NaN/strings into 1D float64 array with NaN for invalid entries."""
    out = np.full(len(values), np.nan, dtype=np.float64)
    for i, v in enumerate(values):
        if v is None:
            continue
        try:
            vf = float(v)
        except (TypeError, ValueError):
            continue
        if math.isfinite(vf):
            out[i] = vf
    return out


def iaaft_surrogate_pair_test(
    x: Sequence[Any],
    y: Sequence[Any],
    n_surrogates: int = 1000,
    seed: int = 42,
    max_iter: int = 25,
) -> dict[str, Any]:
    """
    Two-sided Iterative Amplitude Adjusted Fourier Transform (IAAFT; Schreiber & Schmitz 1996)
    surrogate correlation test between aligned 1D series `x` and `y`.

    Masks non-finite pairs together, linearly detrends both series on observed timestamps,
    and generates `n_surrogates` IAAFT surrogates of `x` preserving both its marginal
    amplitude distribution and power spectrum. Internal gaps are linearly interpolated
    solely for FFT spectrum estimation; correlations are evaluated strictly on the real
    observed mask. Uses Phipson & Smyth (2010) exact empirical p-value:
      p_iaaft = (1 + count(|r_surr| >= |r_obs|)) / (n_surrogates + 1)
    """
    x_arr = _to_float_nan_array(x)
    y_arr = _to_float_nan_array(y)
    if len(x_arr) != len(y_arr):
        raise ValueError(f"iaaft_surrogate_pair_test requires equal-length arrays (got {len(x_arr)} and {len(y_arr)})")

    valid = np.isfinite(x_arr) & np.isfinite(y_arr)
    n = int(np.sum(valid))
    if n < 24:
        return {"r": 0.0, "p_iaaft": 1.0, "n": n, "n_surrogates": 0}

    n_surr = max(1, int(n_surrogates))
    n_iter = max(1, int(max_iter))

    t_all = np.arange(len(x_arr), dtype=np.float64)
    t_v = t_all[valid]
    tc = t_v - float(np.mean(t_v))
    s_tt = float(np.dot(tc, tc))

    def _lin_detrend(vals: np.ndarray) -> np.ndarray:
        yc = vals - float(np.mean(vals))
        if s_tt > 1e-12:
            slope = float(np.dot(tc, yc) / s_tt)
            yc = yc - slope * tc
        return yc - float(np.mean(yc))

    x_det = _lin_detrend(x_arr[valid])
    y_det = _lin_detrend(y_arr[valid])

    x_norm = float(np.linalg.norm(x_det))
    y_norm = float(np.linalg.norm(y_det))
    if x_norm <= 1e-12 or y_norm <= 1e-12:
        return {"r": 0.0, "p_iaaft": 1.0, "n": n, "n_surrogates": n_surr}

    r_obs = float(np.dot(x_det, y_det) / (x_norm * y_norm))
    r_obs = max(-1.0, min(1.0, r_obs))

    # Build contiguous working vector spanning first..last observed index.
    # Only internal gaps are interpolated, strictly for FFT power-spectrum estimation.
    valid_indices = np.flatnonzero(valid)
    start_idx = int(valid_indices[0])
    end_idx = int(valid_indices[-1])
    span_len = end_idx - start_idx + 1
    obs_mask = valid[start_idx : end_idx + 1]

    if span_len == n:
        x_work = x_det.copy()
    else:
        obs_pos = np.flatnonzero(obs_mask).astype(np.float64)
        grid_pos = np.arange(span_len, dtype=np.float64)
        x_work = np.interp(grid_pos, obs_pos, x_det)
        x_work = x_work - float(np.mean(x_work))

    target_amp = np.abs(np.fft.rfft(x_work))
    sorted_vals = np.sort(x_work)

    rng = np.random.default_rng(seed)
    base = np.broadcast_to(x_work, (n_surr, span_len))
    surr = rng.permuted(base, axis=1)

    prev_order: np.ndarray | None = None
    for _ in range(n_iter):
        spec = np.fft.rfft(surr, axis=1)
        mag = np.abs(spec)
        phases = np.where(mag > 1e-12, spec / np.where(mag > 1e-12, mag, 1.0), 1.0 + 0.0j)
        spec_adj = target_amp[None, :] * phases
        r_step = np.fft.irfft(spec_adj, n=span_len, axis=1)
        order = np.argsort(r_step, axis=1)
        np.put_along_axis(surr, order, sorted_vals[None, :], axis=1)
        if prev_order is not None and np.array_equal(order, prev_order):
            break
        prev_order = order

    # Evaluate correlations strictly on the real observed mask (no interpolated gap values).
    surr_obs = surr[:, obs_mask]
    surr_c = surr_obs - np.mean(surr_obs, axis=1, keepdims=True)
    surr_norm = np.linalg.norm(surr_c, axis=1)
    dots = surr_c @ y_det
    r_surr = np.where(surr_norm > 1e-12, dots / (np.where(surr_norm > 1e-12, surr_norm, 1.0) * y_norm), 0.0)

    exceed = int(np.sum(np.abs(r_surr) >= abs(r_obs)))
    p_iaaft = float((1 + exceed) / (n_surr + 1))
    p_iaaft = min(1.0, max(0.0, p_iaaft))

    return {
        "r": round(r_obs, 4),
        "p_iaaft": round(p_iaaft, 6),
        "n": n,
        "n_surrogates": n_surr,
    }
