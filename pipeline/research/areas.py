"""Split a city into research areas and write each area's current places for the research agents.

python3 research/areas.py tokyo shanghai   writes research/<city>/_candidates/<area>.json (not committed)
"""
import json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))
from area import _in_ring  # noqa: E402
from http_cache import fetch_json  # noqa: E402

HERE = Path(__file__).parent
DATA = HERE.parent.parent / "app" / "public" / "data"
SEARCH = "https://nominatim.openstreetmap.org/search"
COUNTRY = {"tokyo": ("Tokyo, Japan", "jp"), "shanghai": ("Shanghai, China", "cn")}


def polygons(query, city):
    suffix, cc = COUNTRY[city]
    q = query if "," in query else f"{query}, {suffix}"
    hits = fetch_json(SEARCH, {"q": q, "format": "json", "polygon_geojson": 1, "polygon_threshold": 0.001,
                               "countrycodes": cc, "limit": 5})
    for h in hits:
        g = h.get("geojson", {})
        if h.get("osm_type") == "relation" and h.get("class") == "boundary" and g.get("type") in ("Polygon", "MultiPolygon"):
            return g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]], (float(h["lat"]), float(h["lon"]))
    raise SystemExit(f"no boundary polygon for {q!r}")


def inside(lat, lon, polys):
    for poly in polys:
        if _in_ring(lat, lon, poly[0]) and not any(_in_ring(lat, lon, h) for h in poly[1:]):
            return True
    return False


def load_areas(city):
    out = []
    for a in json.loads((HERE / "areas.json").read_text())[city]:
        parts = [polygons(p, city) for p in a["parts"]]
        out.append({**a, "polys": [poly for polys, _ in parts for poly in polys], "centres": [c for _, c in parts]})
    return out


def assign(lat, lon, areas):
    for a in areas:
        if inside(lat, lon, a["polys"]):
            return a["slug"]
    MISSES.append((lat, lon))
    return min(areas, key=lambda a: min((lat - c[0]) ** 2 + (lon - c[1]) ** 2 for c in a["centres"]))["slug"]


MISSES = []
KEEP = ("id", "name", "local", "lat", "lon", "cat", "tier", "rank", "why", "wiki", "web", "hours", "fee")


def main(cities):
    for city in cities:
        areas = load_areas(city)
        places = json.loads((DATA / f"{city}.json").read_text())["places"]
        by_area = {a["slug"]: [] for a in areas}
        for p in places:
            by_area[assign(p["lat"], p["lon"], areas)].append({k: p[k] for k in KEEP if p.get(k) is not None})
        out = HERE / city / "_candidates"
        out.mkdir(parents=True, exist_ok=True)
        for a in areas:
            (out / f"{a['slug']}.json").write_text(json.dumps(
                {"city": city, "area": a["slug"], "name": a["name"], "places": by_area[a["slug"]]},
                ensure_ascii=False, indent=1))
            print(f"{city:9} {a['slug']:36} {len(by_area[a['slug']]):4}")
        print(f"{city}: {len(MISSES)} places outside every area, given the nearest")
        MISSES.clear()


if __name__ == "__main__":
    main(sys.argv[1:] or list(COUNTRY))
