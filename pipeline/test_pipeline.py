"""
Verification suite for Stratum-4D statistical engine and static pipeline outputs.
Run with: pytest pipeline/test_pipeline.py
"""

from __future__ import annotations

import json
import math
from pathlib import Path
import sys

import numpy as np
import pymannkendall as mk
import pytest
from scipy import stats

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import stats_engine as se  # noqa: E402

ROOT_DIR = PIPELINE_DIR.parent
PUBLIC_DATA = ROOT_DIR / "public" / "data"


def test_theil_sen_elapsed_recovers_slope_with_gaps() -> None:
    years = np.linspace(2002.29, 2026.71, 294)
    values = -1.75 * (years - 2002.29) + 10.0
    values[183:194] = np.nan  # 2017-07..2018-05 gap
    res = se.theil_sen_elapsed(years, values)
    assert math.isclose(res["slope"], -1.75, abs_tol=1e-6)
    assert res["ci_low"] <= res["slope"] <= res["ci_high"]


def test_mann_kendall_suite_consensus_significant() -> None:
    years = np.linspace(2002.29, 2026.71, 120)
    dates = [f"{2002 + (3 + i) // 12:04d}-{(3 + i) % 12 + 1:02d}" for i in range(120)]
    values = 1.2 * (years - 2002.29) + 0.3 * np.sin(np.arange(120))
    values[50:55] = np.nan

    mk0 = se.mann_kendall_original(values)
    hr = se.mann_kendall_hamed_rao(years, values)
    seas = se.mann_kendall_seasonal(dates, values)
    ols = se.ols_ar1_ttest(years, values)

    assert mk0["p"] < 0.05
    assert hr["p"] < 0.05
    assert seas["p"] < 0.05
    assert ols["p"] < 0.05
    assert se.compute_consensus(mk0["p"], hr["p"], seas["p"], ols["p"]) == "AGREE_SIGNIFICANT"


def test_moving_block_bootstrap_deterministic_and_brackets_slope() -> None:
    years = np.linspace(2002.29, 2026.71, 200)
    rng = np.random.default_rng(7)
    values = -0.8 * (years - 2002.29) + rng.normal(0.0, 1.5, size=200)
    values[80:91] = np.nan

    ci_a = se.moving_block_bootstrap_ci(years, values, block_len=12, n_boot=200, seed=42)
    ci_b = se.moving_block_bootstrap_ci(years, values, block_len=12, n_boot=200, seed=42)
    assert ci_a == ci_b
    assert ci_a[0] < -0.8 < ci_a[1]


def test_benjamini_hochberg_step_up() -> None:
    q = se.benjamini_hochberg([0.001, 0.04, 0.03, 0.8])
    assert len(q) == 4
    assert np.all((q >= 0.0) & (q <= 1.0))
    assert q[0] < 0.05
    assert q[3] == 0.8


def test_pettitt_and_paired_hac() -> None:
    dates = [f"{2002 + i // 12:04d}-{i % 12 + 1:02d}" for i in range(120)]
    years = np.array([int(d[:4]) + (int(d[5:7]) - 0.5) / 12.0 for d in dates])
    vals = np.concatenate([np.zeros(60), np.full(60, -5.0)])
    bp_yr, p_val = se.pettitt_test(dates, vals)
    assert 2006 <= bp_yr <= 2008
    assert p_val >= 1e-4

    hac = se.paired_newey_west_hac(years, -0.5 * (years - 2002.0), years, np.zeros_like(years))
    assert math.isclose(hac["delta_beta"], -0.5, abs_tol=1e-6)
    assert hac["p"] < 1e-6


def test_pettitt_high_ar1_red_noise_calibration() -> None:
    rng = np.random.default_rng(2026)
    n = 294
    dates = [f"{2002 + (3 + i) // 12:04d}-{(3 + i) % 12 + 1:02d}" for i in range(n)]
    fp_annual = 0
    trials = 200
    for _ in range(trials):
        buf = np.zeros(n + 50, dtype=np.float64)
        z = rng.normal(0.0, 1.0, size=n + 50)
        for i in range(1, n + 50):
            buf[i] = 0.88 * buf[i - 1] + z[i]
        _, p_val = se.pettitt_test(dates, buf[50:])
        if p_val < 0.05:
            fp_annual += 1

    fpr = fp_annual / trials
    assert fpr <= 0.15


