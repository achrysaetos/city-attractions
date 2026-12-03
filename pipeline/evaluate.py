import json, sys
from pathlib import Path
from build import km, norm, OUT

ROOT = Path(__file__).parent
MIN_RECALL = 0.95


def matches(bench, place):
    if km((bench["lat"], bench["lon"]), (place["lat"], place["lon"])) > 2.0:
        return False
    names = {norm(place["name"]), norm(place.get("local") or "")} - {""}
    return any(norm(b) in n or n in norm(b) for b in bench["names"] for n in names if len(n) >= 2)


def evaluate(slug):
    places = json.loads((OUT / f"{slug}.json").read_text())["places"]
    bench = json.loads((ROOT / "benchmarks" / f"{slug}.json").read_text())
    missing, ranks = [], []
    for b in bench:
        hit = next((p for p in places if matches(b, p)), None)
        if hit:
            ranks.append((b["kind"], hit["rank"], hit["tier"], b["names"][0]))
        else:
            missing.append(b["names"][0])
    found = len(bench) - len(missing)
    print(f"{slug}: recall {found}/{len(bench)} ({found / len(bench):.0%}), {len(places)} places")
    icons = [r for k, r, t, n in ranks if k == "icon"]
    if icons:
        print(f"  icon benchmarks: median rank {sorted(icons)[len(icons) // 2]}, worst {max(icons)}")
    for k, r, t, n in sorted(ranks, key=lambda x: x[1]):
        print(f"  {k:4} rank {r:5} {t:5} {n}")
    for m in missing:
        print(f"  MISSING {m}")
    return found / len(bench)


if __name__ == "__main__":
    slugs = sys.argv[1:] or json.loads((ROOT / "cities.json").read_text())
    short = [slug for slug in slugs if evaluate(slug) < MIN_RECALL]
    if short:
        sys.exit(f"recall below {MIN_RECALL:.0%} for: {', '.join(short)}")
