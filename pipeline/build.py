import functools, importlib.util, json, math, re, sys, unicodedata
from pathlib import Path

import categories, details, food, gcj, official, research
import cities
from area import city_area
from http_cache import fetch_json
from osm import area_ha, enclosures, fetch_osm, inside, locate_streets
from pageviews import views_for
from wikidata import class_labels, fetch_entities, items_in_bbox, labelled_items_in_bbox, qids_for_enwiki, search_items, streets_in, \
    wiki_items
from wikivoyage import district_titles, fetch_listings, page_texts

ROOT = Path(__file__).parent
OUT = ROOT.parent / "app" / "public" / "data"
ICONS = 25
GEM_MAX_VIEWS = 10000
GEM_MIN_RANK = 60
AREA_MIN_VIEWS = 25000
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
        self.district = False
        self.parts = []
        self.within = set()
        self.green_ha = 0.0
        self.from_register = False
        self.official = None  # the city register entry that lists it: {"name", "kind", "tier", "source", ...}
        self.food = None  # the food list's entry: {"name", "kind", "level", "eat", ...} (food.py)
        self.research = None  # the research entry this place was added from or matched to (research.py)

    def coord(self):
        for src in ("research", "osm", "wikidata", "voyage", "food"):
            if src in self.coords:
                return self.coords[src]

    def keys(self):
        names = [n for n in self.names.values() if n]
        parts = [part for n in names for part in re.split(r"[,、/;]|\(|\)", n)] + [c for n in names for c in CJK.findall(n)]
        return {norm(n) for n in names + parts if len(norm(n)) >= 2}


def gather(city, slug=None):
    lang = city["local_lang"]
    osm = fetch_osm(city)
    voyage = fetch_listings(city["wikivoyage_prefix"])
    box = items_in_bbox(city["bbox"])
    link_untagged(osm, city)
    print(f"sources: osm={len(osm)} voyage={len(voyage)} wikidata_box={len(box)}", file=sys.stderr)

    titles = [v["wikipedia"] for v in voyage if v["wikipedia"] and not v["wikidata"]]
    by_title = qids_for_enwiki(titles)
    for v in voyage:
        if not v["wikidata"] and v["wikipedia"] in by_title:
            v["wikidata"] = by_title[v["wikipedia"]]
    in_city = city_area(city)
    identify_unplaced(voyage, in_city)

    labels = class_labels([c for cs in box.values() for c in cs])
    box_ok = {q for q, cs in box.items()
              if categories.from_classes([labels.get(c, "") for c in cs])
              or any(re.search(r"central station|railway station", labels.get(c, "")) for c in cs)}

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
                # Two map features on one item can name it differently; keep both ("Peace Hotel South Building").
                p.names.setdefault(k if p.names.get(k, t[k]) == t[k] else f"{k}@{el['osm_id']}", t[k])

    for v in voyage:
        p = place_for(v["wikidata"])
        p.qid = v["wikidata"]
        if p.voyage is None or v["kind"] == "see":
            p.voyage = v
        if v["lat"] is not None:
            p.coords.setdefault("voyage", (v["lat"], v["lon"]))
        p.names.setdefault("voyage", v["name"])
        p.names.setdefault("voyage_alt", v["alt"])

    for q in sorted(box_ok):
        place_for(q).qid = q

    streets = {q: n for q, n in streets_in(city["wikidata"], lang).items() if q not in by_qid}
    located = locate_streets(streets.values(), city["bbox"])
    for q, name in sorted(streets.items()):
        if name in located:
            p = place_for(q)
            p.qid = q
            p.coords["osm"] = located[name]
            p.names.setdefault("name", name)

    entities = fetch_entities(list(by_qid), cities.label_langs(city))
    cls_labels = class_labels([c for e in entities.values() for c in e["instance_of"]])
    for q, p in list(by_qid.items()):
        e = entities.get(q)
        # A guide that lists it today outweighs Wikidata closing the item: Tsukiji's wholesale market moved in 2018,
        # the outer market on the same item still trades.
        if not e or (e["dissolved"] and not p.voyage):
            if not p.osm_ids and not p.voyage:
                del by_qid[q]
            continue
        p.entity = e
        p.entity["class_labels"] = [cls_labels.get(c, "") for c in e["instance_of"]]
        if p.voyage and "voyage" in p.coords and e["coord"] and km(p.coords["voyage"], e["coord"]) > 1.5:
            # A listing linked to the wrong item: the guide's "Long Museum West Bund" pointed at the Pudong branch.
            stray = Place()
            stray.voyage, stray.coords["voyage"] = p.voyage, p.coords.pop("voyage")
            stray.names = {k: p.names.pop(k) for k in ("voyage", "voyage_alt") if k in p.names}
            loose.append(stray)
            p.voyage = None
        if p.voyage and is_area(p) and not any(norm(p.voyage["name"]) in norm(v) for v in e["labels"].values()):
            # The guide's "Roppongi Crossing" or "Meguro Gajoen" linked to the whole neighbourhood's item: the
            # listing is a spot inside it, so it stands alone rather than borrowing the area's fame.
            p.qid, p.entity = None, None
            loose.append(by_qid.pop(q))
            continue
        if e["coord"]:
            p.coords["wikidata"] = e["coord"]
        for l, v in e["labels"].items():
            p.names.setdefault(f"wd:{l}", v)
        if e["wiki"].get("en"):
            # The article title is the name most visitors know ("Meiji Shrine" for the item labelled "Meiji Jingū").
            p.names.setdefault("wiki:en", strip_disambiguation(e["wiki"]["en"]) or e["wiki"]["en"])

    for p in list(by_qid.values()) + loose:
        p.coords = {k: c for k, c in p.coords.items() if in_city(c)}
    places = merge_duplicates([p for p in list(by_qid.values()) + loose if p.coord()])
    attach_by_name([p for p in loose if p.voyage and not p.coord()], places)
    places = adopt_sections(voyage, places)
    places += registered(official.load(slug) if slug else [], places, city, in_city)
    grounds = enclosures(city["bbox"])
    for p in places:
        if only_osm(p):
            p.within = {kind for kind, oid, rings, _ in grounds if oid not in p.osm_ids and inside(p.coord(), rings)}
    places += large_parks(grounds, places, in_city, green_sizes(grounds, places))
    prose = (STATION.sub("", PRACTICAL.sub("", raw)) for _, raw in page_texts(city["wikivoyage_prefix"]))
    corpus = norm(" ".join(prose))
    districts = {norm(t.rsplit("/", 1)[-1]) for t in district_titles(city["wikivoyage_prefix"])[1:]}
    for p in places:
        p.mentioned = any(k in corpus for k in mention_keys(p, districts))
        p.district = bool(full_names(p) & districts) and not categories.ADMINISTRATIVE.search(" ".join(labels_of(p)).lower())
    places += district_areas(city, places, in_city)
    return places, entities


