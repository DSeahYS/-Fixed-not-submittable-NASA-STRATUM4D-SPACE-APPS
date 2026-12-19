"""
Fetch and cache HydroSHEDS HydroBASINS Level 3 polygons, reconcile with the
30 flagship basins from process_basins.py, and build a unified basin catalog.
"""

from __future__ import annotations

import json
import math
import sys
import time
import zipfile
from pathlib import Path
from typing import Any

import geopandas as gpd
import requests
from shapely.geometry import MultiPolygon, Polygon

PIPELINE_DIR = Path(__file__).resolve().parent
CACHE_DIR = PIPELINE_DIR / ".cache" / "hydrobasins"
CATALOG_PATH = CACHE_DIR / "basins_catalog.json"

REGIONS = ("af", "ar", "as", "au", "eu", "gr", "na", "sa", "si")

REGION_CONTINENT: dict[str, str] = {
    "af": "Africa",
    "ar": "North America",
    "as": "Asia",
    "au": "Oceania",
    "eu": "Europe",
    "gr": "North America",
    "na": "North America",
    "sa": "South America",
    "si": "Asia",
}

REGION_LABEL: dict[str, str] = {
    "af": "Africa",
    "ar": "Arctic North America",
    "as": "Asia",
    "au": "Oceania",
    "eu": "Europe",
    "gr": "Greenland",
    "na": "North America",
    "sa": "South America",
    "si": "Siberia",
}

HYDROBASINS_URL = (
    "https://data.hydrosheds.org/file/HydroBASINS/standard/"
    "hybas_{reg}_lev03_v1c.zip"
)

MIN_SUB_AREA_SQKM = 50_000.0
MAX_FLAGSHIP_IOU = 0.45
TARGET_NON_FLAGSHIP_CAP = 185
SIMPLIFY_TOLERANCE_DEG = 0.25
MAX_BASIN_NAME_LEN = 22

