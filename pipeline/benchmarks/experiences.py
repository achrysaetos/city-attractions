"""Score a built city against the held-out experiences list (benchmarks/experiences/<city>.json).

python3 benchmarks/experiences.py tokyo shanghai          recall overall and for experiences 2+ publishers recommend
python3 benchmarks/experiences.py --missing shanghai      also list the experiences no pin covers

An experience is covered when a pin's name, local name or alias matches its place: the `where` field, or the name with
the leading verb dropped ("Drink in Golden Gai" -> "Golden Gai").
"""
import json, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))
from build import norm  # noqa: E402

HERE = Path(__file__).parent
DATA = HERE.parent.parent / "app" / "public" / "data"
VERB = re.compile(r"^(?:[A-Z][a-z]+(?:-[a-z]+)?\s+)(?:in|at|on|the|a|an|through|around|along|up|down|from|to|by|with|&|and)?\s*")
WRAP = re.compile(r"\s*[(（].*?[)）]|\s+(experience|visit|stroll|walk|wander|climb|ride|tour|market street)$", re.I)


def keys_of(e):
    out = set()
    for text in (e.get("where"), e.get("local"), e["name"], VERB.sub("", e["name"])):
        for part in re.split(r"\s*(?:,|;|/| and | & | — | - )\s*", WRAP.sub("", text or "")):
            k = norm(part)
            if len(k) >= (2 if not k.isascii() else 5):
                out.add(k)
    return out


def pin_keys(p):
    return {k for k in (norm(n) for n in [p["name"], p.get("local") or "", *p.get("aka", [])]) if len(k) >= 2}


def covered(e, pins):
    want = keys_of(e)
    return next((p for p, have in pins if any(w in h or (len(h) >= 5 and h in w) for w in want for h in have)), None)


def score(city):
    bench = json.loads((HERE / "experiences" / f"{city}.json").read_text())
    pins = [(p, pin_keys(p)) for p in json.loads((DATA / f"{city}.json").read_text())["places"]]
    hits = [(e, covered(e, pins)) for e in bench]
    multi = [(e, p) for e, p in hits if len(set(e["publishers"])) >= 2]
    share = lambda xs: round(sum(1 for _, p in xs if p) / len(xs), 3) if xs else None
    return {"experiences": len(hits), "found": share(hits), "found_2plus": share(multi), "n_2plus": len(multi)}, hits


if __name__ == "__main__":
    args = sys.argv[1:]
    missing = "--missing" in args
    for city in [a for a in args if not a.startswith("--")] or ["tokyo", "shanghai"]:
        m, hits = score(city)
        print(f"== {city}: " + "  ".join(f"{k}={v}" for k, v in m.items()))
        if missing:
            for e, p in sorted(hits, key=lambda h: -len(set(h[0]["publishers"]))):
                if not p:
                    print(f"  {len(set(e['publishers'])):2}p  {e['kind']:10} {e['name']}  [{e.get('where') or ''}]")
