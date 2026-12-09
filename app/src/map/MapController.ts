/**
 * Owns MapLibre. Reads state through effects and writes it only through state.ts writers.
 * Each effect pushes the full current value into the map, so running it twice converges.
 *
 *   data           -> source data, max bounds, city camera
 *   filters + selected id -> layer filters
 *   selected + padding    -> selected marker and the one camera policy
 *   geo            -> location dot, accuracy ring, follow
 *   tap (44 px)    -> openPlace | closePlace;  moveend -> setViewport;  drag -> geo userPanned
 */
import { effect, signal } from "@preact/signals";
import maplibregl, { type GeoJSONSource, type LngLatBoundsLike, type Map as MLMap, type MapMouseEvent, type Marker, type StyleSpecification } from "maplibre-gl";
import type { CityEntry, Place, PlaceId } from "../domain.ts";
import { LEVELS, levelOf } from "../domain.ts";
import { GLYPHS } from "../glyphs.ts";
import * as S from "../state.ts";
import { dark } from "../theme.ts";
import { basemapStyle, tuneBasemap } from "./basemap.ts";
import { drawPin, FILTERED_LAYERS, LAYERS, layerFilter, layerSpecs, parsePinImageId, restText, SELECTED_SOURCE, shortLabel, TAP_LAYERS, SOURCE, toFeatures, type PinProps } from "./pins.ts";


