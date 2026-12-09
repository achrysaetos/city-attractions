/**
 * All app state. Writable signals are private to this file and exported read-only with named
 * writers, so a second writer fails to compile. Selection is derived from the URL, never stored.
 *
 *   city + selected place   URL hash, mirrored in `route`   commitRoute(), popstate
 *   city data               `load`                          the load effect (stale loads aborted)
 *   filters                 `filters`                       setFilters()
 *   sheet detent            `detent`                        setDetent(), openPlace(), closePlace()
 *   location                `geo`                           geoEvent() through geo.step()
 *   camera                  MapLibre                        gestures, MapController; settled view mirrored by setViewport()
 */
import { batch, computed, effect, signal, type ReadonlySignal } from "@preact/signals";
import { cityList, TIERS, type CityEntry, type CitySlug, type LngLat, type Place, type PlaceId } from "./domain.ts";
import { counts, matches, NO_FILTERS, type Filters } from "./filters.ts";
import { endsWatch, step, watchPosition, type GeoEvent, type GeoState } from "./geo.ts";
import { distanceM, formatDistance, loadCityData, type CityData } from "./places.ts";
import { formatHash, initialRoute, parseRoute, rememberCity, type Route, type Via } from "./route.ts";
import { buildIndex, type SearchIndex } from "./search.ts";

export type Detent = "peek" | "half" | "full";

type CityLoad =
  | { readonly status: "loading"; readonly slug: CitySlug }
  | { readonly status: "ready"; readonly data: CityData }
  | { readonly status: "error"; readonly slug: CitySlug };

/** Settled map view, limited to the part of the screen the sheet does not cover. */
type Viewport = { readonly west: number; readonly south: number; readonly east: number; readonly north: number; readonly zoom: number };

/** Measured by the UI: `bar` is the bottom edge of the search bar, `top` of the chips below it, `peek` the
 *  collapsed sheet height, `panel` the left panel width on wide screens (0 on phones). */
type Layout = { readonly width: number; readonly height: number; readonly bar: number; readonly top: number; readonly peek: number; readonly panel: number };

export type Padding = { readonly top: number; readonly bottom: number; readonly left: number; readonly right: number };

export type Toast = { readonly id: number; readonly text: string; readonly action?: { readonly label: string; readonly run: () => void } };

type SortOrder = "top" | "near";

type ExploreItem = { readonly place: Place; readonly m: number | null };

export const cities: readonly CityEntry[] = cityList();
const first = initialRoute(location.hash, cities);

const _route = signal<Route>(first);
const _load = signal<CityLoad>({ status: "loading", slug: first.city });
const _filters = signal<Filters>(NO_FILTERS);
const _detent = signal<Detent>(first.placeId ? "half" : "peek");
const _geo = signal<GeoState>({ kind: "off" });
const _viewport = signal<Viewport | null>(null);
const _layout = signal<Layout>({ width: innerWidth, height: innerHeight, bar: 64, top: 120, peek: 96, panel: 0 });
const _toast = signal<Toast | null>(null);
const _sort = signal<SortOrder>("near");
const _mapIssue = signal<"style" | "tiles" | null>(null);

export const route: ReadonlySignal<Route> = _route;
export const load: ReadonlySignal<CityLoad> = _load;
export const filters: ReadonlySignal<Filters> = _filters;
export const detent: ReadonlySignal<Detent> = _detent;
export const geo: ReadonlySignal<GeoState> = _geo;
export const viewport: ReadonlySignal<Viewport | null> = _viewport;
export const layout: ReadonlySignal<Layout> = _layout;
export const toast: ReadonlySignal<Toast | null> = _toast;
export const mapIssue: ReadonlySignal<"style" | "tiles" | null> = _mapIssue;

export const city = computed<CityEntry>(() => cities.find((c) => c.slug === _route.value.city)!);

/** Data for the routed city, or null while it loads or after a failure. */
export const data = computed<CityData | null>(() => {
  const l = _load.value;
  return l.status === "ready" && l.data.slug === _route.value.city ? l.data : null;
});

/** Built once per city from the pins file. The details load replaces `data` but must not rebuild
 *  the index: its entries hold the pins-file places, and search rows read only base fields
 *  (name, local, cat, tier, rank) from them. Opening a result goes through `selected`, which
 *  reads the current, merged data. */
let cachedIndex: { readonly slug: CitySlug; readonly index: SearchIndex } | null = null;
export const searchIndex = computed<SearchIndex | null>(() => {
  const d = data.value;
  if (!d) return null;
  if (cachedIndex?.slug !== d.slug) cachedIndex = { slug: d.slug, index: buildIndex(d.places, [city.value.slug, city.value.name]) };
  return cachedIndex.index;
});

export const selected = computed<Place | null>(() => {
  const id = _route.value.placeId;
  return id ? (data.value?.byId.get(id) ?? null) : null;
});

export const here = computed<LngLat | null>(() => (_geo.value.kind === "on" ? _geo.value.pos : null));

