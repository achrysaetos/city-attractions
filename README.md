# Wander

A map of every attraction worth visiting in a city, from famous landmarks to hidden gems. Open the app, pick a city, and every pin on the map is a place someone who knows the city would tell you to see.

Tokyo, Shanghai, Kyoto and Paris are built. Adding a city is one command and a pipeline run.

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

1. Gather candidates from all four sources, keyed by Wikidata ID where one exists.
2. Merge duplicates that share a name within 400 m.
3. Classify each place into a category from its OSM tags or its Wikidata classes (`pipeline/categories.py`). Stations, schools, offices and similar places are rejected.
4. Keep a place if Wikivoyage lists it, or if it has a heritage designation, enough sitelinks, enough pageviews, or an OSM tourism tag.
5. Score each place on popularity, notability, editorial mentions and heritage, then rank it. A Wikivoyage listing and a prose mention both count as editorial evidence, because the guide covers some major sights only in prose.
6. Assign a tier. The 30 most viewed places are **Must-see**. A place that Wikivoyage covers or that holds a heritage designation, with under 10,000 yearly page views, is a **Hidden gem**. Everything else is **Worth a look**.

The map shows more places as you zoom in, in rank order. Must-see places are always visible.

## Run it

```sh
cd pipeline
python3 build.py              # all cities, or: python3 build.py tokyo
python3 evaluate.py tokyo shanghai kyoto paris

cd ../app
npm install
npm run dev
```

The pipeline caches every HTTP response in `pipeline/.cache/`, so a rerun is fast and only fetches what is missing.

## Coverage check

`pipeline/benchmarks/<city>.json` lists must-see places and known hidden gems for each city. `evaluate.py` reports which of them the dataset contains and at what rank. Run it after any change to the curation rules.

## Add a city

```sh
cd pipeline
python3 add_city.py Kyoto        # English Wikivoyage title, or a Wikidata ID such as Q90
python3 build.py kyoto
python3 evaluate.py kyoto
```

`add_city.py` looks the city up on Wikidata and writes its entry to `pipeline/cities.json`: the centre, the bounding box of its OpenStreetMap boundary, the local Wikipedia language, the Wikivoyage page and the directions app (Amap in mainland China, Google Maps elsewhere). Check the bounding box. An administrative boundary can take in a lot of countryside. `extra_langs` adds more Wikidata label languages for name matching (Tokyo uses Chinese labels, Shanghai Japanese).

`build.py` writes the city's data file and refreshes `app/public/data/cities.json`, the list the app's city switcher reads, so the app needs no code change.

Write `pipeline/benchmarks/<city>.json` before you trust the result. It lists must-see places and hidden gems that someone who knows the city would expect, and `evaluate.py` reports which of them the build found and at what rank.

A first build of a large city makes a few thousand requests, mostly for page views. Every response, including a 404, is cached in `pipeline/.cache/`, so an interrupted or rate-limited run picks up where it stopped. The build prints how many requests came from the cache, how many it fetched, and how many were throttled.

## Attribution

Map data © OpenStreetMap contributors (ODbL). Descriptions from Wikivoyage (CC BY-SA). Data from Wikidata (CC0) and Wikimedia pageviews. Basemap tiles from OpenFreeMap.
