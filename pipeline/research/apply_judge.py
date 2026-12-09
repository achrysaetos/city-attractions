"""Apply the blind judge (benchmarks/judge/<city>/batch-*.json) to the research files.

python3 research/apply_judge.py <city> [--keep "Name" ...]

A place judged `no` or flagged closed becomes a skip carrying the judge's reason, unless named after --keep. A place
flagged wrong_place loses its coordinates and lookup name so it is not pinned until it is located again; the list is
written to research/<city>/_pilot/relocate.json.
"""
import json, sys
from pathlib import Path

HERE = Path(__file__).parent
JUDGE = HERE.parent / "benchmarks" / "judge"


def main(city, keep):
    verdicts = {}
    for path in sorted((JUDGE / city).glob("batch-*.json")):
        if path.name.endswith(".todo.json"):
            continue
        for x in json.loads(path.read_text()):
            verdicts[x["name"]] = x
    dropped, moved = [], []
    for path in sorted((HERE / city).glob("*.json")):
        doc = json.loads(path.read_text())
        for i, e in enumerate(doc["places"]):
            x = verdicts.get(e.get("name"))
            if e["verdict"] == "skip" or not x or e["name"] in keep:
                continue
            if x["verdict"] == "no" or x.get("closed"):
                reason = f"judged not worth it: {x['reason']}"
                doc["places"][i] = {"id": e["id"], "verdict": "skip", "skip": reason[:200]} if e.get("id") else None
                dropped.append(e["name"])
            elif x.get("wrong_place"):
                for k in ("lat", "lon", "coords", "geocode", "gcj"):
                    e.pop(k, None)
                if not e.get("id") and not e.get("qid"):
                    e["geocode"] = e.get("local") or e["name"]  # keeps the entry valid; the area check rejects namesakes
                moved.append({"area": path.stem, "name": e["name"], "local": e.get("local"), "reason": x["reason"]})
        doc["places"] = [e for e in doc["places"] if e is not None]
        path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
    (HERE / city / "_pilot" / "relocate.json").write_text(json.dumps(moved, ensure_ascii=False, indent=1) + "\n")
    print(f"{city}: dropped {len(dropped)}, to relocate {len(moved)}")
    print("  dropped:", ", ".join(dropped))


if __name__ == "__main__":
    args = sys.argv[1:]
    keep = args[args.index("--keep") + 1:] if "--keep" in args else []
    main(args[0], set(keep))
