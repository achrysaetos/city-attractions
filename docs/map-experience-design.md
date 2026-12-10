# Map experience: design

The contract for the front end in `app/src`: signals plus a map controller, a URL-driven camera policy, and boundary parsing with branded ids. Boundary parsing is defensive by design: a malformed hash or a bad data row degrades (dropped place, replacement character) instead of crashing boot or a whole city.

## Goals the design serves

- The app does one thing: open a city, see a pin on every place genuinely worth visiting, tap a pin to learn why it is worth it and how to get there. Everything else was removed to keep that focus.
- A traveller sees the places worth visiting at every zoom, never a carpet of pins, and never loses a pin under the sheet.
- One tap, search pick, or list pick opens a place. Back closes it. Every state has a URL.
- Every place is reachable by keyboard and screen reader through the list of places in view.
- Nothing runs at runtime except static files, OpenFreeMap tiles and Wikimedia images.

## State

All app state lives in `src/state.ts` as Preact signals. Writable signals are private to the file. The file exports them read-only, with named writer functions, so a second writer fails to compile.

| State | Source of truth | Only writer |
| --- | --- | --- |
| City and selected place | URL hash `#/<city>/<placeId>`, mirrored in `route` | `commitRoute()` and the popstate listener |
| City data | `load`: loading, ready or error, keyed by slug | the load effect (a stale load is dropped) |
| Filters | `filters`: `cats: "all" \| Set<Category>`, `gemsOnly` | `setFilters()` |
| Sheet detent | `detent`: peek, half or full | `setDetent()`, `openPlace()` |
| Location | `geo`: off, locating, on {pos, accuracy, follow}, error {denied, unavailable, outside} | `geoEvent()` through a pure `step()` |
| Camera | MapLibre | gestures and the controller's camera effect; settled bounds are mirrored into `viewport` on moveend |

Derived with `computed`: `city`, `selected` (route plus data, never stored), `searchIndex`, `explore` (places in view that pass the filters, ranked — nearest first once location is known — with distance), `chipCounts`, `mapPadding`, `here`. There is no sort toggle: located means nearest-first, otherwise best-first.

`searchIndex` is built once per city from the pins file, which carries `aka` aliases, so search is complete at first paint. The details load merges detail fields into the already-parsed places (`applyDetails` in `places.ts`) without rebuilding the index or re-parsing base rows.

`route.via` records why a place opened (pin, list, search, url, nearby). Camera policy is a pure function of it. A pin or list pick eases only if the pin is hidden under the sheet. A search, deep link or nearby pick flies to the place.

History: opening a place from no place pushes an entry. Opening from another place replaces it, so Back always closes the place. `closePlace()` calls `history.back()` when the current entry is ours, otherwise replaces. A city switch replaces.

## Modules

- `main.tsx` boots: parse the route, start the city load, create the map controller, render `<App/>`, expose `window.__wander = { map, state }`.
- `state.ts` holds signals, writers and computed values.
- `route.ts` parses and formats the hash. Ids are branded `PlaceId` and `CitySlug`, minted only by `parseRoute` and `parseCity`. Malformed percent-encoding decodes to null rather than throwing.
- `places.ts` parses the city file at the boundary (decodes HTML entities in `why` — an out-of-range code point becomes U+FFFD — drops wikitext residue, validates `sources` URLs), merges the details file once (`applyDetails`), and holds geo helpers: distance, walking time, nearby.
- `details.ts` derives the card's facts (`placeFacts`: hours as text, fee, nearest station, time to allow, best time, tip, heritage, since, website), the photo credit, and `recommendedBy`: a place's `sources` as publisher links (Japan Guide, Time Out, Wikivoyage, Lonely Planet, GO TOKYO, SmartShanghai, Wikipedia, or the bare domain), deduplicated by publisher.
- `filters.ts` defines `matches(p, f)` for the list and counts next to `toExpression(f)` for the pin layers. A test asserts they agree on every place.
- `search.ts` is pure: `buildIndex(places, cityWords)` and `search(index, query)`. The algorithm is the one hillclimbed in the decision log: accent folding, word-prefix matching, compact queries read as word prefixes, English generic words matched to romanized ones (shrine and jinja), CJK containment both ways, the city name optional, one-typo tolerance, rank as tie-break. Category words return a category hit first. An empty query returns the must-see places.
- `geo.ts` holds the pure location reducer. A fix outside the city bbox becomes `error: outside` and a toast. The camera never flies off the map.
- `map/MapController.ts` owns MapLibre for the page's lifetime. Its public surface is `new` and `.map`. Effects push state into the map: city, filters, camera and location. Map events become writer calls. Layers are reinstalled on every `style.load`. Hover probes (`queryRenderedFeatures`) are throttled to one per animation frame.
- `map/pins.ts` is pure: features built once per city, layer specs, and `drawPin()` rasterising a Maki glyph (CC0, path data inlined) in a tier-sized disc on `styleimagemissing`.
- `ui/App.tsx`, `ui/TopBar.tsx` (city switcher and search combobox), `ui/Chips.tsx`, `ui/Sheet.tsx` (drag container), `ui/Explore.tsx`, `ui/PlaceDetail.tsx`, `ui/Photo.tsx`, `ui/LocateButton.tsx`, `ui/Toast.tsx`, `ui/icons.tsx`.

