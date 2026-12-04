"""Where to eat: the food markets, food streets and alleys, food halls and eateries a food-loving traveller would plan a
day around (food/<city>.json). Open data knows these poorly: Huanghe Road's food street has no Wikidata item, and a
yokochō is classed as a street. So a hand-checked list names them, with what to eat there and the sources that say so.

Each entry: {"name", "local", "kind", "qid", "osm", "lat", "lon", "level", "eat", "dishes", "best", "visit", "tip",
"hours", "since", "sources"}. `level` is "destination" (worth part of a day: a market, a food street, an alley of
counters where people gather) or "stop" (a fine meal or snack when nearby). FOOD.md is the contract."""
import json
from pathlib import Path

ROOT = Path(__file__).parent
KINDS = {"market", "street", "alley", "food hall", "eatery"}
LEVELS = {"destination", "stop"}
# Page views a food listing stands in for, as OFFICIAL_VIEWS does for a register tier. Wikis say little about where
# people eat: Huanghe Road and Yanping Road have no article at all, and a counter bar's fame is in food press.
VIEWS = {"destination": 60000, "stop": 15000}
EDITORIAL = {"destination": 1.0, "stop": 0.85}


def load(slug):
    path = ROOT / "food" / f"{slug}.json"
    if not path.exists():
        return {}
    data = json.loads(path.read_text())
    return {k: v for k, v in data.items() if isinstance(v, dict) and v.get("eat") and v.get("sources")}


def osm_id(ref):
    """"way/123" -> "w123", the pipeline's own form."""
    if not ref:
        return None
    kind, _, num = ref.partition("/")
    return f"{kind[0]}{num}" if num else ref


def card(entry):
    """The fields a food entry adds to the built place."""
    out = {"eat": entry["eat"]}
    if entry.get("dishes"):
        out["dishes"] = entry["dishes"]
    return out
