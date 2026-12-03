import json, math, re, sys, unicodedata
from pathlib import Path

import categories
import cities
from osm import fetch_osm
from pageviews import views_for
from wikidata import class_labels, fetch_entities, items_in_bbox, qids_for_enwiki
from wikivoyage import fetch_listings, page_texts

ROOT = Path(__file__).parent
OUT = ROOT.parent / "app" / "public" / "data"
ICONS = 25
GEM_MAX_VIEWS = 10000
OSM_TOURISM = {"attraction", "museum", "gallery", "viewpoint", "zoo", "aquarium", "theme_park"}
OSM_HISTORIC = {"castle", "ruins", "archaeological_site", "monument", "building", "manor", "tomb", "city_gate",
                "temple", "shrine", "fort", "house", "monastery", "church", "pagoda", "palace"}


CJK = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]{2,}")


def norm(name):
    name = unicodedata.normalize("NFKC", name or "").lower()
    name = "".join(unicodedata.normalize("NFKD", ch)[0] if ord(ch) < 0x250 else ch for ch in name)
    return re.sub(r"[\s\W_]+", "", name)


def km(a, b):
    dlat = math.radians(b[0] - a[0])
    dlon = math.radians(b[1] - a[1]) * math.cos(math.radians(a[0]))
    return 6371 * math.hypot(dlat, dlon)


def first_sentence(text, limit=180):
    text = (text or "").strip()
    m = re.match(r"(.+?[.!?])(\s|$)", text)
    s = m.group(1) if m else text
    return s if len(s) <= limit else s[:limit - 1].rsplit(" ", 1)[0] + "…"


class Place:
    def __init__(self):
        self.qid = None
        self.names = {}
        self.coords = {}
        self.osm_tags = {}
        self.osm_ids = []
        self.voyage = None
        self.entity = None
        self.views = 0
        self.mentioned = False

    def coord(self):
        for src in ("osm", "wikidata", "voyage"):
            if src in self.coords:
                return self.coords[src]

    def keys(self):
        names = [n for n in self.names.values() if n]
        parts = [part for n in names for part in re.split(r"[,、/;]|\(|\)", n)] + [c for n in names for c in CJK.findall(n)]
        return {norm(n) for n in names + parts if len(norm(n)) >= 2}


def gather(city):
    lang = city["local_lang"]
    osm = fetch_osm(city)
    voyage = fetch_listings(city["wikivoyage_prefix"])
    box = items_in_bbox(city["bbox"])
    print(f"sources: osm={len(osm)} voyage={len(voyage)} wikidata_box={len(box)}", file=sys.stderr)

    titles = [v["wikipedia"] for v in voyage if v["wikipedia"] and not v["wikidata"]]
    by_title = qids_for_enwiki(titles)
    for v in voyage:
        if not v["wikidata"] and v["wikipedia"] in by_title:
            v["wikidata"] = by_title[v["wikipedia"]]

    labels = class_labels([c for cs in box.values() for c in cs])
    box_ok = {q for q, cs in box.items()
              if categories.from_classes([labels.get(c, "") for c in cs])}

    by_qid, loose = {}, []

    def place_for(qid):
        if not qid:
            p = Place(); loose.append(p); return p
        return by_qid.setdefault(qid, Place())

    for el in osm:
        t = el["tags"]
        qid = t.get("wikidata", "").split(";")[0] or None
        if not qid and t.get("historic") == "memorial":
            continue
        if not qid and not (t.get("tourism") in OSM_TOURISM or t.get("historic") in OSM_HISTORIC):
            continue
        p = place_for(qid)
        p.qid = qid
        p.osm_ids.append(el["osm_id"])
        p.osm_tags = {**t, **p.osm_tags}
        p.coords.setdefault("osm", (el["lat"], el["lon"]))
        for k in ("name", "name:en", f"name:{lang}"):
            if t.get(k):
                p.names.setdefault(k, t[k])

    for v in voyage:
        p = place_for(v["wikidata"])
        p.qid = v["wikidata"]
        if p.voyage is None or v["kind"] == "see":
            p.voyage = v
        if v["lat"] is not None:
            p.coords.setdefault("voyage", (v["lat"], v["lon"]))
        p.names.setdefault("voyage", v["name"])
        p.names.setdefault("voyage_alt", v["alt"])

    for q in box_ok:
        place_for(q).qid = q

    entities = fetch_entities(list(by_qid), cities.label_langs(city))
    cls_labels = class_labels([c for e in entities.values() for c in e["instance_of"]])
    for q, p in list(by_qid.items()):
        e = entities.get(q)
        if not e or e["dissolved"]:
            if not p.osm_ids and not p.voyage:
                del by_qid[q]
            continue
        p.entity = e
        p.entity["class_labels"] = [cls_labels.get(c, "") for c in e["instance_of"]]
        if e["coord"]:
            p.coords["wikidata"] = e["coord"]
        for l, v in e["labels"].items():
            p.names.setdefault(f"wd:{l}", v)

    places = merge_duplicates([p for p in list(by_qid.values()) + loose if p.coord()])
    corpus = norm(" ".join(raw for _, raw in page_texts(city["wikivoyage_prefix"])))
    for p in places:
        p.mentioned = any(len(k) >= 4 and k in corpus for k in p.keys())
    return places, entities