const TAP_BOX = 44;
const CITY_ZOOM = 11.5;
const FOCUS_ZOOM = 15;
const ME_SOURCE = "me";
const ME_LAYER = "me-accuracy";

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export class MapController {
  readonly map: MLMap;
  private readonly selectedMarker: Marker;
  private readonly meMarker: Marker;
  /** Bumped on every style.load, so effects that need layers rerun once they exist. */
  private readonly styleEpoch = signal(0);
  private loadedSlug: string | null = null;

  constructor(container: HTMLElement, style: StyleSpecification) {
    const c = S.city.value;
    this.map = new maplibregl.Map({
      container,
      style,
      center: [...c.center],
      zoom: CITY_ZOOM,
      maxBounds: cityBounds(c),
      minZoom: 8.5,
      maxZoom: 18.5,
      maxPitch: 0,
      pitchWithRotate: false,
      dragRotate: false,
      touchPitch: false,
      attributionControl: { compact: true, customAttribution: "Places: OpenStreetMap, Wikidata, Wikivoyage (CC BY-SA)" },
      fadeDuration: 250,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation();
    this.map.getCanvas().setAttribute("aria-label", "Map of places. Use the list of places in view to browse them with a keyboard.");

    this.selectedMarker = new maplibregl.Marker({ element: selectedElement(), anchor: "bottom" });
    this.meMarker = new maplibregl.Marker({ element: meElement(), anchor: "center" });

    this.map.on("style.load", this.onStyleLoad);
    this.map.on("styleimagemissing", this.onImageMissing);
    this.map.on("click", this.onClick);
    this.map.on("mousemove", this.onHover);
    this.map.on("moveend", this.publishViewport);
    this.map.on("movestart", () => document.documentElement.classList.add("map-moving"));
    this.map.on("moveend", () => document.documentElement.classList.remove("map-moving"));
    this.map.on("dragstart", () => S.geoEvent({ type: "userPanned" }));
    this.map.on("error", this.onError);
    this.map.on("data", this.onData);
    this.map.once("idle", () => {
      S.mapIdle();
      // Phones get the credits as an (i) button above the sheet, as MapLibre does after the first drag, not a bar across the map.
      this.map.getContainer().querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
    });

    // The controller lives for the page's lifetime; nothing tears it down.
    this.themeEffect();
    this.cityEffect();
    this.filterEffect();
    this.selectionEffect();
    this.cameraEffect();
    this.geoEffect();
    effect(() => {
      void S.mapPadding.value;
      this.publishViewport();
    });
  }

  private onStyleLoad = (): void => {
    this.muteBasemapPois();
    tuneBasemap(this.map, dark.peek());
    for (const id of [SOURCE, SELECTED_SOURCE]) if (!this.map.getSource(id)) this.map.addSource(id, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const specs = layerSpecs(S.filters.peek(), dark.peek());
    for (const spec of specs) if (!this.map.getLayer(spec.id)) this.map.addLayer(spec);
    if (!this.map.getSource(ME_SOURCE)) this.map.addSource(ME_SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    if (!this.map.getLayer(ME_LAYER))
      this.map.addLayer({ id: ME_LAYER, type: "circle", source: ME_SOURCE, paint: { "circle-color": "rgba(37,99,235,0.12)", "circle-stroke-color": "rgba(37,99,235,0.35)", "circle-stroke-width": 1, "circle-radius": 0, "circle-pitch-alignment": "map" } }, specs[0]!.id);
    this.loadedSlug = null;
    if (S.mapIssue.peek() === "style") S.setMapIssue(null);
    this.styleEpoch.value++;
  };

  /** Our places are the subject; basemap POIs would read as more places, so they go. */
  private muteBasemapPois(): void {
    for (const layer of this.map.getStyle().layers ?? []) {
      if (layer.type === "symbol" && /poi|aerodrome|airport/.test(layer.id)) this.map.setLayoutProperty(layer.id, "visibility", "none");
    }
  }

  private onImageMissing = (e: { id: string }): void => {
    const pin = parsePinImageId(e.id);
    if (!pin || this.map.hasImage(e.id)) return;
    const { image, pixelRatio } = drawPin(pin.glyph, pin.level, Math.max(2, Math.ceil(devicePixelRatio)));
    this.map.addImage(e.id, image, { pixelRatio });
  };

  /** Nearest pin within a 44 px box, ties broken by rank; a tap on a name hits its pin's symbol too.
   *  A miss closes an open place. */
  private onClick = (e: MapMouseEvent): void => {
    const hit = this.pinAt(e.point.x, e.point.y);
    if (hit) S.openPlace(hit, "pin");
    else if (S.route.peek().placeId) S.closePlace();
  };

  private hoverRaf = 0;
  private hoverPoint: { x: number; y: number } | null = null;

  /** queryRenderedFeatures per mousemove is wasteful; at most one probe per animation frame, at the
   *  latest point seen. */
  private onHover = (e: MapMouseEvent): void => {
    this.hoverPoint = { x: e.point.x, y: e.point.y };
    if (this.hoverRaf) return;
    this.hoverRaf = requestAnimationFrame(() => {
      this.hoverRaf = 0;
      const p = this.hoverPoint;
      if (p) this.map.getCanvas().style.cursor = this.pinAt(p.x, p.y, 16) ? "pointer" : "";
    });
  };

  private pinAt(x: number, y: number, box = TAP_BOX): PlaceId | null {
    if (!this.map.getLayer(LAYERS.rest)) return null;
    const h = box / 2;
    const feats = this.map.queryRenderedFeatures([[x - h, y - h], [x + h, y + h]], { layers: [...TAP_LAYERS] });
    let best: { id: PlaceId; d: number; rank: number } | null = null;
    for (const f of feats) {
      const props = f.properties as PinProps;
      const [lon, lat] = (f.geometry as GeoJSON.Point).coordinates as [number, number];
      const p = this.map.project([lon, lat]);
      const d = Math.hypot(p.x - x, p.y - y);
      if (!best || d < best.d - 0.5 || (Math.abs(d - best.d) <= 0.5 && props.rank < best.rank)) best = { id: props.id as PlaceId, d, rank: props.rank };
    }
    return best?.id ?? null;
  }

  private publishViewport = (): void => {
    // Measured as if the sheet were at peek, so raising the sheet never reshuffles the list under a reader's focus.
    const pad = S.layout.peek().panel > 0 ? S.mapPadding.peek() : { ...S.mapPadding.peek(), bottom: S.detentPx("peek", S.layout.peek()) + 12 };
    const canvas = this.map.getCanvas();
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const tl = this.map.unproject([pad.left, pad.top]);
    const br = this.map.unproject([Math.max(pad.left + 1, w - pad.right), Math.max(pad.top + 1, h - pad.bottom)]);
    S.setViewport({ west: tl.lng, north: tl.lat, east: br.lng, south: br.lat, zoom: Math.round(this.map.getZoom() * 100) / 100 });
  };

  private onError = (e: { error?: Error; sourceId?: string; tile?: unknown }): void => {
    if (e.sourceId === SOURCE || e.sourceId === ME_SOURCE) return;
    if (!this.map.isStyleLoaded() && !e.sourceId) S.setMapIssue("style");
    else if (e.sourceId || e.tile) S.setMapIssue("tiles");
  };

  private onData = (e: { dataType?: string; tile?: unknown }): void => {
    if (e.dataType === "source" && e.tile && S.mapIssue.peek() === "tiles") S.setMapIssue(null);
  };

  /** A full reload, not a diff: style.load then re-adds our sources and layers with the matching label paint. */
  private themeEffect(): () => void {
    let shown = dark.peek();
    return effect(() => {
      if (dark.value === shown) return;
      shown = dark.value;
      this.map.setStyle(basemapStyle(shown), { diff: false });
    });
  }

  private cityEffect(): () => void {
    let shownSlug: string | null = null;
    return effect(() => {
      void this.styleEpoch.value;
      const d = S.data.value;
      const c = S.city.value;
      if (shownSlug !== c.slug) {
        const switching = shownSlug !== null;
        shownSlug = c.slug;
        this.map.setMaxBounds(null);
        const bound = () => shownSlug === c.slug && this.map.setMaxBounds(cityBounds(c));
        if (S.route.peek().placeId) bound();
        else if (switching && !reducedMotion()) {
          // Flying between cities shows where the new one is; the map stays unbounded until it lands.
          this.map.flyTo({ center: [...c.center], zoom: CITY_ZOOM, duration: 1800, essential: true });
          this.map.once("moveend", bound);
        } else {
          this.map.jumpTo({ center: [...c.center], zoom: CITY_ZOOM });
          bound();
        }
      }
      const source = this.map.getSource<GeoJSONSource>(SOURCE);
      if (!d || !source || this.loadedSlug === d.slug) return;
      source.setData(toFeatures(d.places));
      this.loadedSlug = d.slug;
    });
  }

  private filterEffect(): () => void {
    return effect(() => {
      void this.styleEpoch.value;
      const f = S.filters.value;
      for (const id of FILTERED_LAYERS) if (this.map.getLayer(id)) this.map.setFilter(id, layerFilter(id, f));
      if (this.map.getLayer(LAYERS.rest)) this.map.setLayoutProperty(LAYERS.rest, "text-field", restText(f));
    });
  }

  /** The selected place moves to its own one-feature source; its pin in the main source is hidden by feature state. */
  private selectionEffect(): () => void {
    return effect(() => {
      void this.styleEpoch.value;
      void S.data.value;
      const p = S.selected.value;
      const only = this.map.getSource<GeoJSONSource>(SELECTED_SOURCE);
      if (!only || !this.map.getSource(SOURCE)) return;
      only.setData(toFeatures(p ? [p] : []));
      this.map.removeFeatureState({ source: SOURCE });
      if (p) this.map.setFeatureState({ source: SOURCE, id: p.rank }, { selected: true });
    });
  }

  /**
   * The only code that moves the camera for a selection. Search, deep link and nearby picks fly to
   * the place. Pin, list and history picks ease only when the pin is hidden by the sheet or chrome.
   * When only the padding changes, a selected pin that is now covered eases back into view.
   */
  private cameraEffect(): () => void {
    let prevId: string | null = null;
    return effect(() => {
      void this.styleEpoch.value;
      const p = S.selected.value;
      const pad = S.mapPadding.value;
      const via = S.route.value.via;
      const marker = this.selectedMarker;
      if (!p) {
        marker.remove();
        prevId = null;
        return;
      }
      const changed = p.id !== prevId;
      if (changed) {
        prevId = p.id;
        paintSelected(marker.getElement(), p);
        marker.setLngLat([p.lon, p.lat]).addTo(this.map);
      }
      const duration = reducedMotion() ? 0 : undefined;
      if (changed && (via === "search" || via === "url" || via === "nearby")) {
        this.map.flyTo({ center: [p.lon, p.lat], zoom: Math.max(this.map.getZoom(), FOCUS_ZOOM), padding: pad, duration: duration ?? 900, essential: true });
      } else if (!this.isVisible(p, pad)) {
        this.map.easeTo({ center: [p.lon, p.lat], padding: pad, duration: duration ?? 350 });
      }
    });
  }

  private isVisible(p: Place, pad: S.Padding): boolean {
    const canvas = this.map.getCanvas();
    const pt = this.map.project([p.lon, p.lat]);
    const m = 24;
    return pt.x >= pad.left + m && pt.x <= canvas.clientWidth - pad.right - m && pt.y >= pad.top + m + 40 && pt.y <= canvas.clientHeight - pad.bottom - m;
  }

  private geoEffect(): () => void {
    return effect(() => {
      void this.styleEpoch.value;
      const g = S.geo.value;
      const source = this.map.getSource<GeoJSONSource>(ME_SOURCE);
      if (g.kind !== "on") {
        this.meMarker.remove();
        source?.setData({ type: "FeatureCollection", features: [] });
        return;
      }
      this.meMarker.setLngLat([g.pos.lon, g.pos.lat]).addTo(this.map);
      source?.setData({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [g.pos.lon, g.pos.lat] } });
      if (this.map.getLayer(ME_LAYER)) this.map.setPaintProperty(ME_LAYER, "circle-radius", accuracyRadius(g.accuracyM, g.pos.lat));
      if (g.follow) {
        const pad = S.mapPadding.value;
        this.map.easeTo({ center: [g.pos.lon, g.pos.lat], zoom: Math.max(this.map.getZoom(), 14.5), padding: pad, duration: reducedMotion() ? 0 : 600 });
      }
    });
  }
}

function cityBounds(c: CityEntry): LngLatBoundsLike {
  const [s, w, n, e] = c.bbox;
  return [[w - 0.35, s - 0.25], [e + 0.35, n + 0.25]];
}

/** Metres to pixels across zooms at this latitude: 2^z doubles the pixels per metre. */
function accuracyRadius(m: number, lat: number): maplibregl.ExpressionSpecification {
  const metresPerPxZ0 = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / 512;
  return ["interpolate", ["exponential", 2], ["zoom"], 0, m / metresPerPxZ0, 22, (m / metresPerPxZ0) * 2 ** 22];
}

function selectedElement(): HTMLElement {
  const el = document.createElement("div");
  el.className = "selected-marker";
  el.setAttribute("aria-hidden", "true");
  return el;
}

function paintSelected(el: HTMLElement, p: Place): void {
  const color = LEVELS[levelOf(p)].fill;
  el.innerHTML = `<svg viewBox="0 0 44 56" width="44" height="56"><path d="M22 54c-1.2 0-2-1-2.6-2.2C14 41 4 33.5 4 22a18 18 0 0 1 36 0c0 11.5-10 19-15.4 29.8C24 53 23.2 54 22 54z" fill="${color}" stroke="#fff" stroke-width="3"/><g transform="translate(12.5 12.5) scale(1.27)"><path fill="#fff" d="${GLYPHS[p.glyph]}"/></g>${p.tier === "gem" ? '<path d="M37 2.5l1.6 4.1 4.1 1.6-4.1 1.6L37 14l-1.6-4.2-4.1-1.6 4.1-1.6z" fill="#e0a100" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>' : ""}</svg>`;
  const label = document.createElement("span");
  label.className = "selected-label";
  el.style.setProperty("--cat", color);
  label.textContent = shortLabel(p.name, 48);
  el.append(label);
  el.classList.remove("drop");
  void el.offsetWidth;
  el.classList.add("drop");
}

function meElement(): HTMLElement {
  const el = document.createElement("div");
  el.className = "me-marker";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = "<span class=me-pulse></span><span class=me-dot></span>";
  return el;
}
