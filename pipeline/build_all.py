"""
End-to-end orchestrator for the Stratum-4D data & statistical pipeline.

Usage:
  python pipeline/build_all.py               # Fetch all remote data + rebuild outputs
  python pipeline/build_all.py --skip-fetch  # Skip GRACE/HydroBASINS/MODIS/VEDA remote fetches
"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys
import time

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import fetch_grace  # noqa: E402
import fetch_hydrobasins  # noqa: E402
import fetch_modis_ndvi  # noqa: E402
import fetch_usgs  # noqa: E402
import fetch_veda  # noqa: E402
import process_basins  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="Build all Stratum-4D hydrological datasets and statistics.")
    parser.add_argument(
        "--skip-fetch",
        action="store_true",
        help="Skip remote GRACE, HydroBASINS, MODIS AppEEARS, and VEDA fetch steps and build from cached data.",
    )
    args = parser.parse_args()

    t0 = time.time()
    if not args.skip_fetch:
        print("=== Step 1a: GRACE & HydroBASINS ===", flush=True)
        fetch_grace.main()
        fetch_hydrobasins.load_or_build_catalog()

        print("\n=== Step 1b: MODIS NDVI & NASA VEDA ===", flush=True)
        sys.argv = [sys.argv[0]]
        fetch_modis_ndvi.main()
        fetch_veda.main()
    else:
        print("=== Skipping remote GRACE/MODIS/VEDA fetches (--skip-fetch) ===", flush=True)

    print("\n=== Step 2: Process 215 Basins & Statistical Suite ===", flush=True)
    process_basins.main()

    print("\n=== Step 3: USGS NWIS In-Situ Gauge Validation ===", flush=True)
    fetch_usgs.build_usgs_validation(skip_fetch=args.skip_fetch)

    print(f"\n=== build_all.py complete in {time.time() - t0:.1f}s ===", flush=True)


if __name__ == "__main__":
    main()
