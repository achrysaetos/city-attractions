"""Turn the independent research in benchmarks/sources/<city>.json into benchmarks/<city>.json.

Each benchmark entry gets a ground-truth WGS84 location from OpenStreetMap (by Wikidata tag, else a
Nominatim name search inside the city box), falling back to the Wikidata coordinate, plus a radius
that reflects the feature's size so large parks and streets are judged fairly.
"""
import json, math, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from http_cache import fetch_json
from osm import overpass

ROOT = Path(__file__).parent
CITIES = json.loads((ROOT.parent / "cities.json").read_text())
WD = "https://www.wikidata.org/w/api.php"
NOMINATIM = "https://nominatim.openstreetmap.org/search"
MUST_SEE_VOTES = 3


def km(a, b):
    dlat = math.radians(b[0] - a[0])
    dlon = math.radians(b[1] - a[1]) * math.cos(math.radians(a[0]))
    return 6371 * math.hypot(dlat, dlon)


def radius_m(bounds):
    if not bounds:
        return 150
    s, w, n, e = bounds
    return int(min(3000, max(150, 500 * km((s, w), (n, e)))))


def qids_for_titles(refs):
    """refs: {"en:Title", "ja:タイトル"} -> {ref: {"qid", "coord"}}"""
    out, by_lang = {}, {}
    for ref in refs:
        lang, title = ref.split(":", 1)
        by_lang.setdefault(lang, []).append(title)
    for lang, titles in by_lang.items():
        for i in range(0, len(titles), 50):
            chunk = titles[i:i + 50]
            data = fetch_json(WD, {"action": "wbgetentities", "sites": f"{lang}wiki", "titles": "|".join(chunk),
                                   "redirects": "yes", "normalize": "yes" if len(chunk) == 1 else "no",
                                   "props": "claims|sitelinks", "sitefilter": f"{lang}wiki", "format": "json"})
            for qid, e in (data or {}).get("entities", {}).items():
                if not qid.startswith("Q"):
                    continue
                title = e["sitelinks"][f"{lang}wiki"]["title"]
                p625 = e.get("claims", {}).get("P625", [])
                v = p625[0]["mainsnak"].get("datavalue", {}).get("value") if p625 else None
                hit = {"qid": qid, "coord": (v["latitude"], v["longitude"]) if v else None}
                for t in chunk:
                    if len(chunk) == 1 or t.replace("_", " ") == title:
                        out[f"{lang}:{t}"] = hit
            # titles that redirect come back under their target title; retry those one by one
            for t in chunk:
                if f"{lang}:{t}" not in out and len(chunk) > 1:
                    out.update(qids_for_titles({f"{lang}:{t}"}))
    return out


def osm_by_qid(qids, bbox):
    s, w, n, e = bbox
    out = {}
    qids = sorted(qids)
    for i in range(0, len(qids), 150):
        rx = "|".join(qids[i:i + 150])
        q = f'[out:json][timeout:300];nwr["wikidata"~"^({rx})$"]({s},{w},{n},{e});out center bb tags;'
        data = overpass(q)
        for el in data["elements"]:
            c = el.get("center") or {"lat": el.get("lat"), "lon": el.get("lon")}
            if c.get("lat") is None:
                continue
            b = el.get("bounds")
            bounds = (b["minlat"], b["minlon"], b["maxlat"], b["maxlon"]) if b else None
            cand = {"coord": (c["lat"], c["lon"]), "bounds": bounds, "osm": f"{el['type'][0]}{el['id']}"}
            prev = out.get(el["tags"]["wikidata"])
            if not prev or radius_m(bounds) > radius_m(prev["bounds"]):
                out[el["tags"]["wikidata"]] = cand
    return out


def nominatim(names, bbox):
    s, w, n, e = bbox
    for name in names:
        data = fetch_json(NOMINATIM, {"q": name, "format": "json", "limit": 1, "viewbox": f"{w},{n},{e},{s}",
                                      "bounded": 1, "accept-language": "en"})
        if data:
            h = data[0]
            bb = [float(x) for x in h["boundingbox"]]
            return {"coord": (float(h["lat"]), float(h["lon"])), "bounds": (bb[0], bb[2], bb[1], bb[3]),
                    "osm": f"{h['osm_type'][0]}{h['osm_id']}", "query": name}
    return None


def local_first(names):
    cjk = [n for n in names if any("぀" <= ch <= "鿿" for ch in n)]
    return cjk + [n for n in names if n not in cjk]


