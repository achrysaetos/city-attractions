"""Bring back cut places that three or more major publishers recommend.

python3 research/restore.py <city> <commit> <counts glob>

Reads publisher counts (e.g. research/tokyo/_pilot/meh-*.json, each place with `keep`) and, for every place marked
keep, restores its research entry as it stood at <commit> (the commit before the cut), wherever its file is.
"""
import json, subprocess, sys
from pathlib import Path

HERE = Path(__file__).parent
REPO = HERE.parent.parent


def at(commit, path):
    rel = path.resolve().relative_to(REPO)
    out = subprocess.run(["git", "-C", str(REPO), "show", f"{commit}:{rel}"], capture_output=True, text=True)
    return json.loads(out.stdout)["places"] if out.returncode == 0 else []


def main(city, commit, pattern):
    want = {}
    for p in sorted(HERE.parent.glob(pattern)):
        if not p.name.endswith(".todo.json"):
            for x in json.loads(p.read_text()):
                if x.get("keep"):
                    want[x["name"]] = len({q["name"] for q in x.get("publishers", [])})
    back = []
    for path in sorted((HERE / city).glob("*.json")):
        old = {e.get("name"): e for e in at(commit, path) if e["verdict"] != "skip"}
        doc = json.loads(path.read_text())
        names = {e.get("name") for e in doc["places"] if e["verdict"] != "skip"}
        for name in want:
            if name in old and name not in names:
                entry = old[name]
                doc["places"] = [e for e in doc["places"] if not (entry.get("id") and e.get("id") == entry["id"])]
                doc["places"].append(entry)
                back.append(f"{name} ({want[name]})")
        path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
    print(f"{city}: restored {len(back)} of {len(want)}: " + ", ".join(back))


if __name__ == "__main__":
    main(*sys.argv[1:4])