def link_untagged(osm, city):
    """An OSM feature without a wikidata tag takes the one Wikidata item nearby whose label is its name: the map
    often lacks the link (Intermediatheque, Jiyu Gakuen Myōnichikan) that both sides would agree on."""
    lang = city["local_lang"]
    untagged = [el for el in osm if not el["tags"].get("wikidata")
                and (el["tags"].get("tourism") in OSM_TOURISM or el["tags"].get("historic") in OSM_HISTORIC)]
    if not untagged:
        return
    grid, tiles = {}, sorted({(math.floor(el["lat"] * 20), math.floor(el["lon"] * 20)) for el in untagged})
    items = {}
    for a, b in tiles:  # 0.05° tiles: one query for the whole city times out
        items.update(labelled_items_in_bbox([a / 20, b / 20, (a + 1) / 20, (b + 1) / 20], ["en", lang]))
    for q, (lat, lon, labels) in items.items():
        grid.setdefault((round(lat * 200), round(lon * 200)), []).append((q, (lat, lon), {norm(l) for l in labels}))
    for el in untagged:
        names = {norm(el["tags"].get(k)) for k in ("name", "name:en", f"name:{lang}")} - {""}
        cell = (round(el["lat"] * 200), round(el["lon"] * 200))
        hits = {q for dx in (-1, 0, 1) for dy in (-1, 0, 1) for q, c, labels in grid.get((cell[0] + dx, cell[1] + dy), [])
                if names & labels and km(c, (el["lat"], el["lon"])) < 0.3}
        if len(hits) == 1:
            el["tags"] = {**el["tags"], "wikidata": hits.pop()}


CJK_PAIR = re.compile(r"(?=([\u4e00-\u9fff]{2}))")


def attach_food(places, entries, city):
    """Mark the places the food list names, and add the ones nothing else found: a food street with no Wikidata item,
    a counter bar the map knows only as a shop. A list entry is the place with its Wikidata id or OSM id, or the one
    within 250 m that shares a name with it (the list's "Ameyoko" is the map's "Ameya-Yokochō"); otherwise it stands on
    the list's own point. Returns the new places."""
    by_qid = {p.qid: p for p in places if p.qid}
    by_osm = {o: p for p in places for o in p.osm_ids}
    wanted = [e["qid"] for e in entries.values() if e.get("qid") and e["qid"] not in by_qid]
    entities = fetch_entities(wanted, cities.label_langs(city)) if wanted else {}
    labels = class_labels([c for e in entities.values() for c in e["instance_of"]])
    out = []
    for key, e in sorted(entries.items()):
        point = (e["lat"], e["lon"])
        names = {norm(n) for n in (e.get("name"), e.get("local")) if n}
        p = by_qid.get(e.get("qid")) or by_osm.get(food.osm_id(e.get("osm"))) or next(
            (q for q in places if km(point, q.coord()) < 0.25 and names & full_names(q)), None)
        if p is None:
            p = Place()
            p.qid = e.get("qid")
            ent = entities.get(p.qid)
            if ent:
                p.entity = {**ent, "class_labels": [labels.get(c, "") for c in ent["instance_of"]]}
                for l, v in ent["labels"].items():
                    p.names.setdefault(f"wd:{l}", v)
            if e.get("osm"):
                p.osm_ids.append(food.osm_id(e["osm"]))
            p.coords["food"] = point
            out.append(p)
        p.food = {**e, "key": key}
        p.names["food"] = e["name"]
        if e.get("local"):
            p.names.setdefault("food_local", e["local"])
    return out


def geocode(queries, city):
    """A place no open dataset locates, looked up in OSM within the city by the names the research gave.
    OSM in Japan and China knows places by name far better than by street address."""
    s, w, n, e = city["bbox"]
    for q in filter(None, queries):
        hits = fetch_json("https://nominatim.openstreetmap.org/search", {
            "q": q, "format": "json", "limit": 1, "viewbox": f"{w},{n},{e},{s}", "bounded": 1})
        if hits:
            return float(hits[0]["lat"]), float(hits[0]["lon"])


GEOCODE_SLACK_KM = 1.5


