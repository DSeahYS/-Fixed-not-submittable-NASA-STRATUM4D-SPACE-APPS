"""
Fetch and cache NASA JPL RL06.3_V4 CRI Mascon and UT CSR RL06.3 Mascon NetCDF datasets.

Sources:
  - JPL Tellus RL06.3_V4 CRI Mascons via earthaccess (NASA Earthdata)
  - UT CSR RL06.3 Mascons + SLR/Mascon C20 & C30 components via HTTPS streaming
"""

from __future__ import annotations

import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Iterable

import earthaccess
import requests
import xarray as xr

_PRINT_LOCK = threading.Lock()


def _log(msg: str) -> None:
    with _PRINT_LOCK:
        print(msg, flush=True)

ROOT_DIR = Path(__file__).resolve().parent.parent
CACHE_DIR = Path(__file__).resolve().parent / ".cache" / "grace"
MIN_VALID_BYTES = 1_000_000

JPL_SHORT_NAMES = (
    "TELLUS_GRAC-GRFO_MASCON_CRI_GRID_RL06.3_V4",
    "TELLUS_GRAC-GRFO_MASCON_GRID_RL06.3_V4",
)

CSR_BASE_URL = "https://download.csr.utexas.edu/outgoing/grace/RL0603_mascons"

# Each entry maps key -> ordered candidate filenames (try primary URL first, fallback on 404).
CSR_FILES: dict[str, tuple[str, ...]] = {
    "csr": ("CSR_GRACE_GRACE-FO_RL0603_Mascons_all-corrections.nc",),
    "slr_c20": ("CSR_GRACE_GRACE-FO_RL0603_Mascons_SLR-C20-component.nc",),
    "mascon_c20": ("CSR_GRACE_GRACE-FO_RL0603_Mascons_MasconC20-component.nc",),
    "slr_c30": (
        "CSR_GRACE_GRACE-FO_RL0603_Mascons_SLR-C30-component.nc",
        "CSR_GRACE-FO_RL0603_Mascons_SLR-C30-component.nc",
    ),
    "mascon_c30": (
        "CSR_GRACE_GRACE-FO_RL0603_Mascons_MasconC30-component.nc",
        "CSR_GRACE-FO_RL0603_Mascons_MasconC30-component.nc",
    ),
}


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


def _is_valid_netcdf(path: Path) -> bool:
    if not path.is_file() or path.stat().st_size <= MIN_VALID_BYTES:
        return False
    try:
        with xr.open_dataset(path) as ds:
            _ = tuple(ds.sizes)
            _ = tuple(ds.data_vars)
        return True
    except Exception:
        return False


def _find_cached_jpl(cache_dir: Path = CACHE_DIR) -> Path | None:
    candidates = sorted(
        cache_dir.glob("GRCTellus.JPL.*.nc"),
        key=lambda p: ("CRI" in p.name, p.name),
        reverse=True,
    )
    for path in candidates:
        if _is_valid_netcdf(path):
            return path
    return None


def _find_cached_csr(candidates: Iterable[str], cache_dir: Path = CACHE_DIR) -> Path | None:
    for filename in candidates:
        path = cache_dir / filename
        if _is_valid_netcdf(path):
            return path
    return None


def get_grace_paths() -> dict[str, Path]:
    """Return mapping of dataset keys to cached GRACE NetCDF file paths."""
    jpl_path = _find_cached_jpl(CACHE_DIR)
    if jpl_path is None:
        jpl_candidates = sorted(CACHE_DIR.glob("GRCTellus.JPL.*.nc"), reverse=True)
        jpl_path = jpl_candidates[0] if jpl_candidates else (
            CACHE_DIR / "GRCTellus.JPL.RL06.3M.MSCNv04CRI.nc"
        )

    paths: dict[str, Path] = {"jpl": jpl_path}
    for key, filenames in CSR_FILES.items():
        cached = _find_cached_csr(filenames, CACHE_DIR)
        paths[key] = cached if cached is not None else (CACHE_DIR / filenames[0])
    return paths


