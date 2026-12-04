"""Score a built city file against independent benchmarks.

    python3 evaluate.py tokyo shanghai          # print the report
    python3 evaluate.py --json tokyo shanghai   # one JSON line of metrics per city, for logs and diffs
    python3 evaluate.py                         # every city in cities.json

Exits non-zero when a city finds fewer than MIN_MUST_SEE of its benchmark must-sees.

Benchmarks (benchmarks/<city>.json) come from travel publishers that the pipeline never reads; see
benchmarks/resolve.py. Judgments (benchmarks/judgments/<city>.json) are per-place verdicts on whether
a place is worth visiting, used for precision.
"""
import json, re, sys, unicodedata
from pathlib import Path

ROOT = Path(__file__).parent
OUT = ROOT.parent / "app" / "public" / "data"
TOP = 100
MIN_MUST_SEE = 0.9
SLACK_KM = 0.15


def norm(name):
    name = unicodedata.normalize("NFKC", name or "").lower()
    name = "".join(unicodedata.normalize("NFKD", ch)[0] if ord(ch) < 0x250 else ch for ch in name)
    return re.sub(r"[\s\W_]+", "", name)


def km(a, b):
    import math
    dlat = math.radians(b[0] - a[0])
    dlon = math.radians(b[1] - a[1]) * math.cos(math.radians(a[0]))
    return 6371 * math.hypot(dlat, dlon)


def similar(a, b, cover=0.5):
    """Same name, or one name contains the other and covers most of it ("Sensoji" ~ "Sensoji Temple")."""
    if not a or not b:
        return False
    short, long_ = sorted((a, b), key=len)
    cjk = not short.isascii()
    return a == b or (len(short) >= (2 if cjk else 4) and short in long_ and len(short) / len(long_) >= cover)


def names_match(bench_names, place, aka=True):
    # Any name the place carries counts: the app shows and searches them all (Daning Park is "Daning Lingshi Park").
    # A closure is matched on the shown name only, since an alias can be an old neighbour's name.
    mine = {norm(n) for n in [place["name"], place.get("local") or "", *(place.get("aka", []) if aka else [])]} - {""}
    # Publishers write "West Bund Museum (Centre Pompidou x West Bund)"; the part outside brackets is the name.
    theirs = {norm(b) for b in bench_names} | {norm(re.sub(r"\s*\(.*?\)", "", b)) for b in bench_names}
    return any(similar(b, n) for b in theirs - {""} for n in mine)


def find(bench, places):
    """Best-ranked place that is this benchmark entry: same Wikidata item, or same name nearby."""
    reach = max(1.0, bench.get("radius_m", 0) / 1000 + 0.5)
    hits = [p for p in places
            if (bench.get("qid") and p["id"] == bench["qid"])
            or (names_match(bench["names"], p) and "lat" in bench and km((bench["lat"], bench["lon"]), (p["lat"], p["lon"])) <= reach)]
    return min(hits, key=lambda p: p["rank"]) if hits else None


def placement_error_km(bench, place):
    return max(0.0, km((bench["lat"], bench["lon"]), (place["lat"], place["lon"])) - bench["radius_m"] / 1000)


# Benchmarks predate the food category: a market or food street they file under streets is food now.
FOOD_OK = {"neighborhood", "entertainment", "sight"}


def cat_ok(b, p):
    return p["cat"] in b["cats_ok"] or (p["cat"] == "food" and bool(FOOD_OK & set(b["cats_ok"])))


def duplicates(places, top):
    """Pairs among the top places that look like one site listed twice."""
    head = places[:top]
    pairs = []
    for i, a in enumerate(head):
        for b in head[i + 1:]:
            if km((a["lat"], a["lon"]), (b["lat"], b["lon"])) > 0.5:
                continue
            if similar(norm(a["name"]), norm(b["name"]), 0.75) or similar(norm(a.get("local")), norm(b.get("local")), 0.75):
                pairs.append((a["rank"], a["name"], b["rank"], b["name"]))
    return pairs


def full(b):
    """A hand-written entry ({"names", "lat", "lon", "kind": "icon" | "gem"}) in the resolved form."""
    if b["kind"] not in ("icon", "gem"):
        return b
    icon = b["kind"] == "icon"
    return {**b, "kind": "place", "must_see": icon, "icon_votes": 3 if icon else 0, "gem_votes": 0 if icon else 1,
            "area_votes": 0, "cats_ok": None, "radius_m": 0, "confirmed": False}


def share(hits, total):
    return round(hits / total, 3) if total else None


def votes(b):
    return b["icon_votes"] + b["gem_votes"] + b["area_votes"]


