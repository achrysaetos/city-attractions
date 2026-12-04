import math, re, sys, urllib.parse
from http_cache import fetch_json

OVERPASS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
SUFFIX = "商店街|通り"
STREET_HIGHWAYS = "primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|footway"

SELECTORS = [
    'nwr["tourism"~"^(attraction|museum|gallery|viewpoint|zoo|aquarium|theme_park)$"]["name"]',
    'nwr["historic"]["name"]["historic"!~"^(milestone|boundary_stone|wayside_shrine|wayside_cross|marker|district|yes)$"]',
    'nwr["amenity"="place_of_worship"]["name"]["wikidata"]',
    'nwr["leisure"~"^(park|garden|nature_reserve)$"]["name"]["wikidata"]',
    'nwr["man_made"~"^(tower|bridge|lighthouse)$"]["name"]["wikidata"]',
    'nwr["building"]["name"]["wikidata"]["height"]',
    'nwr["amenity"~"^(marketplace|theatre)$"]["name"]["wikidata"]',
    'nwr["heritage"]["name"]',
    f'way["highway"~"^({STREET_HIGHWAYS})$"]["name"]["wikidata"]',
]


def overpass(query):
    for i, endpoint in enumerate(OVERPASS):
        try:
            return fetch_json(endpoint, data="data=" + urllib.parse.quote(query), key=query, retries=3)
        except Exception as e:
            if i == len(OVERPASS) - 1:
                raise
            print(f"overpass: {endpoint} failed ({e}), trying the next mirror", file=sys.stderr)


def fetch_osm(city):
    s, w, n, e = city["bbox"]
    body = "".join(f"{sel}({s},{w},{n},{e});" for sel in SELECTORS)
    data = overpass(f"[out:json][timeout:600];({body});out center tags;")
    places = []
    for el in data["elements"]:
        tags = el.get("tags", {})
        lat = el.get("lat") or el.get("center", {}).get("lat")
        lon = el.get("lon") or el.get("center", {}).get("lon")
        if lat is None or not tags.get("name"):
            continue
        places.append({
            "osm_id": f"{el['type'][0]}{el['id']}",
            "lat": lat,
            "lon": lon,
            "tags": tags,
        })
    return places


def locate_streets(names, bbox):
    """name -> (centre of the named street, its main highway class): the way centre nearest the mean of all its
    ways, and the class most of its ways carry ("primary" for an avenue, "pedestrian" for an arcade)."""
    s, w, n, e = bbox
    rx = "|".join(sorted({re.escape(x) for x in names}))
    # A shopping street is mapped as its street ("十条銀座商店街" for the item 十条銀座) or as a retail block
    # (ハーモニカ横丁), and its Wikidata item carries no coordinate.
    box = f"({s},{w},{n},{e})"
    q = (f'[out:json][timeout:300];(way["highway"~"^({STREET_HIGHWAYS})$"]["name"~"^({rx})({SUFFIX})?$"]{box};'
         f'way["landuse"="retail"]["name"~"^({rx})$"]{box};);out center tags;')
    data = overpass(q)
    by_name, exact = {}, set()
    for el in data["elements"]:
        c = el.get("center")
        name = re.sub(f"({SUFFIX})$", "", el["tags"]["name"]) if el["tags"]["name"] not in names else el["tags"]["name"]
        if c and name in names:
            if el["tags"]["name"] == name and name not in exact:
                exact.add(name)
                by_name[name] = []  # the street under the item's own name outranks a suffixed one
            if el["tags"]["name"] == name or name not in exact:
                by_name.setdefault(name, []).append((c["lat"], c["lon"], el["tags"].get("highway") or ""))
    out = {}
    for name, pts in by_name.items():
        mid = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
        best = min(pts, key=lambda p: (p[0] - mid[0]) ** 2 + (p[1] - mid[1]) ** 2)
        kinds = [p[2] for p in pts]
        out[name] = ((best[0], best[1]), max(set(kinds), key=kinds.count))
    return out


# Grounds whose inside is part of one visit: a ride is Disneyland, a campus history hall is the university.
ENCLOSURES = [
    ("theme_park", 'tourism~"^(theme_park|zoo)$"'),
    ("theme_park", 'leisure="water_park"'),
    ("campus", 'amenity~"^(university|college|school|hospital)$"'),
    ("campus", 'landuse="military"'),
    ("park", 'leisure~"^(park|golf_course)$"'),
    ("green", 'leisure~"^(nature_reserve|garden)$"'),  # its size is evidence; a pin inside one is not held back
]


def enclosures(bbox):
    """[(kind, osm_id, rings, tags)] for the grounds above; rings are lists of (lat, lon)."""
    s, w, n, e = bbox
    body = "".join(f'way[{sel}]({s},{w},{n},{e});relation[{sel}]["type"="multipolygon"]({s},{w},{n},{e});'
                   for _, sel in ENCLOSURES)
    data = overpass(f"[out:json][timeout:600];({body});out geom;")  # "out geom tags" drops relation members
    out = []
    for el in data["elements"]:
        t = el.get("tags", {})
        kind = next((k for k, sel in ENCLOSURES if _matches(t, sel)), None)
        if el["type"] == "way":
            rings = [el.get("geometry") or []]
        else:
            rings = [m.get("geometry") or [] for m in el.get("members", []) if m.get("role") == "outer"]
        rings = [[(p["lat"], p["lon"]) for p in r] for r in rings if len(r) >= 2]
        if kind and rings:
            out.append((kind, f"{el['type'][0]}{el['id']}", rings, t))
    shells = [el["id"] for el in data["elements"] if el["type"] == "relation" and not el.get("members")]
    if shells:  # "out geom tags" once sent every multipolygon without its ways, and Century Park had no outline
        raise RuntimeError(f"overpass sent {len(shells)} relations without members, e.g. r{shells[0]}")
    return out


def _matches(tags, sel):
    key, op, value = re.match(r'(\w+)(~|=)"(.*)"', sel).groups()
    return tags.get(key) is not None and (re.search(value, tags[key]) if op == "~" else tags[key] == value)


def inside(point, rings):
    """Even-odd test over every outer edge. A closed way repeats its first node; a multipolygon's outer ways
    only close together, so their edges are tested as one set."""
    lat, lon = point
    hit = False
    for ring in rings:
        for (a_lat, a_lon), (b_lat, b_lon) in zip(ring, ring[1:]):
            if (a_lat > lat) != (b_lat > lat) and lon < a_lon + (lat - a_lat) * (b_lon - a_lon) / (b_lat - a_lat):
                hit = not hit
    return hit


def closed_rings(rings):
    """A multipolygon's outer ways joined end to end into closed rings; a closed way is already one."""
    open_ = [list(r) for r in rings]
    out = []
    while open_:
        ring = open_.pop(0)
        while ring[0] != ring[-1]:
            nxt = next((r for r in open_ if r[0] == ring[-1] or r[-1] == ring[-1]), None)
            if nxt is None:
                break
            open_.remove(nxt)
            ring += (nxt if nxt[0] == ring[-1] else nxt[::-1])[1:]
        out.append(ring)
    return out


def area_ha(rings):
    """Area inside the outer rings, in hectares (an equirectangular projection is exact enough at city scale)."""
    total = 0.0
    for ring in closed_rings(rings):
        if len(ring) < 4 or ring[0] != ring[-1]:
            continue
        k = 111.32 * math.cos(math.radians(ring[0][0]))
        total += abs(sum(a[1] * k * b[0] * 110.57 - b[1] * k * a[0] * 110.57 for a, b in zip(ring, ring[1:]))) / 2
    return total * 100
