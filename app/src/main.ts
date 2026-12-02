import maplibregl, { GeoJSONSource, MapGeoJSONFeature } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import { CATEGORIES, CITIES, City, CitySlug, Category, Filter, Place, TIERS, visible } from "./domain";

const BASEMAP = "https://tiles.openfreemap.org/styles/positron";
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const state: { city: City | null; filter: Filter; selected: Place | null } = {
  city: null,
  filter: { cats: new Set(Object.keys(CATEGORIES) as Category[]), gemsOnly: false },
  selected: null,
};

const map = new maplibregl.Map({ container: "map", style: BASEMAP, center: [139.75, 35.68], zoom: 11, attributionControl: { compact: true, customAttribution: "Places from OpenStreetMap, Wikidata and Wikivoyage (CC BY-SA)" } });

const colorExpr = ["match", ["get", "cat"], ...Object.entries(CATEGORIES).flatMap(([k, v]) => [k, v.color]), "#333"];
const radiusExpr = ["match", ["get", "tier"], ...Object.entries(TIERS).flatMap(([k, v]) => [k, v.radius]), 5];

map.on("load", () => {
  map.addSource("places", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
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
      "text-font": ["Noto Sans Regular"],
      "text-size": ["case", ["==", ["get", "tier"], "icon"], 12, 11],
      "text-offset": [0, 1.1],
      "text-anchor": "top",
      "text-max-width": 9,
      "symbol-sort-key": ["get", "rank"],
    },
    paint: { "text-color": "#1f2937", "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
  });
  map.addLayer({
    id: "selected",
    type: "circle",
    source: "places",
    filter: ["==", ["get", "id"], ""],
    paint: { "circle-radius": 14, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#111827", "circle-stroke-width": 2.5 },
  });
  map.on("click", "places", (e) => {
    const f = e.features?.[0] as MapGeoJSONFeature | undefined;
    const p = f && state.city?.places.find((x) => x.id === f.properties.id);
    if (p) select(p);
  });
  map.on("click", (e) => {
    if (!map.queryRenderedFeatures(e.point, { layers: ["places"] }).length) select(null);
  });
  map.on("mouseenter", "places", () => (map.getCanvas().style.cursor = "pointer"));
  map.on("mouseleave", "places", () => (map.getCanvas().style.cursor = ""));
  map.on("zoomend", render);
  document.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
  loadCity(initialCity());
});

function initialCity(): CitySlug {
  const hash = location.hash.slice(1);
  return hash in CITIES ? (hash as CitySlug) : "tokyo";
}

async function loadCity(slug: CitySlug) {
  const city: City = await fetch(`/data/${slug}.json`).then((r) => r.json());
  state.city = city;
  history.replaceState(null, "", `#${slug}`);
  ($("city") as HTMLSelectElement).value = slug;
  select(null);
  const [s, w, n, e] = city.bbox;
  map.setMaxBounds([[w - 0.3, s - 0.3], [e + 0.3, n + 0.3]]);
  map.jumpTo({ center: city.center, zoom: 11.5 });
  render();
}

function render() {
  const city = state.city;
  const source = map.getSource("places") as GeoJSONSource | undefined;
  if (!city || !source) return;
  const zoom = map.getZoom();
  const shown = city.places.filter((p) => visible(p, zoom, state.filter));
  source.setData({
    type: "FeatureCollection",
    features: shown.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      properties: { id: p.id, name: p.name, cat: p.cat, tier: p.tier, rank: p.rank },
    })),
  });
  renderFilters();
}

