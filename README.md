# Wander

A map of every place worth your time in a city, from famous landmarks to hidden gems, with experiences first: eating, bathing, taking part, live performance, markets and the places locals gather. Open the app, pick a city, and every pin is a place a knowledgeable local would send you to.

Tokyo and Shanghai are curated from sourced research and checked by a blind judge. Kyoto is built from open data alone, the path any new city takes until it is researched.

<p align="center">
  <img src="docs/screenshots/map.jpg" width="19%" alt="Shanghai map with must-see pins in red and hidden gems in gold">
  <img src="docs/screenshots/place.jpg" width="19%" alt="Place card for The Bund with why it is worth visiting, a Commons photo and directions">
  <img src="docs/screenshots/food.jpg" width="19%" alt="Food filter listing places to eat in view">
  <img src="docs/screenshots/dark.jpg" width="19%" alt="The Shanghai map in dark mode">
</p>

The app does one thing: open a city, see a pin on every place genuinely worth visiting, tap a pin to learn why it is worth it and how to get there. The map codes pins by value (must-see, hidden gem, worth a look, one glyph pin per tier), the sheet at peek shows the places in view with a one-line summary, and a place card leads with the why and the things to do there, then a photo, Directions and Share, the practical facts (listed hours as text, fee, nearest station, time to allow, best time, tip), who recommends the place, and nearby places. Food has its own filter chip, and the app follows the phone's dark mode. Regenerate these with `node app/scripts/make-readme-screenshots.mjs` against a running preview build.

## How it works

The project has two parts.

- `pipeline/` is an offline Python build (standard library only). It pulls open data to find candidates and locate them, applies the city's research verdicts, and writes one JSON file per city to `app/public/data/`.
- `app/` is a static, mobile-first web app built with MapLibre, Preact signals and Vite. It reads the city file and shows it on the map. It calls no API of its own at runtime.

### Data sources

All sources are open and free to redistribute.

| Source | What it contributes |
| --- | --- |
| OpenStreetMap (Overpass) | Precise coordinates, and long-tail places such as small museums, viewpoints and historic sites |
| Wikidata | Identity, multilingual names, notability (sitelink count), heritage designations, images |
| Wikipedia pageviews | Popularity over the last 12 months, in English and the local language |
| Wikivoyage | Editorial curation. "See" and "Do" listings, plus places named in the guide's prose, and the one-line description shown on each place |

### Curation in a researched city

In Tokyo and Shanghai the research files in `pipeline/research/<city>/` decide what is on the map. Each district file gives every candidate a verdict (`essential`, `gem`, `worth` or `skip`) with sources, card text and the things to do there, and adds places the open data missed. `pipeline/research/GUIDE.md` is the contract and `research/check.py` enforces it.

1. Open data (below) finds the candidates. `research/areas.py` splits them by district.
2. One research run per district judges every candidate and adds what is missing. A city-wide pass makes `essential` mean the same everywhere: places most major guides feature as a top sight.
3. The experience lens rates what there is to do at each place (`rich`, `some`, `look`). A place where looking is the whole visit stays only when three or more major guides recommend it (`research/apply_look.py`).
4. A blind judge rates every pin from the traveller's side, without seeing the verdicts: would a local send them there? Places judged `no`, closed, or `meh` are cut, unless three or more editorial guides recommend them; directory and search pages do not count (`research/apply_judge.py`, `research/backing.py`, `research/publishers.py`).
5. The build places each kept place. Coordinates come from OSM, Wikidata or a GCJ-02 point read from a Chinese map and converted (`pipeline/gcj.py`). A place found by name lookup must fall inside the district that proposed it, or it stays off the map. Within a tier, places with more to do win the competition for map space.

The verdicts and the judge's reasons are in the repository, so every pin, and every cut, can be traced to its sources.

### Candidates and unresearched cities

1. Gather candidates from all four sources, keyed by Wikidata ID where one exists. Streets that Wikipedia covers but Wikidata cannot place are located by name in OSM.
2. Keep only coordinates inside the city's boundary (the OSM administrative relation when `cities.json` names one, else the bounding box).
3. Merge duplicates: one site listed under two Wikidata items, or under an item and an OSM feature, with the same full name nearby. Name fragments ("Museum", "Park") never merge.
4. Classify each place into a category: specific OSM tags first, then a telling name ("... Temple", "... Garden"), then Wikidata classes, then generic building tags (`pipeline/categories.py`).
5. Apply the class policy in `categories.py`. Some classes never appear (people, events, organisations). Wards, towns and business districts need a Wikivoyage listing. Offices, malls, hotels and stadiums need a listing, a heritage designation or an OSM tourism tag. Streets, halls and stations need one of those or a mention in the guide's prose; addresses and metro-station names do not count as mentions.
6. Drop places that a cited source says are closed, demolished or moved (`pipeline/curation/<city>.json`, below).
7. Score each place on popularity, notability, editorial coverage and heritage, then rank it.
8. In a city without research, assign a tier. The 25 most viewed places are **Must-see**. A place that Wikivoyage lists, with under 10,000 yearly page views and outside the top 60, is a **Hidden gem**. Everything else is **Worth a look**.

### Closures

Research checks closures against sources dated 2024 or later, and in a researched city a place research keeps outranks the closure list. `pipeline/curation/<city>.json` maps a place ID to `{"status", "note", "source"}`. Status is `closed`, `demolished` or `relocated`, and `source` is the news article or official notice that says so. Entries without a source are ignored. A temporary refurbishment that ends within a few months is not a closure. Refresh the file by checking each listed museum, venue and attraction against recent news.

