/** The walking plan on the map (the selected day of a longer trip): a dotted line through the stops and a numbered disc on each, framed on open. */
import { effect } from "@preact/signals";
import type { FeatureCollection, Geometry } from "geojson";
import type { Map as MLMap, GeoJSONSource } from "maplibre-gl";
import { listView } from "../saved.ts";
import * as S from "../state.ts";
import { walk } from "../walk.ts";

const SOURCE = "walk";
const LINE = "walk-line";
const RIDES = "walk-rides";
const DISCS = "walk-stops";
const NUMBERS = "walk-numbers";

export function installPlanLayer(map: MLMap): () => void {
  const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  const add = () => {
    if (map.getSource(SOURCE)) return;
    map.addSource(SOURCE, { type: "geojson", data: empty() });
    map.addLayer({ id: RIDES, type: "line", source: SOURCE, filter: ["==", ["get", "mode"], "ride"], paint: { "line-color": css("--accent", "#c2410c"), "line-width": 2, "line-dasharray": [3, 2], "line-opacity": 0.55 } });
    map.addLayer({ id: LINE, type: "line", source: SOURCE, filter: ["==", ["get", "mode"], "walk"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": css("--accent", "#c2410c"), "line-width": 3.5, "line-dasharray": [0.1, 1.8], "line-opacity": 0.9 } });
    map.addLayer({ id: DISCS, type: "circle", source: SOURCE, filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 11, "circle-color": css("--accent", "#c2410c"), "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 } });
    map.addLayer({ id: NUMBERS, type: "symbol", source: SOURCE, filter: ["==", ["geometry-type"], "Point"], layout: { "text-field": ["to-string", ["get", "n"]], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": "#ffffff" } });
    draw();
  };

  const draw = () => {
    const src = map.getSource(SOURCE) as GeoJSONSource | undefined;
    if (!src) return;
    const plan = walk.peek();
    const on = listView.peek() === "plan" && !!plan;
    src.setData(on ? toFeatures() : empty());
  };

  map.on("style.load", add);
  if (map.isStyleLoaded()) add();

  const redraw = effect(() => {
    void walk.value;
    void listView.value;
    draw();
  });

  // Entering the plan frames the whole walk above the sheet.
  const frame = effect(() => {
    const plan = walk.value;
    if (listView.value !== "plan" || !plan?.stops.length) return;
    const pts = plan.stops.map((s) => [s.place.lon, s.place.lat] as [number, number]);
    const from = plan.start.from;
    if (from) pts.push([from.lon, from.lat]);
    const lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
    const pad = S.mapPadding.peek();
    // Framing a list is a move away from your dot: stop following it, or the next fix pulls the camera back.
    S.geoEvent({ type: "userPanned" });
    map.setPadding(S.wide.peek() ? pad : { ...pad, bottom: S.detentPx("half") + 12 });
    map.fitBounds([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], { padding: 40, maxZoom: 16, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 600 });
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

function toFeatures(): FeatureCollection<Geometry, { n?: number; mode?: string }> {
  const plan = walk.peek()!;
  const from = plan.start.from;
  let prev: [number, number] | null = from ? [from.lon, from.lat] : null;
  const legs = plan.stops.flatMap((s) => {
    const here: [number, number] = [s.place.lon, s.place.lat];
    const leg = prev && s.leg ? [{ type: "Feature" as const, geometry: { type: "LineString" as const, coordinates: [prev, here] }, properties: { mode: s.leg.mode } }] : [];
    prev = here;
    return leg;
  });
  return {
    type: "FeatureCollection",
    features: [...legs, ...plan.stops.map((s, i) => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [s.place.lon, s.place.lat] }, properties: { n: i + 1 } }))],
  };
}
