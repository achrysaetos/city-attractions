import maplibregl, { GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import {
  CATEGORIES, CITIES, City, CitySlug, Category, Filter, Place, Route, SearchIndex, TIERS,
  PHOTO_WIDTHS, distanceKm, formatDistance, photo, formatRoute, indexPlaces, nearby, parseRoute, search as searchPlaces, visible,
} from "./domain";

const BASEMAP = "https://tiles.openfreemap.org/styles/positron";
const LIST_LIMIT = 60;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const TAP_RADIUS = 22;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const state = {
  city: null as City | null,
  index: [] as SearchIndex,
  filter: { cats: new Set(Object.keys(CATEGORIES) as Category[]), gemsOnly: false } as Filter,
  selected: null as Place | null,
  listOpen: matchMedia("(min-width: 760px)").matches,
  me: null as { lat: number; lon: number } | null,
  loading: null as CitySlug | null,
  failed: false,
};

const map = new maplibregl.Map({
  container: "map",
  style: BASEMAP,
  center: [139.75, 35.68],
  zoom: 11,
  attributionControl: { compact: true, customAttribution: "Places from OpenStreetMap, Wikidata, Wikivoyage and Wikipedia (CC BY-SA)" },
});

const colorExpr = ["match", ["get", "cat"], ...Object.entries(CATEGORIES).flatMap(([k, v]) => [k, v.color]), "#333"];
const radiusExpr = ["match", ["get", "tier"], ...Object.entries(TIERS).flatMap(([k, v]) => [k, v.radius]), 5];
const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

function toFeatures(places: Place[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: places.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      properties: { id: p.id, name: p.name, cat: p.cat, tier: p.tier, rank: p.rank },
    })),
  };
}

map.on("load", () => {
  map.addSource("places", { type: "geojson", data: empty });
  map.addSource("selected", { type: "geojson", data: empty });
  map.addLayer({
    id: "places",
    type: "circle",
    source: "places",
    paint: {
      "circle-color": colorExpr as any,
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, ["*", 0.8, radiusExpr as any], 16, ["*", 1.4, radiusExpr as any]],
      "circle-stroke-color": ["case", ["==", ["get", "tier"], "gem"], "#facc15", "#ffffff"],
      "circle-stroke-width": ["case", ["==", ["get", "tier"], "gem"], 2.5, 1.5],
    },
    layout: { "circle-sort-key": ["-", ["get", "rank"]] },
  });
  map.addLayer({
    id: "labels",
    type: "symbol",
    source: "places",
    filter: ["any", ["==", ["get", "tier"], "icon"], [">=", ["zoom"], 14]] as any,
    layout: {
      "text-field": ["get", "name"],
      "text-font": ["case", ["==", ["get", "tier"], "icon"], ["literal", ["Noto Sans Bold"]], ["literal", ["Noto Sans Regular"]]],
      "text-size": ["match", ["get", "tier"], "icon", 12.5, "gem", 11.5, 11],
      "text-variable-anchor": ["top", "bottom", "right", "left"],
      "text-radial-offset": ["match", ["get", "tier"], "icon", 1.1, 0.85],
      "text-justify": "auto",
      "text-max-width": 9,
      "symbol-sort-key": ["get", "rank"],
    },
    paint: {
      "text-color": ["match", ["get", "tier"], "spot", "#4b5563", "#111827"],
      "text-halo-color": "#ffffff",
      "text-halo-width": 1.5,
    },
  });
  map.addLayer({
    id: "selected-dot",
    type: "circle",
    source: "selected",
    paint: {
      "circle-color": colorExpr as any,
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 8, 16, 11],
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 2.5,
    },
  });
  map.addLayer({
    id: "selected-ring",
    type: "circle",
    source: "selected",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 13, 16, 16],
      "circle-color": "rgba(0,0,0,0)",
      "circle-stroke-color": "#111827",
      "circle-stroke-width": 2.5,
    },
  });
  map.on("click", (e) => {
    const r = TAP_RADIUS;
    const hits = map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: ["places"] });
    const nearest = hits
      .map((f) => ({ id: f.properties.id as string, d: map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]).dist(e.point) }))
      .sort((a, b) => a.d - b.d)[0];
    const p = nearest && state.city?.places.find((x) => x.id === nearest.id);
    if (p) openPlace(p, { fly: false });
    else if (state.selected) closePlace();
    else if (state.listOpen) setListOpen(false);
  });
  map.on("mouseenter", "places", () => (map.getCanvas().style.cursor = "pointer"));
  map.on("mouseleave", "places", () => (map.getCanvas().style.cursor = ""));
  map.on("zoomend", renderPins);
  map.on("moveend", () => {
    if (!state.selected) renderPanel();
  });
  document.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
  applyRoute(currentRoute());
});

