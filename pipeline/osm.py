import re, sys, urllib.parse
from http_cache import fetch_json

OVERPASS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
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
    """name -> centre of the named street: the way centre nearest the mean of all its ways."""
    s, w, n, e = bbox
    rx = "|".join(sorted({re.escape(x) for x in names}))
    q = (f'[out:json][timeout:300];way["highway"~"^({STREET_HIGHWAYS})$"]["name"~"^({rx})$"]'
         f'({s},{w},{n},{e});out center tags;')
    data = overpass(q)
    by_name = {}
    for el in data["elements"]:
        c = el.get("center")
        if c:
            by_name.setdefault(el["tags"]["name"], []).append((c["lat"], c["lon"]))
    out = {}
    for name, pts in by_name.items():
        mid = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
        out[name] = min(pts, key=lambda p: (p[0] - mid[0]) ** 2 + (p[1] - mid[1]) ** 2)
    return out


# Grounds whose inside is part of one visit: a ride is Disneyland, a campus history hall is the university.
ENCLOSURES = [
    ("theme_park", 'tourism~"^(theme_park|zoo)$"'),
    ("theme_park", 'leisure="water_park"'),
    ("campus", 'amenity~"^(university|college|school|hospital)$"'),
    ("campus", 'landuse="military"'),
    ("park", 'leisure~"^(park|golf_course)$"'),
]


def enclosures(bbox):
    """[(kind, osm_id, rings)] for the grounds above; rings are lists of (lat, lon)."""
    s, w, n, e = bbox
    body = "".join(f'way[{sel}]({s},{w},{n},{e});relation[{sel}]["type"="multipolygon"]({s},{w},{n},{e});'
                   for _, sel in ENCLOSURES)
    data = overpass(f"[out:json][timeout:600];({body});out geom tags;")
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
            out.append((kind, f"{el['type'][0]}{el['id']}", rings))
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
