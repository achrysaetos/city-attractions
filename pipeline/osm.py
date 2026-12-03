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
