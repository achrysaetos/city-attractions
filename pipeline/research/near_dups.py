"""Pins that may be one place twice: a part pinned beside the place that contains it, or the same place under two names.

python3 research/near_dups.py tokyo shanghai   lists pairs of pins closer than RADIUS_M, nearest first, for review
"""
import json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))
from build import km, norm  # noqa: E402

DATA = Path(__file__).parent.parent.parent / "app" / "public" / "data"
RADIUS_M = 120


def pairs(places, radius_m=RADIUS_M):
    out = []
    for i, a in enumerate(places):
        for b in places[i + 1:]:
            d = km((a["lat"], a["lon"]), (b["lat"], b["lon"])) * 1000
            if d < radius_m:
                out.append((round(d), a, b))
    return sorted(out, key=lambda x: x[0])


def shares_name(a, b):
    na, nb = norm(a["name"]), norm(b["name"])
    return na in nb or nb in na


if __name__ == "__main__":
    for city in sys.argv[1:] or ["tokyo", "shanghai"]:
        places = json.loads((DATA / f"{city}.json").read_text())["places"]
        found = pairs(places)
        print(f"== {city}: {len(found)} pairs within {RADIUS_M} m")
        for d, a, b in found:
            flag = "NAME" if shares_name(a, b) else "    "
            print(f"{flag} {d:4} m  {a['name']} [{a['tier']} {a['cat']}]  <>  {b['name']} [{b['tier']} {b['cat']}]")