function currentRoute(): Route {
  return parseRoute(location.hash, "tokyo");
}

function navigate(route: Route, mode: "push" | "replace") {
  const url = formatRoute(route);
  if (url === location.hash) return;
  if (mode === "push") history.pushState({ pushed: true }, "", url);
  else history.replaceState(history.state, "", url);
}

window.addEventListener("popstate", () => applyRoute(currentRoute()));

async function applyRoute(route: Route) {
  if (state.city?.city !== route.city) {
    const ok = await loadCity(route.city);
    if (!ok) return;
  }
  const p = route.place ? state.city?.places.find((x) => x.id === route.place) ?? null : null;
  if (p) showPlace(p, { fly: true });
  else hidePlace();
  if (route.place && !p) navigate({ city: route.city, place: null }, "replace");
}

async function loadCity(slug: CitySlug): Promise<boolean> {
  state.loading = slug;
  state.failed = false;
  renderPanel();
  ($("city") as HTMLSelectElement).value = slug;
  let city: City;
  try {
    const res = await fetch(`/data/${slug}.json`);
    if (!res.ok) throw new Error(`${res.status}`);
    city = await res.json();
  } catch {
    if (state.loading === slug) {
      state.failed = true;
      renderPanel();
    }
    return false;
  }
  if (state.loading !== slug) return false;
  state.loading = null;
  state.city = city;
  state.index = indexPlaces(city.places);
  state.selected = null;
  document.title = `${city.name} · Wander`;
  ($("search") as HTMLInputElement).placeholder = `Search ${city.name}`;
  const [s, w, n, e] = city.bbox;
  map.setMaxBounds([[w - 0.3, s - 0.3], [e + 0.3, n + 0.3]]);
  map.jumpTo({ center: city.center, zoom: 11.5 });
  renderFilters();
  renderPins();
  renderSelected();
  renderPanel();
  return true;
}

function shownPlaces(): Place[] {
  const zoom = map.getZoom();
  return (state.city?.places ?? []).filter((p) => visible(p, zoom, state.filter));
}

function renderPins() {
  (map.getSource("places") as GeoJSONSource | undefined)?.setData(toFeatures(shownPlaces()));
}

function renderSelected() {
  (map.getSource("selected") as GeoJSONSource | undefined)?.setData(toFeatures(state.selected ? [state.selected] : []));
}

function renderFilters() {
  const f = state.filter;
  const counts = new Map<Category, number>();
  for (const p of state.city?.places ?? []) counts.set(p.cat, (counts.get(p.cat) ?? 0) + 1);
  const allOn = f.cats.size === Object.keys(CATEGORIES).length;
  const gemCount = state.city?.places.filter((p) => p.tier === "gem").length ?? 0;
  $("filters").innerHTML = [
    `<button class="chip gem ${f.gemsOnly ? "on" : ""}" data-gems aria-pressed="${f.gemsOnly}"><span class="ring"></span>Hidden gems <small>${gemCount}</small></button>`,
    ...(Object.entries(CATEGORIES) as [Category, (typeof CATEGORIES)[Category]][])
      .filter(([k]) => counts.get(k))
      .map(([k, v]) => {
        const on = !allOn && f.cats.has(k);
        return `<button class="chip ${on ? "on" : ""}" data-cat="${k}" aria-pressed="${on}" style="--c:${v.color}"><span class="dot"></span>${v.label} <small>${counts.get(k)}</small></button>`;
      }),
  ].join("");
}

