import type { Glyph } from "./glyphs.ts";

/** Six colour groups validated for white-glyph contrast (3:1) and normal-vision separation (dE >= 15).
 *  Nine hues cannot also clear colour-vision-deficiency floors, so the glyph carries the category. */
const HUE = {
  faith: "#e04417",
  heritage: "#7e4621",
  green: "#2e921a",
  sights: "#14618a",
  art: "#8163ef",
  street: "#920b70",
} as const;

export const CATEGORIES = {
  religious: { label: "Temples & shrines", short: "Temples", color: HUE.faith, nouns: ["temple or shrine", "temples & shrines"], glyph: "religious-buddhist", words: ["temple", "temples", "shrine", "shrines", "church", "churches", "mosque", "religious", "pagoda"] },
  museum: { label: "Museums", short: "Museums", color: HUE.art, nouns: ["museum", "museums"], glyph: "museum", words: ["museum", "museums", "gallery", "galleries", "art"] },
  nature: { label: "Parks & gardens", short: "Parks", color: HUE.green, nouns: ["park or garden", "parks & gardens"], glyph: "park", words: ["park", "parks", "garden", "gardens", "nature"] },
  view: { label: "Views", short: "Views", color: HUE.sights, nouns: ["viewpoint", "viewpoints"], glyph: "observation-tower", words: ["view", "views", "viewpoint", "observatory", "observation deck", "skyline"] },
  historic: { label: "History", short: "History", color: HUE.heritage, nouns: ["historic site", "historic sites"], glyph: "castle", words: ["history", "historic", "historical", "castle", "castles", "ruins", "memorial"] },
  architecture: { label: "Architecture", short: "Architecture", color: HUE.heritage, nouns: ["notable building", "notable buildings"], glyph: "building-alt1", words: ["architecture", "building", "buildings", "skyscraper"] },
  food: { label: "Food & markets", short: "Food", color: HUE.faith, nouns: ["place to eat", "places to eat"], glyph: "restaurant", words: ["food", "eat", "eating", "restaurant", "restaurants", "dining", "market", "markets", "food market", "street food", "snacks"] },
  neighborhood: { label: "Streets & areas", short: "Streets", color: HUE.street, nouns: ["street or area", "streets & areas"], glyph: "shop", words: ["street", "streets", "shopping", "neighborhood", "neighbourhood", "area", "district"] },
  entertainment: { label: "Fun", short: "Fun", color: HUE.street, nouns: ["fun place", "fun places"], glyph: "amusement-park", words: ["fun", "entertainment", "theme park", "zoo", "aquarium", "amusement"] },
  sight: { label: "Sights", short: "Sights", color: HUE.sights, nouns: ["sight", "sights"], glyph: "attraction", words: ["sight", "sights", "attraction", "attractions", "landmark", "landmarks"] },
} as const satisfies Record<string, { label: string; short: string; color: string; nouns: readonly [one: string, many: string]; glyph: Glyph; words: readonly string[] }>;

export type Category = keyof typeof CATEGORIES;
export const CATEGORY_KEYS = Object.keys(CATEGORIES) as Category[];

/** Disc diameter in CSS px. Must-see is the anchor of every screen; gems get a gold ring
 *  and a spark so they read as special while staying smaller than must-sees. */
export const TIERS = {
  icon: { label: "Must-see", disc: 32 },
  gem: { label: "Hidden gem", disc: 22 },
  spot: { label: "Worth a look", disc: 18 },
} as const;
export type Tier = keyof typeof TIERS;

/**
 * How a place is drawn: value, read at a glance by size and colour together. Must-sees are the
 * big accent discs, gems the gold-ringed amber ones, the best of the rest slate, and everything else a
 * quiet dot, so a city of 1,700 places reads as a few dozen worth the trip. The glyph names the kind.
 * Colours hold white glyphs at 3:1 and separate by lightness as well as hue, so size and lightness
 * still rank them for colour-blind eyes.
 */
export const LEVELS = {
  must: { label: "Must-see", disc: 34, fill: "#c2410c", ring: "#ffffff", ink: "#9a3412", darkInk: "#ffb38a" },
  gem: { label: "Hidden gem", disc: 26, fill: "#a86a00", ring: "#f2b705", ink: "#7a4d00", darkInk: "#f5c64a" },
  top: { label: "Worth a look", disc: 20, fill: "#4b5966", ring: "#ffffff", ink: "#334155", darkInk: "#d6dde4" },
  more: { label: "More", disc: 11, fill: "#8b95a0", ring: "#ffffff", ink: "#475569", darkInk: "#b8c0c8" },
} as const;
export type Level = keyof typeof LEVELS;
/** Places ranked this high or better that aren't must-sees or gems still get a glyph. */
export const TOP_RANK = 120;
export const levelOf = (p: Pick<Place, "tier" | "rank">): Level => (p.tier === "icon" ? "must" : p.tier === "gem" ? "gem" : p.rank <= TOP_RANK ? "top" : "more");
export const TIER_KEYS = Object.keys(TIERS) as Tier[];