# Curated HydroBASINS Level 3 geographic watershed gazetteer per region: (name <= 21 chars, lon, lat)
WATERSHED_GAZETTEER: dict[str, list[tuple[str, float, float]]] = {
    "af": [
        ("Ahaggar / Tanezrouft", 0.04, 24.70),
        ("Zambezi River", 27.66, -14.96),
        ("Chari-Logone", 16.82, 11.18),
        ("Murzuq / Fezzan", 17.58, 26.26),
        ("Rufiji-Ruvuma", 37.70, -8.87),
        ("Orange-Vaal", 22.47, -27.39),
        ("Libyan Desert", 26.74, 25.21),
        ("Okavango / Kalahari", 20.52, -19.27),
        ("Cavally-Sassandra", -8.98, 8.95),
        ("Mauritanian Adrar", -11.28, 25.28),
        ("Atlas Endorheic", -1.64, 30.74),
        ("Ogooue-Sanaga", 11.66, 1.40),
        ("Betsiboka-Mangoky", 46.72, -19.35),
        ("Omo-Turkana Rift", 37.59, 5.22),
        ("Jubba-Shebelle", 46.77, 8.49),
        ("Cuanza-Cunene", 14.86, -12.24),
        ("Senegal-Gambia", -11.02, 15.05),
        ("Volta River", -1.43, 10.46),
        ("Limpopo-Save", 29.49, -23.34),
        ("Tugela-Kei", 27.52, -30.39),
        ("Sirte-Cyrenaica", 16.14, 30.95),
        ("Chelif-Medjerda", 3.15, 35.34),
        ("Namib-Swakop", 15.08, -22.35),
        ("Tibesti-Ennedi", 25.12, 17.26),
        ("Pungwe-Buzi", 33.28, -20.53),
        ("Red Sea Hills", 36.39, 20.37),
        ("Oueme-Ogun", 3.32, 7.43),
        ("Olifants-Breede", 18.91, -31.58),
        ("Lake Rukwa", 32.44, -7.77),
    ],
    "ar": [
        ("Mackenzie River", -119.81, 61.11),
        ("Yukon River", -144.67, 64.49),
        ("Kuskokwim-Susitna", -152.60, 60.76),
        ("Back-Coppermine", -100.41, 67.32),
        ("Thelon-Kazan", -97.76, 63.07),
        ("Colville-N. Slope", -157.16, 68.08),
        ("S. Baffin Island", -72.53, 66.82),
        ("Ellesmere Island", -78.00, 80.43),
        ("N. Baffin Island", -77.25, 70.51),
        ("Victoria Island", -110.28, 70.89),
        ("Anderson-Horton", -126.81, 68.54),
        ("Anadyr-Chukotka", -175.78, 66.47),
        ("Devon-Somerset", -87.61, 75.42),
        ("Banks Island", -121.37, 73.03),
        ("Melville Island", -111.31, 75.55),
    ],
    "as": [
        ("Amur (Heilong)", 125.16, 49.23),
        ("Godavari-Krishna", 80.33, 18.12),
        ("Tarim Basin", 84.05, 39.26),
        ("Syr Darya", 67.81, 45.67),
        ("Amu Darya", 65.66, 40.29),
        ("Mekong River", 102.61, 18.88),
        ("Pearl (Xi) River", 108.73, 23.66),
        ("Irrawaddy River", 96.41, 23.34),
        ("Thar-Luni Basin", 71.97, 26.10),
        ("Liao-Yalu Basin", 123.86, 40.77),
        ("Lake Balkhash-Ili", 78.27, 45.68),
        ("Selincuo Tibet", 86.49, 32.21),
        ("Inner Mongolia Gobi", 111.10, 43.74),
        ("Heihe-Hexi Basin", 101.10, 41.19),
        ("Hai-Huai River", 115.54, 39.16),
        ("Junggar Basin", 88.96, 44.75),
        ("Qaidam Basin", 93.71, 37.12),
        ("Narmada-Tapi", 75.71, 19.50),
        ("Japan Archipelago", 136.91, 36.08),
        ("Malay Peninsula", 100.63, 7.78),
        ("Chao Phraya", 101.00, 15.30),
        ("Min-Qiantang", 119.38, 28.48),
        ("W. Mongolia Lakes", 98.98, 45.02),
        ("Annam-Dong Nai", 106.65, 15.27),
        ("Qiangtang Plateau", 86.34, 35.09),
        ("Gobi Endorheic", 105.50, 45.32),
        ("Sikhote-Alin", 135.25, 45.92),
        ("Huai-Shandong", 118.99, 35.32),
        ("Turpan-Hami", 91.48, 42.51),
        ("Uda-Okhotsk", 134.69, 54.25),
        ("Kaladan-Arakan", 92.92, 21.46),
        ("Hokkaido", 142.62, 43.36),
        ("Sakhalin Island", 142.74, 50.35),
        ("Sri Lanka", 80.67, 7.68),
    ],
    "au": [
        ("Lake Eyre Basin", 139.33, -25.62),
        ("Carpentaria-Top End", 135.02, -16.51),
        ("Great Sandy Desert", 128.47, -21.56),
        ("Great Victoria Des.", 125.80, -28.42),
        ("Murchison-Swan", 117.36, -26.66),
        ("New Guinea", 140.85, -5.33),
        ("Borneo (Kalimantan)", 114.22, 0.91),
        ("Fitzroy-Burdekin", 148.18, -28.14),
        ("Torrens-Nullarbor", 131.16, -31.90),
        ("Philippines", 121.47, 15.83),
        ("Sulawesi", 121.13, -1.95),
        ("Melanesia / Fiji", 178.01, -17.83),
        ("NZ South Island", 170.51, -43.99),
        ("Java Island", 110.00, -7.30),
        ("NZ North Island", 175.69, -38.49),
        ("Tasmania", 146.57, -42.03),
    ],
    "eu": [
        ("Rub al-Khali Arabia", 48.80, 20.63),
        ("N. Dvina-Pechora", 50.62, 64.36),
        ("Seine-Loire-Elbe", 5.71, 48.97),
        ("Iranian Plateau", 55.53, 32.48),
        ("Ural-Emba Basin", 53.90, 48.64),
        ("Vistula-Oder-Neman", 23.08, 54.28),
        ("Karakum Basin", 58.34, 39.09),
        ("Helmand-Sistan", 63.85, 31.16),
        ("Hijaz-Asir", 42.16, 20.06),
        ("Kura-Aras Caucasus", 46.31, 40.92),
        ("An-Nafud Arabia", 43.15, 27.39),
        ("Neva-Finland", 28.91, 62.32),
        ("Dnieper River", 31.38, 51.32),
        ("Baltic-Bothnia", 16.86, 62.95),
        ("Don River", 41.11, 49.88),
        ("Tagus-Douro Iberia", -5.72, 40.21),
        ("Anatolia-Kizilirmak", 35.30, 40.12),
        ("Makran-Hormuz", 57.23, 27.54),
        ("Kola-Karelia", 31.46, 67.48),
        ("Oman-Hadhramaut", 53.39, 23.10),
        ("Levant-Taurus", 32.37, 36.51),
        ("Rhone-Ebro", 1.77, 42.50),
        ("Balkans-Maritsa", 21.84, 41.22),
        ("Norway-Glomma", 10.09, 62.23),
        ("Great Britain", -2.62, 53.94),
        ("Syrian Desert", 37.19, 30.83),
        ("Po-Adige Basin", 11.59, 44.41),
        ("Dniester-Bug", 28.69, 48.23),
        ("Kuban-Azov", 39.78, 45.14),
        ("Iceland", -18.56, 65.00),
        ("Tiber-Apennines", 13.17, 41.84),
        ("Ireland", -7.91, 53.38),
        ("Novaya Zemlya", 60.63, 75.29),
        ("Jutland-Zealand", 10.40, 55.19),
        ("Crimea-Azov", 35.42, 46.43),
        ("Svalbard", 15.93, 78.62),
    ],
    "gr": [
        ("NE Greenland Ice", -31.15, 74.28),
        ("NW Greenland Ice", -49.39, 73.29),
        ("S. Greenland Ice", -45.55, 65.07),
        ("N. Greenland Ice", -44.09, 80.32),
    ],
    "na": [
        ("Saskatchewan-Nelson", -102.39, 51.42),
        ("St. Lawrence-Lakes", -81.82, 45.53),
        ("Central America-Yuc.", -91.74, 17.89),
        ("Lerma-Santiago", -102.16, 21.78),
        ("Rio Grande", -104.24, 29.67),
        ("Albany-Severn", -87.75, 52.76),
        ("SE US Gulf-Atlantic", -82.78, 32.54),
        ("Fraser-Skeena", -126.15, 53.66),
        ("La Grande-James Bay", -75.51, 54.34),
        ("Churchill-Labrador", -61.88, 53.52),
        ("Brazos-Texas Gulf", -98.33, 31.06),
        ("Susquehanna-Hudson", -74.20, 41.63),
        ("Churchill (W. Hudson)", -102.07, 56.87),
        ("Koksoak-Ungava", -69.39, 57.46),
        ("Manicouagan-N. Shore", -69.68, 50.33),
        ("St. John-Maritimes", -66.22, 46.65),
        ("Cuba-Greater Ant.", -78.95, 21.64),
        ("Hispaniola-PR", -71.34, 18.90),
    ],
    "sa": [
        ("Orinoco River", -67.91, 5.73),
        ("Tocantins-Araguaia", -49.48, -11.32),
        ("Patagonia Atlantic", -68.81, -44.48),
        ("Uruguay-Jacui", -53.85, -30.08),
        ("Doce-Jequitinhonha", -41.09, -16.49),
        ("Guiana-Essequibo", -56.48, 4.35),
        ("Biobio-Central Chile", -70.85, -30.61),
        ("Desaguadero-Salado", -67.85, -34.51),
        ("Pampas-R. Negro", -62.00, -36.32),
        ("Patagonian Fjords", -72.82, -47.19),
        ("Parnaiba River", -43.27, -7.28),
        ("Altiplano-Titicaca", -68.17, -20.77),
        ("Mar Chiquita-Dulce", -65.37, -29.59),
        ("Peru Pacific Coast", -75.85, -11.76),
        ("Jaguaribe-NE Brazil", -37.89, -6.17),
        ("Mearim-Itapecuru", -45.33, -3.97),
        ("Maracaibo-Caribbean", -68.38, 9.93),
        ("Magdalena-Cauca", -74.67, 6.65),
        ("Guayas-Ecuador", -78.53, 1.50),
        ("Marajo-Lower Para", -50.34, -2.21),
        ("Guama-Turiacu", -48.25, -2.84),
        ("Atrato-Darien", -76.57, 7.67),
    ],
    "si": [
        ("Ob-Irtysh River", 74.65, 56.50),
        ("Yenisei-Angara", 98.16, 58.45),
        ("Lena River", 122.14, 61.33),
        ("Kolyma-Indigirka", 149.38, 67.13),
        ("Khatanga-Olenyok", 103.50, 71.64),
        ("Kamchatka-Koryak", 167.61, 61.59),
        ("Taz-Pur Basin", 78.16, 66.12),
        ("Uvs Nuur-Tuva", 93.79, 48.46),
        ("Okhotsk-Magadan", 149.76, 60.52),
        ("Yamal Peninsula", 70.26, 69.96),
        ("Gydan Peninsula", 81.16, 70.01),
    ],
}


