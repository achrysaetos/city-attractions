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
  // Ids come from Wikidata, OSM, food lists and research ("Q1", "w12", "food:x", "wv:豫园"); the city data decides
  // whether one exists, so the route only bounds the length.
  return { city, placeId: id && id.length <= 128 ? (id as PlaceId) : null, via: "url" };
}

function parseCity(s: string | null | undefined, cities: readonly CityEntry[]): CitySlug | null {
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
