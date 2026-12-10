"""Drop look-only places few guides feature: python3 research/apply_look.py <city>

Reads research/<city>/_pilot/look-*.json (each place with the publishers that feature it and `keep`). A look-only
`worth` place that fewer than three publishers feature becomes a skip, with the count as its reason.
"""
import json, sys
from pathlib import Path

HERE = Path(__file__).parent


def main(city):
    counts = {}
    for path in sorted((HERE / city / "_pilot").glob("look-[0-9]*.json")):
        if path.name.endswith(".todo.json"):
            continue
        for x in json.loads(path.read_text()):
            counts[(x["area"], x.get("id"), x["name"])] = x
    dropped = kept = 0
    for path in sorted((HERE / city).glob("*.json")):
        doc = json.loads(path.read_text())
        for i, e in enumerate(doc["places"]):
            x = counts.get((path.stem, e.get("id"), e.get("name")))
            if not x or e["verdict"] != "worth" or e.get("level") != "look":
                continue
            n = len({p["name"] for p in x.get("publishers", [])})
            if n >= 3:
                kept += 1
                continue
            reason = f"look-only sight that {n} of the major guides feature"
            doc["places"][i] = {"id": e["id"], "verdict": "skip", "skip": reason} if e.get("id") else None
            dropped += 1
        doc["places"] = [e for e in doc["places"] if e is not None]
        path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
    print(f"{city}: kept {kept} look-only places, dropped {dropped}")


if __name__ == "__main__":
    main(sys.argv[1])