def evaluate(slug, places=None):
    city = json.loads((ROOT / "cities.json").read_text())[slug]
    if places is None:
        places = json.loads((OUT / f"{slug}.json").read_text())["places"]
    bench = [full(b) for b in json.loads((ROOT / "benchmarks" / f"{slug}.json").read_text())]
    jpath = ROOT / "benchmarks" / "judgments" / f"{slug}.json"
    judged = json.loads(jpath.read_text()) if jpath.exists() else {}

    shut = [b["names"] for b in bench if b["kind"] == "closed" and b["status"] != "relocated"]
    open_ = [b for b in bench if b["kind"] != "closed" and not any(similar(norm(n), norm(c)) for c in sum(shut, []) for n in b["names"])]
    groups = {
        "must_see": [b for b in open_ if b["must_see"]],
        "notable": [b for b in open_ if b["kind"] == "place" and b["icon_votes"] > 0 and not b["must_see"]],
        "gem": [b for b in open_ if b["kind"] == "place" and b["icon_votes"] == 0 and b["gem_votes"] > 0],
        "area": [b for b in open_ if b["kind"] == "area" and not b["must_see"] and votes(b) >= 2],
        "area_long_tail": [b for b in bench if b["kind"] == "area" and votes(b) < 2],
        # Only on an official list (heritage register, A-grade scenic areas, government "new landmarks"): reported
        # for coverage, not scored, since a register is not a traveller's recommendation.
        "official_only": [b for b in open_ if b.get("official_votes") and not votes(b)],
    }
    m, detail = {"places": len(places)}, {}
    for g, items in groups.items():
        hits = [(b, find(b, places)) for b in items]
        found = [(b, p) for b, p in hits if p]
        m[f"{g}_found"] = share(len(found), len(items))
        detail[g] = hits
    ms = detail["must_see"]
    m["must_see_top100"] = share(sum(1 for b, p in ms if p and p["rank"] <= TOP), len(ms))
    ranks = sorted(p["rank"] for b, p in ms if p)
    m["must_see_median_rank"] = ranks[len(ranks) // 2] if ranks else None

    matched = [(b, p) for g in ("must_see", "notable", "gem", "area") for b, p in detail[g] if p]
    typed = [(b, p) for b, p in matched if b["cats_ok"]]
    m["category_ok"] = share(sum(1 for b, p in typed if cat_ok(b, p)), len(typed))
    misplaced = [(b, p, placement_error_km(b, p)) for b, p in matched
                 if b["confirmed"] and placement_error_km(b, p) > SLACK_KM]
    m["misplaced"] = len(misplaced)

    closed = [(b, find(b, [p for p in places if names_match(b["names"], p, aka=False)]))
              for b in bench if b["kind"] == "closed" and b["status"] != "relocated"]
    m["closed_present"] = sum(1 for b, p in closed if p)

    s, w, n, e = city["bbox"]
    outside = [p for p in places if not (s <= p["lat"] <= n and w <= p["lon"] <= e)]
    m["outside_city"] = len(outside)
    dups = duplicates(places, 300)
    m["dupes_top300"] = len(dups)

    for k in (100, 300):
        head = places[:k]
        verdicts = [judged.get(p["id"], {}).get("verdict") for p in head]
        known = [v for v in verdicts if v]
        m[f"p@{k}"] = round(sum(1 for v in known if v != "no") / len(known), 3) if known else None
        m[f"unjudged@{k}"] = len(head) - len(known)

    voted = {id(p) for g in ("must_see", "notable", "area") for b, p in detail[g] if p and b["icon_votes"]}
    icons = [p for p in places if p["tier"] == "icon"]
    m["icon_tier_hit"] = round(sum(1 for p in icons if id(p) in voted) / max(1, len(icons)), 3)
    gems = [judged[p["id"]]["verdict"] for p in places if p["tier"] == "gem" and p["id"] in judged]
    m["gem_tier_yes"] = round(gems.count("yes") / len(gems), 3) if gems else None
    m["gem_share"] = round(sum(1 for p in places if p["tier"] == "gem") / len(places), 3)

    cons = consensus(slug, places)
    if cons:
        m.update(cons[0])
        x_cons = cons[1]
    else:
        x_cons = None
    parts = [m.get("cons_found"), m.get("cons_top"), m["must_see_top100"], m["icon_tier_hit"], m["must_see_found"], m["notable_found"], m["gem_found"], m["area_found"],
             m["category_ok"], 1 - m["misplaced"] / max(1, len(matched)), 1 - m["closed_present"] / max(1, len(closed)),
             1 - min(1, m["dupes_top300"] / 30), m["p@100"], m["p@300"], m["gem_tier_yes"]]
    parts = [x for x in parts if x is not None]
    m["quality"] = round(sum(parts) / len(parts), 4)
    return m, {"consensus": x_cons, "detail": detail, "misplaced": misplaced, "closed": closed, "outside": outside, "dups": dups,
               "judged": judged}


CONSENSUS_MIN = 3   # publishers that make a place high-value
CONSENSUS_TOP = 8   # publishers that make it a must-see, expected in the top 100


def consensus(slug, places):
    """Recall against benchmarks/consensus/<city>.json: every place that CONSENSUS_MIN or more independent publishers
    recommend should be on the map, and the CONSENSUS_TOP+ ones in the top 100. A place folded into another (a gate
    into its temple) counts as found when the other carries its name."""
    path = ROOT / "benchmarks" / "consensus" / f"{slug}.json"
    if not path.exists():
        return None
    rows = [r for r in json.loads(path.read_text())["places"] if r["votes"] >= CONSENSUS_MIN]
    by_id = {p["id"]: p for p in places}

    def locate(r):
        if r["qid"] in by_id:
            return by_id[r["qid"]]
        if not r["coord"]:
            return None
        near = [p for p in places if km(tuple(r["coord"]), (p["lat"], p["lon"])) <= 1.0
                and any(similar(norm(n), norm(a)) for n in r["names"] for a in [p["name"], p.get("local") or ""] + p["aka"])]
        return min(near, key=lambda p: p["rank"]) if near else None

    hits = [(r, locate(r)) for r in rows]
    top = [(r, p) for r, p in hits if r["votes"] >= CONSENSUS_TOP]
    ranks = sorted(p["rank"] for r, p in hits if p)
    m = {"cons_n": len(rows), "cons_found": share(sum(1 for r, p in hits if p), len(rows)),
         "cons_top_n": len(top), "cons_top": share(sum(1 for r, p in top if p and p["rank"] <= TOP), len(top)),
         "cons_median_rank": ranks[len(ranks) // 2] if ranks else None}
    return m, hits


def report(slug, m, x):
    print(f"\n== {slug}: quality {m['quality']}  ({m['places']} places)")
    print("  " + "  ".join(f"{k}={v}" for k, v in m.items() if k not in ("quality", "places")))
    for r, p in sorted(x["consensus"] or [], key=lambda t: -t[0]["votes"]):
        if not p or (r["votes"] >= CONSENSUS_TOP and p["rank"] > TOP) or p["rank"] > 300:
            tag = f"rank {p['rank']:5}" if p else "MISSING   "
            print(f"  consensus {r['votes']:2}v {tag} {r['names'][0]}")
    for b, p in sorted(x["detail"]["must_see"], key=lambda t: t[1]["rank"] if t[1] else 10**6):
        tag = f"rank {p['rank']:5} {p['tier']:4} {p['cat'][:6]:6}" if p else "MISSING" + " " * 20
        print(f"  must-see {b['icon_votes']}v {tag} {b['names'][0]}")
    for g in ("notable", "gem", "area", "area_long_tail", "official_only"):
        miss = [b["names"][0] for b, p in x["detail"][g] if not p]
        print(f"  {g} missing ({len(miss)}): {', '.join(miss)}")
    for b, p, err in sorted(x["misplaced"], key=lambda t: -t[2]):
        print(f"  misplaced {err:5.2f} km  {p['name']} (rank {p['rank']}, bench {b.get('coord_src')})")
    wrong = [(b, p) for g in x["detail"].values() for b, p in g if p and b["cats_ok"] and not cat_ok(b, p)]
    for b, p in wrong:
        print(f"  category {p['cat']:13} want {'/'.join(b['cats_ok'])}: {p['name']}")
    for b, p in x["closed"]:
        if p:
            print(f"  closed but listed: {p['name']} (rank {p['rank']}, {b['status']} {b.get('year') or ''})")
    for p in x["outside"]:
        print(f"  outside city: {p['name']} ({p['lat']}, {p['lon']})")
    for d in x["dups"]:
        print(f"  duplicate: {d[0]} {d[1]}  ~  {d[2]} {d[3]}")
    no = [p for p in x["_places"][:300] if x["judged"].get(p["id"], {}).get("verdict") == "no"]
    for p in no:
        print(f"  judged not worth it: rank {p['rank']} {p['name']}: {x['judged'][p['id']].get('reason', '')}")


if __name__ == "__main__":
    args = sys.argv[1:]
    as_json = "--json" in args
    slugs = [a for a in args if not a.startswith("--")] or list(json.loads((ROOT / "cities.json").read_text()))
    short = []
    for slug in slugs:
        places = json.loads((OUT / f"{slug}.json").read_text())["places"]
        m, x = evaluate(slug, places)
        x["_places"] = places
        if as_json:
            print(json.dumps({"city": slug, **m}))
        else:
            report(slug, m, x)
        if (m["must_see_found"] or 0) < MIN_MUST_SEE:
            short.append(slug)
    if short:
        sys.exit(f"must-see recall below {MIN_MUST_SEE:.0%} for: {', '.join(short)}")