The map shows more places as you zoom in. Must-see places are always visible. Other pins compete for space by rank, with hidden gems weighted ahead of worth-a-look places, so every screen shows the best places that fit without overlapping. Every pin carries its category glyph; there is no undifferentiated dot level.

## Run it

```sh
cd pipeline
python3 build.py              # all cities, or: python3 build.py tokyo
python3 evaluate.py tokyo shanghai kyoto

cd ../app
npm install
npm run dev
```

The pipeline caches every HTTP response in `pipeline/.cache/`, so a rerun is fast and only fetches what is missing.

### App checks

```sh
cd app
npm run build                     # strict type check and production bundle
npm run check                     # search score against the benchmark queries, filter agreement, and boundary parsing
node scripts/make-icons.mjs       # regenerate the PNG icons from public/icons/icon.svg (needs Chrome)
```

`docs/map-experience-design.md` describes the app's state model, map layers and sheet.

## Measuring quality

`pipeline/benchmarks/` holds an independent yardstick that the build never reads.

- `sources/<city>.json` is research from 40+ travel publishers (guidebooks, tourism boards, travel magazines, local blogs): which places each one calls a must-see, a hidden gem or a neighbourhood to wander, and which once-famous places have closed.
- `resolve.py` turns that research into `<city>.json`, with a ground-truth location and size for each entry from OSM.
- `judgments/<city>.json` holds a verdict (`yes`, `meh`, `no`) on whether each place in the built top few hundred is worth visiting.
- `experiences/<city>.json` lists what publishers recommend *doing* in the city, and `experiences.py` reports how many of them a pin covers.
- `judge/<city>/` holds the blind judge's verdict on every pin, the evidence behind each cut.
- `judge/facts.json` is a spot check of the hours, fees and claims on 50 place cards against current sources. Its wrong and outdated findings are fixed in the research files.

`evaluate.py` scores a built city file against them. It reports recall of must-sees (three or more publishers agree), notable places, gems and neighbourhoods; how many must-sees rank in the top 100; precision at 100 and 300 from the judgments; category accuracy; misplaced pins; closed places still listed; duplicates; and how often Must-see and Hidden gem tiers are right. `quality` averages them. Run `python3 evaluate.py --json tokyo shanghai` before and after any change to the rules, and keep the change only if quality rises.

When a rule change brings new places into the top 300, judge them and add the verdicts to `judgments/`, or precision is measured on fewer places.

## Tests

CI runs on every pull request (`.github/workflows/ci.yml`). Run the same checks locally:

```sh
cd pipeline
python3 -m unittest discover -s tests -t .   # dedupe, scoring, names, distances, and the data-file contract
python3 evaluate.py                          # fails if any city finds under 90% of its benchmark must-sees

cd ../app
npm run check                                # search score against the benchmark queries, filter agreement, and boundary parsing
npm run test:e2e                             # builds, then drives the app at phone size in Chromium
```

Tests marked `expectedFailure` record known data defects. When a fix lands, the test reports an unexpected success and fails, so remove the marker in the same change.

## Add a city

```sh
cd pipeline
python3 add_city.py Kyoto        # English Wikivoyage title, or a Wikidata ID such as Q90
python3 build.py kyoto
python3 evaluate.py kyoto
```

That gives the open-data map. To curate it, add the city's districts to `research/areas.json`, run `python3 research/areas.py <city>` to write each district's candidates, give one research agent per district `research/GUIDE.md`, and check each file with `python3 research/check.py <city>`. Then run the experience lens, the look-only count and the blind judge as for Tokyo and Shanghai, and rebuild.

`add_city.py` looks the city up on Wikidata and writes its entry to `pipeline/cities.json`: the centre, the bounding box of its OpenStreetMap boundary, the local Wikipedia language, the Wikivoyage page and the directions app (Amap in mainland China, Google Maps elsewhere). Check the bounding box. An administrative boundary can take in a lot of countryside. `extra_langs` adds more Wikidata label languages for name matching (Tokyo uses Chinese labels, Shanghai Japanese).

`build.py` writes the city's data file and refreshes `app/public/data/cities.json`, an index of the built cities. The app does not read that index at runtime (it is used for the manifest's city shortcuts); add the city's centre, bounding box, time zones, local language and directions link to `CITIES` in `app/src/domain.ts`.

Write a benchmark before you trust the result. The quick form is a hand-written `pipeline/benchmarks/<city>.json` listing must-see places (`"kind": "icon"`) and hidden gems (`"kind": "gem"`) that someone who knows the city would expect, as Kyoto has. `evaluate.py` then reports which of them the build found and at what rank. The full form, as Tokyo and Shanghai have, is described under Measuring quality: research the benchmark into `pipeline/benchmarks/sources/`, run `benchmarks/resolve.py <city>`, judge the top 300 and check closures. Set `osm_boundary` in `cities.json` to the city's OSM relation (such as `R913067`) to keep only places inside its real boundary instead of the bounding box.

Every response, including a 404, is cached in `pipeline/.cache/`, so an interrupted or rate-limited run picks up where it stopped. The build prints how many requests came from the cache, how many it fetched, and how many were throttled.

## Attribution

Map data © OpenStreetMap contributors (ODbL). Descriptions from Wikivoyage (CC BY-SA). Data from Wikidata (CC0) and Wikimedia pageviews. Basemap tiles from OpenFreeMap. Photos from Wikimedia Commons, credited on each place. Category icons from [Maki](https://github.com/mapbox/maki) by Mapbox (CC0).