def _match_gazetteer_name(region: str, lon: float, lat: float) -> str:
    """Return the closest geographic watershed name in `WATERSHED_GAZETTEER` for (region, lon, lat)."""
    candidates = WATERSHED_GAZETTEER.get(region)
    if not candidates:
        candidates = [item for items in WATERSHED_GAZETTEER.values() for item in items]

    cos_lat = max(0.15, math.cos(math.radians(lat)))
    best_name = candidates[0][0]
    best_dist = float("inf")
    for g_name, g_lon, g_lat in candidates:
        dlon = (lon - g_lon) * cos_lat
        dlat = lat - g_lat
        d2 = dlon * dlon + dlat * dlat
        if d2 < best_dist:
            best_dist = d2
            best_name = g_name
    return best_name


def _format_tagged_name(base_name: str, tag: str) -> str:
    """Attach compact directional tag while keeping total length <= MAX_BASIN_NAME_LEN."""
    suffix = f" {tag}"
    max_base = MAX_BASIN_NAME_LEN - len(suffix)
    trimmed = base_name[:max_base].rstrip(" /-")
    return f"{trimmed}{suffix}"


def _assign_non_flagship_names(catalog: list[dict[str, Any]]) -> None:
    """
    Assign unique, geographic watershed names (<= 22 chars) to all non-flagship
    catalog entries using centroid + region gazetteer matching, resolving any
    collisions deterministically via directional tags (N, S, E, W, C).
    """
    used_names: set[str] = {
        str(entry["name"]) for entry in catalog if entry.get("is_flagship")
    }
    grouped: dict[str, list[dict[str, Any]]] = {}
    for entry in catalog:
        if entry.get("is_flagship"):
            continue
        centroid = entry.get("centroid") or [0.0, 0.0]
        lon, lat = float(centroid[0]), float(centroid[1])
        reg = str(entry.get("hybas_region") or "")
        base = _match_gazetteer_name(reg, lon, lat)[:MAX_BASIN_NAME_LEN].rstrip()
        grouped.setdefault(base, []).append(entry)

    dir_tags = ("N", "S", "E", "W", "C", "NE", "NW", "SE", "SW")
    for base, entries in grouped.items():
        if len(entries) == 1 and base not in used_names:
            entries[0]["name"] = base
            used_names.add(base)
            continue

        mean_lon = sum(float((e.get("centroid") or [0.0, 0.0])[0]) for e in entries) / len(entries)
        mean_lat = sum(float((e.get("centroid") or [0.0, 0.0])[1]) for e in entries) / len(entries)

        def _preferred_tag(e: dict[str, Any]) -> str:
            c = e.get("centroid") or [0.0, 0.0]
            dx = float(c[0]) - mean_lon
            dy = float(c[1]) - mean_lat
            if abs(dx) < 0.5 and abs(dy) < 0.5:
                return "C"
            if abs(dy) >= abs(dx):
                return "N" if dy >= 0 else "S"
            return "E" if dx >= 0 else "W"

        entries_sorted = sorted(
            entries,
            key=lambda e: (-float((e.get("centroid") or [0.0, 0.0])[1]), float((e.get("centroid") or [0.0, 0.0])[0])),
        )
        for entry in entries_sorted:
            pref = _preferred_tag(entry)
            ordered_tags = [pref] + [t for t in dir_tags if t != pref]
            assigned: str | None = None
            for tag in ordered_tags:
                cand = _format_tagged_name(base, tag)
                if cand not in used_names:
                    assigned = cand
                    break
            if assigned is None:
                assigned = base[:MAX_BASIN_NAME_LEN]
            entry["name"] = assigned
            used_names.add(assigned)


