import type { FeatureCollection, Point } from "geojson";
import type { ExpressionSpecification, FilterSpecification, SymbolLayerSpecification } from "maplibre-gl";
import { CATEGORIES, TIERS, type Category, type Place, type Tier } from "../domain.ts";
import { toExpression, type Filters } from "../filters.ts";
import { GLYPHS, type Glyph } from "../glyphs.ts";

export const SOURCE = "places";

/** MapLibre places the top layer first. Must-see pins are always placed; their names come next and
 *  avoid every must-see pin; then gems and spots collide by rank, each carrying its own name with
 *  text-optional. So a name only ever appears beside its own pin and yields before its pin does.
 *  Measured against one bottom label layer, which mostly showed names whose pins had lost the collision. */
export const LAYERS = { rest: "place-pins", mustLabels: "place-labels-must", must: "place-pins-must", selected: "place-selected-space" } as const;
export type LayerId = (typeof LAYERS)[keyof typeof LAYERS];
export const TAP_LAYERS: readonly LayerId[] = [LAYERS.must, LAYERS.mustLabels, LAYERS.rest];

export type PinImageId = `pin|${Glyph}|${Category}|${Tier}`;
export type PinProps = { id: string; name: string; label: string; cat: Category; tier: Tier; rank: number; pin: PinImageId };

export function toFeatures(places: readonly Place[]): FeatureCollection<Point, PinProps> {
  return {
    type: "FeatureCollection",
    features: places.map((p) => ({
      type: "Feature",
      id: p.rank,
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      properties: { id: p.id, name: p.name, label: shortLabel(p.name), cat: p.cat, tier: p.tier, rank: p.rank, pin: `pin|${p.glyph}|${p.cat}|${p.tier}` },
    })),
  };
}

const LABEL_MAX = 26;

/** Map names stay within two lines: long names are cut at a word and end in an ellipsis. */
export function shortLabel(name: string): string {
  if (name.length <= LABEL_MAX) return name;
  const cut = name.slice(0, LABEL_MAX);
  const space = cut.lastIndexOf(" ");
  return `${(space > LABEL_MAX / 2 ? cut.slice(0, space) : cut).replace(/[\s,(:-]+$/, "")}…`;
}

export function parsePinImageId(id: string): { glyph: Glyph; cat: Category; tier: Tier } | null {
  const [kind, glyph, cat, tier] = id.split("|");
  if (kind !== "pin" || !glyph || !(glyph in GLYPHS) || !cat || !(cat in CATEGORIES) || !tier || !(tier in TIERS)) return null;
  return { glyph: glyph as Glyph, cat: cat as Category, tier: tier as Tier };
}

const tierIs = (t: Tier): ExpressionSpecification => ["==", ["get", "tier"], t];

/** Gems outrank spots four to one, so curated finds reach the first screen instead of losing every collision to popular spots. */
const SORT_KEY: ExpressionSpecification = ["case", tierIs("gem"), ["/", ["get", "rank"], 4], ["get", "rank"]];

export function layerFilter(layer: LayerId, f: Filters, selectedId: string | null): FilterSpecification {
  if (layer === LAYERS.selected) return ["==", ["get", "id"], selectedId ?? ""];
  return ["all", toExpression(f), ["!=", ["get", "id"], selectedId ?? ""], layer !== LAYERS.rest ? tierIs("icon") : ["!=", ["get", "tier"], "icon"]];
}

const labelColor = (dark: boolean): ExpressionSpecification =>
  ["match", ["get", "cat"], ...Object.entries(CATEGORIES).flatMap(([k, v]) => [k, dark ? lighten(v.color, 0.55) : darken(v.color, 0.35)]), dark ? "#e7e5e4" : "#1f2937"] as unknown as ExpressionSpecification;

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

const restDisc: ExpressionSpecification = ["case", tierIs("gem"), TIERS.gem.disc, TIERS.spot.disc];

/** Gem names from z12, spot names from z13; one zoom sooner when a filter has thinned the map. */
export function restText(f: Filters): ExpressionSpecification {
  const z = f.gemsOnly || f.cats !== "all" ? 11 : 12;
  return ["step", ["zoom"], "", z, ["case", tierIs("gem"), ["get", "label"], ""], z + 1, ["get", "label"]];
}

