import type { Place } from "./domain";

export type CityEntry = {
  slug: string;
  name: string;
  center: [number, number];
  bbox: [number, number, number, number];
  count: number;
  directions: string;
};

export async function loadCities(): Promise<CityEntry[]> {
  const res = await fetch("/data/cities.json");
  if (!res.ok) throw new Error(`city index: HTTP ${res.status}`);
  return res.json();
}

export function directionsUrl(city: CityEntry, p: Place): string {
  const fields: Record<string, string> = {
    lat: String(p.lat),
    lon: String(p.lon),
    name: encodeURIComponent(p.name),
    local: encodeURIComponent(p.local ?? p.name),
  };
  return city.directions.replace(/\{(\w+)\}/g, (m, k: string) => fields[k] ?? m);
}