export type PlaceId = string & { readonly __brand: "PlaceId" };
export type CitySlug = string & { readonly __brand: "CitySlug" };

export type LngLat = { readonly lon: number; readonly lat: number };

export type Place = LngLat & {
  readonly id: PlaceId;
  readonly name: string;
  readonly local: string | null;
  /** Other names people search for: guide and local names, and parts folded in ("Golden Pavilion" on Kinkaku-ji). */
  readonly aka?: readonly string[];
  readonly cat: Category;
  readonly tier: Tier;
  /** 1 is best. Drives collision priority, list order and search tie-breaks. */
  readonly rank: number;
  readonly glyph: Glyph;
  /** Plain text, entities decoded and wikitext residue dropped at parse time. */
  readonly why: string | null;
  readonly wiki: string | null;
  /** Wikimedia Commons file name. */
  readonly img: string | null;
  readonly whySrc?: { readonly name: string; readonly url: string };
  readonly photo?: { readonly src: string; readonly by: string | null; readonly license: string; readonly url: string; readonly w: number; readonly h: number };
  readonly hours?: string;
  readonly fee?: string;
  readonly hoursAsOf?: string;
  readonly feeAsOf?: string;
  readonly web?: string;
  readonly station?: { readonly name: string; readonly local: string | null; readonly lines: readonly string[]; readonly walk: number };
  readonly heritage?: string;
  readonly since?: string;
  readonly best?: string;
  readonly visit?: string;
  readonly tip?: string;
  /** What to eat here, for a food place: the dishes and why this place for them. */
  readonly eat?: string;
  /** Concrete things a visitor can do or take part in here, most compelling first (pipeline/experience/GUIDE.md). */
  readonly do?: readonly string[];
};

/** [south, west, north, east] */
export type BBox = readonly [number, number, number, number];

export type CityEntry = {
  readonly slug: CitySlug;
  readonly name: string;
  readonly center: readonly [number, number];
  readonly bbox: BBox;
  readonly timeZones: readonly string[];
  /** IANA zone the city's clocks follow, for open-now. */
  readonly zone: string;
  /** BCP 47 tag of local names, so screen readers and fonts pick the right script. */
  readonly lang: string;
  readonly directions: (p: Place) => string;
  /** A multi-stop route in the city's maps app; null where that app has no such link. No origin means "from where I am". */
  readonly route: ((origin: LngLat | null, stops: readonly LngLat[], walking: boolean) => string) | null;
};

/** Google Maps directions through up to four stops (three waypoints is what its mobile web page allows). */
function googleRoute(origin: LngLat | null, stops: readonly LngLat[], walking: boolean): string {
  const ll = (p: LngLat) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
  const q = new URLSearchParams({ api: "1" });
  if (origin) q.set("origin", ll(origin));
  q.set("destination", ll(stops.at(-1)!));
  if (stops.length > 1) q.set("waypoints", stops.slice(0, -1).map(ll).join("|"));
  if (walking) q.set("travelmode", "walking");
  return `https://www.google.com/maps/dir/?${q}`;
}

const CITIES = {
  tokyo: {
    name: "Tokyo",
    center: [139.75, 35.68],
    bbox: [35.5, 138.94, 35.9, 139.93],
    timeZones: ["Asia/Tokyo"],
    zone: "Asia/Tokyo",
    lang: "ja",
    directions: (p: Place) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`,
    route: googleRoute,
  },
  shanghai: {
    name: "Shanghai",
    center: [121.47, 31.23],
    bbox: [30.68, 120.85, 31.88, 122.0],
    timeZones: ["Asia/Shanghai", "Asia/Chongqing", "Asia/Harbin", "Asia/Urumqi", "Asia/Hong_Kong", "Asia/Macau", "Asia/Taipei"],
    zone: "Asia/Shanghai",
    lang: "zh-CN",
    directions: (p: Place) =>
      `https://uri.amap.com/marker?position=${p.lon},${p.lat}&name=${encodeURIComponent(p.local ?? p.name)}&coordinate=wgs84&callnative=1`,
    route: null,
  },
  kyoto: {
    name: "Kyoto",
    center: [135.768, 35.012],
    bbox: [34.87, 135.55, 35.33, 135.88],
    timeZones: [],
    zone: "Asia/Tokyo",
    lang: "ja",
    directions: (p: Place) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`,
    route: googleRoute,
  },
} as const;

/** The one place the app learns which cities exist. */
export function cityList(): readonly CityEntry[] {
  return Object.entries(CITIES).map(([slug, c]) => ({ ...c, slug: slug as CitySlug }));
}
