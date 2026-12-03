"""Add publisher research to benchmarks/sources/<city>.json.

    python3 benchmarks/ingest.py shanghai research/*.json      # merge, write, report what was new
    python3 benchmarks/ingest.py shanghai research/*.json --dry

Each research file is {"sources": [{"kind": "icon" | "gem" | "area" | "official" | "closed", "source", "url",
"obtained_via", "ranked", "places": [{"name", "local_name", "wikipedia", "rank", "note"}]}]}, written by someone
reading the publisher's page. A source already present (same "source" title) is replaced, so reruns converge.

Places join the existing merged entry that shares a Wikipedia title or a name (exact, after normalising and
dropping a leading "Shanghai"/"The"); otherwise they become a new entry with no category, listed in the report
for a human to check. The build never reads any of this.
"""
import json, re, sys, unicodedata
from pathlib import Path

ROOT = Path(__file__).parent
VOTE_KEY = {"icon": "icon_sources", "gem": "gem_sources", "topic": "topic_sources", "area": "area_sources",
            "official": "official_sources"}


def norm(name):
    name = unicodedata.normalize("NFKC", name or "").lower()
    name = "".join(unicodedata.normalize("NFKD", ch)[0] if ord(ch) < 0x250 else ch for ch in name)
    return re.sub(r"[\s\W_]+", "", name)


def keys(names, city):
    out = set()
    for n in names:
        k = norm(re.sub(r"\s*\(.*?\)", "", n or ""))
        for prefix in ("the", norm(city), "上海"):
            if k.startswith(prefix) and len(k) - len(prefix) >= 3:
                out.add(k[len(prefix):])
        if len(k) >= 2:
            out.add(k)
    return out


def wiki_key(w):
    w = (w or "").strip()
    if ":" not in w:
        return None
    lang, title = w.split(":", 1)
    return f"{lang}:{title.replace('_', ' ').strip().lower()}" if title.strip() else None


def ingest(slug, files, dry=False):
    path = ROOT / "sources" / f"{slug}.json"
    doc = json.loads(path.read_text())
    city = json.loads((ROOT.parent / "cities.json").read_text())[slug]["name"]
    merged = doc["merged"]

    new_sources = [s for f in files for s in json.loads(Path(f).read_text())["sources"]]
    titles = {s["source"] for s in new_sources}
    for m in merged:  # drop earlier votes of a source being replaced
        for k in VOTE_KEY.values():
            if k in m:
                m[k] = [s for s in m[k] if s not in titles]

    index = {}
    def add_index(m):
        for k in keys(m["names"], city):
            index.setdefault(("n", k), m)
        if wiki_key(m.get("wikipedia")):
            index.setdefault(("w", wiki_key(m["wikipedia"])), m)
    for m in merged:
        add_index(m)

    created, closed = [], []
    for s in new_sources:
        if s["kind"] == "closed":
            closed += [{"name": p["name"], "local_name": p.get("local_name") or "", "status": "closed",
                        "year": p.get("year") or "", "evidence_url": p.get("evidence_url") or s["url"],
                        "wikipedia_title": (p.get("wikipedia") or "").removeprefix("en:"),
                        "note": p.get("note") or ""} for p in s["places"]]
            continue
        vote = VOTE_KEY[s["kind"]]
        for p in s["places"]:
            names = [n for n in (p.get("name"), p.get("local_name")) if n]
            m = None
            if wiki_key(p.get("wikipedia")):
                m = index.get(("w", wiki_key(p["wikipedia"])))
            for k in keys(names, city):
                m = m or index.get(("n", k))
            if not m:
                m = {"names": names, "kind": "area" if s["kind"] == "area" else "candidate", "category": None,
                     "wikipedia": p.get("wikipedia") or "", "what": p.get("note") or "", "added_by": "ingest"}
                merged.append(m)
                created.append(m)
            else:
                m["names"] += [n for n in names if norm(n) not in {norm(x) for x in m["names"]}]
                if not m.get("wikipedia") and p.get("wikipedia"):
                    m["wikipedia"] = p["wikipedia"]
            if s["source"] not in m.setdefault(vote, []):
                m[vote].append(s["source"])
            add_index(m)

    doc["gathered"] = [g for g in doc["gathered"] if g["kind"] == "closed" or
                       not {x["source"] for x in g.get("sources", [])} & titles]
    for s in new_sources:
        if s["kind"] != "closed":
            doc["gathered"].append({"kind": s["kind"], "sources": [s]})
    if closed:
        old = next((g for g in doc["gathered"] if g["kind"] == "closed"), None)
        if old is None:
            doc["gathered"].append({"kind": "closed", "closed": closed})
        else:
            have = {norm(c["name"]) for c in old["closed"]}
            old["closed"] += [c for c in closed if norm(c["name"]) not in have]

    report = sorted(created, key=lambda m: -sum(len(m.get(k, [])) for k in VOTE_KEY.values()))
    for m in report:
        v = {k.split("_")[0]: len(m[k]) for k in VOTE_KEY.values() if m.get(k)}
        print(f"new {v} {' / '.join(m['names'])}  {m['wikipedia']}")
    print(f"{len(new_sources)} sources, {len(created)} new entries, {len(closed)} closures", file=sys.stderr)
    if not dry:
        path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "--dry"]
    ingest(args[0], args[1:], dry="--dry" in sys.argv)