def _load_flagship_defs() -> list[dict[str, Any]]:
    if str(PIPELINE_DIR) not in sys.path:
        sys.path.insert(0, str(PIPELINE_DIR))
    from process_basins import BASINS_DEF

    return BASINS_DEF


def _is_valid_zip(zip_path: Path) -> bool:
    if not zip_path.is_file() or zip_path.stat().st_size < 10_000:
        return False
    if not zipfile.is_zipfile(zip_path):
        return False
    try:
        with zipfile.ZipFile(zip_path, "r") as zf:
            has_shp = any(name.lower().endswith(".shp") for name in zf.namelist())
            return has_shp and zf.testzip() is None
    except Exception:
        return False


def _download_zip(url: str, dest: Path, max_retries: int = 3) -> None:
    tmp_path = dest.with_suffix(".zip.part")
    for attempt in range(1, max_retries + 1):
        try:
            with requests.get(url, stream=True, timeout=(20, 120)) as resp:
                resp.raise_for_status()
                t0 = time.monotonic()
                with tmp_path.open("wb") as f:
                    for chunk in resp.iter_content(chunk_size=262_144):
                        if chunk:
                            f.write(chunk)
            if not _is_valid_zip(tmp_path):
                raise RuntimeError(f"Downloaded file is not a valid shapefile zip: {dest.name}")
            tmp_path.replace(dest)
            elapsed = time.monotonic() - t0
            size_mb = dest.stat().st_size / 1_048_576
            print(f"[ok] {dest.name} ({size_mb:.2f} MB in {elapsed:.1f}s)")
            return
        except Exception as exc:
            tmp_path.unlink(missing_ok=True)
            if attempt == max_retries:
                raise RuntimeError(f"Failed downloading {url}: {exc}") from exc
            wait_s = 2 ** attempt
            print(f"[retry {attempt}/{max_retries}] {dest.name}: {exc}; waiting {wait_s}s")
            time.sleep(wait_s)


