"""Check a research file against research/GUIDE.md.

python3 research/check.py tokyo taito     prints each problem, or ok
python3 research/check.py tokyo           checks every researched area of the city
"""
import json, re, sys, unicodedata
from pathlib import Path

HERE = Path(__file__).parent
CITIES = json.loads((HERE.parent / "cities.json").read_text())
VERDICTS = {"essential", "gem", "worth", "skip"}
CATS = {"religious", "museum", "nature", "view", "historic", "architecture", "neighborhood", "food", "entertainment"}
BANNED = re.compile(r"\b(stunning|must-see|must see|breathtaking|hidden gem|iconic|nestled|vibrant)\b|!", re.I)
YOU = re.compile(r"\b(you|your)\b", re.I)
LIMITS = {"why": 200, "best": 80, "tip": 120, "hours": 80, "fee": 80, "visit": 40}
FIELDS = {"id", "qid", "verdict", "skip", "dup", "name", "local", "cat", "why", "do", "best", "visit", "tip", "hours",
          "fee", "sources", "lat", "lon", "coords", "geocode", "img", "note", "level", "gcj"}


def norm(s):
    s = unicodedata.normalize("NFKD", s or "").lower()
    return re.sub(r"[\W_]+", "", "".join(c for c in s if not unicodedata.combining(c)))


def check(city, area):
    problems = []
    cand = json.loads((HERE / city / "_candidates" / f"{area}.json").read_text())["places"]
    path = HERE / city / f"{area}.json"
    if not path.exists():
        return [f"{path} does not exist"]
    try:
        doc = json.loads(path.read_text())
    except json.JSONDecodeError as e:
        return [f"not valid JSON: {e}"]
    if doc.get("city") != city or doc.get("area") != area:
        problems.append(f'top level must have "city": "{city}" and "area": "{area}"')
    places = doc.get("places") or []
    want = {c["id"] for c in cand}
    seen = {}
    for i, p in enumerate(places):
        tag = f"#{i} {p.get('name') or p.get('id')}"
        if p.get("id") is not None:
            if p["id"] not in want:
                problems.append(f"{tag}: id {p['id']} is not a candidate in this area (use null for a place you add)")
            if p["id"] in seen:
                problems.append(f"{tag}: id {p['id']} appears twice")
            seen[p["id"]] = p
        for k in set(p) - FIELDS:
            problems.append(f"{tag}: unknown field {k!r}")
        v = p.get("verdict")
        if v not in VERDICTS:
            problems.append(f"{tag}: verdict must be one of {sorted(VERDICTS)}")
            continue
        if v == "skip":
            if not (p.get("skip") or p.get("dup")):
                problems.append(f"{tag}: a skipped place needs a skip reason or a dup id")
            if p.get("id") is None:
                problems.append(f"{tag}: do not add a place only to skip it")
            continue
        for k in ("name", "why", "cat"):
            if not p.get(k):
                problems.append(f"{tag}: missing {k}")
        if p.get("cat") and p["cat"] not in CATS:
            problems.append(f"{tag}: cat must be one of {sorted(CATS)}")
        srcs = p.get("sources") or []
        if not srcs or not all(isinstance(s, str) and s.startswith("http") for s in srcs):
            problems.append(f"{tag}: needs at least one source URL")
        for k, n in LIMITS.items():
            if p.get(k) and len(p[k]) > n:
                problems.append(f"{tag}: {k} is {len(p[k])} characters, limit {n}")
        why = p.get("why") or ""
        for k in ("why", "best", "tip"):
            m = BANNED.search(p.get(k) or "")
            if m:
                problems.append(f"{tag}: {k} uses {m.group(0)!r}")
        if YOU.search(why):
            problems.append(f"{tag}: why speaks to the reader")
        if why and p.get("name") and norm(why).startswith(norm(p["name"])):
            problems.append(f"{tag}: why starts with the place's name")
        if p.get("level") and p["level"] not in ("rich", "some", "look"):
            problems.append(f"{tag}: level must be rich, some or look")
        do = p.get("do") or []
        if len(do) > 3 or any(len(d) > 60 for d in do):
            problems.append(f"{tag}: do allows up to 3 items of at most 60 characters")
        if p.get("id") is None or "lat" in p or "lon" in p:
            has_coords = isinstance(p.get("lat"), (int, float)) and isinstance(p.get("lon"), (int, float))
            if p.get("id") is None and not (has_coords or p.get("qid") or p.get("geocode") or p.get("gcj")):
                problems.append(f"{tag}: an added place needs a qid, lat/lon, gcj or a geocode name")
            if p.get("gcj") and not (isinstance(p["gcj"], list) and len(p["gcj"]) == 2 and p.get("coords")):
                problems.append(f"{tag}: gcj is [lat, lon] in GCJ-02 and needs coords naming its source")
            if has_coords:
                s, w, n, e = CITIES[city]["bbox"]
                if not (s <= p["lat"] <= n and w <= p["lon"] <= e):
                    problems.append(f"{tag}: lat/lon {p['lat']},{p['lon']} is outside the city")
                if not p.get("coords"):
                    problems.append(f"{tag}: lat/lon needs coords naming where they came from")
        if p.get("qid") and not re.fullmatch(r"Q\d+", p["qid"]):
            problems.append(f"{tag}: qid must look like Q123")
    for c in want - set(seen):
        name = next(x["name"] for x in cand if x["id"] == c)
        problems.append(f"candidate {c} ({name}) has no verdict")
    known = {norm(c["name"]): c["id"] for c in cand}
    for p in places:
        if p.get("id") is None and norm(p.get("name")) in known:
            problems.append(f"added {p.get('name')} has the same name as candidate {known[norm(p.get('name'))]}; judge that one instead")
    return problems


def main(city, areas):
    bad = 0
    for area in areas:
        problems = check(city, area)
        for pr in problems:
            print(f"{city}/{area}: {pr}")
        bad += len(problems)
    print("ok" if not bad else f"{bad} problems")
    return 1 if bad else 0


if __name__ == "__main__":
    city, *areas = sys.argv[1:]
    areas = areas or sorted(p.stem for p in (HERE / city).glob("*.json"))
    sys.exit(main(city, areas))
