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
| Wikivoyage | Editorial curation. "See" and "Do" listings, plus places named in the guide's prose. The description, hours and entry price shown on each place |
| Wikipedia | The lead of the English article, used as the description when Wikivoyage has none |

### Curation

1. Gather candidates from all four sources, keyed by Wikidata ID where one exists.
2. Merge duplicates. Places that share a full name merge within 1.5 km, or within 500 m when they carry different Wikidata IDs. Places that share part of a name merge within 800 m.
3. Classify each place into a category from its OSM tags or its Wikidata classes (`pipeline/categories.py`). Stations, schools, offices and similar places are rejected.
4. Keep a place if Wikivoyage lists it, or if it has a heritage designation, enough sitelinks, enough pageviews, or an OSM tourism tag.
5. Score each place on popularity, notability, editorial mentions and heritage, then rank it. A Wikivoyage listing and a prose mention both count as editorial evidence, because the guide covers some major sights only in prose.
6. Assign a tier. The 30 most viewed places are **Must-see**. A place that Wikivoyage covers or that holds a heritage designation, with under 10,000 yearly page views, is a **Hidden gem**. Everything else is **Worth a look**.

The map shows more places as you zoom in, in rank order. Must-see places are always visible.

## Using the app

- The panel at the bottom lists the places in view, best first. On a wide screen it sits beside the map.
- Tap a pin or a row to open the place. The card has the photo, why it is worth the trip, hours and entry price when known, transit directions, and the best places within walking distance.
- Tap the local name to copy it, for a taxi driver or a local map app.
- Search accepts romanized names without macrons (`sensoji` finds Sensō-ji) and local script (`浅草`).
- Every place has its own URL, such as `#tokyo/Q183536`. Back closes the card.
- After one visit the app works offline, with the map areas and photos you have already seen.

## Run it

```sh
cd pipeline
python3 build.py              # all cities, or: python3 build.py tokyo
python3 evaluate.py tokyo shanghai

python3 check.py              # fails on markup, duplicates or missing descriptions

cd ../app
npm install
npm run dev
npm test                      # domain logic: search, routes, nearby, photos
npm run e2e                   # core flows in a real browser, phone and desktop, including offline
```

The pipeline caches every HTTP response in `pipeline/.cache/`, so a rerun is fast and only refetches what is missing.

## Coverage check

`pipeline/benchmarks/<city>.json` lists must-see places and known hidden gems for each city. `evaluate.py` reports which of them the dataset contains and at what rank. Run it after any change to the curation rules.

## Add a city

1. Add an entry to `pipeline/cities.json` with its Wikidata ID, bounding box, centre, local language and Wikivoyage page prefix.
2. Add its directions link to `CITIES` in `app/src/domain.ts`.
3. Write a benchmark list in `pipeline/benchmarks/`.
4. Run `build.py`, `check.py` and `evaluate.py`.

## Attribution

Map data © OpenStreetMap contributors (ODbL). Descriptions from Wikivoyage and Wikipedia (CC BY-SA). Photos from Wikimedia Commons, credited on each card. Data from Wikidata (CC0) and Wikimedia pageviews. Basemap tiles from OpenFreeMap.
