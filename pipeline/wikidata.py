import re
from http_cache import fetch_json

API = "https://www.wikidata.org/w/api.php"
SPARQL = "https://query.wikidata.org/sparql"


def claim_ids(entity, prop):
    out = []
    for c in entity.get("claims", {}).get(prop, []):
        v = c["mainsnak"].get("datavalue", {}).get("value")
        if isinstance(v, dict) and "id" in v:
            out.append(v["id"])
        elif isinstance(v, str):
            out.append(v)
    return out


def coord(entity):
    for c in entity.get("claims", {}).get("P625", []):
        v = c["mainsnak"].get("datavalue", {}).get("value")
        if v:
            return v["latitude"], v["longitude"]
    return None


def claim_time(entity, *props):
    """Earliest dated claim among props as (year, precision); precision 9 = year, 8 = decade, 7 = century."""
    best = None
    for prop in props:
        for c in entity.get("claims", {}).get(prop, []):
            v = c["mainsnak"].get("datavalue", {}).get("value")
            if isinstance(v, dict) and "time" in v:
                m = re.match(r"([+-])(\d+)-", v["time"])
                year = int(m.group(2)) * (-1 if m.group(1) == "-" else 1)
                if best is None or year < best[0]:
                    best = (year, v.get("precision", 9))
    return best


def claim_amount(entity, prop):
    for c in entity.get("claims", {}).get(prop, []):
        v = c["mainsnak"].get("datavalue", {}).get("value")
        if isinstance(v, dict) and "amount" in v:
            return float(v["amount"]), v.get("unit", "").rsplit("/", 1)[-1]
    return None


GONE_STATES = {"Q104664889", "Q56556915", "Q19860854", "Q63065035"}  # permanently closed, demolished, demolished building, abandoned
# Not "closed to the public": Shanghai's Orthodox cathedral is a listed building seen from the street.


def fetch_entities(qids, langs):
    qids = sorted(set(qids))
    langs = list(dict.fromkeys(langs + (["zh-hans", "zh-cn"] if "zh" in langs else [])))
    out = {}
    for i in range(0, len(qids), 50):
        data = fetch_json(API, {
            "action": "wbgetentities", "ids": "|".join(qids[i:i + 50]), "format": "json",
            "props": "labels|descriptions|claims|sitelinks", "languages": "|".join(langs),
        })
        for qid, e in data.get("entities", {}).items():
            if "missing" in e:
                continue
            links = e.get("sitelinks", {})
            out[qid] = {
                "qid": qid,
                "labels": {l: v["value"] for l, v in e.get("labels", {}).items()},
                "description": e.get("descriptions", {}).get("en", {}).get("value"),
                "instance_of": claim_ids(e, "P31"),
                "heritage": claim_ids(e, "P1435"),
                "image": (claim_ids(e, "P18") or [None])[0],
                "coord": coord(e),
                "sitelinks": len(links),
                "wiki": {l: links[f"{l}wiki"]["title"] for l in langs if f"{l}wiki" in links},
                # Dissolved, or recorded as permanently closed or demolished. Not "date of official closure":
                # that closes the institution, and Shanghai's Orthodox cathedral stopped holding services in 1966.
                "dissolved": bool(claim_ids(e, "P576") or set(claim_ids(e, "P5817")) & GONE_STATES),
                "website": (claim_ids(e, "P856") or [None])[0],
                "replaced_by": (claim_ids(e, "P1366") or [None])[0],  # teamLab Borderless moved to Azabudai Hills
                "since": claim_time(e, "P1619") or claim_time(e, "P571"),
                "height": claim_amount(e, "P2048"),
                "commons_cat": (claim_ids(e, "P373") or [None])[0],
                "part_of": claim_ids(e, "P361"),
            }
    return out


def items_in_bbox(bbox):
    s, w, n, e = bbox
    q = f"""
    SELECT ?item (GROUP_CONCAT(DISTINCT STRAFTER(STR(?cls), "entity/")) AS ?classes) WHERE {{
      SERVICE wikibase:box {{
        ?item wdt:P625 ?c .
        bd:serviceParam wikibase:cornerSouthWest "Point({w} {s})"^^geo:wktLiteral .
        bd:serviceParam wikibase:cornerNorthEast "Point({e} {n})"^^geo:wktLiteral .
      }}
      ?item wikibase:sitelinks ?n .
      FILTER(?n >= 2)
      OPTIONAL {{ ?item wdt:P31 ?cls }}
      FILTER NOT EXISTS {{ ?item wdt:P576 ?end }}
    }} GROUP BY ?item"""
    data = fetch_json(SPARQL, {"query": q, "format": "json"})
    return {b["item"]["value"].rsplit("/", 1)[1]: b.get("classes", {}).get("value", "").split()
            for b in data["results"]["bindings"]}


