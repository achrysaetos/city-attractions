# Where to eat

`<city>.json` lists the places a food-loving traveller would go out of their way for: food markets, food streets and alleys, food halls, and the few eateries where the place itself is the experience. The build adds each one to the map as a **Food & markets** place, or turns the existing place into one (Tsukiji Outer Market was a street), and the card shows "What to eat". The trip planner gives every day a food stop from this list.

Favour places where people gather and eat together: markets, yokochō, night-market streets, snack lanes, noisy old dining halls. Leave out chains, restaurants that are only good, and places known mainly from social media.

```json
{ "osm:way/606978548": { "name": "Tsukiji Outer Market", "local": "築地場外市場", "kind": "market", "qid": null,
  "osm": "way/606978548", "lat": 35.6654, "lon": 139.7705, "level": "destination",
  "eat": "…", "dishes": ["sushi", "tamagoyaki"], "best": "…", "visit": "1–2 hours", "tip": "…", "sources": ["https://…"] } }
```

## Fields

- Key: the Wikidata QID when one exists, else `osm:<type>/<id>`, else `food:<slug>`.
- `name`: the English name travellers use. It replaces the map's name for the place.
- `local`: the name in the local script.
- `kind`: `market`, `street`, `alley`, `food hall` or `eatery`.
- `qid`, `osm`: the place's Wikidata item and OSM element, when there are any. Use the item for the place, never for the company that runs it. The build matches on these first, then on a shared name within 250 m, and otherwise adds the place at `lat`/`lon`. A food street inside a town gets its own entry and name ("Zhujiajiao North Street"), or the whole town would become a food place.
- `lat`, `lon`: WGS84, from OSM or Wikidata. Never from Amap or Baidu, whose coordinates are offset by about 500 m.
- `level`: `destination` for a place worth part of a day; `stop` for a fine meal or snack when nearby. It sets the rank the place reaches at least (`food.RANK`): a destination ranks with the city's best 100 other places, a stop with its best 250. The list alone never makes a place a must-see.
- `eat`: what to eat here, at most 200 characters: the dishes, and why this place for them. It must not start with the place's name.
- `dishes`: lowercase words a traveller might search for ("xiaolongbao", "soup dumplings"). Search only.
- `best`, `visit`, `tip`, `hours`, `since`: as in `editorial/GUIDE.md`. They fill the card only where the editorial overlay has nothing.
- `sources`: the pages that support every claim in `eat`, `best`, `tip`, `hours` and `since`.

The rules of `editorial/GUIDE.md` apply: claims need a source, anything that may have changed since 2024 needs a source from 2024 or later, plain English, no marketing words, no exclamation marks. `tests/test_food.py` checks them.

When a list change brings food places into a city's top 300, add their verdicts to `benchmarks/judgments/<city>.json`.
