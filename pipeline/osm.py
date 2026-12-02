import urllib.parse
from http_cache import fetch_json

OVERPASS = "https://maps.mail.ru/osm/tools/overpass/api/interpreter"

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
    data = fetch_json(OVERPASS, data="data=" + urllib.parse.quote(query))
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