def merge_duplicates(places):
    places.sort(key=lambda p: (p.qid is None, -len(p.osm_ids)))
    grid, kept = {}, []
    for p in places:
        c = p.coord()
        cell = (round(c[0] * 100), round(c[1] * 100))
        match = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for q in grid.get((cell[0] + dx, cell[1] + dy), []):
                    if p.qid and q.qid and p.qid != q.qid:
                        continue
                    if p.keys() & q.keys() and km(c, q.coord()) < 0.8:
                        match = q
        if match:
            match.osm_ids += p.osm_ids
            match.osm_tags = {**p.osm_tags, **match.osm_tags}
            match.voyage = match.voyage or p.voyage
            for k, v in p.coords.items():
                match.coords.setdefault(k, v)
            for k, v in p.names.items():
                match.names.setdefault(k, v)
            continue
        grid.setdefault(cell, []).append(p)
        kept.append(p)
    return kept


def category(p):
    labels = p.entity["class_labels"] if p.entity else []
    cat = categories.from_osm(p.osm_tags) or categories.from_classes(labels)
    if not cat and p.voyage:
        cat = categories.from_classes([p.voyage["name"], p.voyage["content"][:80]]) or "sight"
    if not cat and p.osm_tags.get("tourism") == "attraction":
        cat = categories.from_classes([p.names.get("name:en", ""), p.names.get("name", "")]) or "sight"
    return cat


def worth_visiting(p, cat):
    labels = p.entity["class_labels"] if p.entity else []
    curated = bool(p.voyage and p.voyage["kind"] == "see")
    if categories.rejected(labels, curated) and not p.osm_tags.get("tourism"):
        return False
    if p.voyage and p.voyage["kind"] == "see":
        return True
    if not cat:
        return False
    if p.voyage:
        return True
    if p.entity:
        e = p.entity
        return bool(e["heritage"]) or e["sitelinks"] >= 4 or p.views >= 3000 or bool(p.osm_tags.get("tourism"))
    t = p.osm_tags
    return bool(t.get("name:en") or t.get("website") or t.get("wikipedia") or t.get("tourism") in ("museum", "viewpoint"))


def score(p):
    pop = min(1, math.log10(1 + p.views) / 5.5)
    notab = min(1, math.log10(1 + (p.entity["sitelinks"] if p.entity else 0)) / 2)
    editorial = {"see": 1, "do": 0.6}.get(p.voyage["kind"], 0) if p.voyage else 0.85 if p.mentioned else 0
    heritage = 1 if p.entity and p.entity["heritage"] else 0
    tourism = 0.5 if p.osm_tags.get("tourism") in OSM_TOURISM else 0
    return round(0.5 * pop + 0.2 * notab + 0.2 * editorial + 0.07 * heritage + 0.03 * tourism, 4)


