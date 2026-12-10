"""Apply the blind judge (benchmarks/judge/<city>/batch-*.json) to the research files.

python3 research/apply_judge.py <city> [--cut-only] [--batch N] [--keep "Name" ...]

A place judged `no` or `meh`, or flagged closed, becomes a skip carrying the judge's reason, unless named after --keep.
`meh` means a local would not send the traveller there, which is not worth a place on the map. A place
flagged wrong_place loses its coordinates and lookup name so it is not pinned until it is located again; the list is
written to research/<city>/_pilot/relocate.json. --cut-only applies the cuts and leaves locations alone, for a rerun
after places were relocated. --batch N applies only batch-N.json, so a later batch does not undo restores made on
publisher counts.
"""
import json, sys
from pathlib import Path

HERE = Path(__file__).parent
JUDGE = HERE.parent / "benchmarks" / "judge"


def main(city, keep, cut_only=False, batch=None):
    verdicts = {}
    for path in sorted((JUDGE / city).glob(f"batch-{batch or '*'}.json")):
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
            if x["verdict"] in ("no", "meh") or x.get("closed"):
                reason = f"judged {'not worth it' if x['verdict'] != 'meh' else 'not worth a detour'}: {x['reason']}"
                doc["places"][i] = {"id": e["id"], "verdict": "skip", "skip": reason[:200]} if e.get("id") else None
                dropped.append(e["name"])
            elif x.get("wrong_place") and not cut_only:
                for k in ("lat", "lon", "coords", "geocode", "gcj"):
                    e.pop(k, None)
                if not e.get("id") and not e.get("qid"):
                    e["geocode"] = e.get("local") or e["name"]  # keeps the entry valid; the area check rejects namesakes
                moved.append({"area": path.stem, "name": e["name"], "local": e.get("local"), "reason": x["reason"]})
        doc["places"] = [e for e in doc["places"] if e is not None]
        path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
    if not cut_only:
        (HERE / city / "_pilot" / "relocate.json").write_text(json.dumps(moved, ensure_ascii=False, indent=1) + "\n")
    print(f"{city}: dropped {len(dropped)}, to relocate {len(moved)}")
    print("  dropped:", ", ".join(dropped))


if __name__ == "__main__":
    args = sys.argv[1:]
    keep = args[args.index("--keep") + 1:] if "--keep" in args else []
    batch = args[args.index("--batch") + 1] if "--batch" in args else None
    main(args[0], set(keep), "--cut-only" in args, batch)