def test_fit_trend_regime_bic_models() -> None:
    assert se.fit_trend_regime_bic(np.arange(20, dtype=np.float64), np.zeros(20)) is None

    rng = np.random.default_rng(99)
    n = 240
    t = 2002.0 + np.arange(n, dtype=np.float64) / 12.0
    noise = rng.normal(0.0, 0.4, size=n)

    # 1. Step regime
    y_step = np.where(t >= 2012.0, -8.0, 0.0) + noise
    diag_step = se.fit_trend_regime_bic(t, y_step)
    assert diag_step is not None
    assert diag_step["best_model"] == "step"
    assert diag_step["regime_label"] == "abrupt_step"
    assert diag_step["delta_bic_step_vs_linear"] > 10.0
    assert 2011.5 <= diag_step["step_year"] <= 2012.5
    assert diag_step["step_magnitude"] < -6.0

    # 2. Quadratic accelerating regime
    tc = t - float(np.mean(t))
    y_quad = -1.0 * tc - 0.15 * (tc ** 2) + noise
    diag_quad = se.fit_trend_regime_bic(t, y_quad)
    assert diag_quad is not None
    assert diag_quad["best_model"] == "quadratic"
    assert diag_quad["regime_label"] == "accelerating_trend"
    assert diag_quad["delta_bic_quad_vs_linear"] > 10.0
    assert math.isclose(diag_quad["quadratic_accel_cm_yr2"], -0.30, abs_tol=0.05)

    # 3. Steady linear regime
    y_lin = -1.2 * tc + noise
    diag_lin = se.fit_trend_regime_bic(t, y_lin)
    assert diag_lin is not None
    assert diag_lin["best_model"] == "linear"
    assert diag_lin["regime_label"] == "steady_trend"


