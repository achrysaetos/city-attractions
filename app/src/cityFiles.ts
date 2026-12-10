/**
 * Each generated city file is served as two: the pins file carries what the first view reads (pins,
 * list rows, search, filters), and the details file carries the rest for the place card. `aka` is in
 * the pins file even though no pin draws it: without it search could not find a place by an alias
 * until the details file arrived. Tokyo's pins grow 71.1 -> 89.6 KB gzip in dist (measured
 * 2026-12-09); Shanghai +9.0 KB, Kyoto +6.7 KB. The split runs at build time (vite.config.ts), so public/data
 * stays one file per city.
 */
export const PIN_FIELDS = ["id", "name", "local", "aka", "lat", "lon", "cat", "tier", "rank", "img"] as const;

type Row = Record<string, unknown>;

export const pinsPath = (slug: string) => `/data/${slug}.pins.json`;
export const detailsPath = (slug: string) => `/data/${slug}.details.json`;

export function splitCity(json: Row): { pins: Row; details: Record<string, Row> } {
  const rows = Array.isArray(json.places) ? (json.places as Row[]) : [];
  const keep = new Set<string>(PIN_FIELDS);
  const details: Record<string, Row> = {};
  const places = rows.map((r) => {
    const pin: Row = {}, rest: Row = {};
    for (const [k, v] of Object.entries(r)) (keep.has(k) ? pin : rest)[k] = v;
    if (typeof r.id === "string" && Object.keys(rest).length) details[r.id] = rest;
    return pin;
  });
  return { pins: { ...json, places }, details };
}