function renderFilters() {
  const nav = $("filters");
  const f = state.filter;
  const counts = new Map<Category, number>();
  for (const p of state.city?.places ?? []) counts.set(p.cat, (counts.get(p.cat) ?? 0) + 1);
  const allOn = f.cats.size === Object.keys(CATEGORIES).length;
  const chips: string[] = [
    `<button class="chip ${f.gemsOnly ? "on gem" : ""}" data-gems>✦ Hidden gems</button>`,
    ...(Object.entries(CATEGORIES) as [Category, (typeof CATEGORIES)[Category]][])
      .filter(([k]) => counts.get(k))
      .map(([k, v]) => `<button class="chip ${!allOn && f.cats.has(k) ? "on" : ""}" data-cat="${k}" style="--c:${v.color}">${v.label} <small>${counts.get(k)}</small></button>`),
  ];
  nav.innerHTML = chips.join("");
}

$("filters").addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest("button");
  if (!btn) return;
  const f = state.filter;
  if (btn.dataset.gems !== undefined) f.gemsOnly = !f.gemsOnly;
  const cat = btn.dataset.cat as Category | undefined;
  if (cat) {
    const all = Object.keys(CATEGORIES) as Category[];
    const allOn = f.cats.size === all.length;
    if (allOn) f.cats = new Set([cat]);
    else if (f.cats.has(cat)) f.cats.delete(cat);
    else f.cats.add(cat);
    if (f.cats.size === 0) f.cats = new Set(all);
  }
  render();
});

function select(p: Place | null) {
  state.selected = p;
  map.setFilter("selected", ["==", ["get", "id"], p?.id ?? ""]);
  const sheet = $("sheet");
  if (!p || !state.city) {
    sheet.hidden = true;
    return;
  }
  const cat = CATEGORIES[p.cat];
  const directions = CITIES[state.city.city].directions(p);
  const img = p.img ? `<img src="https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(p.img)}?width=640" alt="" onerror="this.remove()" />` : "";
  sheet.innerHTML = `
    ${img}
    <div class="body">
      <div class="meta"><span class="dot" style="background:${cat.color}"></span>${cat.label}<span class="tier ${p.tier}">${TIERS[p.tier].label}</span></div>
      <h2>${esc(p.name)}</h2>
      ${p.local ? `<p class="local">${esc(p.local)}</p>` : ""}
      ${p.why ? `<p class="why">${esc(p.why)}</p>` : ""}
      <div class="actions">
        <a class="primary" href="${directions}" target="_blank" rel="noopener">Directions</a>
        ${p.wiki ? `<a href="${p.wiki}" target="_blank" rel="noopener">Wikipedia</a>` : ""}
      </div>
    </div>`;
  sheet.hidden = false;
  if (map.getZoom() < 13 || !map.getBounds().contains([p.lon, p.lat])) {
    map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 14), padding: { bottom: sheet.offsetHeight } });
  }
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const citySelect = $("city") as HTMLSelectElement;
citySelect.innerHTML = Object.entries(CITIES).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join("");
citySelect.addEventListener("change", () => loadCity(citySelect.value as CitySlug));

const search = $("search") as HTMLInputElement;
const results = $("results") as HTMLUListElement;
search.addEventListener("input", () => {
  const q = search.value.trim().toLowerCase();
  const hits = q.length < 2 ? [] : (state.city?.places ?? []).filter((p) => p.name.toLowerCase().includes(q) || p.local?.toLowerCase().includes(q)).slice(0, 8);
  results.hidden = hits.length === 0;
  results.innerHTML = hits.map((p) => `<li data-id="${p.id}"><span class="dot" style="background:${CATEGORIES[p.cat].color}"></span>${esc(p.name)}</li>`).join("");
});
results.addEventListener("click", (e) => {
  const id = (e.target as HTMLElement).closest("li")?.dataset.id;
  const p = state.city?.places.find((x) => x.id === id);
  if (!p) return;
  search.value = "";
  results.hidden = true;
  search.blur();
  select(p);
  map.flyTo({ center: [p.lon, p.lat], zoom: 15 });
});

const geolocate = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true });
map.addControl(geolocate, "bottom-right");
$("locate").addEventListener("click", () => geolocate.trigger());
