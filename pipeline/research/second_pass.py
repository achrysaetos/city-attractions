"""Work lists for a second research pass over each area, after the city has been built once.

python3 research/second_pass.py tokyo shanghai   writes research/<city>/_candidates/<area>.todo.json
"""
import json, re, sys
from pathlib import Path

HERE = Path(__file__).parent
DATA = HERE.parent.parent / "app" / "public" / "data"
FINAL = re.compile(r"closed|demolish|abolish|relocat|moved|no longer|not open|private|residence only|no public", re.I)


def main(cities):
    for city in cities:
        built = {p["id"]: p for p in json.loads((DATA / f"{city}.json").read_text())["places"]}
        names = {p["name"] for p in built.values()}
        for path in sorted((HERE / city).glob("*.json")):
            places = json.loads(path.read_text())["places"]
            todo = {
                "rejudge": [{"id": p["id"], "name": p.get("name"), "skip": p.get("skip"), "dup": p.get("dup")}
                            for p in places if p["verdict"] == "skip" and not FINAL.search(p.get("skip") or "")],
                "locate": [p["name"] for p in places if p["verdict"] != "skip" and not p.get("id") and p["name"] not in names],
                "photo": [p.get("id") or p["name"] for p in places if p["verdict"] != "skip"
                          and (p.get("id") in built and not built[p["id"]].get("photo")
                               or not p.get("id") and not p.get("img"))],
            }
            out = HERE / city / "_candidates" / f"{path.stem}.todo.json"
            out.write_text(json.dumps(todo, ensure_ascii=False, indent=1))
            print(f"{city:9} {path.stem:36} rejudge {len(todo['rejudge']):3}  locate {len(todo['locate']):2}  photo {len(todo['photo']):3}")


if __name__ == "__main__":
    main(sys.argv[1:] or ["tokyo", "shanghai"])
