import math, re, unicodedata, urllib.parse
from collections import Counter
from http_cache import fetch_json
from osm import OVERPASS

# A stop with no in-service passenger track nearby has no trains. This one rule drops
# freight terminals, park and theme-park railways, and lines still under construction,
# none of which carry a reliable tag on the station itself.
PASSENGER_TRACK = ('way["railway"~"^(rail|subway|light_rail|monorail)$"]'
                   '["usage"!~"^(industrial|military|tourism|test)$"]["service"!~"^(yard|siding|spur)$"]')
# Stop positions placed on a park, freight or test line sit within reach of passenger track too.
OTHER_TRACK = 'way["railway"]["usage"~"^(industrial|military|tourism|test)$"]'
TRACK_RADIUS_M = 100
# Train route refs are service numbers (V5924, N3), not lines a traveler looks for.
ROUTES = '["type"="route"]["route"~"^(subway|light_rail|monorail)$"]'
LIFECYCLE = ("construction", "proposed", "planned", "disused", "abandoned", "razed", "demolished")
MODES = ("train", "subway", "light_rail", "monorail")

# Per-operator entries of one hub (Tokyo, Otemachi) lie within 500 m of each other. The
# nearest distinct same-name station, Tsukuba Express Asakusa, is 570 m away.
MERGE_M = 500
# Streets add about 30% over straight-line distance, and 80 m/min is an unhurried pace.
DETOUR = 1.3
WALK_M_PER_MIN = 80
# About a 25 minute walk. Beyond that a station no longer tells a traveler how to get there.
MAX_STRAIGHT_M = 1500
M_PER_DEG = 111320


def fetch_stations(city):
    elements = _query(city)
    # Route refs are clean metro line numbers in some cities and a mix of through-service
    # codes and train names in others, so each city opts in after its data is checked.
    lines = _lines_by_member(elements) if city.get("station_lines") else {}
    lang = city["local_lang"]
    found = [_station(el, lang, lines) for el in elements
             if el["tags"].get("railway") in ("station", "halt") and ("lat" in el or "center" in el)
             and _in_service(el["tags"])]
    return _merge([s for s in found if s["name"]])


def _query(city):
    s, w, n, e = city["bbox"]
    b = f"({s},{w},{n},{e})"
    query = (f"[out:json][timeout:600];{PASSENGER_TRACK}{b}->.track;"
             f"{OTHER_TRACK}{b}->.other;"
             f'(nwr["railway"~"^(station|halt)$"](around.track:{TRACK_RADIUS_M});- node(w.other);)->.st;'
             ".st out center tags;"
             f'(rel(bn.st)["public_transport"="stop_area"];rel(bw.st)["public_transport"="stop_area"];'
             f'rel.st["public_transport"="stop_area"];)->.area;.area out body;'
             f"(node(r.area);way(r.area);)->.m;(rel(bn.m){ROUTES};rel(bw.m){ROUTES};);out body;")
    return fetch_json(OVERPASS, data="data=" + urllib.parse.quote(query))["elements"]


def _in_service(tags):
    if any(k.split(":")[0] in LIFECYCLE for k in tags) or "在建" in tags.get("name", ""):
        return False
    if tags.get("station") == "funicular" or "aerialway" in tags:
        return False
    if tags.get("tram") == "yes" and not any(tags.get(m) == "yes" for m in MODES):
        return False
    return tags.get("usage") not in ("tourism", "training", "test") and tags.get("access") != "private"


def _lines_by_member(elements):
    refs_of = {}
    for r in elements:
        ref = r["tags"].get("ref:en") or r["tags"].get("ref")
        if r["tags"].get("type") == "route" and ref:
            for m in r["members"]:
                if m["role"].startswith(("stop", "platform")):
                    refs_of.setdefault((m["type"], m["ref"]), set()).update(ref.split(";"))
    lines = {}
    for a in elements:
        # A stop_area tagged as the station also arrives without members from `out center tags`.
        if a["tags"].get("public_transport") == "stop_area" and "members" in a:
            refs = set().union(*(refs_of.get((m["type"], m["ref"]), set()) for m in a["members"]))
            for m in a["members"] + [{"type": "relation", "ref": a["id"]}]:
                lines.setdefault((m["type"], m["ref"]), set()).update(refs)
    return lines