def resolve(slug):
    city = CITIES[slug]
    bbox = city["bbox"]
    src = json.loads((ROOT / "sources" / f"{slug}.json").read_text())
    closed = [c for g in src["gathered"] if g["kind"] == "closed" for c in g["closed"]]

    # With many publishers, three votes is a long tail rather than a consensus: a source file may raise the bar.
    must_see_votes = src.get("must_see_votes", MUST_SEE_VOTES)
    entries = []
    for m in src["merged"]:
        if m.get("excluded"):  # an audit found a hotel, bar, shop or closed place: "not_a_place: ..." / "closed: ..."
            continue
        votes = len(set(m.get("icon_sources") or []))
        entries.append({
            "names": m["names"],
            "kind": "area" if m["kind"] == "area" else "place",
            "must_see": votes >= must_see_votes,
            "icon_votes": votes,
            "gem_votes": len(set(m.get("gem_sources") or []) | set(m.get("topic_sources") or [])),
            "area_votes": len(set(m.get("area_sources") or [])),
            "official_votes": len(set(m.get("official_sources") or [])),
            "cat": m["category"],
            "cats_ok": sorted({m["category"], *(m.get("also_ok_categories") or [])}) if m["category"] else None,
            "wikipedia": m.get("wikipedia") or None,
            "what": m.get("what"),
            "_audit": m.get("audit"),  # an audit checked the place: {"qid", "lat", "lon", "osm", "why"}
        })
    for c in closed:
        names = [c["name"].split(" (")[0]] + ([c["local_name"]] if c.get("local_name") else [])
        entries.append({
            "names": names, "kind": "closed", "status": c["status"], "year": c.get("year"),
            "wikipedia": f"en:{c['wikipedia_title']}" if c.get("wikipedia_title") else None,
            "evidence": c["evidence_url"],
        })

    refs = {e["wikipedia"] for e in entries if e["wikipedia"]}
    by_ref = qids_for_titles(refs)
    for e in entries:
        hit = by_ref.get(e["wikipedia"]) if e["wikipedia"] else None
        e["qid"] = hit["qid"] if hit else None
        if (e.get("_audit") or {}).get("qid"):
            e["qid"] = e["_audit"]["qid"]
        e["_wd_coord"] = hit["coord"] if hit else None
    osm = osm_by_qid({e["qid"] for e in entries if e["qid"]}, bbox)

    for e in entries:
        audit = e.pop("_audit", None) or {}
        loc = osm.get(e["qid"]) if e["qid"] else None
        source = "osm-wikidata"
        if audit.get("lat") is not None:  # a name search lands "Cool Docks" on a restaurant; the audit's point wins
            loc, source = {"coord": (audit["lat"], audit["lon"]), "bounds": None, "osm": audit.get("osm")}, "audit"
        if not loc:
            loc = nominatim(local_first(e["names"]), bbox)
            source = "nominatim"
            if loc and e["_wd_coord"] and km(loc["coord"], e["_wd_coord"]) > 2:
                loc, source = None, None
        if not loc and e["_wd_coord"]:
            loc, source = {"coord": e["_wd_coord"], "bounds": None, "osm": None}, "wikidata"
        wd = e.pop("_wd_coord")
        if loc:
            e["lat"], e["lon"] = round(loc["coord"][0], 6), round(loc["coord"][1], 6)
            e["radius_m"] = radius_m(loc["bounds"])
            e["osm"] = loc["osm"]
        e["coord_src"] = source if loc else None
        e["confirmed"] = source in ("osm-wikidata", "audit") or bool(loc and wd and source == "nominatim" and km(loc["coord"], wd) < 0.5)
        if loc and wd and km(loc["coord"], wd) > 1:
            e["note"] = f"wikidata coordinate is {km(loc['coord'], wd):.1f} km away"

    out = [e for e in entries if "lat" in e or e["kind"] == "closed"]
    dropped = [e["names"][0] for e in entries if e not in out]
    (ROOT / f"{slug}.json").write_text(
        "[\n" + ",\n".join(json.dumps(e, ensure_ascii=False) for e in out) + "\n]\n")
    print(f"{slug}: {len(out)} entries, {len(dropped)} without a location: {dropped}", file=sys.stderr)


if __name__ == "__main__":
    for slug in sys.argv[1:] or CITIES:
        resolve(slug)