$("filters").addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest("button");
  if (!btn) return;
  const f = state.filter;
  if (btn.dataset.gems !== undefined) f.gemsOnly = !f.gemsOnly;
  const cat = btn.dataset.cat as Category | undefined;
  if (cat) {
    const all = Object.keys(CATEGORIES) as Category[];
    if (f.cats.size === all.length) f.cats = new Set([cat]);
    else if (f.cats.has(cat)) f.cats.delete(cat);
    else f.cats.add(cat);
    if (f.cats.size === 0) f.cats = new Set(all);
  }
  renderFilters();
  renderPins();
  if (!state.selected) renderPanel();
});

function openPlace(p: Place, opts: { fly: boolean }) {
  const route = { city: state.city!.city, place: p.id };
  navigate(route, state.selected ? "replace" : "push");
  showPlace(p, opts);
  $("panel").querySelector("h2")?.focus({ preventScroll: true });
}

function closePlace() {
  if (history.state?.pushed) history.back();
  else {
    navigate({ city: state.city!.city, place: null }, "replace");
    hidePlace();
  }
}

function showPlace(p: Place, opts: { fly: boolean }) {
  state.selected = p;
  renderSelected();
  renderPanel();
  $("panel").scrollTop = 0;
  const padding = mapPadding();
  const pt = map.project([p.lon, p.lat]);
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const obscured = pt.y < padding.top || pt.y > h - padding.bottom || pt.x < padding.left || pt.x > w - padding.right;
  if (opts.fly || obscured || !map.getBounds().contains([p.lon, p.lat])) {
    map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), opts.fly ? 15 : 13), padding, duration: calm() ? 0 : 600 });
  }
}

function mapPadding() {
  const r = $("panel").getBoundingClientRect();
  const beside = r.right < map.getContainer().clientWidth / 2;
  return beside
    ? { top: 120, bottom: 24, left: r.right + 24, right: 24 }
    : { top: 120, bottom: map.getContainer().clientHeight - r.top + 16, left: 24, right: 24 };
}

function hidePlace() {
  if (!state.selected) return;
  state.selected = null;
  renderSelected();
  renderPanel();
}

