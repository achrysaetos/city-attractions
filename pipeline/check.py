"""Quality gate for the city files. Exits non-zero when any city fails a rule."""
import json, re, sys
from build import OUT, km, norm

MARKUP = re.compile(r"\[\[|\]\]|\{\{|\}\}|[|<>=]|&\w+;|\bpx\b")
IMG = re.compile(r"^[0-9a-f]/[0-9a-f]{2}/[^/ ]+\.(jpe?g|png|webp)$", re.I)
MIN_DESCRIBED = {"icon": 1.0, "gem": 0.9}


def duplicates(places):
    out = []
    for i, a in enumerate(places):
        names = {norm(a["name"]), norm(a.get("local", ""))} - {""}
        for b in places[i + 1:]:
            if abs(a["lat"] - b["lat"]) > 0.01 or abs(a["lon"] - b["lon"]) > 0.01:
                continue
            if names & {norm(b["name"]), norm(b.get("local", ""))} and km((a["lat"], a["lon"]), (b["lat"], b["lon"])) < 0.5:
                out.append(f'{a["name"]} (#{a["rank"]}) and {b["name"]} (#{b["rank"]})')
    return out


def check(slug):
    places = json.loads((OUT / f"{slug}.json").read_text())["places"]
    problems = [f"markup in description of {p['name']}: {p.get('why')}" for p in places if p.get("why") and MARKUP.search(p.get("why"))]
    problems += [f"bad photo path for {p['name']}: {p.get('img')}" for p in places if p.get("img") and not IMG.match(p.get("img"))]
    problems += [f"duplicate: {d}" for d in duplicates(places)]
    for tier, share in MIN_DESCRIBED.items():
        group = [p for p in places if p["tier"] == tier]
        described = sum(1 for p in group if p.get("why")) / max(1, len(group))
        if described < share:
            problems.append(f"only {described:.0%} of {tier} places have a description, want {share:.0%}")
    print(f"{slug}: {len(places)} places, {len(problems)} problems")
    for p in problems:
        print(f"  {p}")
    return not problems


if __name__ == "__main__":
    results = [check(slug) for slug in sys.argv[1:] or ["tokyo", "shanghai"]]
    sys.exit(0 if all(results) else 1)
