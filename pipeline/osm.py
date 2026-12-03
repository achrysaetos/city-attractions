import sys, urllib.parse
from http_cache import fetch_json

OVERPASS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]

SELECTORS = [
    'nwr["tourism"~"^(attraction|museum|gallery|viewpoint|zoo|aquarium|theme_park)$"]["name"]',
    'nwr["historic"]["name"]["historic"!~"^(milestone|boundary_stone|wayside_shrine|wayside_cross|marker|district|yes)$"]',
    'nwr["amenity"="place_of_worship"]["name"]["wikidata"]',
    'nwr["leisure"~"^(park|garden|nature_reserve)$"]["name"]["wikidata"]',
    'nwr["man_made"~"^(tower|bridge|lighthouse)$"]["name"]["wikidata"]',
    'nwr["building"]["name"]["wikidata"]["height"]',
    'nwr["amenity"~"^(marketplace|theatre)$"]["name"]["wikidata"]',
    'nwr["heritage"]["name"]',
]


def fetch_osm(city):
    s, w, n, e = city["bbox"]
    body = "".join(f"{sel}({s},{w},{n},{e});" for sel in SELECTORS)
    query = f"[out:json][timeout:600];({body});out center tags;"
    data = None
    for i, endpoint in enumerate(OVERPASS):
        try:
            data = fetch_json(endpoint, data="data=" + urllib.parse.quote(query), key=query, retries=3)
            break
        except Exception as e:
            if i == len(OVERPASS) - 1:
                raise
            print(f"overpass: {endpoint} failed ({e}), trying the next mirror", file=sys.stderr)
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