export const wide = computed(() => _layout.value.panel > 0);

export const sortOrder = computed<SortOrder>(() => (here.value ? _sort.value : "top"));

export const explore = computed(() => {
  const places = data.value?.places ?? [];
  const v = _viewport.value;
  const f = _filters.value;
  const me = here.value;
  const items: ExploreItem[] = [];
  let mustSee = 0, gems = 0;
  for (const p of places) {
    if (v && (p.lat < v.south || p.lat > v.north || p.lon < v.west || p.lon > v.east)) continue;
    if (!matches(p, f)) continue;
    if (p.tier === "icon") mustSee++;
    if (p.tier === "gem") gems++;
    items.push({ place: p, m: me ? distanceM(me, p) : null });
  }
  if (sortOrder.value === "near") items.sort((a, b) => a.m! - b.m!);
  return { items, mustSee, gems };
});

export const chipCounts = computed(() => counts(data.value?.places ?? [], _filters.value));

export function detentPx(d: Detent, l: Layout = _layout.value): number {
  if (d === "peek") return l.peek;
  if (d === "half") return Math.max(l.peek + 120, Math.round(l.height * 0.5));
  return l.height - l.bar - 8;
}

/** The screen area the sheet or panel covers, plus the floating chrome on top. A full sheet pads like
 *  a half one, since the map behind it is hidden anyway. */
export const mapPadding = computed<Padding>(() => {
  const l = _layout.value;
  if (l.panel > 0) return { top: l.top, bottom: 24, left: l.panel + 24, right: 24 };
  const d = _detent.value === "full" ? "half" : _detent.value;
  return { top: l.top, bottom: detentPx(d, l) + 12, left: 12, right: 12 };
});

type HistoryMark = { readonly wander: "pushed" | "base" };
let returnDetent: Detent = "peek";

/** The only place the URL and `route` are written together. Committing the current route is a no-op. */
function commitRoute(next: Route, mode: "push" | "replace"): void {
  const cur = _route.value;
  if (cur.city === next.city && cur.placeId === next.placeId) {
    if (cur.via !== next.via) _route.value = next;
    return;
  }
  const mark: HistoryMark = mode === "push" ? { wander: "pushed" } : ((history.state as HistoryMark | null) ?? { wander: "base" });
  history[mode === "push" ? "pushState" : "replaceState"](mark, "", formatHash(next));
  _route.value = next;
}

/** Opening from no place pushes, so Back closes it. Opening from another place replaces, so Back never walks a chain. */
export function openPlace(id: PlaceId, via: Via): void {
  batch(() => {
    const fromNothing = !_route.value.placeId;
    if (fromNothing) returnDetent = _detent.value;
    commitRoute({ city: _route.value.city, placeId: id, via }, fromNothing ? "push" : "replace");
    if (_detent.value === "peek") _detent.value = "half";
  });
}

/** The close button and the browser Back button are the same transition. */
export function closePlace(): void {
  if (!_route.value.placeId) return;
  if ((history.state as HistoryMark | null)?.wander === "pushed") history.back();
  else
    batch(() => {
      commitRoute({ city: _route.value.city, placeId: null, via: "history" }, "replace");
      _detent.value = returnDetent;
    });
}

export function switchCity(slug: CitySlug): void {
  if (slug === _route.value.city) return;
  batch(() => {
    commitRoute({ city: slug, placeId: null, via: "url" }, "replace");
    _filters.value = NO_FILTERS;
    _detent.value = "peek";
    _viewport.value = null;
    geoEvent({ type: "cityChanged" });
  });
}

export function setDetent(d: Detent): void {
  _detent.value = d;
}

export function setFilters(update: (f: Filters) => Filters): void {
  _filters.value = update(_filters.value);
}

export function setSort(s: SortOrder): void {
  _sort.value = s;
}

export function setViewport(v: Viewport): void {
  const c = _viewport.value;
  if (c && c.west === v.west && c.south === v.south && c.east === v.east && c.north === v.north && c.zoom === v.zoom) return;
  _viewport.value = v;
}

export function setLayout(patch: Partial<Layout>): void {
  const cur = _layout.value;
  if ((Object.keys(patch) as (keyof Layout)[]).every((k) => cur[k] === patch[k])) return;
  _layout.value = { ...cur, ...patch };
}

export function setMapIssue(issue: "style" | "tiles" | null): void {
  _mapIssue.value = issue;
}

let toastSeq = 0;
export function showToast(text: string, action?: Toast["action"]): void {
  _toast.value = { id: ++toastSeq, text, action };
}
export function dismissToast(id: number): void {
  if (_toast.value?.id === id) _toast.value = null;
}