Any flow reads in at most three files: a component, `state.ts`, `MapController.ts`.

## Pins

Three tiers map one-to-one to three pin levels: must-see (`icon`), hidden gem (`gem`), worth a look (`spot`). Every pin carries its category glyph; there is no rank-based quiet-dot level.

Three symbol layers, drawn bottom to top: `labels`, `pins` (gems and worth-a-look, collision on, `symbol-sort-key` = rank with gems weighted ahead), `pins-must` (must-see, `icon-allow-overlap`). MapLibre places the top layer first, so must-see pins are never dropped and labels never evict a pin. Filters are layer filter expressions. The GeoJSON source is set once per city and never rebuilt on zoom. Taps pick the nearest pin within a 44 px box. The selected place and the location dot are DOM markers with CSS animation, stilled by `prefers-reduced-motion`.

A separate label layer for must-sees (rather than labels on the pin symbols) is deliberate and measured: the alternative mostly showed names whose pins had lost the collision.

## Sheet

One element. On phones it is a bottom sheet with detents peek, half and full, dragged by pointer events on the handle and header, with a transform per frame and no store writes until release. Release snaps by position and flick velocity. Touch listeners attach once per layout mode and read state at event time. On screens 768 px and wider the same content sits in a left panel. The visible size becomes `mapPadding`, and the camera effect eases padding so a selected pin is never under the sheet. The handle is a button that cycles detents for keyboard users.

At peek the sheet shows a title and one summary line: how many places are in view, split by tier. Nothing else.

Content is either `Explore` (places in view, ranked, with distance once location is known, and "zoom in for more") or `PlaceDetail`. `PlaceDetail` mounts with `key={id}`: focus moves to its heading on mount and returns to the opener on unmount. It is a non-modal `role="dialog"` named by the place. Escape closes it. Its order is fixed, experiences first: name, tier and category; the `why` line; things to do and what to eat; the photo; Directions and Share; the facts (hours as plain listed text, fee, nearest station, time to allow, best time, tip, then heritage/since/website when present); "Recommended by" publisher links when the place carries `sources`; nearby places.

## Deliberately not in the app

Trip and day planning, saved/visited lists and shared-list links, an open-now computation (hours are shown as the listed text, never parsed into open/closed), haptics, and iOS splash images were removed to keep the map-first loop above uncluttered. The built `dist/` ships only the generated pins/details city files — the unsplit `public/data/<city>.json` files nothing fetches are dropped at build time, and `scripts/check-budget.mjs` fails if they reappear.

## Cities

The city list is `CITIES` in `src/domain.ts` (centre, bounding box, time zones for launch-city guessing, local language, directions link). `app/public/data/cities.json` is the pipeline's index; the app does not read it at runtime — the build uses it for the manifest's per-city shortcuts.
