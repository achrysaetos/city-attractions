import type { FeatureCollection, Point } from "geojson";
import type { ExpressionSpecification, FilterSpecification, SymbolLayerSpecification } from "maplibre-gl";
import { LEVELS, levelOf, type Category, type Level, type Place, type Tier } from "../domain.ts";
import { toExpression, type Filters } from "../filters.ts";
import { GLYPHS, type Glyph } from "../glyphs.ts";

export const SOURCE = "places";
/** The selected place alone. Selecting swaps this one-feature source and a feature state, so the
 *  2,000-pin source is never laid out again; changing its filters re-laid out every visible tile
 *  and made a card take ~450 ms to open at 4x CPU throttle. */
export const SELECTED_SOURCE = "place-selected";

/** Paint for the place layers: the selected place's own pin and name step aside for its marker. */
export const HIDE_SELECTED: ExpressionSpecification = ["case", ["boolean", ["feature-state", "selected"], false], 0, 1];

/** MapLibre places the top layer first. Must-see pins are always placed; their names come next and
 *  avoid every must-see pin; then gems and spots collide by rank, each carrying its own name with
 *  text-optional. So a name only ever appears beside its own pin and yields before its pin does.
 *  Measured against one bottom label layer, which mostly showed names whose pins had lost the collision. */
export const LAYERS = { rest: "place-pins", mustLabels: "place-labels-must", must: "place-pins-must", selected: "place-selected-space" } as const;
export type LayerId = (typeof LAYERS)[keyof typeof LAYERS];
export const TAP_LAYERS: readonly LayerId[] = [LAYERS.must, LAYERS.mustLabels, LAYERS.rest];

export type PinImageId = `pin|${Glyph}|${Level}`;
export type PinProps = { id: string; name: string; label: string; cat: Category; tier: Tier; lvl: Level; rank: number; pin: PinImageId; crowd: number };

export function toFeatures(places: readonly Place[]): FeatureCollection<Point, PinProps> {
  const crowd = crowdZooms(places);
  return {
    type: "FeatureCollection",
    features: places.map((p) => ({
      type: "Feature",
      id: p.rank,
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      properties: { id: p.id, name: p.name, label: shortLabel(p.name), cat: p.cat, tier: p.tier, lvl: levelOf(p), rank: p.rank, pin: `pin|${p.glyph}|${levelOf(p)}`, crowd: crowd.get(p.id) ?? 0 },
    })),
  };
}

/** Centres closer than this, in pixels, read as one blob of discs. */
const CROWD_PX = 24;

/** For each must-see, the zoom below which it would sit on a better-ranked must-see. Must-sees always
 *  show, so below that zoom it is drawn small instead of piling onto its neighbour. */
export function crowdZooms(places: readonly Place[]): Map<string, number> {
  const must = places.filter((p) => p.tier === "icon").sort((a, b) => a.rank - b.rank);
  const out = new Map<string, number>();
  must.forEach((p, i) => {
    let nearest = Infinity;
    for (let j = 0; j < i; j++) nearest = Math.min(nearest, metres(p, must[j]!));
    if (nearest === Infinity) return;
    const metresPerPxZ0 = (40075016.686 * Math.cos((p.lat * Math.PI) / 180)) / 512;
    out.set(p.id, Math.log2((CROWD_PX * metresPerPxZ0) / Math.max(1, nearest)));
  });
  return out;
}

function metres(a: Place, b: Place): number {
  const k = Math.PI / 180;
  const x = (b.lon - a.lon) * k * Math.cos(((a.lat + b.lat) / 2) * k);
  const y = (b.lat - a.lat) * k;
  return Math.hypot(x, y) * 6371008.8;
}

/** Map names: parenthetical asides dropped, and long names cut at a word with an ellipsis. Pin names
 *  stay short to leave room for pins; the selected place's name below its marker can run longer. */
