import hashlib, json, math, re, sys, unicodedata
from pathlib import Path

import categories
from osm import fetch_osm
from pageviews import views_for
from wikidata import class_labels, fetch_entities, items_in_bbox, qids_for_enwiki
from wikipedia import intros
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


ABBREVIATION = re.compile(r"(?:\b(?:Mt|St|Dr|Mr|Mrs|Ms|No|approx|ca|c|e\.g|i\.e|vs|Jr|Ave|Rd|Bros|Co|Ltd|Inc)|\b[A-Z])\.$")
PHOTO = re.compile(r"\.(jpe?g|png|webp)$", re.I)


def sentences(text):
    out, start = [], 0
    for m in re.finditer(r"[.!?](?=[\"'”’)]?\s+[\"“'(A-Z0-9\u3000-\u9fff])", text):
        if ABBREVIATION.search(text[start:m.end()]):
            continue
        out.append(text[start:m.end()].strip())
        start = m.end()
    tail = text[start:].strip()
    return out + [tail] if tail else out


def summary(text, limit=240):
    parts = sentences(re.sub(r"\s+", " ", text or "").strip())
    parts = [x for x in parts if not x.endswith(":")] or parts
    if not parts:
        return None
    s = parts[0]
    for nxt in parts[1:]:
        if len(s) + 1 + len(nxt) > limit:
            break
        s += " " + nxt
    if len(s) > limit + 40:
        s = s[:limit].rsplit(" ", 1)[0].rstrip(",;:—–- ") + "…"
    return s if not s.endswith(":") else s[:-1] + "."


def lead(extract):
    text = re.sub(r"\s*\([^()]*(?:\([^()]*\)[^()]*)*\)", "", extract or "")
    return summary(text.split("\n")[0])


DAYS = {"Mo": "Mon", "Tu": "Tue", "We": "Wed", "Th": "Thu", "Fr": "Fri", "Sa": "Sat", "Su": "Sun", "PH": "holidays"}


def osm_hours(value):
    if not value or len(value) > 80:
        return None
    if value.strip() == "24/7":
        return "Open 24 hours"
    text = re.sub(r"\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b", lambda m: DAYS[m.group(1)], value)
    text = re.sub(r"\boff\b|\bclosed\b", "closed", text)
    text = re.sub(r"(?<=[a-z\d])-(?=[a-zA-Z\d])", "–", text)
    return re.sub(r",(?=\S)", ", ", re.sub(r"\s*;\s*", "; ", text))


def short(text, limit=90):
    if not text or len(text) <= limit:
        return text
    head = re.split(r"(?<=[.;])\s", text)[0]
    return head if len(head) <= limit else text[:limit].rsplit(" ", 1)[0].rstrip(",;: ") + "…"


def website(p):
    for url in (p.voyage and p.voyage.get("url"), p.osm_tags.get("website"), p.osm_tags.get("contact:website")):
        if url and re.match(r"https?://[^\s|]+$", url.strip()):
            return url.strip()


def commons_path(file):
    if not file or not PHOTO.search(file):
        return None
    name = file.replace(" ", "_")
    md5 = hashlib.md5(name.encode()).hexdigest()
    return f"{md5[0]}/{md5[:2]}/{name}"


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

    entities = fetch_entities(list(by_qid), ["en", lang, "zh" if lang != "zh" else "ja"])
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


def full_names(p):
    return {k for k in (norm(n) for n in p.names.values() if n) if len(k) >= 2}


def same_place(p, q):
    d = km(p.coord(), q.coord())
    same_name = bool(full_names(p) & full_names(q))
    if p.qid and q.qid and p.qid != q.qid:
        return same_name and d < 0.5
    return (same_name and d < 1.5) or (bool(p.keys() & q.keys()) and d < 0.8)


def merge_duplicates(places):
    places.sort(key=lambda p: (p.qid is None, -(p.entity["sitelinks"] if p.entity else 0), -len(p.osm_ids)))
    grid, kept = {}, []
    for p in places:
        c = p.coord()
        cell = (round(c[0] * 100), round(c[1] * 100))
        near = [q for dx in range(-2, 3) for dy in range(-2, 3) for q in grid.get((cell[0] + dx, cell[1] + dy), [])]
        match = min((q for q in near if same_place(p, q)), key=lambda q: km(c, q.coord()), default=None)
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
    leads = intros([p.entity["wiki"]["en"] for p in places if p.entity and "en" in p.entity["wiki"]])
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
        wiki = p.entity["wiki"].get("en") if p.entity else None
        why = summary(p.voyage["content"]) if p.voyage else None
        if not why and wiki:
            why = lead(leads.get(wiki))
        if not why and p.entity and p.entity["description"]:
            d = p.entity["description"]
            why = d[0].upper() + d[1:]
        out.append({
            "id": p.qid or (p.osm_ids[0] if p.osm_ids else "wv:" + norm(name)),
            "name": name,
            "local": local_name(p, lang, name),
            "lat": round(lat, 6), "lon": round(lon, 6),
            "cat": cat,
            "why": why,
            "wiki": f"https://en.wikipedia.org/wiki/{wiki.replace(' ', '_')}" if wiki else None,
            "web": website(p),
            "hours": (p.voyage and p.voyage.get("hours")) or osm_hours(p.osm_tags.get("opening_hours")),
            "price": short(p.voyage and p.voyage.get("price")),
            "book": p.osm_tags.get("reservation") == "required" or None,
            "img": commons_path(p.entity["image"]) if p.entity else None,
            "_score": score(p),
            "_views": p.views,
            "_quality": bool(p.voyage and p.voyage["kind"] == "see") or p.mentioned or bool(p.entity and p.entity["heritage"]),
        })

    out.sort(key=lambda x: -x["_score"])
    for i, x in enumerate(out):
        x["rank"] = i + 1
        quality, views = x.pop("_quality"), x.pop("_views")
        del x["_score"]
        x["tier"] = "icon" if x["rank"] <= ICONS else "gem" if quality and views < GEM_MAX_VIEWS and x["why"] else "spot"
    OUT.mkdir(parents=True, exist_ok=True)
    out = [{k: v for k, v in x.items() if v is not None} for x in out]
    doc = {"city": slug, "name": city["name"], "center": city["center"], "bbox": city["bbox"], "places": out}
    (OUT / f"{slug}.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
    print(f"{slug}: {len(out)} places", file=sys.stderr)
    return doc


if __name__ == "__main__":
    cities = json.loads((ROOT / "cities.json").read_text())
    for slug in sys.argv[1:] or cities:
        build(slug, cities[slug])