def fetch_jpl_mascon(cache_dir: Path = CACHE_DIR) -> Path:
    """Download JPL RL06.3_V4 CRI Mascon NetCDF via earthaccess unless validly cached."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    cached = _find_cached_jpl(cache_dir)
    if cached is not None:
        size_mb = cached.stat().st_size / 1_048_576
        _log(f"[skip] JPL {cached.name} ({size_mb:.2f} MB) already cached and valid")
        return cached

    load_dotenv()
    auth = earthaccess.login(strategy="environment")
    if not getattr(auth, "authenticated", False):
        raise RuntimeError(
            "Earthdata authentication failed; check EARTHDATA_* entries in .env"
        )

    results = []
    used_short_name = ""
    for short_name in JPL_SHORT_NAMES:
        results = earthaccess.search_data(short_name=short_name, count=5)
        if results:
            used_short_name = short_name
            break

    if not results:
        raise RuntimeError(
            f"No earthaccess granules found for {', '.join(JPL_SHORT_NAMES)}"
        )

    _log(f"[download] JPL granule from {used_short_name} -> {cache_dir}")
    downloaded = earthaccess.download(results, local_path=str(cache_dir))
    nc_paths = [Path(p) for p in downloaded if str(p).endswith(".nc")]
    for path in nc_paths:
        if _is_valid_netcdf(path):
            size_mb = path.stat().st_size / 1_048_576
            _log(f"[ok] JPL {path.name} ({size_mb:.2f} MB)")
            return path

    resolved = _find_cached_jpl(cache_dir)
    if resolved is None:
        raise RuntimeError("Downloaded JPL file failed NetCDF validation")
    return resolved


def _stream_download(url: str, dest: Path, max_retries: int = 3) -> bool:
    """Stream url to dest atomically. Returns False on HTTP 404, raises on other failures."""
    tmp_path = dest.with_suffix(dest.suffix + ".part")
    tmp_path.unlink(missing_ok=True)
    for attempt in range(1, max_retries + 1):
        try:
            with requests.get(
                url,
                stream=True,
                timeout=(20, 60),
                headers={"User-Agent": "stratum4d-grace-fetcher/1.0"},
            ) as resp:
                if resp.status_code == 404:
                    return False
                resp.raise_for_status()
                total = int(resp.headers.get("Content-Length") or 0)
                downloaded = 0
                next_report_mb = 25
                t0 = time.monotonic()

                with tmp_path.open("wb") as f:
                    for chunk in resp.iter_content(chunk_size=262_144):
                        if not chunk:
                            continue
                        f.write(chunk)
                        downloaded += len(chunk)
                        dl_mb = downloaded / 1_048_576
                        if dl_mb >= next_report_mb:
                            if total > 0:
                                pct = (downloaded / total) * 100
                                tot_mb = total / 1_048_576
                                _log(f"  ... {dest.name}: {dl_mb:.1f}/{tot_mb:.1f} MB ({pct:.0f}%)")
                            else:
                                _log(f"  ... {dest.name}: {dl_mb:.1f} MB")
                            next_report_mb += 25

            tmp_path.replace(dest)
            elapsed = time.monotonic() - t0
            size_mb = dest.stat().st_size / 1_048_576
            _log(f"[ok] {dest.name} ({size_mb:.2f} MB in {elapsed:.1f}s)")
            return True
        except Exception as exc:
            tmp_path.unlink(missing_ok=True)
            if attempt == max_retries:
                raise RuntimeError(f"Failed downloading {url}: {exc}") from exc
            wait_s = 2 ** attempt
            _log(f"[retry {attempt}/{max_retries}] {dest.name}: {exc}; waiting {wait_s}s")
            time.sleep(wait_s)
    return False


def _fetch_one_csr(key: str, filenames: tuple[str, ...], cache_dir: Path) -> Path:
    cached = _find_cached_csr(filenames, cache_dir)
    if cached is not None:
        size_mb = cached.stat().st_size / 1_048_576
        _log(f"[skip] CSR {key} ({cached.name}, {size_mb:.2f} MB) already cached and valid")
        return cached

    for filename in filenames:
        url = f"{CSR_BASE_URL}/{filename}"
        dest = cache_dir / filename
        _log(f"[download] CSR {key}: {filename}")
        found = _stream_download(url, dest)
        if not found:
            _log(f"[fallback] {filename} returned HTTP 404, trying next candidate")
            continue
        if not _is_valid_netcdf(dest):
            dest.unlink(missing_ok=True)
            raise RuntimeError(f"Downloaded CSR file failed NetCDF validation: {dest}")
        return dest

    raise RuntimeError(f"All candidate URLs failed for CSR key '{key}'")


def fetch_csr_mascons(cache_dir: Path = CACHE_DIR) -> dict[str, Path]:
    """Download UT CSR RL06.3 Mascon NetCDF and C20/C30 components unless validly cached."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    paths: dict[str, Path] = {}

    with ThreadPoolExecutor(max_workers=len(CSR_FILES)) as executor:
        future_map = {
            executor.submit(_fetch_one_csr, key, filenames, cache_dir): key
            for key, filenames in CSR_FILES.items()
        }
        for future in as_completed(future_map):
            key = future_map[future]
            paths[key] = future.result()

    return {key: paths[key] for key in CSR_FILES}


