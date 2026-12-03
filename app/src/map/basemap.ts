import type { Map as MLMap } from "maplibre-gl";

export const basemapStyle = (dark: boolean) => `https://tiles.openfreemap.org/styles/${dark ? "dark" : "positron"}`;

/** Paint overrides by layer id, shared by positron and dark, whose layer ids mostly agree. The stock
 *  styles are greyscale; parks and water in quiet colour make the city legible at a glance without
 *  competing with the pins. */
type Role = "land" | "park" | "wood" | "water" | "building" | "minor" | "major" | "casing" | "rail";

const ROLES: readonly [RegExp, Role, string][] = [
  [/^background$/, "land", "background-color"],
  [/^(park|landuse_park)$/, "park", "fill-color"],
  [/^landcover_wood$/, "wood", "fill-color"],
  [/^water$/, "water", "fill-color"],
  [/^waterway$/, "water", "line-color"],
  [/^building$/, "building", "fill-color"],
  [/^(road_area_pier)$/, "land", "fill-color"],
  [/^(road_pier)$/, "land", "line-color"],
  [/^highway_(minor|path)$/, "minor", "line-color"],
  [/^(tunnel_|bridge_)?highway_(major|motorway)(_bridge)?_inner$/, "major", "line-color"],
  [/casing$/, "casing", "line-color"],
  [/^railway(_transit|_service|_minor)?$/, "rail", "line-color"],
];

const PALETTE: Record<"light" | "dark", Record<Role, string>> = {
  light: {
    land: "#f6f4ef",
    park: "#d9ebcf",
    wood: "#d3e6c8",
    water: "#b4d5ee",
    building: "#ebe7df",
    minor: "#ffffff",
    major: "#ffffff",
    casing: "#e0dbd1",
    rail: "#dcd7ce",
  },
  dark: {
    land: "#1b1a19",
    park: "#22341f",
    wood: "#1f301c",
    water: "#132536",
    building: "#262422",
    minor: "#2f2d2a",
    major: "#3b3834",
    casing: "#232120",
    rail: "#34312d",
  },
};

export function tuneBasemap(map: MLMap, dark: boolean): void {
  const colours = PALETTE[dark ? "dark" : "light"];
  for (const layer of map.getStyle().layers ?? []) {
    const hit = ROLES.find(([re]) => re.test(layer.id));
    if (!hit) continue;
    const [, role, prop] = hit;
    map.setPaintProperty(layer.id, prop, colours[role]);
    // The dark style draws woods as a grey hatch at 40% from z13, which hides the colour; draw them flat as positron does.
    if (role === "wood") {
      map.setPaintProperty(layer.id, "fill-pattern", undefined);
      map.setPaintProperty(layer.id, "fill-opacity", ["interpolate", ["linear"], ["zoom"], 8, 0, 12, 1]);
    }
    if (role === "building" && layer.type === "fill") map.setPaintProperty(layer.id, "fill-outline-color", colours.casing);
  }
}
