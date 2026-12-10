"""Settle every place kept or cut on publisher counts, using editorial recommendations only.

python3 research/backing.py <city> <commit-before-meh-cut>

Each count (research/<city>/_pilot/look-*.json and meh-*.json) lists the publishers one agent found for a place; agents
miss some, so the publishers found across all counts are pooled per place. A place is backed when three or more
distinct publishers recommend it on an editorial page (publishers.py). A place that is on the map only because a
count said so (a look-only sight, or a place the judge rated meh) and is not backed becomes a skip. A place the judge
rated meh that is backed but missing from the map is restored from <commit>.
"""
import json, subprocess, sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
from publishers import editorial  # noqa: E402

REPO = HERE.parent.parent
JUDGE = HERE.parent / "benchmarks" / "judge"


def pooled(city):
    found = defaultdict(list)
    for p in sorted((HERE / city / "_pilot").glob("*.json")):
        if p.name.startswith(("look-", "meh-")) and not p.name.endswith(".todo.json"):
            for x in json.loads(p.read_text()):
                found[x["name"]] += x.get("publishers", [])
    return {name: editorial(pubs) for name, pubs in found.items()}


def judged_meh(city):
    return {x["name"] for p in sorted((JUDGE / city).glob("batch-[0-9]*.json")) if not p.name.endswith(".todo.json")
            for x in json.loads(p.read_text()) if x["verdict"] == "meh"}


def at(commit, path):
    out = subprocess.run(["git", "-C", str(REPO), "show", f"{commit}:{path.resolve().relative_to(REPO)}"],
                         capture_output=True, text=True)
    return json.loads(out.stdout)["places"] if out.returncode == 0 else []


def main(city, commit):
    backing, meh = pooled(city), judged_meh(city)
    counted = set(backing)
    cut, back = [], []
    for path in sorted((HERE / city).glob("*.json")):
        doc = json.loads(path.read_text())
        on_map = {e.get("name") for e in doc["places"] if e["verdict"] != "skip"}
        for i, e in enumerate(doc["places"]):
            name = e.get("name")
            if e["verdict"] in ("skip", "essential") or name not in counted:
                continue
            if len(backing[name]) < 3 and (name in meh or e.get("level") == "look"):
                n = len(backing[name])
                doc["places"][i] = ({"id": e["id"], "verdict": "skip",
                                     "skip": f"{n} editorial guides recommend it, fewer than three"} if e.get("id") else None)
                cut.append(f"{name} ({n})")
        for e in at(commit, path):
            name = e.get("name")
            if e["verdict"] != "skip" and name in meh and name not in on_map and len(backing.get(name, ())) >= 3:
                doc["places"] = [x for x in doc["places"] if x is not None and not (e.get("id") and x.get("id") == e["id"])]
                doc["places"].append(e)
                back.append(f"{name} ({len(backing[name])})")
        doc["places"] = [e for e in doc["places"] if e is not None]
        path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
    print(f"{city}: cut {len(cut)}: {', '.join(cut)}")
    print(f"{city}: restored {len(back)}: {', '.join(back)}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
