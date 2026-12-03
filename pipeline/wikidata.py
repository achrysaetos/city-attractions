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


def fetch_entities(qids, langs):
    qids = sorted(set(qids))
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
                "dissolved": bool(claim_ids(e, "P576")),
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


STREET_CLASSES = "Q79007 Q83620 Q207934 Q2338524 Q7543083 Q1054201 Q3240715 Q12731"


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