def _station(el, lang, lines):
    tags = el["tags"]
    local = tags.get("name") or tags.get(f"name:{lang}")
    # No other romanized tag exists where name:en is missing. A local name the traveler can
    # match against signage beats skipping to a farther station.
    english = tags.get("name:en")
    return {
        "name": _strip_station(english or local or ""),
        "local": local,
        "english": bool(english),
        "lat": el.get("lat") or el["center"]["lat"],
        "lon": el.get("lon") or el["center"]["lon"],
        "lines": lines.get((el["type"], el["id"]), set()),
    }


def _strip_station(name):
    return re.sub(r"\s+station$", "", name.strip(), flags=re.I)


def _key(name):
    folded = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", folded) or name


def _merge(found):
    parent = list(range(len(found)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    groups = {}
    for i, s in enumerate(found):
        groups.setdefault(("en", _key(s["name"])), []).append(i)
        if s["local"]:
            groups.setdefault(("local", s["local"]), []).append(i)
    for members in groups.values():
        for a in members:
            for b in members:
                if a < b and _metres(found[a]["lat"], found[a]["lon"], found[b]["lat"], found[b]["lon"]) < MERGE_M:
                    parent[root(a)] = root(b)
    clusters = {}
    for i, s in enumerate(found):
        clusters.setdefault(root(i), []).append(s)
    return [_combine(c) for c in clusters.values()]


def _combine(cluster):
    english = [s["name"] for s in cluster if s["english"]] or [s["name"] for s in cluster]
    local = [s["local"] for s in cluster if s["local"]]
    return {
        "name": Counter(english).most_common(1)[0][0],
        "local": Counter(local).most_common(1)[0][0] if local else None,
        "lat": round(sum(s["lat"] for s in cluster) / len(cluster), 6),
        "lon": round(sum(s["lon"] for s in cluster) / len(cluster), 6),
        "lines": sorted(set().union(*(s["lines"] for s in cluster)), key=_line_order),
    }


def _line_order(ref):
    return (0, int(ref), "") if ref.isdigit() else (1, 0, ref)


def _metres(lat1, lon1, lat2, lon2):
    x = (lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2))
    return M_PER_DEG * math.hypot(lat2 - lat1, x)


_grids = {}
CELL_DEG = MAX_STRAIGHT_M / M_PER_DEG


def _grid(stations):
    # Keyed by identity and holding the list, so the id cannot be reused while cached.
    cached = _grids.get(id(stations))
    if cached and cached[0] is stations:
        return cached[1]
    grid = {}
    for s in stations:
        grid.setdefault((int(s["lat"] // CELL_DEG), int(s["lon"] // CELL_DEG)), []).append(s)
    _grids[id(stations)] = (stations, grid)
    return grid


def nearest(stations, lat, lon):
    grid = _grid(stations)
    ci, cj = int(lat // CELL_DEG), int(lon // CELL_DEG)
    # A degree of longitude is shorter than one of latitude, so the cutoff spans more lon cells.
    span = math.ceil(1 / math.cos(math.radians(lat)))
    candidates = [s for di in (-1, 0, 1) for dj in range(-span, span + 1) for s in grid.get((ci + di, cj + dj), ())]
    if not candidates:
        return None
    best = min(candidates, key=lambda s: _metres(lat, lon, s["lat"], s["lon"]))
    d = _metres(lat, lon, best["lat"], best["lon"])
    if d > MAX_STRAIGHT_M:
        return None
    return {"name": best["name"], "local": best["local"], "lines": best["lines"],
            "walk": max(1, round(d * DETOUR / WALK_M_PER_MIN))}
