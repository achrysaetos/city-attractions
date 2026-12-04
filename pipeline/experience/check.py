"""Check judged places against their evidence and write the overlay.

    python3 experience/check.py <city> <places.json> <evidence.json> <judged.json>...

Every `do` item must carry a `quote` found verbatim (ignoring spacing) in the place's evidence pack or its
fact-checked card text; an item whose quote is not there, or that is tied to passing dates, is dropped and reported. The surviving items, with
the pages their quotes came from, are written to experience/<city>.json.
"""
import json, re, sys, unicodedata
from pathlib import Path

LEVELS = ("rich", "some", "look", "none")
ROOT = Path(__file__).resolve().parent
# A dated item is a one-off (an exhibition run, a workshop on one day) unless it names a yearly event.
DATED = re.compile(r"\([^)]*(\b(to|from|until|reopens)\b|\b20\d\d|\d{1,2}\b)[^)]*\)")
ONE_OFF = re.compile(r"\([^)]*(\b(to|from|until|reopens)\b|\b20\d\d)[^)]*\)")
YEARLY = re.compile(r"festival|matsuri|setsubun|rite|service|procession|fair|market|ichi\b|hatsumode|greeting|bonfire|"
                    r"memorial|purification|bell|fireworks|gishi|tanabata|hanamatsuri|eshiki|yamabiraki|charm|vigil|"
                    r"new year|fuji mound|grass ring|ekiden|uso-kae|walk", re.I)


def transient(text):
    """True for an item tied to dates that will pass: an exhibition run, a one-day workshop."""
    return bool(ONE_OFF.search(text) or DATED.search(text) and not YEARLY.search(text))


def squash(s):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", s or "")).lower()


def check(places, evidence, judged):
    out, dropped = {}, []
    for p in places:
        j = judged.get(p["id"])
        if not j:
            continue
        assert j["level"] in LEVELS, (p["id"], j["level"])
        pages = dict(evidence.get(p["id"], {}))
        pages["card"] = " ".join(str(p.get(k, "")) for k in ("name", "local", "why", "tip", "best", "visit", "hours", "fee"))
        items, sources = [], []
        for d in j.get("do", [])[:3]:
            q = squash(d.get("quote"))
            hit = next((u for u, text in pages.items() if len(q.encode()) >= 12 and q in squash(text)), None)
            if not hit or len(d["text"]) > 60 or j["level"] == "none" or transient(d["text"]):
                dropped.append((p["id"], p["name"], d["text"]))
                continue
            items.append(d["text"])
            if hit != "card" and hit not in sources:
                sources.append(hit)
        if j["level"] == "look":
            items = items[:1]
        out[p["id"]] = {"level": j["level"], **({"do": items} if items else {}), **({"sources": sources} if sources else {})}
    return out, dropped


def main(city, places_path, evidence_path, *judged_paths):
    places = json.loads(Path(places_path).read_text())["places"]
    evidence = json.loads(Path(evidence_path).read_text())
    judged = {}
    for path in judged_paths:
        judged.update(json.loads(Path(path).read_text()))
    out, dropped = check(places, evidence, judged)
    path = ROOT / f"{city}.json"
    old = json.loads(path.read_text()) if path.exists() else {}
    merged = {**old, **out}
    path.write_text(json.dumps(dict(sorted(merged.items())), ensure_ascii=False, indent=1) + "\n")
    for pid, name, text in dropped:
        print(f"dropped {pid} {name}: {text}", file=sys.stderr)
    n = len(out)
    print(f"{city}: {n} judged, {sum(bool(v.get('do')) for v in out.values())} with things to do, {len(dropped)} items dropped",
          file=sys.stderr)


if __name__ == "__main__":
    main(*sys.argv[1:])
