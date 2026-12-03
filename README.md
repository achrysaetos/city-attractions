# Wander

A map of every attraction worth visiting in a city, from famous landmarks to hidden gems. Open the app, pick a city, and every pin on the map is a place someone who knows the city would tell you to see.

Tokyo and Shanghai are built. Adding a city is a config entry and a pipeline run.

## How it works

The project has two parts.

- `pipeline/` is an offline Python build (standard library only). It pulls open data, merges and scores it, and writes one JSON file per city to `app/public/data/`.
- `app/` is a static, mobile-first web app built with MapLibre and Vite. It reads the city file and shows it on the map. It calls no API of its own at runtime.

### Data sources

All sources are open and free to redistribute.

| Source | What it contributes |
| --- | --- |
| OpenStreetMap (Overpass) | Precise coordinates, and long-tail places such as small museums, viewpoints and historic sites |
| Wikidata | Identity, multilingual names, notability (sitelink count), heritage designations, images |
| Wikipedia pageviews | Popularity over the last 12 months, in English and the local language |
| Wikivoyage | Editorial curation. "See" and "Do" listings, plus places named in the guide's prose, and the one-line description shown on each place |

### Curation

1. Gather candidates from all four sources, keyed by Wikidata ID where one exists. Streets that Wikipedia covers but Wikidata cannot place are located by name in OSM.
2. Keep only coordinates inside the city's boundary (the OSM administrative relation when `cities.json` names one, else the bounding box).
3. Merge duplicates: one site listed under two Wikidata items, or under an item and an OSM feature, with the same full name nearby. Name fragments ("Museum", "Park") never merge.
4. Classify each place into a category: specific OSM tags first, then a telling name ("... Temple", "... Garden"), then Wikidata classes, then generic building tags (`pipeline/categories.py`).
5. Apply the class policy in `categories.py`. Some classes never appear (people, events, organisations). Wards, towns and business districts need a Wikivoyage listing. Offices, malls, hotels and stadiums need a listing, a heritage designation or an OSM tourism tag. Streets, halls and stations need one of those or a mention in the guide's prose; addresses and metro-station names do not count as mentions.
6. Drop places that a cited source says are closed, demolished or moved (`pipeline/curation/<city>.json`, below).
7. Score each place on popularity, notability, editorial coverage and heritage, then rank it.
8. Assign a tier. The 25 most viewed places are **Must-see**. A place that Wikivoyage lists, with under 10,000 yearly page views and outside the top 60, is a **Hidden gem**. Everything else is **Worth a look**.

### Closures

`pipeline/curation/<city>.json` maps a place ID to `{"status", "note", "source"}`. Status is `closed`, `demolished` or `relocated`, and `source` is the news article or official notice that says so. Entries without a source are ignored. A temporary refurbishment that ends within a few months is not a closure. Refresh the file by checking each listed museum, venue and attraction against recent news.

The map shows more places as you zoom in, in rank order. Must-see places are always visible.

## Run it

```sh
cd pipeline
python3 build.py              # all cities, or: python3 build.py tokyo
python3 evaluate.py tokyo shanghai

cd ../app
npm install
npm run dev
```

The pipeline caches every HTTP response in `pipeline/.cache/`, so a rerun is fast and only refetches what is missing.

## Measuring quality

`pipeline/benchmarks/` holds an independent yardstick that the build never reads.

- `sources/<city>.json` is research from 40+ travel publishers (guidebooks, tourism boards, travel magazines, local blogs): which places each one calls a must-see, a hidden gem or a neighbourhood to wander, and which once-famous places have closed.
- `resolve.py` turns that research into `<city>.json`, with a ground-truth location and size for each entry from OSM.
- `judgments/<city>.json` holds a verdict (`yes`, `meh`, `no`) on whether each place in the built top few hundred is worth visiting.

`evaluate.py` scores a built city file against them. It reports recall of must-sees (three or more publishers agree), notable places, gems and neighbourhoods; how many must-sees rank in the top 100; precision at 100 and 300 from the judgments; category accuracy; misplaced pins; closed places still listed; duplicates; and how often Must-see and Hidden gem tiers are right. `quality` averages them. Run `python3 evaluate.py --json tokyo shanghai` before and after any change to the rules, and keep the change only if quality rises.

When a rule change brings new places into the top 300, judge them and add the verdicts to `judgments/`, or precision is measured on fewer places.

## Tests

CI runs on every pull request (`.github/workflows/ci.yml`). Run the same checks locally:

```sh
cd pipeline
python3 -m unittest discover -s tests -t .   # dedupe, scoring, names, distances, and the data-file contract
python3 evaluate.py                          # fails if any city finds under 90% of its benchmark must-sees

cd ../app
npm run test:e2e                             # builds, then drives the app at phone size in Chromium
```

Tests marked `expectedFailure` record known data defects. When a fix lands, the test reports an unexpected success and fails, so remove the marker in the same change.

## Add a city

1. Add an entry to `pipeline/cities.json` with its Wikidata ID, bounding box, centre, local language and Wikivoyage page prefix.
2. Add its directions link to `CITIES` in `app/src/domain.ts`.
3. Research its benchmark into `pipeline/benchmarks/sources/` and run `benchmarks/resolve.py <city>`.
4. Run `build.py`, judge the top 300, check closures, and run `evaluate.py`.

## Attribution

Map data © OpenStreetMap contributors (ODbL). Descriptions from Wikivoyage (CC BY-SA). Data from Wikidata (CC0) and Wikimedia pageviews. Basemap tiles from OpenFreeMap.