def _format_time_range(ds: xr.Dataset) -> str:
    if "time" not in ds.coords and "time" not in ds.variables:
        return "no time coordinate"
    t = ds["time"].values
    if len(t) == 0:
        return "empty time axis"
    first, last = str(t[0])[:10], str(t[-1])[:10]
    units = str(ds["time"].attrs.get("units") or ds["time"].attrs.get("Units") or "")
    if units.lower().startswith("days since ") and not hasattr(t[0], "year") and "T" not in str(t[0]):
        import datetime as dt
        ref_str = units.split("since", 1)[1].strip().split()[0]
        try:
            ref = dt.date.fromisoformat(ref_str[:10])
            first = (ref + dt.timedelta(days=float(t[0]))).isoformat()
            last = (ref + dt.timedelta(days=float(t[-1]))).isoformat()
        except Exception:
            pass
    return f"{first} to {last} ({len(t)} steps)"


def summarize_grace_datasets(paths: dict[str, Path]) -> None:
    """Print concise variable, dimension, and time-range summary for cached NetCDFs."""
    _log("\n=== GRACE NetCDF Summary ===")
    for key, path in paths.items():
        if not path.is_file():
            _log(f"- {key}: MISSING ({path})")
            continue
        size_mb = path.stat().st_size / 1_048_576
        try:
            with xr.open_dataset(path) as ds:
                dims = ", ".join(f"{k}={v}" for k, v in ds.sizes.items())
                vars_list = ", ".join(ds.data_vars.keys())
                t_range = _format_time_range(ds)
        except Exception:
            with xr.open_dataset(path, decode_times=False) as ds:
                dims = ", ".join(f"{k}={v}" for k, v in ds.sizes.items())
                vars_list = ", ".join(ds.data_vars.keys())
                t_range = _format_time_range(ds)
        _log(f"- {key}: {path.name} ({size_mb:.2f} MB)")
        _log(f"    dims: {dims}")
        _log(f"    vars: {vars_list}")
        _log(f"    time: {t_range}")


def main() -> dict[str, Path]:
    load_dotenv()
    fetch_jpl_mascon()
    fetch_csr_mascons()
    paths = get_grace_paths()
    summarize_grace_datasets(paths)
    return paths


if __name__ == "__main__":
    main()
