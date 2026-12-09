"""Research verdicts (research/GUIDE.md): which places a well-informed local would send a visitor to.

A city with research files is curated by them. A place is on the map only when its research entry says essential,
gem or worth, and the verdict sets its tier. Places the research adds join the candidates here.
"""
import json
from pathlib import Path

ROOT = Path(__file__).parent / "research"
TIER = {"essential": "icon", "gem": "gem", "worth": "spot"}
ORDER = {"essential": 0, "gem": 1, "worth": 2}
DEPTH = {"rich": 0, "some": 1, "look": 2}
TEXT = ("why", "do", "best", "visit", "tip", "hours", "fee")


class Research:
    def __init__(self, entries):
        self.by_id = {e["id"]: e for e in entries if e.get("id")}
        self.added = [e for e in entries if not e.get("id")]
        self.used = set()

    def __bool__(self):
        return bool(self.by_id or self.added)

    def verdict(self, p, pid):
        """The entry that judges this place. An added entry that turned out to be this place wins over the
        place's own skip: that skip is usually a `dup` pointing at the very entry that was added."""
        own = self.by_id.get(pid)
        if own:
            self.used.add(pid)
        return own if keep(own) or not keep(p.research) else p.research

    def unused(self):
        return sorted(set(self.by_id) - self.used)


def load(slug):
    entries = []
    for path in sorted((ROOT / slug).glob("*.json")):
        entries += [{**e, "area": path.stem} for e in json.loads(path.read_text())["places"]]
    return Research(entries)


def keep(e):
    return bool(e) and e["verdict"] in TIER


def card(e):
    out = {k: e[k] for k in TEXT if e.get(k)}
    if e.get("sources"):
        out["sources"] = e["sources"]
    return out