@functools.cache
def _areas():
    spec = importlib.util.spec_from_file_location("research_areas", ROOT / "research" / "areas.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@functools.cache
def _zones(slug):
    return {a["slug"]: a for a in _areas().load_areas(slug)}


def in_area(point, area, city):
    """A point found by name lies in, or within GEOCODE_SLACK_KM of, the district whose research added it. A name
    lookup can land on a namesake: a Kodaira condominium for a Nishi-Ogikubo kissaten, a Yokohama branch for a
    Shibuya food hall."""
    a = _zones(city["slug"]).get(area)
    if a is None:
        return True
    if _areas().inside(point[0], point[1], a["polys"]):
        return True
    ring_points = [(y, x) for poly in a["polys"] for ring in poly for x, y in ring]
    return min(km(point, q) for q in ring_points) <= GEOCODE_SLACK_KM


def attach_research(places, added, city):
    """Add the places the research found that the candidates lack. An added entry is an existing place when it
    shares its Wikidata id, or a name within 250 m (two areas may add the same place on their border)."""
    wanted = [e["qid"] for e in added if e.get("qid")]
    entities = fetch_entities(wanted, cities.label_langs(city)) if wanted else {}
    labels = class_labels([c for e in entities.values() for c in e["instance_of"]])
    pool, out, owner = list(places), [], {}
    for e in added:
        ent = entities.get(e.get("qid"))
        point = ((e["lat"], e["lon"]) if "lat" in e else gcj.gcj_to_wgs(*e["gcj"]) if e.get("gcj")
                 else (ent and ent["coord"]))
        if not point:
            point = geocode((e.get("geocode"), e.get("local"), e.get("name")), city)
            if point and not in_area(point, e.get("area"), city):
                print(f"  research: {e['name']} looked up to {point}, outside {e.get('area')}; not placed", file=sys.stderr)
                point = None
        if not point:
            print(f"  research: no coordinates for {e['name']}", file=sys.stderr)
            continue
        names = {norm(n) for n in (e.get("name"), e.get("local")) if n}
        p = next((q for q in pool if e.get("qid") and q.qid == e["qid"]), None) or next(
            (q for q in pool if km(point, q.coord()) < 0.25 and names & full_names(q)), None)
        if p is None:
            p = Place()
            p.qid = e.get("qid")
            if ent:
                p.entity = {**ent, "class_labels": [labels.get(c, "") for c in ent["instance_of"]]}
                for l, v in ent["labels"].items():
                    p.names.setdefault(f"wd:{l}", v)
            pool.append(p)
            out.append(p)
        if not research.keep(p.research):
            p.research = e
        owner[id(e)] = p
        p.coords.setdefault("research", point)
        p.names["research"] = e["name"]
        if e.get("local"):
            p.names.setdefault("research_local", e["local"])
    return out, owner


def registered(register, places, city, in_city):
    """Mark places a city register lists (a 5-star park, a 4A scenic area, a rated temple, a listed theatre), and
    add the listed ones no wiki knows from the map: Xiangyang Park and Xiahai Temple have no Wikidata item. A map
    feature near a place that shares two Chinese characters with the register name is that place (七寶教寺 and
    七宝教寺 differ only in script)."""
    if not register:
        return []
    by_key = official.index(register)
    for p in places:
        p.official = official.match(p.names.values(), by_key)
    taken = {e["name"] for p in places if p.official for e in [p.official]}
    rest = [e for e in register if e["name"] not in taken]
    located = official.locate(rest, city["bbox"])
    out = []
    for e in rest:
        el = next((located[k] for k in [e["name"], *sorted(official.keys(e["name"]))] if k in located), None)
        if not el or not in_city((el["lat"], el["lon"])):
            continue
        point = (el["lat"], el["lon"])
        pairs = set(CJK_PAIR.findall(official.PREFIX.sub("", e["name"])))
        english = norm(el["tags"].get("name:en"))
        same = next((q for q in places + out if el["osm_id"] in q.osm_ids or (km(point, q.coord()) < 0.3 and (
            english in full_names(q) or pairs & {x for n in q.names.values() if n
                                                 for x in CJK_PAIR.findall(n.translate(official.SIMPLIFIED))}))), None)
        if same:
            same.official = same.official if same.official and same.official["tier"] <= e["tier"] else e
            continue
        p = Place()
        p.osm_ids.append(el["osm_id"])
        p.osm_tags = dict(el["tags"])
        p.coords["osm"] = point
        for k in ("name", "name:en"):
            if el["tags"].get(k):
                p.names[k] = el["tags"][k]
        p.official, p.from_register = e, True
        out.append(p)
    return out


OFFICIAL_VIEWS = {1: 30000, 2: 8000, 3: 0}  # page views a register tier stands in for; tier 3 only admits


PARK_MIN_HA = 20
VIEWS_PER_HA = 200
GREEN = ("park", "green")
# A ground mapped as a park but named like a base, depot or school ("上海市公安局七五一基地") is not a public park.
PARK_NAME = re.compile(r"park|garden|forest|wetland|green|woods|公园|園|园|湿地|森林|林|绿地|綠地|緑地", re.I)


def green_sizes(grounds, places):
    """Give each park, garden or reserve its mapped size. Wiki page views say little about a park in a city whose
    own-language Wikipedia is blocked (Gucun Park's 430 ha drew 1,083 views a year), so size is kept as evidence
    of its own. A ground is the place when it carries the place's Wikidata id or OSM id, or holds its point under
    the same name ("Chenshan Botanical Garden" inside "Shanghai Chenshan Botanical Garden"). Returns the ids of
    grounds that found their place."""
    matched = set()
    for kind, oid, rings, t in grounds:
        if kind not in GREEN:
            continue
        keys = {k for k in (norm(t.get("name")), norm(t.get("name:en"))) if len(k) >= 3}
        for p in places:
            same = (t.get("wikidata") and t["wikidata"] == p.qid) or oid in p.osm_ids \
                or (keys and any(k in n for k in keys for n in full_names(p)) and inside(p.coord(), rings))
            if same:
                p.green_ha = max(p.green_ha, area_ha(rings))
                p.names.setdefault("name", t.get("name"))  # so its phases and parts are known as it
                matched.add(oid)
    return matched


def large_parks(grounds, places, in_city, matched):
    """A park big enough to spend half a day in is a destination even when no wiki knows it: Shanghai's country
    parks, Yuehu Sculpture Park and the Sanlin riverside forest are mapped in OSM with no Wikidata item, so the
    selectors that need one never saw them. Size is the evidence; a pocket park stays out."""
    out = []
    for kind, oid, rings, t in grounds:
        name = t.get("name")
        if kind not in GREEN or oid in matched or not name or area_ha(rings) < PARK_MIN_HA \
                or not PARK_NAME.search(f"{name} {t.get('name:en', '')}"):
            continue
        pts = [pt for r in rings for pt in r]
        point = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
        if not inside(point, rings):
            point = pts[0]
        if not in_city(point):
            continue
        keys = {k for k in (norm(name), norm(t.get("name:en"))) if len(k) >= 2}
        if any(km(point, q.coord()) < 3 and any(n in k or k in n for k in keys for n in full_names(q) if len(n) >= 3)
               for q in places + out):
            continue  # the same park, or a phase of it ("顾村公园三期" is Gucun Park's third phase)
        p = Place()
        p.osm_ids.append(oid)
        p.osm_tags = dict(t)
        p.coords["osm"] = point
        p.green_ha = area_ha(rings)
        for k in ("name", "name:en"):
            if t.get(k):
                p.names[k] = t[k]
        out.append(p)
    return out


GEO = re.compile(r"\{\{\s*geo\s*\|\s*(-?[\d.]+)\s*\|\s*(-?[\d.]+)", re.I)


def district_areas(city, places, in_city):
    """A neighbourhood the guide gives its own article is a destination even when no map or Wikidata coordinate
    puts it on the map: the French Concession is a dissolved concession with no point, so without this it was
    missing and a search for it found only a courthouse. The article's title finds the Wikipedia article
    ("Shanghai French Concession"); wards and directional regions ("East") find none or an administrative one."""
    name = city["name"]
    found = {n for p in places for n in full_names(p)}
    by_qid = {p.qid: p for p in places if p.qid}
    pages = {t: raw for t, raw in page_texts(city["wikivoyage_prefix"]) if "/" in t}
    wanted = {t: t.rsplit("/", 1)[1] for t in pages if norm(t.rsplit("/", 1)[1]) not in found}
    tries = {t: [f"{name} {a}", f"{a}, {name}", f"{a} ({name})", f"{a} of {name}"] for t, a in wanted.items()}
    items = wiki_items([x for xs in tries.values() for x in xs])
    qids = {t: next((items[x] for x in xs if x in items), None) for t, xs in tries.items()}
    entities = fetch_entities([q for q in qids.values() if q], cities.label_langs(city))
    labels = class_labels([c for e in entities.values() for c in e["instance_of"]])
    out = []
    for t, q in sorted(qids.items()):
        e = entities.get(q)
        if not e:
            continue
        e["class_labels"] = [labels.get(c, "") for c in e["instance_of"]]
        if categories.policy(e["class_labels"]) in ("never", "listed"):
            continue
        geo = GEO.search(pages[t])
        point = (float(geo.group(1)), float(geo.group(2))) if geo else e["coord"]
        if not point or not in_city(point):
            continue
        p = by_qid.get(q)
        if p is None:
            p = Place()
            p.qid, p.entity = q, e
            p.coords["voyage"] = point
            for l, v in e["labels"].items():
                p.names.setdefault(f"wd:{l}", v)
            out.append(p)
        p.voyage = p.voyage or {"name": wanted[t], "alt": "", "kind": "see", "lat": point[0], "lon": point[1],
                                "wikidata": q, "wikipedia": None, "content": "", "hours": None, "price": None,
                                "url": None, "image": None, "lastedit": None, "page": t}
        p.names["voyage"] = wanted[t]
        p.district = p.mentioned = True
    return out


def identify_unplaced(voyage, in_city):
    """A guide listing with no Wikidata link is otherwise lost ("Bund Sightseeing Tunnel") or ranked as if nobody
    read about it ("Qibao ancient town", which is the town of Qibao). Take the one Wikidata item whose label or alias
    is exactly the listing's name, or that name without "ancient town", standing in the city and, when the listing
    has a point, within 1.5 km of it."""
    unplaced = [v for v in voyage if not v["wikidata"]]
    tries = {id(v): list(dict.fromkeys([v["name"].replace('"', ""), OLD_TOWN_NAME.sub("", v["name"]).strip()]))
             for v in unplaced}
    hits = {id(v): [q for t in tries[id(v)] for q, text in search_items(t) if norm(text) == norm(t)] for v in unplaced}
    entities = fetch_entities([q for qs in hits.values() for q in qs], ["en"])
    for v in unplaced:
        here = (v["lat"], v["lon"]) if v["lat"] is not None else None
        inside = {q for q in hits[id(v)] if q in entities and entities[q]["coord"] and in_city(entities[q]["coord"])
                  and (here is None or km(here, entities[q]["coord"]) <= 1.5)}
        if len(inside) == 1:
            v["wikidata"] = inside.pop()


OLD_TOWN_NAME = re.compile(r"\s+(ancient|old|water) town$", re.I)


def adopt_sections(voyage, places):
    """A guide section headed by a place's name is about that place: Wikivoyage lists Sensō-ji's gates and halls
    under a "Sensō-ji" heading and gives the temple no listing of its own. The place takes the section as its
    listing, and halls and pagodas the guide lists there without a Wikidata link fold into it."""
    holder = {id(p.voyage): p for p in places if p.voyage}
    sections = {}
    for v in voyage:
        if v["section"] and id(v) in holder:
            sections.setdefault((v["page"], v["section"]), []).append(holder[id(v)])
    gone = set()
    for (page, section), members in sections.items():
        key = norm(section)
        named = [p for p in places if key in full_names(p) and any(km(p.coord(), m.coord()) < 1 for m in members)]
        if len(named) != 1:
            continue
        subject = named[0]
        if subject.voyage is None:
            subject.voyage = {"kind": "see", "name": section, "alt": "", "content": "", "lat": None, "lon": None,
                              "wikidata": None, "wikipedia": None, "hours": None, "price": None, "url": None,
                              "image": None, "lastedit": None, "page": page, "section": section}
        for m in members:
            labels = " ".join(filter(None, (m.voyage["name"], m.voyage["alt"]))).lower()
            if m is not subject and not m.qid and BUILDING_PART.search(labels) and km(m.coord(), subject.coord()) < 0.6:
                subject.parts.append(m)
                subject.osm_ids += m.osm_ids
                gone.add(id(m))
    return [p for p in places if id(p) not in gone]


def attach_by_name(unplaced, places):
    """A listing still without a place joins the one candidate with its exact name ("Yoyogi Park")."""
    for u in unplaced:
        same = [p for p in places if full_names(u) & full_names(p)]
        if len(same) == 1 and (same[0].voyage is None or same[0].voyage["kind"] != "see"):
            same[0].voyage = u.voyage
            same[0].names.setdefault("voyage", u.voyage["name"])


PRACTICAL = re.compile(r"\|\s*(address|directions|phone|tollfree|fax|email|url|hours|price|lat|long|checkin|checkout|lastedit|image|wikidata|wikipedia)\s*=[^|}]*")


STATION = re.compile(r"[\w'-]+ (?:road|rd|lu|street|st|dori|douri)\.?\]*\s*(?:metro |subway |railway |train )?(?:station|stop|exit)|\w+路站", re.I)


def mention_keys(p, districts):
    """Names a guide's prose would use. "Changle Road" is written "Changle Lu" or "Changle Rd", "Shinjuku Golden Gai"
    is "Golden Gai" inside the Shinjuku article, and CJK names are short."""
    keys = {k for k in p.keys() if len(k) >= 4 or (len(k) >= 3 and not k.isascii())}
    keys |= {k[:-4] + s for k in keys if k.endswith("road") and len(k) > 7 for s in ("lu", "rd")}
    for n in p.names.values():
        first, _, rest = (n or "").partition(" ")
        if norm(first) in districts and " " in rest.strip():
            keys.add(norm(rest))
    return keys


def full_names(p):
    return {k for k in (norm(n) for n in p.names.values() if n) if len(k) >= 2}


def is_area(p):
    return any(categories.AREA.search(l.lower()) for l in labels_of(p))


def stripped(p):
    return {STATUE.sub("", n) for n in full_names(p)}


def own_names(p):
    """Names a place's Wikidata item and Wikipedia article give it, as opposed to names an OSM tag gives it."""
    return {norm(v) for k, v in p.names.items() if k.startswith(("wd:", "wiki:")) and v}


def wikidata_names(p):
    return {STATUE.sub("", norm(v)) for k, v in p.names.items() if k.startswith("wd:") and v}


def similar_keys(a, b):
    """Some name of one is most of some name of the other ("sensoji" ~ "sensojitemple"; not "歌舞伎町" ~ a hotel named after it)."""
    for x in a:
        for y in b:
            short, long_ = sorted((x, y), key=len)
            if short == long_ or (short in long_ and len(short) / len(long_) >= 0.5):
                return True
    return False


STATUE = re.compile(r"^statueof|statue$")


def same_place(p, q):
    d = km(p.coord(), q.coord())
    same_name = bool(full_names(p) & full_names(q)) or bool({STATUE.sub("", n) for n in full_names(p)} & {STATUE.sub("", n) for n in full_names(q)})
    if p.qid and q.qid and p.qid != q.qid:
        if is_area(p) != is_area(q):
            return False  # a neighbourhood is not the temple or square named after it
        # Two Wikidata items are one place only if one's Wikidata label names the other: an OSM tag can be wrong
        # (Ueno Park's relation carries name:en "Ueno Zoological Gardens").
        return bool(wikidata_names(p) & stripped(q) or stripped(p) & wikidata_names(q)) and d < 0.5
    if is_area(p) or is_area(q):
        return bool(full_names(p) & full_names(q)) and d < 1.5  # "Nihonbashi Bridge" is not Nihonbashi
    return (same_name and d < 1.5) or (d < 0.8 and similar_keys(p.keys(), q.keys()))


def merge_duplicates(places):
    places.sort(key=lambda p: (p.qid is None, -(p.entity["sitelinks"] if p.entity else 0), -len(p.osm_ids),
                               p.qid or "", sorted(p.osm_ids), p.names.get("voyage") or ""))
    grid, kept = {}, []
    for p in places:
        c = p.coord()
        cell = (round(c[0] * 100), round(c[1] * 100))
        matches = [q for dx in (-2, -1, 0, 1, 2) for dy in (-2, -1, 0, 1, 2)
                   for q in grid.get((cell[0] + dx, cell[1] + dy), []) if same_place(p, q)]
        # The guide's "Meiji Shrine" is the shrine, whose own names say so, not the garden an OSM tag also calls
        # "Meiji Shrine"; failing that, the nearest.
        match = min(matches, key=lambda q: (not (full_names(p) & own_names(q)), km(c, q.coord())), default=None)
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


TRANSIT_STATION = re.compile(r"(railway|train|metro|subway|central|underground|rapid transit) station|^station( building)?$")


def category(p):
    if p.food:
        return "food"
    labels = p.entity["class_labels"] if p.entity else []
    specific = {k: v for k, v in p.osm_tags.items() if k != "building"}
    if any(TRANSIT_STATION.search(l) for l in labels) and p.entity and p.entity["heritage"]:
        return "architecture"  # Tokyo Station's red-brick Marunouchi building
    cat = categories.from_osm(specific) or categories.from_name(p.names.values()) \
        or categories.from_classes(labels) or categories.from_osm(p.osm_tags)
    # Unclassified by every rule above: architecture, the generic built-place category, rather than a
    # fallback that is not in categories.CATEGORIES.
    if not cat and p.voyage:
        cat = categories.from_classes([p.voyage["name"], p.voyage["content"][:80]]) or "architecture"
    if not cat and p.official:
        cat = official.CATEGORY.get(p.official["kind"], "architecture")
    if not cat and p.osm_tags.get("tourism") == "attraction":
        cat = categories.from_classes([p.names.get("name:en", ""), p.names.get("name", "")]) or "architecture"
    return cat


def only_osm(p):
    return not p.qid and not p.voyage


def osm_only_worth(p):
    """A map feature no guide or encyclopedia knows needs a name a traveller can read, and must not be a piece of
    a bigger visit: a ride inside Disneyland, a campus history hall, a flower bed or pavilion inside a park. A
    museum or gallery in a park is still its own visit."""
    t = p.osm_tags
    readable = t.get("name:en") or re.search(r"[A-Za-z]{3}", t.get("name") or "")  # "京都万華鏡ミュージアム Kaleidoscope Museum"
    museum = t.get("tourism") in ("museum", "gallery")
    return bool(readable) and not ({"theme_park", "campus"} & p.within) and ("park" not in p.within or museum)


SCHOOL_NAME = re.compile(r"universit|college|\bschool\b", re.I)


def worth_visiting(p, cat):
    if p.food:
        return True  # a hand-checked list of where to eat says so, with sources
    labels = p.entity["class_labels"] if p.entity else []
    curated = bool(p.voyage and p.voyage["kind"] == "see")
    rule = categories.policy(labels, curated)
    listed = bool(p.voyage) or p.district
    vouched = listed or bool(p.official) or bool(p.entity and p.entity["heritage"]) or p.osm_tags.get("tourism") in OSM_TOURISM - {"attraction"}
    if rule == "never" or (rule == "listed" and not listed) or (rule == "commercial" and not vouched) \
            or (rule == "curated" and not (vouched or p.mentioned)) \
            or (rule == "area" and not (p.voyage or (p.district and p.views >= AREA_MIN_VIEWS / 2.5)
                                        or (p.mentioned and p.views >= AREA_MIN_VIEWS))):
        return False
    # A station, school or office is no sight, unless it is a designated landmark the guide talks about (Tokyo Station)
    # or the map marks as historic (Jiyu Gakuen Myōnichikan is a "former school building"), or the guide lists it as
    # a thing to see or do (the Bund Sightseeing Tunnel is a tunnel).
    landmark = bool(p.entity and p.entity["heritage"]) and (p.mentioned or bool(p.voyage) or "historic" in p.osm_tags)
    if categories.rejected(labels, curated, bool(p.voyage)) and not p.osm_tags.get("tourism") and not landmark:
        return False
    if any(TRANSIT_STATION.search(l) for l in labels) and not (landmark or curated):
        return False  # an ordinary stop is how you get there, not where you go; Kyoto Station is a listed sight
    names = [p.names.get(k) for k in ("voyage", "wd:en", "name:en", "name")]
    if not labels and p.voyage and SCHOOL_NAME.search(p.voyage["name"]):
        return False  # the guide's "Learn" section lists universities; with no Wikidata class only the name says so
    if categories.named_like_event(names) or (not p.qid and not p.voyage and categories.named_like_view(names)):
        return False
    if p.voyage and p.voyage["kind"] == "see":
        return True
    if p.official and (p.official["tier"] <= 2 or p.mentioned
                       or (p.official["kind"] == "park" and p.osm_tags.get("name:en"))):
        return True  # a 4A scenic area or four-star park stands on the rating alone. A three-star park also needs a
        # guide mention or an English name (Xiangyang Park); a rated temple, listed theatre or heritage site needs the
        # guide to mention it (Qibao Temple), or every village church, stage and buried site comes in
    if p.from_register:
        return False  # brought in only because a register lists it, and the register alone is not enough
    if not cat:
        return False
    if cat == "nature" and p.green_ha >= PARK_MIN_HA:
        return True  # Expo Culture Park (200 ha, 2024) has one wiki; its size says what its page views cannot
    if p.voyage or (p.mentioned and streetlike(p)):
        return True
    if p.entity:
        e = p.entity
        return bool(e["heritage"]) or e["sitelinks"] >= 4 or p.views >= 3000 or bool(p.osm_tags.get("tourism"))
    # A map feature that no encyclopedia covers and no guide lists needs a name a traveller can read and a sign of
    # being a visit. Requiring a guide mention instead dropped 110 more "no" places in Tokyo but also 18 "yes" ones
    # (Kite Museum, Nippara Cave) and lowered quality, so this rule stays.
    t = p.osm_tags
    if not osm_only_worth(p):
        return False
    return bool(t.get("name:en") or t.get("website") or t.get("wikipedia") or t.get("tourism") in ("museum", "viewpoint"))


def minor_street(p):
    """A street a guide merely names (often in directions) is weak evidence; a famous one has many wikis."""
    return streetlike(p) and p.entity["sitelinks"] < 4


def labels_of(p):
    return p.entity["class_labels"] if p.entity else []


def streetlike(p):
    labels = labels_of(p)
    return bool(labels) and all(categories.STREETLIKE.search(l) for l in labels)


def score(p):
    floor = max(VIEWS_PER_HA * p.green_ha, OFFICIAL_VIEWS[p.official["tier"]] if p.official else 0)
    pop = min(1, math.log10(1 + max(p.views, floor)) / 5.5)
    notab = min(1, math.log10(1 + (p.entity["sitelinks"] if p.entity else 0)) / 2)
    editorial = {"see": 1, "do": 0.6}.get(p.voyage["kind"], 0) if p.voyage else 0.85 if p.mentioned and not minor_street(p) else 0
    heritage = 1 if p.entity and p.entity["heritage"] else 0
    tourism = 0.5 if p.osm_tags.get("tourism") in OSM_TOURISM else 0
    return round(0.5 * pop + 0.2 * notab + 0.2 * editorial + 0.07 * heritage + 0.03 * tourism, 4)


# Only a building or room of a place folds into it; a pond, shrine or sub-temple inside a park or temple is its own visit.
BUILDING_PART = re.compile(r"\bhall\b|pavilion|\bgate\b|\bmon\b|pagoda|honden|haiden|hondō|kondō|gonden|\bbuilding\b|"
                           r"structure|tea ?house|louge|kannon-d|sanmon|rōmon|karamon|belfry|bell tower|storehouse|treasure house|palace|shoin|main hall|room")


def fold_parts(places):
    """A hall or pavilion that Wikidata calls part of a nearby, better-known place is that place: the Golden
    Pavilion is Kinkaku-ji. Its names stay on the parent so a search for "golden pavilion" still finds it."""
    by_qid = {p.qid: p for p in places if p.qid}
    kept = []
    for p in places:
        if p.food or not labels_of(p) or not all(BUILDING_PART.search(l.lower()) for l in labels_of(p)):
            kept.append(p)
            continue
        parents = [by_qid[q] for q in (p.entity["part_of"] if p.entity else []) if q in by_qid and q != p.qid]
        parent = next((q for q in parents if km(p.coord(), q.coord()) <= 0.4 and q.views >= p.views
                       and not (p.voyage and p.voyage["kind"] == "see" and not q.voyage)), None)
        if not parent:
            kept.append(p)
            continue
        parent.osm_ids += p.osm_ids
        parent.parts.append(p)
    return kept


STATION_ALIAS = re.compile(r"station$|駅$|站$")


def aliases(p, name, city_names):
    """Other names a visitor might search for: the guide's and Wikipedia's names, local names, folded parts.
    Not the city's own name ("Tokyo" split off "Old Cathedral of St. Joseph, Tokyo"), and not a station name
    for a place that is not a station (Harajuku is not "Harajuku Station")."""
    names = [n for q in [p] + p.parts for n in q.names.values() if n]
    station = bool(STATION_ALIAS.search(norm(name)))
    seen, out = {norm(name)} | city_names, []
    for n in names:
        for part in re.split(r"\s*[,;、/]\s*|\s*\(|\)|^or\s+", re.sub(r"[\u200b-\u200f]", "", n)):
            part = re.sub(r"^or\s+", "", part)
            if part and norm(part) not in seen and len(norm(part)) >= 2 and (station or not STATION_ALIAS.search(norm(part))):
                seen.add(norm(part))
                out.append(part.strip())
    return out[:14]


def distinguish_from_areas(kept, out):
    """Kōenji the neighbourhood is named after Kōen-ji the temple; give the temple its kind so the two read apart."""
    areas = [(p.coord(), norm(x["name"])) for (p, _), x in zip(kept, out) if is_area(p)]
    for (p, _), x in zip(kept, out):
        if is_area(p) or x["cat"] != "religious":
            continue
        if any(n == norm(x["name"]) and km(c, p.coord()) < 0.4 for c, n in areas):
            x["name"] += " Shrine" if re.search(r"(jinja|gū|shrine)$", norm(x["name"])) else " Temple"


DISAMBIGUATION = re.compile(r"\s*\(([^)]*)\)$|,\s*(\S+(?:\s\S+)?)$")
# A suffix naming an institution identifies the place ("University Museum (University of Tokyo)"), so it stays.
IDENTIFYING = re.compile(r"universit|institut|college|academy|school|arts\b|ruins")
GENERIC = {"the", "of", "old", "city", "grand", "new", "national", "university", "museum", "art", "arts", "park",
           "garden", "gardens", "hall", "theatre", "theater", "cinema", "temple", "shrine", "station", "bridge", "tower",
           "building", "institute", "library", "gallery", "centre", "center", "history", "historical", "tokyo",
           "shanghai", "kyoto"}

REMAINS = re.compile(r"\bruins?\b|\bremains\b|\bsite of\b|\bformer\b")


def strip_disambiguation(title):
    """"Kanda Shrine (Tokyo)" -> "Kanda Shrine"; None when the suffix is what tells the place apart."""
    while m := DISAMBIGUATION.search(title):
        if IDENTIFYING.search(norm_words(m.group(1) or m.group(2))):
            return None
        title = title[:m.start()]
    return title


def wiki_title(p):
    """The English Wikipedia title, the name most travellers know ("Ueno Park", not "Ueno Imperial Grant Park"),
    without its disambiguation ("Kanda Shrine", not "Kanda Shrine (Tokyo)")."""
    title = p.entity["wiki"].get("en") if p.entity else None
    title = title and strip_disambiguation(title)
    if not title or words(title) <= GENERIC:
        return None  # "Old City" or "Grand Theatre" alone could be anywhere
    label = p.names.get("wd:en") or ""
    if REMAINS.search(label.lower()) and not REMAINS.search(title.lower()):
        return None  # "Sūfuku-ji Temple Ruins": the article is about the temple, the place is what is left of it
    # A title that shares no word with the label is a translation ("Memory Lane" for Omoide Yokochō).
    return title if words(title) & words(label) or not label else None


def norm_words(text):
    return unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()


def words(text):
    return set(re.findall(r"[a-z]{3,}|of", norm_words(text)))


def display_name(p, lang):
    if p.food:
        return p.food["name"]
    guide, label = p.names.get("voyage"), p.names.get("wd:en")
    guide = guide and re.sub(r'["“”]', "", guide)  # the guide's ironic Bund "Sightseeing" Tunnel
    wiki = wiki_title(p) or label
    if wiki and is_area(p):
        return wiki  # the neighbourhood, not the guide's crossing or garden inside it
    if guide and label and norm(label) in norm(guide) and len(guide) > len(label) + 12:
        return label  # "The Bund" over the guide's section title "The Bund and the International Settlement"
    plain = label and strip_disambiguation(label)
    extra = norm(plain).replace(norm(guide), "", 1) if guide and plain and norm(guide) in norm(plain) else ""
    if len(extra) > 4 and re.sub(r"^(of|the|in)", "", extra) not in GENERIC:  # "French concession of Shanghai"
        return plain  # the garden inside Meiji Shrine, not a second "Meiji Shrine"; but not "Tokyo Opera City Tower"
    if guide or wiki:
        return guide or wiki
    for k in ("name:en", "name", f"wd:{lang}", "research"):
        if p.names.get(k):
            return p.names[k]


def lift_food(out, kept):
    """Wikis say little about where people eat: Huanghe Road and Yanping Road have no article, and a counter bar's
    fame is in food press. So a listed food place ranks at least as high as the city's Nth best other place: a
    destination among the places worth a glyph on the map, a stop among the rest. It is never made a must-see by
    the list alone, and scores are not comparable across cities, so the bar is a rank, not a score."""
    others = sorted((x["score"] for x in out if x["cat"] != "food"), reverse=True)
    for x, (p, _) in zip(out, kept):
        if p.food and others:
            bar = others[min(len(others), food.RANK[p.food["level"]]) - 1]
            x["score"] = max(x["score"], round(bar + 0.0001, 4))


def closures(slug):
    """IDs a fact-check found closed, demolished or moved away, each with a cited source (curation/<city>.json)."""
    path = ROOT / "curation" / f"{slug}.json"
    checked = json.loads(path.read_text()) if path.exists() else {}
    gone = {i for i, c in checked.items() if c["status"] in ("closed", "demolished", "relocated") and c.get("source")}
    return gone | skipped(slug)


# Skip reasons that say a visitor cannot go there. Other reasons ("office tower", "district name") are taste,
# which the class policy decides, and some name a better entry the build may not have.
GONE = re.compile(r"closed|demolish|no longer|nothing (of it )?(left|stands)|not open|no (regular )?public access|"
                  r"never built|moved to|relocat|no sightseeing|ride inside|umbrella|unesco listing|not a place|^a person|sunk in", re.I)


def skipped(slug):
    """IDs the hand-checked editorial overlay found closed, gone or shut to visitors (editorial/GUIDE.md, `skip`)."""
    path = ROOT / "editorial" / f"{slug}.json"
    overlay = json.loads(path.read_text()) if path.exists() else {}
    return {i for i, e in overlay.items() if isinstance(e, dict) and GONE.search(e.get("skip") or "")}


def build(slug, city):
    lang = city["local_lang"]
    places, _ = gather(city, slug)
    places += attach_food(places, food.load(slug), city)
    verdicts = research.load(slug)
    added, owner = attach_research(places, verdicts.added, {**city, "slug": slug})
    places += added
    pairs = []
    for p in places:
        if p.entity:
            pairs += [(l, t) for l, t in p.entity["wiki"].items() if l in ("en", lang)]
    views = views_for(pairs)
    for p in places:
        if p.entity:
            p.views = sum(views.get((l, t), 0) for l, t in p.entity["wiki"].items() if l in ("en", lang))

    places = fold_parts(places)
    gone = closures(slug)
    city_entity = fetch_entities([city["wikidata"]], cities.label_langs(city)).get(city["wikidata"], {"labels": {}})
    city_names = {norm(city["name"])} | {norm(v) for v in city_entity["labels"].values()}
    out, kept = [], []
    for p in places:
        cat = category(p)
        # Research checks closures against current sources itself; the closure list only filters what it has not
        # judged. Every disagreement so far was the list's (Sea Life Park open during its rebuild, Ginza Sony Park
        # on the demolished Sony Building's item).
        if {p.qid, *p.osm_ids} & gone and not research.keep(p.research):
            continue
        name = display_name(p, lang)
        if not name:
            continue
        pid = p.qid or (p.osm_ids[0] if p.osm_ids else (p.food or {}).get("key") or "wv:" + norm(name))
        if verdicts:
            r = verdicts.verdict(p, pid)
            if not research.keep(r):
                continue
            p.research = r
            cat, name = r.get("cat") or cat, r.get("name") or name
            if "lat" in r:
                p.coords["research"] = (r["lat"], r["lon"])
        else:
            if not worth_visiting(p, cat):
                continue
        lat, lon = p.coord()
        wiki = p.entity["wiki"].get("en") if p.entity else None
        kept.append((p, name))
        out.append({
            "id": pid,
            "name": name,
            "lat": round(lat, 6), "lon": round(lon, 6),
            "cat": cat,
            "score": score(p),
            "views": p.views,
            "wiki": f"https://en.wikipedia.org/wiki/{wiki.replace(' ', '_')}" if wiki else None,
            "aka": aliases(p, name, city_names) + [d for d in (p.food or {}).get("dishes", [])][:10],
            "src": [s for s, ok in (("osm", p.osm_ids), ("wikidata", p.qid), ("wikivoyage", p.voyage), ("food", p.food),
                                    ("research", p.research)) if ok],
            "_listed": bool(p.voyage),
        })

    distinguish_from_areas(kept, out)
    ctx = details.Context({**city, "slug": slug}, [p for p, _ in kept])
    for entry, (p, name) in zip(out, kept):
        entry.update(details.describe(p, ctx, name))
        if p.food:
            entry.update(food.card(p.food))
            entry["local"] = p.food.get("local") or entry.get("local")
            for k in ("best", "visit", "tip", "hours", "since"):
                if p.food.get(k) and not entry.get(k):
                    entry[k] = p.food[k]
        if p.research:
            entry.update(research.card(p.research))
            entry["local"] = p.research.get("local") or entry.get("local")
            if p.research.get("why"):
                entry.pop("whySrc", None)
    ctx.save_sources()

    if verdicts:
        shown = {id(p) for p, _ in kept}
        lost = [e["name"] for e in verdicts.added if research.keep(e) and id(owner.get(id(e))) not in shown]
        if lost:
            print(f"  research: {len(lost)} added places are not on the map: {', '.join(lost)}", file=sys.stderr)
        unused = verdicts.unused()
        if unused:
            print(f"  research: {len(unused)} judged ids are no longer candidates: {', '.join(unused[:20])}", file=sys.stderr)
        tier = {x["id"]: p.research["verdict"] for x, (p, _) in zip(out, kept)}
        # Within a tier, places with more to do win the collision for map space over places only to look at.
        depth = {x["id"]: research.DEPTH.get(p.research.get("level"), 1) for x, (p, _) in zip(out, kept)}
        out.sort(key=lambda x: (research.ORDER[tier[x["id"]]], depth[x["id"]], -x["score"], x["id"]))
    else:
        lift_food(out, kept)
        out.sort(key=lambda x: (-x["score"], x["id"]))
    read = sorted(x["views"] for x in out if "wikidata" in x["src"] and x["views"])
    quiet_floor = read[len(read) // 4] if read else 0
    for i, x in enumerate(out):
        x["rank"] = i + 1
        listed = x.pop("_listed")
        # A hidden gem is listed by the guide, not famous, and still has something behind it: a heritage
        # designation, or an encyclopedia article read at least as much as the city's lower quartile.
        # Without that bar a gem was as often a local shrine or pocket park as a real find.
        backed = bool(x.get("heritage")) or ("wikidata" in x["src"] and x["views"] >= quiet_floor)
        gem = listed and backed and x["views"] < GEM_MAX_VIEWS and x["rank"] > GEM_MIN_RANK
        x["tier"] = research.TIER[tier[x["id"]]] if verdicts else "icon" if x["rank"] <= ICONS else "gem" if gem else "spot"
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