def test_cross_check_against_pymannkendall_and_scipy() -> None:
    rng = np.random.default_rng(123)
    n = 180
    years = np.array([2002 + (3 + i) // 12 + ((3 + i) % 12 + 0.5) / 12.0 for i in range(n)], dtype=np.float64)
    dates = [f"{2002 + (3 + i) // 12:04d}-{(3 + i) % 12 + 1:02d}" for i in range(n)]

    eps = np.zeros(n, dtype=np.float64)
    for i in range(1, n):
        eps[i] = 0.5 * eps[i - 1] + rng.normal(0.0, 1.0)
    values = -0.8 * (years - years[0]) + 1.5 * np.sin(2.0 * np.pi * np.arange(n) / 12.0) + eps

    ts_se = se.theil_sen_elapsed(years, values)
    ts_sp = stats.theilslopes(values, years)
    assert math.isclose(ts_se["slope"], float(ts_sp.slope), abs_tol=1e-8)

    mk0_se = se.mann_kendall_original(values)
    mk0_pmk = mk.original_test(values)
    assert math.isclose(mk0_se["s"], float(mk0_pmk.s), abs_tol=1e-4)
    assert math.isclose(mk0_se["tau"], float(mk0_pmk.Tau), abs_tol=1e-4)
    assert math.isclose(mk0_se["z"], float(mk0_pmk.z), abs_tol=1e-4)
    assert math.isclose(mk0_se["p"], float(mk0_pmk.p), abs_tol=1e-4)

    seas_se = se.mann_kendall_seasonal(dates, values)
    seas_pmk = mk.seasonal_test(values, period=12)
    assert math.isclose(seas_se["s"], float(seas_pmk.s), abs_tol=1e-4)
    assert math.isclose(seas_se["z"], float(seas_pmk.z), abs_tol=1e-4)
    assert np.sign(seas_se["z"]) == np.sign(float(seas_pmk.z))

    pvals = np.array([0.001, 0.012, 0.04, 0.03, 0.25, 0.8])
    bh_se = se.benjamini_hochberg(pvals)
    bh_sp = stats.false_discovery_control(pvals, method="bh")
    assert np.allclose(bh_se, bh_sp, atol=1e-8)


def test_monte_carlo_ar1_calibration() -> None:
    rng = np.random.default_rng(12345)
    n = 180
    phi = 0.6
    sigma = 1.0
    years = np.arange(n, dtype=np.float64) / 12.0

    def _sim_ar1() -> np.ndarray:
        buf = np.zeros(n + 50, dtype=np.float64)
        z = rng.normal(0.0, sigma, size=n + 50)
        for i in range(1, n + 50):
            buf[i] = phi * buf[i - 1] + z[i]
        return buf[50:]

    n_fpr_trials = 500
    fp_orig = 0
    fp_hr = 0
    for _ in range(n_fpr_trials):
        eps = _sim_ar1()
        if se.mann_kendall_original(eps)["p"] < 0.05:
            fp_orig += 1
        if se.mann_kendall_hamed_rao(years, eps)["p"] < 0.05:
            fp_hr += 1

    orig_fpr = fp_orig / n_fpr_trials
    hr_fpr = fp_hr / n_fpr_trials
    assert orig_fpr > 0.25
    assert hr_fpr <= 0.12
    assert hr_fpr < orig_fpr - 0.15

    n_cov_trials = 250
    cov_sen = 0
    cov_boot = 0
    for idx in range(n_cov_trials):
        eps = _sim_ar1()
        y = -1.0 * years + eps
        ts = se.theil_sen_elapsed(years, y)
        if ts["ci_low"] <= -1.0 <= ts["ci_high"]:
            cov_sen += 1
        lo, hi = se.moving_block_bootstrap_ci(years, y, block_len=12, n_boot=250, seed=42 + idx)
        if lo <= -1.0 <= hi:
            cov_boot += 1

    sen_cov = cov_sen / n_cov_trials
    boot_cov = cov_boot / n_cov_trials
    assert boot_cov >= 0.85
    assert boot_cov > sen_cov + 0.10


def test_shipped_outputs_contract_if_present() -> None:
    index_path = PUBLIC_DATA / "basins_index.json"
    if not index_path.exists():
        pytest.skip("basins_index.json not yet generated")

    assert index_path.stat().st_size < 500_000
    index_fc = json.loads(index_path.read_text(encoding="utf-8"))
    features = index_fc["features"]
    assert len(features) >= 180
    assert len(features) == 215
    required_props = (
        "basin_name",
        "name",
        "theil_sen_unit",
        "source_dataset",
        "p_value_raw",
        "p_value_corrected",
        "block_boot_ci_low",
        "block_boot_ci_high",
        "four_test_consensus",
        "test_consensus",
        "csr_theil_sen_slope",
        "jpl_csr_agreement",
    )
    for feat in features:
        props = feat["properties"]
        assert "time_series" not in props
        assert "Basin #" not in props["name"]
        assert "Basin #" not in props["basin_name"]
        if not props["is_flagship"]:
            assert len(props["name"]) <= 22
        for key in required_props:
            assert key in props, f"Missing {key} on {props.get('basin_id')}"
        assert props["basin_name"] == props["name"]
        assert props["theil_sen_unit"] == "cm/yr"
        assert props["source_dataset"] == "GRACE/GRACE-FO JPL RL06.3 CRI + CSR RL06.3"
        assert props["p_value_raw"] == props["p_value_corrected"]
        ftc = props["four_test_consensus"]
        assert set(ftc.keys()) == {
            "mk_original",
            "mk_hamed_rao",
            "mk_seasonal",
            "ols_ar1",
            "consensus",
            "methods_disagree",
        }
        s_sk = props["triangulation"]["skeletal_storativity_s_sk"]
        if s_sk is not None:
            assert 0.0 <= s_sk <= 3.0, f"Out-of-bounds s_sk {s_sk} on {props.get('basin_id')}"

    index_by_id = {f["properties"]["basin_id"]: f["properties"] for f in features}
    for cry_id in ("BASIN_WEST_ANTARCTICA", "BASIN_EAST_ANTARCTICA"):
        tri = index_by_id[cry_id]["triangulation"]
        assert tri["skeletal_storativity_s_sk"] is None
        assert tri["compaction_rate_mm_yr"] is None
        assert tri["irreversible_subsidence"] is False

    cv_s_sk = index_by_id["BASIN_CALIFORNIA_CV"]["triangulation"]["skeletal_storativity_s_sk"]
    assert cv_s_sk is not None and 0.5 <= cv_s_sk <= 3.0

    geojson_path = PUBLIC_DATA / "basins.geojson"
    if geojson_path.exists():
        geo_fc = json.loads(geojson_path.read_text(encoding="utf-8"))
        for feat in geo_fc["features"]:
            props = feat["properties"]
            for key in required_props:
                assert key in props, f"Missing {key} in basins.geojson on {props.get('basin_id')}"
            assert props["basin_name"] == props["name"]
            assert props["theil_sen_unit"] == "cm/yr"
            assert props["p_value_raw"] == props["p_value_corrected"]
            s_sk = props["triangulation"]["skeletal_storativity_s_sk"]
            if s_sk is not None:
                assert 0.0 <= s_sk <= 3.0, f"Out-of-bounds s_sk {s_sk} in basins.geojson on {props.get('basin_id')}"

    cv_series = json.loads((PUBLIC_DATA / "series" / "BASIN_CALIFORNIA_CV.json").read_text(encoding="utf-8"))
    assert len(cv_series["dates"]) == 294
    gap_months = [f"2017-{m:02d}" for m in range(7, 13)] + [f"2018-{m:02d}" for m in range(1, 6)]
    for gm in gap_months:
        gap_idx = cv_series["dates"].index(gm)
        assert cv_series["raw"][gap_idx] is None
        assert cv_series["deseasonalized"][gap_idx] is None
    assert sum(v is not None for v in cv_series["modis_ndvi"]) > 0
    assert "swot_wse" not in cv_series
    assert "insar_subsidence" not in cv_series

    wa_series = json.loads((PUBLIC_DATA / "series" / "BASIN_WEST_ANTARCTICA.json").read_text(encoding="utf-8"))
    assert all(v is None for v in wa_series["modis_ndvi"])
    assert all(v is None for v in wa_series["soil_moisture"])

    audit = json.loads((PUBLIC_DATA / "artifact_audit.json").read_text(encoding="utf-8"))
    assert len(audit["gap_bias_audit"]) == 5
    assert len(audit["slr_c20_c30_audit"]) == 5

    mv_path = PUBLIC_DATA / "multi_var_stats.json"
    assert mv_path.exists()
    mv = json.loads(mv_path.read_text(encoding="utf-8"))
    assert len(mv["basins"]) == 215
    for bid, channels in mv["basins"].items():
        for var_key, entry in channels.items():
            if entry is not None:
                assert 0.0 <= entry["q_fdr"] <= 1.0, f"Invalid q_fdr on {bid}.{var_key}"
    assert mv["basins"]["BASIN_WEST_ANTARCTICA"]["ndvi"] is None
    for req_var in ("precip", "temp", "soil", "ndvi"):
        assert mv["basins"]["BASIN_CALIFORNIA_CV"][req_var] is not None
    assert "model_diagnostics" in mv
    assert len(mv["model_diagnostics"]) == 215
    req_diag_keys = {
        "rho1",
        "pettitt_bp_year",
        "pettitt_p",
        "best_model",
        "bic_null",
        "bic_linear",
        "bic_step",
        "bic_quadratic",
        "delta_bic_step_vs_linear",
        "delta_bic_quad_vs_linear",
        "quadratic_accel_cm_yr2",
        "step_year",
        "step_magnitude",
        "pre_slope",
        "post_slope",
        "regime_label",
    }
    for bid, diag in mv["model_diagnostics"].items():
        assert req_diag_keys.issubset(diag.keys()), f"Missing BIC keys on {bid}"

    summary = json.loads((PUBLIC_DATA / "summary.json").read_text(encoding="utf-8"))
    assert "multi_var_summary" in summary
    assert "auto_discovered_dipoles" in summary
    assert "featured_confirmed_dipole" in summary
    auto_dipoles = summary["auto_discovered_dipoles"]
    assert 1 <= len(auto_dipoles) <= 8
    assert summary["featured_confirmed_dipole"] == auto_dipoles[0]
    ant_pair = {
        frozenset((d["basin_a"], d["basin_b"])) for d in auto_dipoles
    }
    assert frozenset(("BASIN_WEST_ANTARCTICA", "BASIN_EAST_ANTARCTICA")) in ant_pair
    for d in auto_dipoles:
        assert d["slope_a"] * d["slope_b"] < 0.0
        assert d["p_hac"] < 0.01
        assert d["distance_km"] >= 800.0
        assert d["detrended_r"] < -0.15 or d["anti_phase_driver"] is not None
    ledger = summary["global_mass_ledger"]
    assert 0.5 <= ledger["gmsl_mm_yr"] <= 4.0
    reg_area_sum = sum(r["area_km2"] for r in ledger["regions"].values())
    assert abs(reg_area_sum - ledger["land_area_km2"]) / ledger["land_area_km2"] < 0.01

    fs = summary["field_significance"]
    assert 1.0 < fs["n_spatial_eff"] < 215.0
    assert fs["field_significant"] is True

    usgs_path = PUBLIC_DATA / "usgs_validation.json"
    assert usgs_path.exists()
    usgs = json.loads(usgs_path.read_text(encoding="utf-8"))
    expected_usgs_basins = {
        "BASIN_CALIFORNIA_CV",
        "BASIN_COLORADO",
        "BASIN_MISSISSIPPI_UPPER",
        "BASIN_MISSISSIPPI_LOWER",
        "BASIN_COLUMBIA",
        "BASIN_OHIO",
    }
    assert set(usgs["gauges"].keys()) == expected_usgs_basins
    for bid, g in usgs["gauges"].items():
        assert g["q10_m3s"] >= g["q50_m3s"] >= g["q90_m3s"] > 0.0, f"Invalid FDC on {bid}"
        assert g["r_grace"] is not None and math.isfinite(g["r_grace"]), f"Invalid r_grace on {bid}"


def test_stats_parity_golden_fixture() -> None:
    fixture_path = PIPELINE_DIR / "fixtures" / "stats_parity_golden.json"
    fixture = json.loads(fixture_path.read_text(encoding="utf-8"))
    assert len(fixture["cases"]) >= 5

    for case in fixture["cases"]:
        dates = case["dates"]
        values = case["values"]
        years = [int(d[:4]) + (int(d[5:7]) - 1) / 12.0 for d in dates]
        exp = case["expected"]

        ts = se.theil_sen_elapsed(years, values)
        for k in ("slope", "intercept", "ci_low", "ci_high"):
            assert math.isclose(ts[k], exp["theil_sen_elapsed"][k], abs_tol=1e-9), f"{case['name']} ts.{k}"

        mk0 = se.mann_kendall_original(values)
        for k in ("s", "var_s", "z", "p"):
            assert math.isclose(mk0[k], exp["mann_kendall_original"][k], abs_tol=1e-9), f"{case['name']} mk0.{k}"

        hr = se.mann_kendall_hamed_rao(years, values)
        for k in ("s", "var_s", "var_s_star", "n_star", "rho1", "z", "p"):
            assert math.isclose(hr[k], exp["mann_kendall_hamed_rao"][k], abs_tol=1e-9), f"{case['name']} hr.{k}"

        seas = se.mann_kendall_seasonal(dates, values)
        for k in ("s", "z", "p"):
            assert math.isclose(seas[k], exp["mann_kendall_seasonal"][k], abs_tol=1e-9), f"{case['name']} seas.{k}"

        ols = se.ols_ar1_ttest(years, values)
        for k in ("slope", "se", "t", "p", "rho1", "n_eff"):
            assert math.isclose(ols[k], exp["ols_ar1_ttest"][k], abs_tol=1e-9), f"{case['name']} ols.{k}"

        bp_yr, bp_p = se.pettitt_test(dates, values)
        assert bp_yr == exp["pettitt_test"]["breakpoint_year"], f"{case['name']} pettitt bp_yr"
        assert math.isclose(bp_p, exp["pettitt_test"]["p_value"], abs_tol=1e-9), f"{case['name']} pettitt bp_p"

    bh = fixture["benjamini_hochberg"]
    got_q = se.benjamini_hochberg(bh["p_values"])
    assert np.allclose(got_q, bh["expected_q_values"], atol=1e-9)


def test_fetch_usgs_parse_rdb_offline() -> None:
    import fetch_usgs  # noqa: E402

    rdb_path = PIPELINE_DIR / "fixtures" / "usgs_monthly_sample.rdb"
    rdb_text = rdb_path.read_text(encoding="utf-8")
    parsed = fetch_usgs.parse_usgs_rdb(rdb_text)

    assert len(parsed) == 20
    sites = {site_no for site_no, _ in parsed.keys()}
    assert sites == {"07010000", "09380000", "11447650", "14105700"}
    for (_, ym), m3s in parsed.items():
        assert len(ym) == 7 and ym[4] == "-"
        assert math.isfinite(m3s) and m3s > 0.0


def test_auto_discovered_dipoles_red_noise_honesty() -> None:
    summary_path = PUBLIC_DATA / "summary.json"
    if not summary_path.exists():
        pytest.skip("summary.json not yet generated")

    summary = json.loads(summary_path.read_text(encoding="utf-8"))
    auto_dipoles = summary["auto_discovered_dipoles"]
    assert len(auto_dipoles) >= 1
    assert summary["featured_confirmed_dipole"] == auto_dipoles[0]

    for d in auto_dipoles:
        assert "n_eff_r" in d and math.isfinite(d["n_eff_r"]) and d["n_eff_r"] >= 3.0
        assert "p_eff_r" in d and math.isfinite(d["p_eff_r"]) and 0.0 <= d["p_eff_r"] <= 1.0
        assert "p_iaaft" in d and math.isfinite(d["p_iaaft"]) and 0.0 <= d["p_iaaft"] <= 1.0
        if d["anti_phase_driver"] is None or d["p_eff_r"] >= 0.05 or d["p_iaaft"] >= 0.05:
            assert d["pair_type"] != "confirmed_dipole", (
                f"{d['system']} must not be confirmed_dipole "
                f"(driver={d['anti_phase_driver']}, p_eff_r={d['p_eff_r']}, p_iaaft={d['p_iaaft']})"
            )
        else:
            assert d["pair_type"] == "confirmed_dipole"

    for d in summary.get("dipoles_detected", []):
        assert "p_iaaft" in d and math.isfinite(d["p_iaaft"]) and 0.0 <= d["p_iaaft"] <= 1.0


def test_iaaft_surrogate_pair_test() -> None:
    # Short / degenerate guard
    short = se.iaaft_surrogate_pair_test([1.0, 2.0, 3.0], [3.0, 2.0, 1.0], n_surrogates=99, seed=1)
    assert short == {"r": 0.0, "p_iaaft": 1.0, "n": 3, "n_surrogates": 0}

    rng = np.random.default_rng(777)
    n = 180
    phi = 0.85

    def _sim_ar1() -> np.ndarray:
        buf = np.zeros(n + 50, dtype=np.float64)
        z = rng.normal(0.0, 1.0, size=n + 50)
        for i in range(1, n + 50):
            buf[i] = phi * buf[i - 1] + z[i]
        return buf[50:]

    # Independent AR(1) red-noise pairs: IAAFT must sharply reduce false positives vs naive Pearson p
    trials = 60
    fp_naive = 0
    fp_iaaft = 0
    for idx in range(trials):
        x = _sim_ar1()
        y = _sim_ar1()
        _, p_naive = stats.pearsonr(x, y)
        res = se.iaaft_surrogate_pair_test(x, y, n_surrogates=199, seed=100 + idx)
        assert res["n"] == n
        assert res["n_surrogates"] == 199
        assert 0.0 <= res["p_iaaft"] <= 1.0
        if p_naive < 0.05:
            fp_naive += 1
        if res["p_iaaft"] < 0.05:
            fp_iaaft += 1

    naive_fpr = fp_naive / trials
    iaaft_fpr = fp_iaaft / trials
    assert naive_fpr > 0.25
    assert iaaft_fpr <= 0.15
    assert iaaft_fpr < naive_fpr - 0.15

    # Strongly coupled signal (including an 11-month gap like 2017-07..2018-05): must yield small p_iaaft
    sig_x = _sim_ar1()
    sig_y = -0.85 * sig_x + rng.normal(0.0, 0.25, size=n)
    sig_x[80:91] = np.nan
    sig_y[80:91] = np.nan
    coupled = se.iaaft_surrogate_pair_test(sig_x, sig_y, n_surrogates=499, seed=42)
    assert coupled["n"] == n - 11
    assert coupled["n_surrogates"] == 499
    assert coupled["r"] < -0.8
    assert coupled["p_iaaft"] < 0.01


def test_eof_modes_contract() -> None:
    eof_path = PUBLIC_DATA / "eof_modes.json"
    index_path = PUBLIC_DATA / "basins_index.json"
    if not eof_path.exists() or not index_path.exists():
        pytest.skip("eof_modes.json or basins_index.json not yet generated")

    eof = json.loads(eof_path.read_text(encoding="utf-8"))
    index_fc = json.loads(index_path.read_text(encoding="utf-8"))
    expected_ids = {str(f["properties"]["basin_id"]) for f in index_fc["features"]}
    assert len(expected_ids) == 215

    assert eof["n_basins"] == 215
    assert eof["n_epochs"] == len(eof["dates"])
    assert eof["n_epochs"] >= 200
    assert "never used for trend tests" in eof["note"]

    modes = eof["modes"]
    assert len(modes) == 3
    var_pcts = [float(m["variance_explained_pct"]) for m in modes]
    assert all(math.isfinite(v) and v > 0.0 for v in var_pcts)
    assert var_pcts[0] >= var_pcts[1] >= var_pcts[2]
    assert sum(var_pcts) <= 100.0

    for expected_num, m in enumerate(modes, start=1):
        assert m["mode"] == expected_num
        assert isinstance(m["label"], str) and len(m["label"]) > 0
        assert len(m["pc_series"]) == eof["n_epochs"]
        assert all(isinstance(v, (int, float)) and math.isfinite(v) for v in m["pc_series"])
        loadings = m["loadings"]
        assert set(loadings.keys()) == expected_ids
        assert all(
            isinstance(v, (int, float)) and math.isfinite(v) and -1.0 <= v <= 1.0
            for v in loadings.values()
        )


def test_triple_center_grace_contract() -> None:
    path = PUBLIC_DATA / "triple_center_grace.json"
    if not path.exists():
        pytest.skip("triple_center_grace.json not yet generated")

    data = json.loads(path.read_text(encoding="utf-8"))
    basins = data["basins"]
    assert len(basins) == 215
    assert data["basins_evaluated"] == 215
    valid_consensus = {"3/3_AGREE", "2/3_MAJORITY", "DIVERGE"}
    for bid, entry in basins.items():
        for key in ("gsfc_slope", "ensemble_mean_slope", "ensemble_std_cm_yr"):
            val = entry[key]
            assert isinstance(val, (int, float)) and math.isfinite(val), f"Invalid {key} on {bid}"
        assert entry["ensemble_std_cm_yr"] >= 0.0, f"Negative spread on {bid}"
        assert entry["triple_consensus"] in valid_consensus, f"Invalid consensus on {bid}"


def test_causal_and_changepoints_contract() -> None:
    path = PUBLIC_DATA / "causal_and_changepoints.json"
    if not path.exists():
        pytest.skip("causal_and_changepoints.json not yet generated")

    data = json.loads(path.read_text(encoding="utf-8"))
    basins = data["basins"]
    assert len(basins) == 215
    assert data["basins_evaluated"] == 215
    assert isinstance(data["edges_tested"], int) and data["edges_tested"] > 0
    edge_count = 0
    for bid, entry in basins.items():
        for edge in entry["causal_edges"]:
            edge_count += 1
            q = edge["q_fdr"]
            assert isinstance(q, (int, float)) and math.isfinite(q) and 0.0 <= q <= 1.0, f"Invalid q_fdr on {bid}"
    assert edge_count == data["edges_tested"]


def test_nisar_catalog_contract() -> None:
    path = PUBLIC_DATA / "nisar_catalog.json"
    if not path.exists():
        pytest.skip("nisar_catalog.json not yet generated")

    data = json.loads(path.read_text(encoding="utf-8"))
    hotspots = data["hotspots"]
    assert len(hotspots) == 6
    for bid, entry in hotspots.items():
        assert isinstance(entry["gunw_sample_count"], int) and entry["gunw_sample_count"] > 0, (
            f"Invalid gunw_sample_count on {bid}"
        )


def test_swot_hydrocron_contract() -> None:
    path = PUBLIC_DATA / "swot_hydrocron.json"
    if not path.exists():
        pytest.skip("swot_hydrocron.json not yet generated")

    data = json.loads(path.read_text(encoding="utf-8"))
    reaches = data["reaches"]
    assert len(reaches) >= 2
    for bid, reach in reaches.items():
        obs = reach["observations"]
        assert isinstance(reach["n_observations"], int) and reach["n_observations"] > 50, (
            f"Insufficient observations on {bid}"
        )
        assert len(obs) == reach["n_observations"]
        for row in obs:
            wse = row["wse_m"]
            assert isinstance(wse, (int, float)) and math.isfinite(wse), f"Non-finite wse_m on {bid}"
            assert wse > -1e6, f"Sentinel wse_m leaked on {bid}: {wse}"