export function shortLabel(full: string, max = 30): string {
  const name = full.length > 20 ? full.replace(/\s*\([^)]*\)/g, "") || full : full;
  if (name.length <= max) return name;
  const cut = name.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,(:-]+$/, "")}…`;
}

export function parsePinImageId(id: string): { glyph: Glyph; level: Level } | null {
  const [kind, glyph, level] = id.split("|");
  if (kind !== "pin" || !glyph || !(glyph in GLYPHS) || !level || !(level in LEVELS)) return null;
  return { glyph: glyph as Glyph, level: level as Level };
}

const tierIs = (t: Tier): ExpressionSpecification => ["==", ["get", "tier"], t];

/** Gems outrank spots four to one, so curated finds reach the first screen instead of losing every collision to popular spots. */
const SORT_KEY: ExpressionSpecification = ["case", tierIs("gem"), ["/", ["get", "rank"], 4], ["get", "rank"]];

export type FilteredLayerId = Exclude<LayerId, typeof LAYERS.selected>;
export const FILTERED_LAYERS: readonly FilteredLayerId[] = [LAYERS.rest, LAYERS.mustLabels, LAYERS.must];

export function layerFilter(layer: FilteredLayerId, f: Filters): FilterSpecification {
  return ["all", toExpression(f), layer !== LAYERS.rest ? tierIs("icon") : ["!=", ["get", "tier"], "icon"]];
}

/** Names take their pin's value colour, so a must-see's name reads as one before its pin is found. */
const labelColor = (dark: boolean): ExpressionSpecification =>
  ["match", ["get", "lvl"], ...Object.entries(LEVELS).flatMap(([k, v]) => [k, dark ? v.darkInk : v.ink]), dark ? "#e7e5e4" : "#1f2937"] as unknown as ExpressionSpecification;

const textCommon = (size: number | ExpressionSpecification, discPx: number | ExpressionSpecification) =>
  ({
    "text-field": ["get", "label"],
    "text-font": ["Noto Sans Bold"],
    "text-size": size,
    "text-max-width": 9,
    "text-line-height": 1.1,
    "text-variable-anchor": ["top", "bottom", "right", "left"],
    "text-radial-offset": typeof discPx === "number" ? discPx / 2 / 12 + 0.15 : ["+", ["/", ["/", discPx, 2], 12], 0.15],
    "text-justify": "auto",
    "text-padding": 2,
  }) satisfies SymbolLayerSpecification["layout"];

const textPaint = (dark: boolean) =>
  ({ "text-color": labelColor(dark), "text-halo-color": dark ? "rgba(18,17,16,0.92)" : "rgba(255,255,255,0.95)", "text-halo-width": 1.6, "text-halo-blur": 0.4 }) satisfies SymbolLayerSpecification["paint"];

const restDisc: ExpressionSpecification = ["match", ["get", "lvl"], "gem", LEVELS.gem.disc, "top", LEVELS.top.disc, LEVELS.more.disc];

/** Gem names from z12, the rest from z13; one zoom sooner when a filter has thinned the map, and every
 *  name at once when the map shows only a trip's few dozen places. */
export function restText(f: Filters): ExpressionSpecification {
  if (f.only) return ["get", "label"];
  const z = f.gemsOnly || f.cats !== "all" ? 11 : 12;
  return ["step", ["zoom"], "", z, ["case", tierIs("gem"), ["get", "label"], ""], z + 1, ["get", "label"]];
}

/** Full size from z13, 0.84 at z10, and a small dot wherever the pin would sit on a better must-see. */
const mustSize = [
  "step",
  ["zoom"],
  ["case", [">", ["get", "crowd"], 8], 0.45, 0.84],
  ...Array.from({ length: 21 }, (_, i) => 8 + (i + 1) * 0.5).flatMap((z) => [z, ["case", [">", ["get", "crowd"], z], 0.45, Math.min(1, 0.84 + Math.max(0, z - 10) * (0.16 / 3))]]),
] as unknown as ExpressionSpecification;

export function layerSpecs(f: Filters, dark: boolean): SymbolLayerSpecification[] {
  const base = (id: FilteredLayerId) => ({ id, type: "symbol" as const, source: SOURCE, filter: layerFilter(id, f) });
  const rest: SymbolLayerSpecification = {
    ...base(LAYERS.rest),
    layout: {
      "icon-image": ["get", "pin"],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.8, 13, 1],
      "icon-padding": 3,
      "symbol-sort-key": SORT_KEY,
      ...textCommon(["case", tierIs("gem"), 12, 11.5], restDisc),
      "text-field": restText(f),
      "text-optional": true,
    },
    paint: { ...textPaint(dark), "icon-opacity": HIDE_SELECTED, "text-opacity": HIDE_SELECTED },
  };
  const mustLabels: SymbolLayerSpecification = {
    ...base(LAYERS.mustLabels),
    // A separate layer collides with its own pin, so the name sits clear of the disc and its shadow padding.
    layout: { ...textCommon(13, LEVELS.must.disc), "text-radial-offset": ["interpolate", ["linear"], ["zoom"], 10, 1.55, 13, 1.8], "text-variable-anchor": ["top", "bottom", "right", "left", "top-right", "bottom-right", "top-left", "bottom-left"], "text-size": ["interpolate", ["linear"], ["zoom"], 10, 12, 13, 13], "symbol-sort-key": ["get", "rank"] },
    paint: { ...textPaint(dark), "text-halo-width": 2, "text-opacity": HIDE_SELECTED },
  };
  const must: SymbolLayerSpecification = {
    ...base(LAYERS.must),
    // Smaller at city scale, where must-sees in one district (the Bund, Ueno) would otherwise stack into a blob,
    // but never below the gems around them.
    layout: { "icon-image": ["get", "pin"], "icon-allow-overlap": true, "icon-size": mustSize, "symbol-sort-key": ["-", 0, ["get", "rank"]] },
    paint: { "icon-opacity": HIDE_SELECTED },
  };
  // Invisible, on top so it is placed first: clears other names out from under the selected marker,
  // a DOM element the collision engine can't see. Sized to its tall pin and the name below it.
  const selected: SymbolLayerSpecification = {
    id: LAYERS.selected,
    type: "symbol",
    source: SELECTED_SOURCE,
    layout: {
      "icon-image": ["get", "pin"],
      "icon-size": 1.7,
      "icon-anchor": "bottom",
      "icon-allow-overlap": true,
      "text-field": ["get", "name"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 14,
      "text-max-width": 12,
      "text-anchor": "top",
      "text-offset": [0, 0.3],
      "text-padding": 10,
      "text-allow-overlap": true,
    },
    paint: { "icon-opacity": 0, "text-opacity": 0 },
  };
  return [rest, mustLabels, must, selected];
}

/** Disc in the value colour with a ring (gold plus a spark for gems), white Maki glyph, soft shadow;
 *  the lowest level is a plain dot. Drawn at device pixel ratio on first use, so only pins on screen are rasterised. */
export function drawPin(glyph: Glyph, level: Level, dpr: number): { image: ImageData; pixelRatio: number } {
  const v = LEVELS[level];
  const d = v.disc;
  const pad = level === "gem" ? 5 : 3;
  const size = d + pad * 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.ceil(size * dpr);
  const g = canvas.getContext("2d")!;
  g.scale(dpr, dpr);
  const c = size / 2, r = d / 2;
  g.shadowColor = "rgba(15,23,42,0.32)";
  g.shadowBlur = level === "must" ? 4 : 2.5;
  g.shadowOffsetY = 1;
  g.beginPath();
  g.arc(c, c, r, 0, Math.PI * 2);
  g.fillStyle = v.ring;
  g.fill();
  g.shadowColor = "transparent";
  g.beginPath();
  g.arc(c, c, r - (level === "must" ? 2.5 : level === "more" ? 1.75 : 2), 0, Math.PI * 2);
  g.fillStyle = v.fill;
  g.fill();
  if (level !== "more") {
    const gs = d * (level === "must" ? 0.56 : 0.54);
    g.save();
    g.translate(c - gs / 2, c - gs / 2);
    g.scale(gs / 15, gs / 15);
    g.fillStyle = "#ffffff";
    g.fill(new Path2D(GLYPHS[glyph]));
    g.restore();
  }
  if (level === "gem") drawSpark(g, c + r * 0.72, c - r * 0.72, 5);
  return { image: g.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: dpr };
}

function drawSpark(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.38;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.lineJoin = "round";
  g.lineWidth = 1.6;
  g.strokeStyle = "#ffffff";
  g.stroke();
  g.fillStyle = "#e0a100";
  g.fill();
}
