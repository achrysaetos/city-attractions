/**
 * Trips and walks on the map: each day's route in its own colour, along the streets when the router
 * answers, and a numbered badge in the day's colour beside each stop's pin, so the pin keeps showing
 * what the place is worth. The overview shows every day; picking a day fades the others and frames it.
 * Long hops (metro, taxi, ferry) are dashed arcs, so they never read as a street to walk.
 */
import { effect } from "@preact/signals";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { ExpressionSpecification, GeoJSONSource, Map as MLMap } from "maplibre-gl";
import { levelOf, type LngLat } from "../domain.ts";
import type { Plan } from "../plan.ts";
import { routesArrived, streetPath } from "../routes.ts";
import { listView } from "../saved.ts";
import * as S from "../state.ts";
import { ALL, DAY_COLORS, dayToken, walkDay, walkDays } from "../walk.ts";
import { LAYERS } from "./pins.ts";

const SOURCE = "walk";
const CASING = "walk-casing";
const LINE = "walk-line";
const RIDES = "walk-rides";
const BADGES = "walk-badges";
const badgeImage = (d: number) => `walk-badge-${d}`;

type Props = { day: number; on: boolean; mode?: "walk" | "ride"; n?: number; lvl?: string };


export function installPlanLayer(map: MLMap): () => void {
  const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#2563eb";
  const dayColor: ExpressionSpecification = ["match", ["%", ["get", "day"], DAY_COLORS], ...Array.from({ length: DAY_COLORS }, (_, i) => [i, css(dayToken(i))]).flat(), css(dayToken(0))] as unknown as ExpressionSpecification;
  const fade = (on: number, off: number): ExpressionSpecification => ["case", ["get", "on"], on, off];

  const add = () => {
    if (map.getSource(SOURCE)) return;
    const dpr = Math.max(2, Math.ceil(devicePixelRatio));
    for (let i = 0; i < DAY_COLORS; i++) {
      if (map.hasImage(badgeImage(i))) map.removeImage(badgeImage(i));
      map.addImage(badgeImage(i), drawBadge(css(dayToken(i)), dpr), { pixelRatio: dpr });
    }
    map.addSource(SOURCE, { type: "geojson", data: empty() });
    // Under the pins, so a route never covers a place.
    const below = map.getLayer(LAYERS.rest) ? LAYERS.rest : undefined;
    const line = ["==", ["get", "mode"], "walk"] as ExpressionSpecification;
    map.addLayer({ id: CASING, type: "line", source: SOURCE, filter: line, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": css("--route-casing"), "line-width": ["interpolate", ["linear"], ["zoom"], 10, 5, 15, 9], "line-opacity": fade(0.9, 0.25) } }, below);
    map.addLayer({ id: LINE, type: "line", source: SOURCE, filter: line, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": dayColor, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2.5, 15, 5], "line-opacity": fade(0.95, 0.3) } }, below);
    map.addLayer({ id: RIDES, type: "line", source: SOURCE, filter: ["==", ["get", "mode"], "ride"], layout: { "line-cap": "round" }, paint: { "line-color": dayColor, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2, 15, 3], "line-dasharray": [1.5, 2], "line-opacity": fade(0.85, 0.25) } }, below);
    // Badges sit up and to the right of each pin, offset by the pin's size; saved badges take the left.
    const off = (px: number) => ["literal", [px, -px]];
    map.addLayer({
      id: BADGES,
      type: "symbol",
      source: SOURCE,
      filter: ["all", ["==", ["geometry-type"], "Point"], ["get", "on"]],
      layout: {
        "icon-image": ["concat", "walk-badge-", ["to-string", ["%", ["get", "day"], DAY_COLORS]]],
        "icon-offset": ["match", ["get", "lvl"], "must", off(13), "gem", off(11), "top", off(9), off(7)] as unknown as ExpressionSpecification,
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "text-field": ["to-string", ["get", "n"]],
        "text-font": ["Noto Sans Bold"],
        "text-size": 11,
        "text-offset": ["match", ["get", "lvl"], "must", off(13 / 11), "gem", off(1), "top", off(9 / 11), off(7 / 11)] as unknown as ExpressionSpecification,
        "text-allow-overlap": true,
        "text-ignore-placement": true,
        "symbol-sort-key": ["get", "n"],
      },
      paint: { "text-color": css("--on-day") },
    });
    draw();
  };

  const draw = () => {
    const src = map.getSource(SOURCE) as GeoJSONSource | undefined;
    if (!src) return;
    const view = listView.peek();
    const days = view === "plan" || view === "trip" ? walkDays.peek() : [];
    src.setData(days.length ? toFeatures(days, walkDay.peek()) : empty());
  };

  map.on("style.load", add);
  if (map.isStyleLoaded()) add();

  const redraw = effect(() => {
    void walkDays.value;
    void walkDay.value;
    void listView.value;
    void routesArrived.value;
    draw();
  });

  // Opening a trip or walk, or picking a day, frames what's shown above the sheet.
  const frame = effect(() => {
    const days = walkDays.value;
    const i = walkDay.value;
    const view = listView.value;
    if ((view !== "plan" && view !== "trip") || !days.length) return;
    const shown = i === ALL ? days : days[i] ? [days[i]!] : [];
    const pts: LngLat[] = shown.flatMap((p) => [...p.stops.map((s) => s.place), ...(p.start.from ? [p.start.from] : [])]);
    if (!pts.length) return;
    const lons = pts.map((p) => p.lon), lats = pts.map((p) => p.lat);
    const pad = S.mapPadding.peek();
    // Framing a list is a move away from your dot: stop following it, or the next fix pulls the camera back.
    S.geoEvent({ type: "userPanned" });
    // A trip frames above its sheet as it is; a walk above the half sheet its list opens at.
    map.setPadding(S.wide.peek() || view === "trip" ? pad : { ...pad, bottom: S.detentPx("half") + 12 });
    map.fitBounds([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], { padding: view === "trip" ? 28 : 40, maxZoom: 16, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 600 });
  });

  return () => {
    redraw();
    frame();
    map.off("style.load", add);
  };
}

function empty(): FeatureCollection {
  return { type: "FeatureCollection", features: [] };
}

type Pt = [number, number];

function toFeatures(days: readonly Plan[], selected: number): FeatureCollection<Geometry, Props> {
  const features: Feature<Geometry, Props>[] = [];
  days.forEach((plan, day) => {
    const on = selected === ALL || selected === day;
    const from = plan.start.from;
    // Consecutive walks form one run, routed along streets in a single request.
    let run: LngLat[] = from ? [from] : [];
    const flush = () => {
      if (run.length >= 2) {
        const street = streetPath(run);
        const coordinates = street ? street.map((c) => [c[0], c[1]] as Pt) : run.map((p) => [p.lon, p.lat] as Pt);
        features.push({ type: "Feature", geometry: { type: "LineString", coordinates }, properties: { day, on, mode: "walk" } });
      }
    };
    let prev: LngLat | null = from;
    for (const s of plan.stops) {
      if (s.leg?.mode === "ride" && prev) {
        flush();
        features.push({ type: "Feature", geometry: { type: "LineString", coordinates: arc(prev, s.place) }, properties: { day, on, mode: "ride" } });
        run = [s.place];
      } else run.push(s.place);
      prev = s.place;
    }
    flush();
    plan.stops.forEach((s, n) => features.push({ type: "Feature", geometry: { type: "Point", coordinates: [s.place.lon, s.place.lat] }, properties: { day, on, n: n + 1, lvl: levelOf(s.place) } }));
  });
  // Faded days first, so the day in focus draws on top where routes cross.
  features.sort((a, b) => Number(a.properties.on) - Number(b.properties.on));
  return { type: "FeatureCollection", features };
}

/** A gentle arc between two points, bowed to the left of travel by a sixth of its length. */
function arc(a: LngLat, b: LngLat): Pt[] {
  const k = Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  const dx = (b.lon - a.lon) * k, dy = b.lat - a.lat;
  const mx = (a.lon + b.lon) / 2 - (dy / 6) / k, my = (a.lat + b.lat) / 2 + dx / 6;
  return Array.from({ length: 17 }, (_, i) => {
    const t = i / 16, u = 1 - t;
    return [u * u * a.lon + 2 * u * t * mx + t * t * b.lon, u * u * a.lat + 2 * u * t * my + t * t * b.lat];
  });
}

/** A disc in the day's colour with a white ring, for a stop number. */
function drawBadge(color: string, dpr: number): ImageData {
  const size = 20;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * dpr;
  const g = canvas.getContext("2d")!;
  g.scale(dpr, dpr);
  g.shadowColor = "rgba(15,23,42,0.3)";
  g.shadowBlur = 2;
  g.shadowOffsetY = 0.5;
  g.beginPath();
  g.arc(size / 2, size / 2, 9, 0, Math.PI * 2);
  g.fillStyle = "#ffffff";
  g.fill();
  g.shadowColor = "transparent";
  g.beginPath();
  g.arc(size / 2, size / 2, 7.5, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  return g.getImageData(0, 0, canvas.width, canvas.height);
}
