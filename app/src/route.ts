import type { CityEntry, CitySlug, PlaceId } from "./domain.ts";

/** Why a place opened. Camera policy is a pure function of it: pin, list and history ease only when
 *  the pin is hidden; search, url and nearby fly to the place. */
export type Via = "pin" | "list" | "search" | "url" | "nearby" | "history";

export type Route = { readonly city: CitySlug; readonly placeId: PlaceId | null; readonly via: Via };

/** A malformed escape ("%E0%A4%A") decodes to null rather than throwing: a bad link must not crash boot. */
const decode = (s: string): string | null => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};
const hashParts = (hash: string): (string | null)[] => hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decode);

/** Accepts "#/tokyo", "#/tokyo/Q183536" and the legacy "#tokyo". Null when no known city is named. */
export function parseRoute(hash: string, cities: readonly CityEntry[]): Route | null {
  const parts = hashParts(hash);
  const city = parseCity(parts[0], cities);
  if (!city) return null;
  const id = parts[1];
  return { city, placeId: id && id !== LIST && /^[\w-]{1,64}$/.test(id) ? (id as PlaceId) : null, via: "url" };
}

const LIST = "list";
const ID = /^[\w-]{1,64}$/;

/** "#/tokyo/list/Q1,Q2" is a list someone shared: the city and its place ids, in order. */
export function parseSharedList(hash: string, cities: readonly CityEntry[]): { city: CitySlug; ids: PlaceId[] } | null {
  const parts = hashParts(hash);
  const city = parseCity(parts[0], cities);
  if (!city || parts[1] !== LIST || !parts[2]) return null;
  const ids = [...new Set(parts[2].split(",").filter((x) => ID.test(x)))].slice(0, 100) as PlaceId[];
  return ids.length ? { city, ids } : null;
}

export function formatSharedList(city: CitySlug, ids: readonly PlaceId[]): string {
  return `#/${city}/${LIST}/${ids.join(",")}`;
}

export function parseCity(s: string | null | undefined, cities: readonly CityEntry[]): CitySlug | null {
  const slug = s?.toLowerCase();
  return cities.find((c) => c.slug === slug)?.slug ?? null;
}

export function formatHash(r: Pick<Route, "city" | "placeId">): string {
  return r.placeId ? `#/${r.city}/${encodeURIComponent(r.placeId)}` : `#/${r.city}`;
}

const LAST_CITY_KEY = "wander.city";

/** Hash, then the last city this browser used, then the device time zone, then the first city. */
export function initialRoute(hash: string, cities: readonly CityEntry[]): Route {
  const fromHash = parseRoute(hash, cities);
  if (fromHash) return fromHash;
  let remembered: string | null = null;
  try {
    remembered = localStorage.getItem(LAST_CITY_KEY);
  } catch {}
  let tz = "";
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {}
  const city = parseCity(remembered, cities) ?? cities.find((c) => c.timeZones.includes(tz))?.slug ?? cities[0]!.slug;
  return { city, placeId: null, via: "url" };
}

export function rememberCity(slug: CitySlug): void {
  try {
    localStorage.setItem(LAST_CITY_KEY, slug);
  } catch {}
}
