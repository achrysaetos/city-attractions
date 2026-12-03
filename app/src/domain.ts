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
  local?: string;
  lat: number;
  lon: number;
  cat: Category;
  tier: Tier;
  rank: number;
  why?: string;
  wiki?: string;
  web?: string;
  img?: string;
  hours?: string;
  price?: string;
  book?: true;
};

export type City = {
  city: CitySlug;
  name: string;
  center: [number, number];
  bbox: [number, number, number, number];
  places: Place[];
};

export const CITIES = {
  tokyo: {
    name: "Tokyo",
    directions: (p: Place) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=transit`,
  },
  shanghai: {
    name: "Shanghai",
    directions: (p: Place) =>
      `https://uri.amap.com/navigation?to=${p.lon},${p.lat},${encodeURIComponent(p.local ?? p.name)}&mode=bus&coordinate=wgs84&callnative=1`,
  },
} as const;

export type CitySlug = keyof typeof CITIES;

export const isCity = (s: string): s is CitySlug => Object.hasOwn(CITIES, s);

export type Route = { city: CitySlug; place: string | null };

export function parseRoute(hash: string, fallback: CitySlug): Route {
  const [city = "", place = ""] = decodeURIComponent(hash.replace(/^#/, "")).split("/");
  return isCity(city) ? { city, place: place || null } : { city: fallback, place: null };
}

export const formatRoute = (r: Route) => `#${r.city}${r.place ? `/${r.place}` : ""}`;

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

export const PHOTO_WIDTHS = { thumb: 120, card: 500 } as const;

export function photo(img: string, width: number): { src: string; page: string } {
  const name = img.slice(img.lastIndexOf("/") + 1);
  const file = encodeURIComponent(name);
  return {
    src: `https://upload.wikimedia.org/wikipedia/commons/thumb/${img.slice(0, -name.length)}${file}/${width}px-${file}`,
    page: `https://commons.wikimedia.org/wiki/File:${file}`,
  };
}

export function fold(s: string): string {
  return s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

type Entry = { place: Place; name: string; words: string[]; local: string };

export type SearchIndex = Entry[];

export function indexPlaces(places: Place[]): SearchIndex {
  return places.map((place) => ({
    place,
    name: fold(place.name),
    words: place.name.split(/[^\p{L}\p{N}\p{M}]+/u).map(fold).filter(Boolean),
    local: fold(place.local ?? ""),
  }));
}

function matchQuality(e: Entry, q: string): number {
  if (e.name.startsWith(q) || e.local.startsWith(q)) return 0;
  if (e.words.some((w) => w.startsWith(q))) return 1;
  if (e.name.includes(q) || e.local.includes(q)) return 2;
  return -1;
}

export function search(index: SearchIndex, query: string, limit = 8): Place[] {
  const q = fold(query);
  const minLength = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(q) ? 1 : 2;
  if (q.length < minLength) return [];
  return index
    .map((e) => ({ e, quality: matchQuality(e, q) }))
    .filter((m) => m.quality >= 0)
    .sort((a, b) => a.quality - b.quality || a.e.place.rank - b.e.place.rank)
    .slice(0, limit)
    .map((m) => m.e.place);
}

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  return 6371 * Math.hypot(dLat, dLon);
}

export function formatDistance(km: number): string {
  if (km < 1) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

export function nearby(places: Place[], from: Place, limit = 4, radiusKm = 1.2): { place: Place; km: number }[] {
  return places
    .filter((p) => p.id !== from.id)
    .map((place) => ({ place, km: distanceKm(from, place) }))
    .filter((n) => n.km <= radiusKm && n.km > 0.03)
    .sort((a, b) => a.place.rank - b.place.rank)
    .slice(0, limit)
    .sort((a, b) => a.km - b.km);
}
