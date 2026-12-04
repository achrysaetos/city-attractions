"""Merge every publisher list in benchmarks/lists/<city>/*.json into one consensus table, benchmarks/consensus/<city>.json.

Each list file is what a researcher copied from a publisher's page (see lists/README.md): the places it recommends,
in its order, each with the Wikipedia title that identifies it. A place's weight is how many distinct publishers
recommend it, so one publisher with five lists still counts once. The build never reads any of this.

    python3 benchmarks/consensus.py tokyo
"""
import json, re, sys, unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from http_cache import fetch_json  # noqa: E402
from wikidata import fetch_entities  # noqa: E402
import cities  # noqa: E402

ROOT = Path(__file__).parent
DISAMBIGUATION = "Q4167410"
ALIASES = {  # one publisher, several spellings in the lists
    "go tokyo": "gotokyo", "gotokyoorg": "gotokyo", "tokyo convention visitors bureau": "gotokyo",
    "jnto": "jnto", "japantravel": "jnto", "japan national tourism organization": "jnto",
    "japanguidecom": "japanguide", "japanguide": "japanguide",
    "time out": "timeout", "timeout tokyo": "timeout", "time out tokyo": "timeout",
    "lonely planet": "lonelyplanet", "tripadvisor": "tripadvisor", "michelin": "michelin",
}


def norm(name):
    name = unicodedata.normalize("NFKC", name or "").lower()
    name = "".join(unicodedata.normalize("NFKD", ch)[0] if ord(ch) < 0x250 else ch for ch in name)
    return re.sub(r"[\s\W_]+", "", name)


def publisher(name):
    base = re.split(r"\s+[-–(]\s*|\s*\(", name or "")[0].strip().lower()
    key = norm(base)
    for alias, canon in ALIASES.items():
        if key == norm(alias) or key.startswith(norm(alias)):
            return canon
    return key


def load_lists(city):
    out = []
    for path in sorted((ROOT / "lists" / city).glob("*.json")):
        if path.name.startswith("_"):
            continue
        for s in json.loads(path.read_text())["sources"]:
            if s.get("failed") and not s.get("places"):
                continue
            out.append({**s, "file": path.name, "pub": publisher(s.get("publisher") or s.get("source", ""))})
    return out


def wiki_ref(w):
    if not w:
        return None
    w = w.replace("_", " ").strip()
    return w if re.match(r"^[a-z]{2,3}:", w) else f"en:{w}"


def qids_for_titles(refs):
    """{"en:Title": {"qid", "coord"}}, following redirects, 50 titles a request (Wikipedia pageprops)."""
    out, by_lang = {}, {}
    for ref in refs:
        lang, title = ref.split(":", 1)
        by_lang.setdefault(lang, []).append(title)
    qids = {}
    for lang, titles in by_lang.items():
        for i in range(0, len(titles), 50):
            chunk = titles[i:i + 50]
            data = fetch_json(f"https://{lang}.wikipedia.org/w/api.php", {
                "action": "query", "titles": "|".join(chunk), "redirects": 1, "prop": "pageprops",
                "ppprop": "wikibase_item", "format": "json", "formatversion": 2}) or {}
            q = data.get("query", {})
            alias = {t: t for t in chunk}
            for kind in ("normalized", "redirects"):
                for m in q.get(kind, []):
                    for t, a in alias.items():
                        if a == m["from"]:
                            alias[t] = m["to"]
            item = {p["title"]: p.get("pageprops", {}).get("wikibase_item") for p in q.get("pages", [])}
            for t in chunk:
                if item.get(alias[t]):
                    qids[f"{lang}:{t}"] = item[alias[t]]
    entities = fetch_entities(sorted(set(qids.values())), ["en"])
    # A publisher's title can name the item of a place that moved: follow "replaced by" to the one standing today.
    moved = {q: e["replaced_by"] for q, e in entities.items() if e.get("replaced_by")}
    entities.update(fetch_entities(sorted(set(moved.values())), ["en"]))
    qids = {ref: moved.get(q, q) for ref, q in qids.items()}
    for ref, qid in qids.items():
        e = entities.get(qid)
        if e and DISAMBIGUATION not in e["instance_of"]:
            out[ref] = {"qid": qid, "coord": e["coord"]}
    return out


def build(city):
    lists = load_lists(city)
    titles_path = ROOT / "lists" / city / "_titles.json"
    by_name = {norm(k): wiki_ref(v) for k, v in json.loads(titles_path.read_text()).items()} if titles_path.exists() else {}
    # Names that some list already tied to a title identify the same place in lists that gave none (Tripadvisor).
    for s in lists:
        for p in s["places"]:
            ref = wiki_ref(p.get("wikipedia"))
            if ref:
                for n in (p.get("name"), p.get("local_name")):
                    if norm(n):
                        by_name.setdefault(norm(n), ref)
    refs, unresolved = {}, []
    for s in lists:
        for p in s["places"]:
            ref = wiki_ref(p.get("wikipedia")) or by_name.get(norm(p.get("name")) or None) \
                or by_name.get(norm(p.get("local_name")) or None)
            p["_ref"] = ref
            if ref:
                refs.setdefault(ref, set()).add(p["name"])
            elif norm(p.get("name")) not in by_name:
                unresolved.append(p["name"])
    hits = qids_for_titles(set(refs))
    s_, w, n_, e_ = cities.load()[city]["bbox"]
    far = {r for r, h in hits.items() if h["coord"] and not (s_ <= h["coord"][0] <= n_ and w <= h["coord"][1] <= e_)}
    unresolved += sorted(name for r in far for name in refs[r])
    hits = {r: h for r, h in hits.items() if r not in far}  # a title that resolved to the wrong article
    table = {}
    for s in lists:
        kind = s["list_type"].split(":")[0]
        for p in s["places"]:
            hit = hits.get(p["_ref"]) if p["_ref"] else None
            if not hit:
                continue
            e = table.setdefault(hit["qid"], {"qid": hit["qid"], "wikipedia": p["_ref"], "names": [], "coord": hit["coord"],
                                             "publishers": set(), "icon": set(), "topic": set(), "gem": set(), "area": set(),
                                             "lists": []})
            for n in (p.get("name"), p.get("local_name")):
                if n and n not in e["names"]:
                    e["names"].append(n)
            if not p.get("secondary"):
                e["publishers"].add(s["pub"])
                e[{"best_of": "topic"}.get(kind, kind)].add(s["pub"])
            e["lists"].append(f"{s['pub']}:{s['list_type']}#{p.get('rank')}" + ("~" if p.get("secondary") else ""))
    rows = []
    for e in table.values():
        rows.append({**e, "votes": len(e["publishers"]),
                     **{k: sorted(e[k]) for k in ("publishers", "icon", "topic", "gem", "area")}})
    rows.sort(key=lambda r: (-r["votes"], r["names"][0]))
    out = ROOT / "consensus" / f"{city}.json"
    out.parent.mkdir(exist_ok=True)
    meta = {"publishers": sorted({s["pub"] for s in lists}), "lists": len(lists),
            "unresolved": sorted(set(unresolved))}
    out.write_text(json.dumps({"meta": meta, "places": rows}, ensure_ascii=False, indent=0))
    print(f"{city}: {len(rows)} places from {len(lists)} lists by {len(meta['publishers'])} publishers; "
          f"{len(meta['unresolved'])} names without a Wikipedia title", file=sys.stderr)


if __name__ == "__main__":
    for c in sys.argv[1:]:
        build(c)