function setListOpen(open: boolean) {
  state.listOpen = open;
  renderPanel();
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const awayFromMe = (p: Place) => (state.me ? formatDistance(distanceKm(state.me, p)) : null);

let panelHtml = "";

function paintPanel(kind: "list" | "open" | "place", html: string) {
  const panel = $("panel");
  panel.className = `panel ${kind}`;
  if (html === panelHtml) return;
  panelHtml = html;
  panel.innerHTML = html;
}

function renderPanel() {
  if (state.failed) {
    return paintPanel("list", `<div class="peek"><span>Couldn't load places.</span><button class="link" data-retry>Try again</button></div>`);
  }
  if (state.loading || !state.city) {
    return paintPanel("list", `<div class="peek"><span class="muted">Loading ${CITIES[state.loading ?? "tokyo"].name}…</span></div>`);
  }
  if (state.selected) return paintPanel("place", placeCard(state.selected, state.city));
  const bounds = map.getBounds();
  const inView = shownPlaces().filter((p) => bounds.contains([p.lon, p.lat]));
  const noun = state.filter.gemsOnly ? ["hidden gem", "hidden gems"] : ["place", "places"];
  const heading = inView.length ? `${inView.length} ${noun[inView.length === 1 ? 0 : 1]} in view` : `No ${noun[1]} in view`;
  const open = state.listOpen && inView.length > 0;
  paintPanel(open ? "open" : "list", `
    <button class="peek" data-toggle aria-expanded="${open}">
      <span class="grab"></span>
      <strong>${heading}</strong>
      <span class="muted">${inView.length ? (open ? "Hide list" : "Show list") : "Zoom out or change filters"}</span>
    </button>
    ${open ? `<ol class="list">${inView.slice(0, LIST_LIMIT).map(row).join("")}</ol>` : ""}`);
}

function row(p: Place): string {
  const cat = CATEGORIES[p.cat];
  const away = awayFromMe(p);
  const media = p.img
    ? `<img src="${esc(photo(p.img, PHOTO_WIDTHS.thumb).src)}" alt="" crossorigin="anonymous" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'swatch'}))" />`
    : `<span class="swatch"></span>`;
  return `<li><button data-place="${esc(p.id)}" style="--c:${cat.color}">
    ${media}
    <span class="text">
      <span class="name">${esc(p.name)}</span>
      <span class="sub">${cat.label}${p.tier !== "spot" ? ` · <b class="t-${p.tier}">${TIERS[p.tier].label}</b>` : ""}${away ? ` · ${away}` : ""}</span>
    </span>
  </button></li>`;
}

function placeCard(p: Place, city: City): string {
  const cat = CATEGORIES[p.cat];
  const away = awayFromMe(p);
  const pic = p.img && photo(p.img, PHOTO_WIDTHS.card);
  const figure = pic
    ? `<figure class="photo"><img src="${esc(pic.src)}" alt="" crossorigin="anonymous" onerror="this.parentElement.remove()" />
        <a class="credit" href="${esc(pic.page)}" target="_blank" rel="noopener">Photo · Wikimedia Commons</a></figure>`
    : "";
  const near = nearby(city.places.filter((x) => state.filter.cats.has(x.cat)), p);
  const facts = [
    p.book && `<dt>Booking</dt><dd><b>Reserve ahead</b></dd>`,
    p.hours && `<dt>Hours</dt><dd>${esc(p.hours)}</dd>`,
    p.price && `<dt>Entry</dt><dd>${esc(p.price)}</dd>`,
  ].filter(Boolean);
  const links = [
    p.web && `<a href="${esc(p.web)}" target="_blank" rel="noopener">Official site</a>`,
    p.wiki && `<a href="${esc(p.wiki)}" target="_blank" rel="noopener">Wikipedia</a>`,
  ].filter(Boolean);
  return `
    <button class="close" data-close aria-label="Close">✕</button>
    ${figure}
    <div class="body">
      <div class="meta"><span class="dot" style="background:${cat.color}"></span>${cat.label}${away ? `<span class="away">${away} away</span>` : ""}<span class="tier ${p.tier}">${TIERS[p.tier].label}</span></div>
      <h2 tabindex="-1">${esc(p.name)}</h2>
      ${p.local ? `<button class="local" data-copy="${esc(p.local)}" title="Copy">${esc(p.local)}<span class="copied" hidden>Copied</span></button>` : ""}
      ${p.why ? `<p class="why">${esc(p.why)}</p>` : ""}
      ${facts.length ? `<dl class="facts">${facts.join("")}</dl>` : ""}
      ${links.length ? `<p class="links">${links.join("")}</p>` : ""}
      <div class="actions">
        <a class="primary" href="${esc(CITIES[city.city].directions(p))}" target="_blank" rel="noopener">Directions</a>
        <button data-share>Share</button>
      </div>
      ${near.length ? `<h3>Nearby</h3><ol class="list near">${near.map((n) => nearRow(n.place, n.km)).join("")}</ol>` : ""}
    </div>`;
}

function nearRow(p: Place, km: number): string {
  const cat = CATEGORIES[p.cat];
  return `<li><button data-place="${esc(p.id)}" style="--c:${cat.color}">
    <span class="dot"></span>
    <span class="name">${esc(p.name)}</span>
    ${p.tier !== "spot" ? `<b class="t-${p.tier}">${TIERS[p.tier].label}</b>` : ""}
    <span class="km">${formatDistance(km)}</span>
  </button></li>`;
}

$("panel").addEventListener("click", async (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("button, a");
  const d = el?.dataset;
  if (d?.retry !== undefined) return applyRoute(currentRoute());
  if (!el || !d || !state.city) return;
  if (d.toggle !== undefined) setListOpen(!state.listOpen);
  else if (d.close !== undefined) closePlace();
  else if (d.place) {
    const p = state.city.places.find((x) => x.id === d.place);
    if (p) openPlace(p, { fly: true });
  } else if (d.copy) {
    await navigator.clipboard?.writeText(d.copy).catch(() => {});
    const tag = el.querySelector<HTMLElement>(".copied");
    if (tag) {
      tag.hidden = false;
      setTimeout(() => (tag.hidden = true), 1200);
    }
  } else if (d.share !== undefined && state.selected) {
    const p = state.selected;
    const url = location.href;
    if (navigator.share) navigator.share({ title: p.name, text: p.why ?? p.name, url }).catch(() => {});
    else {
      await navigator.clipboard?.writeText(url).catch(() => {});
      el.textContent = "Link copied";
      setTimeout(() => (el.textContent = "Share"), 1400);
    }
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || document.activeElement === search) return;
  if (state.selected) closePlace();
  else if (state.listOpen) setListOpen(false);
});

const citySelect = $("city") as HTMLSelectElement;
citySelect.innerHTML = Object.entries(CITIES).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join("");
citySelect.addEventListener("change", () => {
  navigate({ city: citySelect.value as CitySlug, place: null }, "push");
  applyRoute(currentRoute());
});

const search = $("search") as HTMLInputElement;
const results = $("results") as HTMLUListElement;
let hits: Place[] = [];
let active = 0;

function renderResults() {
  const q = search.value.trim();
  hits = searchPlaces(state.index, q);
  const open = q.length > 0 && document.activeElement === search;
  results.hidden = !open || (hits.length === 0 && q.length < 2);
  search.setAttribute("aria-expanded", String(!results.hidden));
  results.innerHTML = hits.length
    ? hits
        .map((p, i) => {
          const cat = CATEGORIES[p.cat];
          return `<li role="option" id="r-${i}" data-id="${esc(p.id)}" aria-selected="${i === active}">
            <span class="dot" style="background:${cat.color}"></span>
            <span class="text"><span class="name">${esc(p.name)}</span><span class="sub">${p.local ? `${esc(p.local)} · ` : ""}${cat.label}</span></span>
          </li>`;
        })
        .join("")
    : `<li class="none">No places match “${esc(q)}”</li>`;
  if (hits.length) search.setAttribute("aria-activedescendant", `r-${active}`);
  else search.removeAttribute("aria-activedescendant");
}

function pick(p: Place) {
  search.value = "";
  results.hidden = true;
  search.blur();
  openPlace(p, { fly: true });
}

search.addEventListener("input", () => {
  active = 0;
  renderResults();
});
search.addEventListener("focus", renderResults);
search.addEventListener("blur", () => setTimeout(() => (results.hidden = true), 150));
search.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!hits.length) return;
    active = (active + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
    renderResults();
  } else if (e.key === "Enter" && hits[active]) {
    pick(hits[active]!);
  } else if (e.key === "Escape") {
    search.value = "";
    search.blur();
    results.hidden = true;
  }
});
results.addEventListener("mousedown", (e) => e.preventDefault());
results.addEventListener("click", (e) => {
  const id = (e.target as HTMLElement).closest("li")?.dataset.id;
  const p = hits.find((x) => x.id === id);
  if (p) pick(p);
});

const geolocate = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true });
map.addControl(geolocate, "bottom-right");
geolocate.on("geolocate", (pos: GeolocationPosition) => {
  const first = !state.me;
  state.me = { lat: pos.coords.latitude, lon: pos.coords.longitude };
  if (first) renderPanel();
});
$("locate").addEventListener("click", () => geolocate.trigger());

new ResizeObserver(([entry]) => {
  document.documentElement.style.setProperty("--panel-h", `${Math.round(entry!.borderBoxSize[0]!.blockSize)}px`);
}).observe($("panel"));

if (import.meta.env.DEV) Object.assign(window, { map });
if (import.meta.env.PROD && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
