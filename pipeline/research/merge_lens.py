"""Merge the experience lens (research/<city>/_pilot/<area>.experience.json) into the research files.

python3 research/merge_lens.py tokyo shanghai

Every kept place gets the lens's `level` (rich, some, look) and its `do` list. A new place joins its area's file only
when it is not already on the map, is not a dated event, and has two independent sources or one major guide. Events
and thinly sourced places are written to research/<city>/_pilot/held.json for review instead of being dropped silently.
"""
import json, re, sys
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).parent.parent))
from build import norm  # noqa: E402

HERE = Path(__file__).parent
EVENT = re.compile(r"festival|festa\b|matsuri(?!-yu)|fireworks|art night|bon (odori|dance)|halloween|jazz streets|awa-odori|"
                   r"open-base|friendship festival|hozuki-ichi|祭|花火|盆踊り", re.I)
MAJOR = ("japan-guide.com", "timeout.com", "lonelyplanet.com", "gotokyo.org", "wikivoyage.org", "smartshanghai.com",
         "guide.michelin.com", "culinarybackstreets.com", "travelchinaguide.com", "meet-in-shanghai.net",
         "shanghai.gov.cn", "sh.gov.cn", "timeoutshanghai.com", "theculturetrip.com", "atlasobscura.com",
         "tokyocheapo.com")


def domain(url):
    host = urlparse(url).netloc.lower()
    return ".".join(host.split(".")[-3:]) if host.endswith((".gov.cn", ".com.cn", ".co.jp", ".or.jp")) else ".".join(host.split(".")[-2:])


def well_sourced(e):
    hosts = {urlparse(u).netloc.lower() for u in e.get("sources") or []}
    return len({domain(u) for u in e.get("sources") or []}) >= 2 or any(h.endswith(m) for h in hosts for m in MAJOR)


def main(city):
    files = {p.stem: (p, json.loads(p.read_text())) for p in sorted((HERE / city).glob("*.json"))}
    known = {norm(n) for _, d in files.values() for e in d["places"] if e["verdict"] != "skip"
             for n in (e.get("name"), e.get("local")) if n}
    held, stats = [], {"levels": 0, "added": 0, "event": 0, "thin": 0, "dupe": 0}
    for lens in sorted((HERE / city / "_pilot").glob("*.experience.json")):
        area = lens.name.split(".")[0]  # huangpu.experience.json, huangpu.nightlife.experience.json
        path, doc = files[area]
        lv = json.loads(lens.read_text())
        by_id = {x["id"]: x for x in lv.get("levels", []) if x.get("id")}
        by_name = {x["name"]: x for x in lv.get("levels", []) if not x.get("id")}
        for e in doc["places"]:
            if e["verdict"] == "skip":
                continue
            x = by_id.get(e.get("id")) if e.get("id") else by_name.get(e.get("name"))
            if x and x.get("level") in ("rich", "some", "look"):
                e["level"] = x["level"]
                if x.get("do"):
                    e["do"] = [d for d in x["do"] if len(d) <= 60][:3]
                stats["levels"] += 1
        for n in lv.get("new", []):
            n = {k: v for k, v in n.items() if v is not None or k == "id"}
            n["id"] = None
            keys = {norm(k) for k in (n.get("name"), n.get("local")) if k}
            why = None
            if keys & known:
                why = "dupe"
            elif EVENT.search(n.get("name", "")) or EVENT.search(n.get("local", "") or ""):
                why = "event"
            elif not well_sourced(n):
                why = "thin"
            if why:
                stats[why] += 1
                if why != "dupe":
                    held.append({"area": area, "held": why, **n})
                continue
            doc["places"].append(n)
            known |= keys
            stats["added"] += 1
        path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
    (HERE / city / "_pilot" / "held.json").write_text(json.dumps(held, ensure_ascii=False, indent=1) + "\n")
    print(city, stats)


if __name__ == "__main__":
    for c in sys.argv[1:] or ["tokyo", "shanghai"]:
        main(c)
