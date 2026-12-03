/**
 * Saved places always show on the map, whatever the filters and however crowded the view, each with a
 * bookmark badge. Drawn as two layers above the place pins, over the controller's "places" source.
 */
import { effect } from "@preact/signals";
import type { ExpressionSpecification, FilterSpecification, Map as MLMap } from "maplibre-gl";
import { listView, savedIds, sharedList } from "../saved.ts";
import * as S from "../state.ts";
import { HIDE_SELECTED, SOURCE } from "./pins.ts";

const PINS = "saved-pins";
const BADGES = "saved-badges";
const BADGE = "saved-badge";

const tier = (t: string): ExpressionSpecification => ["==", ["get", "tier"], t];

function filter(ids: readonly string[]): FilterSpecification {
  return ["in", ["get", "id"], ["literal", [...ids]]];
}

export function installSavedLayer(map: MLMap): () => void {
  const add = () => {
    if (!map.getSource(SOURCE)) return;
    if (!map.hasImage(BADGE)) {
      const { image, pixelRatio } = drawBadge(Math.max(2, Math.ceil(devicePixelRatio)));
      map.addImage(BADGE, image, { pixelRatio });
    }
    const f = filter(savedIds.peek());
    if (!map.getLayer(PINS))
      map.addLayer({ id: PINS, type: "symbol", source: SOURCE, filter: f, layout: { "icon-image": ["get", "pin"], "icon-allow-overlap": true, "icon-ignore-placement": true, "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.84, 13, 1], "symbol-sort-key": ["get", "rank"] }, paint: { "icon-opacity": HIDE_SELECTED } });
    if (!map.getLayer(BADGES))
      map.addLayer({
        id: BADGES,
        type: "symbol",
        source: SOURCE,
        filter: f,
        layout: {
          "icon-image": BADGE,
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "icon-offset": ["case", tier("icon"), ["literal", [-12, -12]], tier("gem"), ["literal", [-9, -9]], ["literal", [-8, -8]]],
        },
        paint: { "icon-opacity": HIDE_SELECTED },
      });
  };
  map.on("style.load", add);
  if (map.isStyleLoaded()) add();
  const stop = effect(() => {
    const f = filter(savedIds.value);
    void S.data.value;
    if (!map.getLayer(PINS)) add();
    for (const id of [PINS, BADGES]) if (map.getLayer(id)) map.setFilter(id, f);
  });
  // Opening the saved or a shared list frames its places, so the list and the map show the same set.
  const frame = effect(() => {
    const view = listView.value;
    if (view !== "saved" && view !== "shared") return;
    const d = S.data.value;
    const ids = view === "saved" ? savedIds.peek() : (sharedList.peek()?.ids ?? []);
    const pts = ids.flatMap((id) => {
      const p = d?.byId.get(id);
      return p ? [[p.lon, p.lat] as [number, number]] : [];
    });
    if (!pts.length) return;
    const pad = S.mapPadding.peek();
    const lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
    // fitBounds pads on top of the map's own padding, which the place camera leaves set to the sheet.
    // Framing a list is a move away from your dot: stop following it, or the next fix pulls the camera back.
    S.geoEvent({ type: "userPanned" });
    map.setPadding(S.wide.peek() ? pad : { ...pad, bottom: S.detentPx("half") + 12 });
    map.fitBounds([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], { padding: 36, maxZoom: 15, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 600 });
  });
  return () => {
    stop();
    frame();
    map.off("style.load", add);
  };
}

/** A small accent disc with a white ring and a white bookmark, matching the Save button. */
function drawBadge(dpr: number): { image: ImageData; pixelRatio: number } {
  const size = 16;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * dpr;
  const g = canvas.getContext("2d")!;
  g.scale(dpr, dpr);
  g.shadowColor = "rgba(15,23,42,0.3)";
  g.shadowBlur = 2;
  g.beginPath();
  g.arc(8, 8, 7.5, 0, Math.PI * 2);
  g.fillStyle = "#ffffff";
  g.fill();
  g.shadowColor = "transparent";
  g.beginPath();
  g.arc(8, 8, 6, 0, Math.PI * 2);
  g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#c2410c";
  g.fill();
  g.beginPath();
  g.moveTo(5.6, 4.6);
  g.lineTo(10.4, 4.6);
  g.lineTo(10.4, 11.4);
  g.lineTo(8, 9.6);
  g.lineTo(5.6, 11.4);
  g.closePath();
  g.fillStyle = "#ffffff";
  g.fill();
  return { image: g.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: dpr };
}
