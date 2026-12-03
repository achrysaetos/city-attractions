"""Add a city to cities.json from its English Wikivoyage page title or Wikidata ID.

    python3 add_city.py Kyoto
    python3 add_city.py Q90 --slug paris
"""
import argparse, json, math, re, sys, unicodedata

import cities
from http_cache import fetch_json

API = "https://www.wikidata.org/w/api.php"
NOMINATIM = "https://nominatim.openstreetmap.org/lookup"
AMAP_COUNTRIES = {"Q148"}


def claim(entity, prop):
    for c in entity.get("claims", {}).get(prop, []):
        v = c["mainsnak"].get("datavalue", {}).get("value")
        if v is not None:
            yield v


def entity_for(ref):
    params = {"action": "wbgetentities", "format": "json", "props": "labels|claims|sitelinks", "languages": "en"}
    if re.fullmatch(r"Q\d+", ref):
        params["ids"] = ref
    else:
        params |= {"sites": "enwikivoyage", "titles": ref, "normalize": "1"}
    found = [e for e in fetch_json(API, params).get("entities", {}).values() if "missing" not in e]
    if not found:
        sys.exit(f"no Wikidata item for {ref!r}; pass its QID or its exact English Wikivoyage title")
    return found[0]


def official_lang(country_qid):
    country = entity_for(country_qid)
    for lang in claim(country, "P37"):
        codes = list(claim(entity_for(lang["id"]), "P424"))
        if codes:
            return codes[0].split("-")[0]


def bbox_for(entity, lat, lon):
    rel = next(claim(entity, "P402"), None)
    if rel:
        hits = fetch_json(NOMINATIM, {"osm_ids": f"R{rel}", "format": "json"})
        if hits:
            s, n, w, e = map(float, hits[0]["boundingbox"])
            return [math.floor(s * 100) / 100, math.floor(w * 100) / 100, math.ceil(n * 100) / 100, math.ceil(e * 100) / 100]
    print("no OSM boundary found; using a 30 km box around the centre", file=sys.stderr)
    dlat, dlon = 0.135, 0.135 / math.cos(math.radians(lat))
    return [round(lat - dlat, 2), round(lon - dlon, 2), round(lat + dlat, 2), round(lon + dlon, 2)]


def slugify(name):
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "_", ascii_name.lower()).strip("_")


def render(config):
    entries = []
    for slug, c in config.items():
        fields = ",\n".join(f"    {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in c.items())
        entries.append(f"  {json.dumps(slug)}: {{\n{fields}\n  }}")
    return "{\n" + ",\n".join(entries) + "\n}\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("city", help="English Wikivoyage title (Kyoto) or Wikidata ID (Q34600)")
    ap.add_argument("--slug", help="id used in file names and the app URL (default: from the name)")
    ap.add_argument("--lang", help="local Wikipedia language code (default: the country's official language)")
    args = ap.parse_args()

    e = entity_for(args.city)
    qid = e["id"]
    voyage = e.get("sitelinks", {}).get("enwikivoyage", {}).get("title")
    if not voyage:
        sys.exit(f"{qid} has no English Wikivoyage page; the pipeline needs one for curation")
    coord = next(claim(e, "P625"), None)
    if not coord:
        sys.exit(f"{qid} has no coordinates on Wikidata")
    lat, lon = coord["latitude"], coord["longitude"]
    country = next(claim(e, "P17"), {}).get("id")
    lang = args.lang or (official_lang(country) if country else None)
    if not lang:
        sys.exit("could not work out the local language; pass --lang")

    name = e.get("labels", {}).get("en", {}).get("value", voyage)
    slug = args.slug or slugify(name)
    entry = {
        "name": name,
        "wikidata": qid,
        "bbox": bbox_for(e, lat, lon),
        "center": [round(lon, 3), round(lat, 3)],
        "local_lang": lang,
        "wikivoyage_prefix": voyage,
        "directions": "amap" if country in AMAP_COUNTRIES else "google",
    }
    config = json.loads(cities.CONFIG.read_text())
    if slug in config:
        sys.exit(f"{slug} is already in cities.json")
    cities.check(slug, entry)
    config[slug] = entry
    cities.CONFIG.write_text(render(config))
    print(json.dumps({slug: entry}, ensure_ascii=False, indent=2))
    print(f"""
Added {slug}. The bbox is the city's administrative boundary; tighten it if that
takes in a lot of countryside. Next:
  write benchmarks/{slug}.json (see benchmarks/tokyo.json)
  python3 build.py {slug} && python3 evaluate.py {slug}""", file=sys.stderr)


if __name__ == "__main__":
    main()
