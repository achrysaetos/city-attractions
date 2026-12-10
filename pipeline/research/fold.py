"""Fold a kept place into the place that covers it: python3 research/fold.py <city> "<part name>" "<place name>" ...

Pairs come in twos. The part becomes a `dup` of the place, wherever in the city's research files each one is; a part
research added (no candidate id) is removed.
"""
import json, sys
from pathlib import Path

HERE = Path(__file__).parent


def main(city, names):
    files = {p: json.loads(p.read_text()) for p in sorted((HERE / city).glob("*.json"))}
    kept = {e["name"]: (p, i, e) for p, d in files.items() for i, e in enumerate(d["places"])
            if e["verdict"] != "skip" and e.get("name")}
    for part, whole in zip(names[::2], names[1::2]):
        p, i, e = kept[part]
        target = kept[whole][2]
        tid = target.get("id") or target.get("qid")
        if not tid:
            sys.exit(f"{whole}: has no id to point a dup at")
        # A place research added has no candidate id to mark, so it is simply removed.
        files[p]["places"][i] = {"id": e["id"], "verdict": "skip", "dup": tid} if e.get("id") else None
        print(f"{city}: {part} -> {whole} ({tid})")
    for p, d in files.items():
        d["places"] = [e for e in d["places"] if e is not None]
        p.write_text(json.dumps(d, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