let stopWatch: (() => void) | null = null;
export function geoEvent(e: GeoEvent): void {
  const { state, effect } = step(_geo.value, e, city.value.bbox);
  _geo.value = state;
  if (effect === "startWatch") {
    stopWatch?.();
    stopWatch = watchPosition(geoEvent);
  } else if (endsWatch(effect)) {
    stopWatch?.();
    stopWatch = null;
  }
  if (effect === "toastDenied") showToast("Location is blocked for this site. Allow it in your browser settings to see places near you.");
  if (effect === "toastUnavailable") showToast("Couldn't find your location. Try again in a moment.");
  if (effect === "toastOutside" && state.kind === "error" && state.pos) toastOutside(state.pos);
}

function toastOutside(pos: LngLat): void {
  const c = city.value;
  const other = cities.find((x) => x.slug !== c.slug && pos.lat >= x.bbox[0] && pos.lat <= x.bbox[2] && pos.lon >= x.bbox[1] && pos.lon <= x.bbox[3]);
  if (other) {
    showToast(`You're in ${other.name}, not ${c.name}.`, { label: `Go to ${other.name}`, run: () => switchCity(other.slug) });
    return;
  }
  const centre = { lon: c.center[0], lat: c.center[1] };
  showToast(`You're ${formatDistance(distanceM(pos, centre))} from ${c.name}, so the map stays here.`);
}

/** Starts the city download again after it failed, or when it has stalled. */
export function retryLoad(): void {
  if (_load.value.status !== "ready") loadEpoch.value++;
}

const loadEpoch = signal(0);

/** Card details download once the map has drawn its first view, so they never compete with the map
 *  for a phone's bandwidth, or at once when a place is open. */
const _mapIdle = signal(false);
let startDetails: (() => void) | null = null;
export function mapIdle(): void {
  _mapIdle.value = true;
}

/** Installs the load, history and title effects. Called once at boot, before the map exists, so the
 *  city fetch runs in parallel with the map code and style. */
export function start(): void {
  const boot = _route.value;
  const mark = history.state as HistoryMark | null;
  if (boot.placeId && mark?.wander !== "pushed") {
    // A cold deep link gets a city entry beneath it, so Back closes the place instead of leaving the app.
    history.replaceState({ wander: "base" } satisfies HistoryMark, "", formatHash({ ...boot, placeId: null }));
    history.pushState({ wander: "pushed" } satisfies HistoryMark, "", formatHash(boot));
  } else {
    history.replaceState(mark ?? ({ wander: "base" } satisfies HistoryMark), "", formatHash(boot));
  }

  addEventListener("popstate", () => {
    const next = parseRoute(location.hash, cities);
    if (!next) return;
    if (location.hash !== formatHash(next)) history.replaceState(history.state ?? ({ wander: "base" } satisfies HistoryMark), "", formatHash(next));
    batch(() => {
      const closing = !!_route.value.placeId && !next.placeId;
      const newCity = next.city !== _route.value.city;
      if (newCity) {
        _filters.value = NO_FILTERS;
        _viewport.value = null;
        // A city's first view shows its map, whatever height the last city's sheet was left at.
        _detent.value = returnDetent = "peek";
      }
      _route.value = { ...next, via: "history" };
      if (closing && !newCity) _detent.value = returnDetent;
      else if (next.placeId && _detent.value === "peek") _detent.value = "half";
    });
  });

  addEventListener("online", () => _load.peek().status === "error" && retryLoad());

  // Location already allowed: show where you are from the start, as a native maps app does.
  navigator.permissions
    ?.query({ name: "geolocation" })
    .then((p) => p.state === "granted" && geoEvent({ type: "resume" }))
    .catch(() => {});

  let controller: AbortController | null = null;
  effect(() => {
    const slug = _route.value.city;
    void loadEpoch.value;
    const cur = _load.peek();
    if (cur.status === "ready" && cur.data.slug === slug) return;
    controller?.abort();
    startDetails = null;
    const mine = (controller = new AbortController());
    _load.value = { status: "loading", slug };
    loadCityData(slug, mine.signal).then(
      ({ data: d, details }) => {
        if (mine.signal.aborted) return;
        rememberCity(slug);
        startDetails = () =>
          details().then(
            (full) => {
              if (!mine.signal.aborted) _load.value = { status: "ready", data: full };
            },
            () => {},
          );
        _load.value = { status: "ready", data: d };
      },
      () => {
        if (!mine.signal.aborted) _load.value = { status: "error", slug };
      },
    );
  });

  effect(() => {
    const want = _mapIdle.value || !!_route.value.placeId;
    void _load.value;
    if (!want || !startDetails) return;
    const run = startDetails;
    startDetails = null;
    run();
  });

  effect(() => {
    const r = _route.value;
    const d = data.value;
    if (d && r.placeId && !d.byId.has(r.placeId)) {
      commitRoute({ city: r.city, placeId: null, via: "url" }, "replace");
      showToast(`That place isn't on the ${city.peek().name} map.`);
    }
  });

  effect(() => {
    const p = selected.value;
    document.title = p ? `${p.name} · ${TIERS[p.tier].label} · Wander` : `Wander · ${city.value.name}`;
  });
}
