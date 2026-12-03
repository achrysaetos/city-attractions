# Wander

A map of every attraction worth visiting in a city, from famous landmarks to hidden gems. Open the app, pick a city, and every pin on the map is a place someone who knows the city would tell you to see.

Tokyo and Shanghai are built. Adding a city is a config entry and a pipeline run.

## How it works

The project has two parts.

- `pipeline/` is an offline Python build (standard library only). It pulls open data, merges and scores it, and writes one JSON file per city to `app/public/data/`.
- `app/` is a static, mobile-first web app built with MapLibre, Preact signals and Vite. It reads the city file and shows it on the map. It calls no API of its own at runtime.

### Data sources

All sources are open and free to redistribute.

| Source | What it contributes |
| --- | --- |
| OpenStreetMap (Overpass) | Precise coordinates, and long-tail places such as small museums, viewpoints and historic sites |
| Wikidata | Identity, multilingual names, notability (sitelink count), heritage designations, images |
| Wikipedia pageviews | Popularity over the last 12 months, in English and the local language |
| Wikivoyage | Editorial curation. "See" and "Do" listings, plus places named in the guide's prose, and the one-line description shown on each place |

### Curation

1. Gather candidates from all four sources, keyed by Wikidata ID where one exists.
2. Merge duplicates that share a name within 400 m.
3. Classify each place into a category from its OSM tags or its Wikidata classes (`pipeline/categories.py`). Stations, schools, offices and similar places are rejected.
4. Keep a place if Wikivoyage lists it, or if it has a heritage designation, enough sitelinks, enough pageviews, or an OSM tourism tag.
5. Score each place on popularity, notability, editorial mentions and heritage, then rank it. A Wikivoyage listing and a prose mention both count as editorial evidence, because the guide covers some major sights only in prose.
6. Assign a tier. The 30 most viewed places are **Must-see**. A place that Wikivoyage covers or that holds a heritage designation, with under 10,000 yearly page views, is a **Hidden gem**. Everything else is **Worth a look**.

The map shows more places as you zoom in. Must-see places are always visible. Other pins compete for space by rank, with hidden gems weighted ahead of ordinary spots, so every screen shows the best places that fit without overlapping.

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

### App checks

```sh
cd app
npm run build                     # strict type check and production bundle
npm run check                     # search score against the benchmark queries, and filter agreement
node scripts/make-icons.mjs       # regenerate the PNG icons from public/icons/icon.svg (needs Chrome)
```

`docs/map-experience-design.md` describes the app's state model, map layers and sheet.

## Coverage check

`pipeline/benchmarks/<city>.json` lists must-see places and known hidden gems for each city. `evaluate.py` reports which of them the dataset contains and at what rank. Run it after any change to the curation rules.

## Add a city

1. Add an entry to `pipeline/cities.json` with its Wikidata ID, bounding box, centre, local language and Wikivoyage page prefix.
2. Add its centre, bounding box, time zones, local language and directions link to `CITIES` in `app/src/domain.ts`.
3. Write a benchmark list in `pipeline/benchmarks/`.
4. Run `build.py` and `evaluate.py`.

## Attribution

Map data © OpenStreetMap contributors (ODbL). Descriptions from Wikivoyage (CC BY-SA). Data from Wikidata (CC0) and Wikimedia pageviews. Basemap tiles from OpenFreeMap. Photos from Wikimedia Commons, credited on each place. Category icons from [Maki](https://github.com/mapbox/maki) by Mapbox (CC0).