def download_hydrobasins_zips(cache_dir: Path = CACHE_DIR) -> dict[str, Path]:
    """Ensure all 9 HydroBASINS Level 3 region zips are cached locally and valid."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    zip_paths: dict[str, Path] = {}
    for reg in REGIONS:
        dest = cache_dir / f"hybas_{reg}_lev03_v1c.zip"
        if _is_valid_zip(dest):
            size_mb = dest.stat().st_size / 1_048_576
            print(f"[skip] {dest.name} ({size_mb:.2f} MB) already cached and valid")
        else:
            url = HYDROBASINS_URL.format(reg=reg)
            print(f"[download] {dest.name} from {url}")
            _download_zip(url, dest)
        zip_paths[reg] = dest
    return zip_paths


def _largest_polygon(geom: Any) -> Polygon:
    if not geom.is_valid:
        geom = geom.buffer(0)
    if isinstance(geom, Polygon):
        return geom
    if isinstance(geom, MultiPolygon):
        return max(geom.geoms, key=lambda g: g.area)
    polys = [g for g in getattr(geom, "geoms", ()) if isinstance(g, (Polygon, MultiPolygon))]
    if not polys:
        raise ValueError(f"Unsupported geometry type: {geom.geom_type}")
    return _largest_polygon(max(polys, key=lambda g: g.area))


def _simplify_and_extract(geom: Any) -> tuple[Polygon, list[list[float]], list[float]]:
    poly = _largest_polygon(geom)
    simplified = poly.simplify(SIMPLIFY_TOLERANCE_DEG, preserve_topology=True)
    poly = _largest_polygon(simplified)
    coords = [[round(float(x), 4), round(float(y), 4)] for x, y in poly.exterior.coords]
    if coords and coords[0] != coords[-1]:
        coords.append(coords[0])
    c = poly.centroid
    centroid = [round(float(c.x), 4), round(float(c.y), 4)]
    return poly, coords, centroid


def _polygon_iou(poly_a: Polygon, poly_b: Polygon) -> float:
    ax0, ay0, ax1, ay1 = poly_a.bounds
    bx0, by0, bx1, by1 = poly_b.bounds
    if ax1 < bx0 or bx1 < ax0 or ay1 < by0 or by1 < ay0:
        return 0.0
    inter = poly_a.intersection(poly_b).area
    if inter <= 0.0:
        return 0.0
    union = poly_a.area + poly_b.area - inter
    return float(inter / union) if union > 0.0 else 0.0


def load_all_hydrobasins(zip_paths: dict[str, Path]) -> list[dict[str, Any]]:
    """Load Level 3 HydroBASINS features directly from cached zips via geopandas."""
    records: list[dict[str, Any]] = []
    seen_ids: set[int] = set()

    for reg, zip_path in zip_paths.items():
        gdf = gpd.read_file(f"zip://{zip_path}")
        print(f"[load] {reg}: {len(gdf)} Level-3 polygons")
        for _, row in gdf.iterrows():
            hybas_id = int(row["HYBAS_ID"])
            if hybas_id in seen_ids:
                continue
            seen_ids.add(hybas_id)
            geom = row.geometry
            if geom is None or geom.is_empty:
                continue
            if not geom.is_valid:
                geom = geom.buffer(0)
            records.append(
                {
                    "hybas_id": hybas_id,
                    "pfaf_id": int(row["PFAF_ID"]) if "PFAF_ID" in row else hybas_id,
                    "region": reg,
                    "continent": REGION_CONTINENT[reg],
                    "region_label": REGION_LABEL[reg],
                    "sub_area": float(row["SUB_AREA"]),
                    "geom": geom,
                }
            )
    return records


def build_catalog(cache_dir: Path = CACHE_DIR, catalog_path: Path = CATALOG_PATH) -> list[dict[str, Any]]:
    """Download/load HydroBASINS Level 3 and build the unified basin catalog JSON."""
    zip_paths = download_hydrobasins_zips(cache_dir)
    hybas_records = load_all_hydrobasins(zip_paths)
    flagship_defs = _load_flagship_defs()

    catalog: list[dict[str, Any]] = []
    flagship_polys: list[Polygon] = []
    used_hybas_ids: set[int] = set()
    replaced_count = 0

    for basin in flagship_defs:
        raw_poly = Polygon(basin["polygon"])
        if not raw_poly.is_valid:
            raw_poly = raw_poly.buffer(0)
        flag_centroid = raw_poly.centroid
        flag_area = float(basin["area_sqkm"])

        matched_rec: dict[str, Any] | None = None
        if basin.get("continent") != "Antarctica":
            candidates: list[tuple[float, dict[str, Any]]] = []
            for rec in hybas_records:
                g = rec["geom"]
                bx0, by0, bx1, by1 = g.bounds
                if not (bx0 <= flag_centroid.x <= bx1 and by0 <= flag_centroid.y <= by1):
                    continue
                if not g.contains(flag_centroid):
                    continue
                area_ratio = rec["sub_area"] / flag_area if flag_area > 0 else 0.0
                if 0.25 <= area_ratio <= 4.0:
                    iou = _polygon_iou(raw_poly, _largest_polygon(g))
                    candidates.append((iou, rec))
            if candidates:
                candidates.sort(key=lambda item: item[0], reverse=True)
                matched_rec = candidates[0][1]

        if matched_rec is not None:
            final_poly, coords, centroid = _simplify_and_extract(matched_rec["geom"])
            used_hybas_ids.add(matched_rec["hybas_id"])
            replaced_count += 1
        else:
            final_poly = raw_poly
            coords = [[round(float(x), 4), round(float(y), 4)] for x, y in raw_poly.exterior.coords]
            if coords and coords[0] != coords[-1]:
                coords.append(coords[0])
            centroid = [round(float(flag_centroid.x), 4), round(float(flag_centroid.y), 4)]

        flagship_polys.append(final_poly)

        entry = dict(basin)
        entry["polygon"] = coords
        entry["centroid"] = centroid
        entry["is_control"] = bool(basin.get("is_control", False))
        entry["is_flagship"] = True
        catalog.append(entry)

    # Select largest non-flagship Level-3 basins (SUB_AREA >= 50,000 km2, low overlap with flagships)
    qualifying = [
        rec
        for rec in hybas_records
        if rec["sub_area"] >= MIN_SUB_AREA_SQKM and rec["hybas_id"] not in used_hybas_ids
    ]
    qualifying.sort(key=lambda r: r["sub_area"], reverse=True)

    non_flagship_entries: list[dict[str, Any]] = []
    skipped_overlap = 0
    for rec in qualifying:
        if len(non_flagship_entries) >= TARGET_NON_FLAGSHIP_CAP:
            break
        poly_raw = _largest_polygon(rec["geom"])
        max_iou = max((_polygon_iou(poly_raw, fp) for fp in flagship_polys), default=0.0)
        if max_iou >= MAX_FLAGSHIP_IOU:
            skipped_overlap += 1
            continue

        _, coords, centroid = _simplify_and_extract(poly_raw)
        if len(coords) < 4:
            continue

        hybas_id = rec["hybas_id"]
        continent = rec["continent"]
        non_flagship_entries.append(
            {
                "id": f"HYBAS_{hybas_id}",
                "name": f"{continent} Basin #{hybas_id}",
                "continent": continent,
                "polygon": coords,
                "centroid": centroid,
                "area_sqkm": round(float(rec["sub_area"]), 2),
                "hybas_id": hybas_id,
                "pfaf_id": rec["pfaf_id"],
                "hybas_region": rec["region"],
                "is_control": False,
                "is_flagship": False,
            }
        )

    catalog.extend(non_flagship_entries)
    _assign_non_flagship_names(catalog)

    catalog_path.parent.mkdir(parents=True, exist_ok=True)
    catalog_path.write_text(json.dumps(catalog, indent=2), encoding="utf-8")

    size_mb = catalog_path.stat().st_size / 1_048_576
    print(
        f"\n=== HydroBASINS Catalog Built ===\n"
        f"Flagship basins: {len(flagship_defs)} ({replaced_count} replaced with HydroBASINS polygons, "
        f"{len(flagship_defs) - replaced_count} retained specific sub-basin polygons)\n"
        f"Non-flagship basins: {len(non_flagship_entries)} "
        f"(from {len(qualifying)} >= {MIN_SUB_AREA_SQKM:.0f} km2; {skipped_overlap} skipped for IoU >= {MAX_FLAGSHIP_IOU})\n"
        f"Total catalog basins: {len(catalog)}\n"
        f"Saved: {catalog_path} ({size_mb:.2f} MB)"
    )
    return catalog


def load_or_build_catalog(
    catalog_path: Path = CATALOG_PATH,
    force_rebuild: bool = False,
) -> list[dict[str, Any]]:
    """Return cached basins_catalog.json if valid, refreshing placeholder names in-place without downloading."""
    if not force_rebuild and catalog_path.is_file() and catalog_path.stat().st_size > 10_000:
        try:
            data = json.loads(catalog_path.read_text(encoding="utf-8"))
            if isinstance(data, list) and len(data) > 0:
                has_placeholder = any(
                    "Basin #" in str(entry.get("name", "")) for entry in data
                )
                if has_placeholder:
                    _assign_non_flagship_names(data)
                    catalog_path.write_text(json.dumps(data, indent=2), encoding="utf-8")
                    print(
                        f"[HydroBASINS] Refreshed non-flagship geographic names in-place: {catalog_path}",
                        flush=True,
                    )
                return data
        except Exception:
            pass
    return build_catalog(cache_dir=catalog_path.parent, catalog_path=catalog_path)


def main() -> list[dict[str, Any]]:
    return build_catalog()


if __name__ == "__main__":
    main()