def display_name(p, lang):
    for k in ("voyage", "wd:en", "name:en", "name", f"wd:{lang}"):
        if p.names.get(k):
            return p.names[k]


def local_name(p, lang, name):
    for k in (f"name:{lang}", f"wd:{lang}", "name", "voyage_alt"):
        v = p.names.get(k)
        if v and v != name:
            return v


def build(slug, city):
    lang = city["local_lang"]
    places, _ = gather(city)
    pairs = []
    for p in places:
        if p.entity:
            pairs += [(l, t) for l, t in p.entity["wiki"].items() if l in ("en", lang)]
    views = views_for(pairs)
    for p in places:
        if p.entity:
            p.views = sum(views.get((l, t), 0) for l, t in p.entity["wiki"].items() if l in ("en", lang))

    out = []
    for p in places:
        cat = category(p)
        if not worth_visiting(p, cat):
            continue
        name = display_name(p, lang)
        if not name:
            continue
        lat, lon = p.coord()
        why = first_sentence(p.voyage["content"]) if p.voyage and p.voyage["content"] else None
        if not why and p.entity and p.entity["description"]:
            d = p.entity["description"]
            why = d[0].upper() + d[1:]
        wiki = p.entity["wiki"].get("en") if p.entity else None
        out.append({
            "id": p.qid or (p.osm_ids[0] if p.osm_ids else "wv:" + norm(name)),
            "name": name,
            "local": local_name(p, lang, name),
            "lat": round(lat, 6), "lon": round(lon, 6),
            "cat": cat,
            "score": score(p),
            "views": p.views,
            "why": why,
            "wiki": f"https://en.wikipedia.org/wiki/{wiki.replace(' ', '_')}" if wiki else None,
            "img": p.entity["image"] if p.entity else None,
            "src": [s for s, ok in (("osm", p.osm_ids), ("wikidata", p.qid), ("wikivoyage", p.voyage)) if ok],
            "_quality": bool(p.voyage and p.voyage["kind"] == "see") or p.mentioned or bool(p.entity and p.entity["heritage"]),
        })

    out.sort(key=lambda x: (-x["score"], x["id"]))
    for i, x in enumerate(out):
        x["rank"] = i + 1
        quality = x.pop("_quality")
        x["tier"] = "icon" if x["rank"] <= ICONS else "gem" if quality and x["views"] < GEM_MAX_VIEWS else "spot"
    OUT.mkdir(parents=True, exist_ok=True)
    doc = {"city": slug, "name": city["name"], "center": city["center"], "bbox": city["bbox"], "places": out}
    (OUT / f"{slug}.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
    print(f"{slug}: {len(out)} places", file=sys.stderr)
    return doc


def write_city_index(config):
    index = []
    for slug, c in config.items():
        path = OUT / f"{slug}.json"
        if path.exists():
            index.append({"slug": slug, "name": c["name"], "center": c["center"], "bbox": c["bbox"],
                          "count": len(json.loads(path.read_text())["places"]),
                          "directions": cities.DIRECTIONS[c["directions"]]})
    lines = ",\n".join(" " + json.dumps(e, ensure_ascii=False) for e in index)
    (OUT / "cities.json").write_text(f"[\n{lines}\n]\n")


if __name__ == "__main__":
    config = cities.load()
    unknown = [s for s in sys.argv[1:] if s not in config]
    if unknown:
        sys.exit(f"unknown city {', '.join(unknown)}; add it to cities.json (python3 add_city.py <name>)")
    for slug in sys.argv[1:] or config:
        build(slug, config[slug])
    write_city_index(config)