def labelled_items_in_bbox(bbox, langs):
    """{qid: (lat, lon, [labels])} for every item with a coordinate in the box, labelled in langs."""
    s, w, n, e = bbox
    langs_sql = ", ".join(f'"{l}"' for l in langs)
    q = f"""
    SELECT ?item (SAMPLE(?c) AS ?coord) (GROUP_CONCAT(DISTINCT ?label; separator="|") AS ?labels) WHERE {{
      SERVICE wikibase:box {{
        ?item wdt:P625 ?c .
        bd:serviceParam wikibase:cornerSouthWest "Point({w} {s})"^^geo:wktLiteral .
        bd:serviceParam wikibase:cornerNorthEast "Point({e} {n})"^^geo:wktLiteral .
      }}
      ?item rdfs:label ?label . FILTER(LANG(?label) IN ({langs_sql}))
    }} GROUP BY ?item"""
    data = fetch_json(SPARQL, {"query": q, "format": "json"})
    out = {}
    for b in data["results"]["bindings"]:
        m = re.match(r"Point\(([-\d.]+) ([-\d.]+)\)", b["coord"]["value"])
        if m:
            out[b["item"]["value"].rsplit("/", 1)[1]] = (float(m.group(2)), float(m.group(1)), b["labels"]["value"].split("|"))
    return out


def class_labels(qids):
    qids = sorted(set(qids))
    out = {}
    for i in range(0, len(qids), 50):
        data = fetch_json(API, {"action": "wbgetentities", "ids": "|".join(qids[i:i + 50]),
                                "format": "json", "props": "labels", "languages": "en"})
        for qid, e in data.get("entities", {}).items():
            out[qid] = e.get("labels", {}).get("en", {}).get("value", "")
    return out


def qids_for_enwiki(titles):
    titles = sorted(set(titles))
    out = {}
    for i in range(0, len(titles), 50):
        data = fetch_json(API, {"action": "wbgetentities", "sites": "enwiki", "titles": "|".join(titles[i:i + 50]),
                                "format": "json", "props": "sitelinks", "sitefilter": "enwiki", "redirects": "yes"})
        for qid, e in data.get("entities", {}).items():
            if qid.startswith("Q"):
                out[e["sitelinks"]["enwiki"]["title"]] = qid
    return out


STREET_CLASSES = "Q79007 Q83620 Q207934 Q2338524 Q7543083 Q1054201 Q3240715 Q12731 Q96288394 Q96288605"  # + shōtengai, arcade


def streets_in(city_qid, lang):
    """Named streets in the city that Wikipedia covers. Most carry no coordinate, so the box query misses them."""
    q = f"""
    SELECT ?item ?label WHERE {{
      VALUES ?cls {{ {" ".join("wd:" + c for c in STREET_CLASSES.split())} }}
      ?item wdt:P31 ?cls ; wdt:P131* wd:{city_qid} ; wikibase:sitelinks ?n .
      FILTER(?n >= 2)
      FILTER NOT EXISTS {{ ?item wdt:P576 ?end }}
      ?item rdfs:label ?label FILTER(LANG(?label) = "{lang}")
    }}"""
    data = fetch_json(SPARQL, {"query": q, "format": "json"})
    return {b["item"]["value"].rsplit("/", 1)[1]: b["label"]["value"].split(" (")[0]
            for b in data["results"]["bindings"]}


def search_items(name, lang="en", limit=5):
    """QIDs whose label or alias matches name, best first (wbsearchentities)."""
    data = fetch_json(API, {"action": "wbsearchentities", "search": name, "language": lang, "uselang": lang,
                            "type": "item", "limit": limit, "format": "json"}) or {}
    return [(r["id"], r.get("match", {}).get("text", "")) for r in data.get("search", [])]


def wiki_items(titles, lang="en"):
    """{requested title: QID} for the titles that exist, following redirects ("Shanghai French Concession")."""
    out = {}
    titles = sorted(set(titles))
    for i in range(0, len(titles), 50):
        batch = titles[i:i + 50]
        data = fetch_json(f"https://{lang}.wikipedia.org/w/api.php", {
            "action": "query", "titles": "|".join(batch), "redirects": 1, "prop": "pageprops",
            "ppprop": "wikibase_item", "format": "json", "formatversion": 2}) or {}
        q = data.get("query", {})
        hop = {n["from"]: n["to"] for n in q.get("normalized", []) + q.get("redirects", [])}
        item = {p["title"]: p.get("pageprops", {}).get("wikibase_item") for p in q.get("pages", [])}
        for t in batch:
            final = t
            for _ in range(3):
                final = hop.get(final, final)
            if item.get(final):
                out[t] = item[final]
    return out
