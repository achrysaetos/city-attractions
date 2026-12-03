export const CATEGORIES = {
  religious: { label: "Temples & shrines", color: "#c2410c" },
  museum: { label: "Museums", color: "#7c3aed" },
  nature: { label: "Parks & gardens", color: "#15803d" },
  view: { label: "Views", color: "#0369a1" },
  historic: { label: "History", color: "#92400e" },
  architecture: { label: "Architecture", color: "#475569" },
  neighborhood: { label: "Streets & markets", color: "#be185d" },
  entertainment: { label: "Fun", color: "#ca8a04" },
  sight: { label: "Sights", color: "#0f766e" },
} as const;

export type Category = keyof typeof CATEGORIES;

export const TIERS = {
  icon: { label: "Must-see", radius: 9 },
  gem: { label: "Hidden gem", radius: 7 },
  spot: { label: "Worth a look", radius: 5 },
} as const;

export type Tier = keyof typeof TIERS;

export type Place = {
  id: string;
  name: string;
  local: string | null;
  lat: number;
  lon: number;
  cat: Category;
  tier: Tier;
  rank: number;
  score: number;
  why: string | null;
  whySrc?: { name: string; url: string };
  wiki: string | null;
  img: string | null;
  photo?: { src: string; by: string | null; license: string; url: string; w: number; h: number };
  hours?: string;
  fee?: string;
  hoursAsOf?: string;
  feeAsOf?: string;
  web?: string;
  station?: { name: string; local: string | null; lines: string[]; walk: number };
  heritage?: string;
  since?: string;
  best?: string;
  visit?: string;
  tip?: string;
};

export type City = {
  city: CitySlug;
  name: string;
  center: [number, number];
  bbox: [number, number, number, number];
  places: Place[];
};

export const CITIES = {
  tokyo: { name: "Tokyo", directions: (p: Place) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}` },
  shanghai: {
    name: "Shanghai",
    directions: (p: Place) =>
      `https://uri.amap.com/marker?position=${p.lon},${p.lat}&name=${encodeURIComponent(p.local ?? p.name)}&coordinate=wgs84&callnative=1`,
  },
} as const;

export type CitySlug = keyof typeof CITIES;

export type Filter = { cats: Set<Category>; gemsOnly: boolean };

export function rankLimit(zoom: number): number {
  if (zoom < 10) return 15;
  if (zoom < 11) return 40;
  if (zoom < 12) return 90;
  if (zoom < 13) return 200;
  if (zoom < 14) return 450;
  return Infinity;
}

export function visible(p: Place, zoom: number, f: Filter): boolean {
  if (!f.cats.has(p.cat)) return false;
  if (f.gemsOnly) return p.tier === "gem" && p.rank <= rankLimit(zoom) * 4;
  return p.tier === "icon" || p.rank <= rankLimit(zoom);
}
