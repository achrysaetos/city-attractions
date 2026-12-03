# Map experience: design

This is the contract for the rebuilt front end in `app/src`. It merges three competing sketches (signals plus a map controller, a single event reducer, and no framework). The signals sketch is the base. The URL-driven camera policy comes from the no-framework sketch, and boundary parsing with branded ids comes from the reducer sketch.

## Goals the design serves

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

Derived with `computed`: `city`, `selected` (route plus data, never stored), `searchIndex`, `explore` (places in view that pass the filters, ranked, with distance), `chipCounts`, `mapPadding`, `here`.

`route.via` records why a place opened (pin, list, search, url, nearby). Camera policy is a pure function of it. A pin or list pick eases only if the pin is hidden under the sheet. A search, deep link or nearby pick flies to the place.

History: opening a place from no place pushes an entry. Opening from another place replaces it, so Back always closes the place. `closePlace()` calls `history.back()` when the current entry is ours, otherwise replaces. A city switch replaces.

## Modules

- `main.tsx` boots: parse the route, start the city load, create the map controller, render `<App/>`, expose `window.__wander = { map, state }`.
- `state.ts` holds signals, writers and computed values.
- `route.ts` parses and formats the hash. Ids are branded `PlaceId` and `CitySlug`, minted only by `parseRoute` and `parseCity`.
- `places.ts` parses the city file at the boundary (decodes HTML entities in `why`, drops wikitext residue) and holds geo helpers: distance, walking time, nearby.
- `filters.ts` defines `matches(p, f)` for the list and counts next to `toExpression(f)` for the pin layers. A test asserts they agree on every place.
- `search.ts` is pure: `buildIndex(places, cityWords)` and `search(index, query)`. The algorithm is the one hillclimbed in the decision log: accent folding, word-prefix matching, compact queries read as word prefixes, English generic words matched to romanized ones (shrine and jinja), CJK containment both ways, the city name optional, one-typo tolerance, rank as tie-break. Category words return a category hit first. An empty query returns the must-see places.
- `geo.ts` holds the pure location reducer. A fix outside the city bbox becomes `error: outside` and a toast. The camera never flies off the map.
- `map/MapController.ts` owns MapLibre. Its public surface is `new`, `.map` and `destroy()`. Four idempotent effects push state into the map: city, filters, camera and location. Map events become writer calls. Layers are reinstalled on every `style.load`.
- `map/pins.ts` is pure: features built once per city, layer specs, and `drawPin()` rasterising a Maki glyph (CC0, path data inlined) in a tier-sized disc on `styleimagemissing`.
- `ui/App.tsx`, `ui/TopBar.tsx` (city switcher and search combobox), `ui/Chips.tsx`, `ui/Sheet.tsx` (drag container), `ui/Explore.tsx`, `ui/PlaceDetail.tsx`, `ui/LocateButton.tsx`, `ui/Toast.tsx`.

Any flow reads in at most three files: a component, `state.ts`, `MapController.ts`.

## Pins

Three symbol layers, drawn bottom to top: `labels`, `pins` (gems and worth-a-look, collision on, `symbol-sort-key` = rank), `pins-must` (must-see, `icon-allow-overlap`). MapLibre places the top layer first, so must-see pins are never dropped and labels never evict a pin. Filters are layer filter expressions. The GeoJSON source is set once per city and never rebuilt on zoom. Taps pick the nearest pin within a 44 px box. The selected place and the location dot are DOM markers with CSS animation, stilled by `prefers-reduced-motion`.

Open question to settle with screenshots: a separate label layer can show a name whose pin lost the collision. The alternative is the label on the pin symbol with `text-optional`. Measure orphan labels and pins lost on zoom-in for both and keep the better one.

## Sheet

One element. On phones it is a bottom sheet with detents peek, half and full, dragged by pointer events on the handle and header, with a transform per frame and no store writes until release. Release snaps by position and flick velocity. On screens 768 px and wider the same content sits in a left panel. The visible size becomes `mapPadding`, and the camera effect eases padding so a selected pin is never under the sheet. The handle is a button that cycles detents for keyboard users.

Content is either `Explore` (places in view, ranked, with distance once location is known, a summary line, and "zoom in for more") or `PlaceDetail` (photo with credit, name, local name with copy, category and tier, distance and walk time, the why line, Directions, Share, Wikipedia, nearby places). `PlaceDetail` mounts with `key={id}`: focus moves to its heading on mount and returns to the opener on unmount. It is a non-modal `role="dialog"` named by the place. Escape closes it.

## Other teams

The place details thread will add `placeFacts`, `photoCredit` and `whySource` in `src/details.ts`. `PlaceDetail` is the one import site. The new-city thread will add `loadCities()` in `src/cities.ts`. Until it lands, the city list comes from `CITIES` in `domain.ts`.
