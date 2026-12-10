import { CATEGORIES, TIERS, type Category, type CitySlug, type LngLat, type Place, type PlaceId, type Tier } from "./domain.ts";
import { detailsPath, pinsPath } from "./cityFiles.ts";
import type { Glyph } from "./glyphs.ts";
import { md5 } from "./md5.ts";

export type CityData = {
  readonly slug: CitySlug;
  /** Sorted by rank, best first. */
  readonly places: readonly Place[];
  readonly byId: ReadonlyMap<PlaceId, Place>;
};

/** The pins file, so the map and list fill as early as possible, and `details()`, which downloads the
 *  same places with what the place card reads. A details download that fails retries once back online. */
export async function loadCityData(slug: CitySlug, signal?: AbortSignal): Promise<{ data: CityData; details: () => Promise<CityData> }> {
  const pins = await getJson<{ places: Row[] }>(pinsPath(slug), signal);
  const data = parseCityData(slug, pins);
  const fetchDetails = () => getJson<Record<string, Row>>(detailsPath(slug), signal).then((more) => applyDetails(data, more));
  const details = () => fetchDetails().catch(() => new Promise<void>((ok) => addEventListener("online", () => ok(), { once: true })).then(fetchDetails));
  return { data, details };
}

/** Merges the details file into already-parsed places. Base fields are parsed once, from the pins
 *  file; this parses only the detail fields, and a place with no details keeps its object identity,
 *  so nothing downstream (the search index) sees a new array of new objects. */
export function applyDetails(data: CityData, more: Record<string, unknown>): CityData {
  const places = data.places.map((p) => {
    const r = more[p.id];
    return r && typeof r === "object" && !Array.isArray(r) ? { ...p, ...details(r as Row) } : p;
  });
  return { slug: data.slug, places, byId: new Map(places.map((p) => [p.id, p])) };
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json() as Promise<T>;
}

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export function parseCityData(slug: CitySlug, json: unknown): CityData {
  const rows = (json as { places?: unknown }).places;
  if (!Array.isArray(rows)) throw new Error(`No places in ${slug}`);
  const places: Place[] = [];
  for (const r of rows as Row[]) {
    const id = str(r.id), name = str(r.name);
    const { lat, lon, rank } = r;
    if (!id || !name || typeof lat !== "number" || typeof lon !== "number" || typeof rank !== "number") continue;
    if (!(typeof r.cat === "string" && r.cat in CATEGORIES) || !(typeof r.tier === "string" && r.tier in TIERS)) continue;
    const cat = r.cat as Category;
    places.push({
      id: id as PlaceId,
      name: cleanText(name),
      local: str(r.local),
      aka: Array.isArray(r.aka) ? r.aka.filter((a): a is string => typeof a === "string") : [],
      lat,
      lon,
      cat,
      tier: r.tier as Tier,
      rank,
      glyph: glyphFor(cat, name),
      why: cleanWhy(str(r.why)),
      wiki: str(r.wiki),
      img: str(r.img),
      ...details(r),
    });
  }
  places.sort((a, b) => a.rank - b.rank);
  return { slug, places, byId: new Map(places.map((p) => [p.id, p])) };
}

const isUrl = (s: string): boolean => {
  try {
    new URL(s);
    return true;
  } catch {
    return false;
  }
};
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Row | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : null);