export function layerSpecs(f: Filters, selectedId: string | null, dark: boolean): SymbolLayerSpecification[] {
  const base = (id: LayerId) => ({ id, type: "symbol" as const, source: SOURCE, filter: layerFilter(id, f, selectedId) });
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
    paint: textPaint(dark),
  };
  const mustLabels: SymbolLayerSpecification = {
    ...base(LAYERS.mustLabels),
    // A separate layer collides with its own pin, so the name sits clear of the disc and its shadow padding.
    layout: { ...textCommon(13, TIERS.icon.disc), "text-radial-offset": ["interpolate", ["linear"], ["zoom"], 10, 1.55, 13, 1.8], "text-variable-anchor": ["top", "bottom", "right", "left", "top-right", "bottom-right", "top-left", "bottom-left"], "text-size": ["interpolate", ["linear"], ["zoom"], 10, 12, 13, 13], "symbol-sort-key": ["get", "rank"] },
    paint: { ...textPaint(dark), "text-halo-width": 2 },
  };
  const must: SymbolLayerSpecification = {
    ...base(LAYERS.must),
    // Smaller at city scale, where must-sees in one district (the Bund, Ueno) would otherwise stack into a blob,
    // but never below the gems around them.
    layout: { "icon-image": ["get", "pin"], "icon-allow-overlap": true, "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.84, 13, 1], "symbol-sort-key": ["-", 0, ["get", "rank"]] },
  };
  // Invisible, on top so it is placed first: clears other names out from under the selected marker,
  // a DOM element the collision engine can't see. Sized to its tall pin and the name below it.
  const selected: SymbolLayerSpecification = {
    id: LAYERS.selected,
    type: "symbol",
    source: SOURCE,
    filter: layerFilter(LAYERS.selected, f, selectedId),
    layout: {
      "icon-image": ["get", "pin"],
      "icon-size": 1.7,
      "icon-anchor": "bottom",
      "icon-allow-overlap": true,
      "text-field": ["get", "label"],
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

/** Disc in the category colour with a white ring (gold plus a spark for gems), white Maki glyph,
 *  soft shadow. Drawn at device pixel ratio on first use, so only pairs on screen are rasterised. */
export function drawPin(glyph: Glyph, cat: Category, tier: Tier, dpr: number): { image: ImageData; pixelRatio: number } {
  const d = TIERS[tier].disc;
  const pad = tier === "gem" ? 5 : 3;
  const size = d + pad * 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.ceil(size * dpr);
  const g = canvas.getContext("2d")!;
  g.scale(dpr, dpr);
  const c = size / 2, r = d / 2;
  g.shadowColor = "rgba(15,23,42,0.32)";
  g.shadowBlur = tier === "icon" ? 4 : 2.5;
  g.shadowOffsetY = 1;
  g.beginPath();
  g.arc(c, c, r, 0, Math.PI * 2);
  g.fillStyle = tier === "gem" ? "#f2b705" : "#ffffff";
  g.fill();
  g.shadowColor = "transparent";
  g.beginPath();
  g.arc(c, c, r - (tier === "icon" ? 2.5 : 2), 0, Math.PI * 2);
  g.fillStyle = CATEGORIES[cat].color;
  g.fill();
  const gs = d * (tier === "icon" ? 0.56 : 0.54);
  g.save();
  g.translate(c - gs / 2, c - gs / 2);
  g.scale(gs / 15, gs / 15);
  g.fillStyle = "#ffffff";
  g.fill(new Path2D(GLYPHS[glyph]));
  g.restore();
  if (tier === "gem") drawSpark(g, c + r * 0.72, c - r * 0.72, 4.6);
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

export function darken(hex: string, amount: number): string {
  return mix(hex, 0, amount);
}

export function lighten(hex: string, amount: number): string {
  return mix(hex, 255, amount);
}

function mix(hex: string, toward: number, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => {
    const c = (n >> s) & 255;
    return Math.round(c + (toward - c) * amount).toString(16).padStart(2, "0");
  };
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}
