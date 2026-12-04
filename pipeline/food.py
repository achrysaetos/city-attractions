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
# The rank a listed food place reaches at least (build.lift_food): a destination among the places that get a glyph on
# the map (domain.ts TOP_RANK is 120), a stop among the next few hundred.
RANK = {"destination": 100, "stop": 250}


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