function details(r: Row): Partial<Place> {
  const out: { -readonly [K in keyof Place]?: Place[K] } = {};
  for (const k of ["hours", "fee", "hoursAsOf", "feeAsOf", "web", "heritage", "since", "best", "visit", "tip", "eat"] as const) {
    const v = str(r[k]);
    if (v) out[k] = cleanText(v);
  }
  if (out.web && !/^https?:\/\//.test(out.web)) delete out.web;
  const why = cleanWhy(str(r.why));
  if (why) out.why = why;
  const ws = obj(r.whySrc), wsName = str(ws?.name), wsUrl = str(ws?.url);
  if (wsName && wsUrl) out.whySrc = { name: wsName, url: wsUrl };
  const ph = obj(r.photo), src = str(ph?.src), license = str(ph?.license), url = str(ph?.url), w = num(ph?.w), h = num(ph?.h);
  if (src && license && url && w && h) out.photo = { src, by: str(ph?.by), license, url, w, h };
  const st = obj(r.station), stName = str(st?.name), walk = num(st?.walk);
  const todo = Array.isArray(r.do) ? r.do.map(str).filter((d): d is string => !!d).map(cleanText) : [];
  if (todo.length) out.do = todo;
  const sources = Array.isArray(r.sources)
    ? [...new Set(r.sources.filter((s): s is string => typeof s === "string" && /^https?:\/\//.test(s) && isUrl(s)))]
    : [];
  if (sources.length) out.sources = sources;
  if (stName && walk !== null) out.station = { name: stName, local: str(st?.local), lines: Array.isArray(st?.lines) ? st.lines.filter((l): l is string => typeof l === "string") : [], walk };
  return out;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

function cleanText(s: string): string {
  return s
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        // Above U+10FFFF fromCodePoint throws; one bad row must never take down a city.
        const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "�";
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Wikivoyage residue such as "alt=JR East|25px|link= JR lines" or "Tokyo | Japan" is not a reason to visit. */
function cleanWhy(raw: string | null): string | null {
  if (!raw) return null;
  const s = cleanText(raw);
  if (/\||\[\[|\]\]|\{\{|\}\}|\b(alt|link|thumb)=|\d+px\b/.test(s)) return null;
  return s.length >= 20 ? s : null;
}

function glyphFor(cat: Category, name: string): Glyph {
  if (cat === "religious") {
    if (/shrine|jinja|jingu|jingū|taisha|hachiman|inari|tenmang|g[uū]$/i.test(name)) return "religious-shinto";
    if (/church|cathedral|chapel|basilica/i.test(name)) return "religious-christian";
  }
  if (cat === "nature" && /garden|[- ]en$|teien|yuan$/i.test(name)) return "garden";
  return CATEGORIES[cat].glyph;
}

export function distanceM(a: LngLat, b: LngLat): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** 80 m/min with a 1.3 detour factor for street grids. */
export function walkMinutes(m: number): number {
  return Math.max(1, Math.round((m * 1.3) / 80));
}

export function formatDistance(m: number): string {
  if (m < 950) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return m < 9500 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000).toLocaleString("en")} km`;
}

/** "8 min walk" up to an hour, then the distance alone. */
export function formatWalk(m: number): string {
  const min = walkMinutes(m);
  return min <= 60 ? `${min} min walk` : formatDistance(m);
}

export function nearby(places: readonly Place[], p: LngLat & { id?: PlaceId }, n: number): { place: Place; m: number }[] {
  return places
    .filter((q) => q.id !== p.id)
    .map((q) => ({ place: q, m: distanceM(p, q) }))
    .sort((a, b) => a.m - b.m)
    .slice(0, n);
}

export function insideBBox(p: LngLat, [s, w, n, e]: readonly [number, number, number, number]): boolean {
  return p.lat >= s && p.lat <= n && p.lon >= w && p.lon <= e;
}

const COMMONS_WIDTHS = [250, 330, 500, 960] as const;
type PhotoWidth = (typeof COMMONS_WIDTHS)[number];

/** Direct upload.wikimedia.org thumbnail, skipping Special:FilePath's two redirects. */
export function photoUrl(file: string, width: PhotoWidth): string {
  const name = file.replace(/ /g, "_");
  const hash = md5(name);
  const enc = encodeURIComponent(name);
  const suffix = /\.svg$/i.test(name) ? ".png" : "";
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${hash[0]}/${hash.slice(0, 2)}/${enc}/${width}px-${enc}${suffix}`;
}

export function photoSrcset(file: string): string {
  return COMMONS_WIDTHS.map((w) => `${photoUrl(file, w)} ${w}w`).join(", ");
}

export function commonsPage(file: string): string {
  return `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, "_"))}`;
}
