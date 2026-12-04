/** The walking plan the sheet shows: snapshotted start, live saved list. */
import { computed, effect, signal, type ReadonlySignal } from "@preact/signals";
import type { CitySlug, LngLat, Place } from "./domain.ts";
import { localTime, scheduleOf } from "./hours.ts";
import { insideBBox } from "./places.ts";
import { planDay, planTrip, visitMinutes, type Plan, type PlanStart } from "./plan.ts";
import { RIVERS } from "./rivers.ts";
import { listView, savedIds, setVisited, showList, visitedSet } from "./saved.ts";
import { city, cityTime, data, filters, here, setDetent, setFilters } from "./state.ts";
import { matches } from "./filters.ts";
import { planTripDays } from "./trip.ts";

export type WalkStart = PlanStart & { readonly startsNow: boolean; readonly tomorrow: boolean };

const _start = signal<WalkStart | null>(null);
export const walkStart: ReadonlySignal<WalkStart | null> = _start;

/** Saved places of this city still to see (not ticked off), that the data still has, newest first. */
export const toSee: ReadonlySignal<readonly Place[]> = computed(() => {
  const d = data.value;
  const been = visitedSet.value;
  return d ? savedIds.value.filter((id) => !been.has(id)).map((id) => d.byId.get(id)).filter((p): p is Place => !!p) : [];
});

const homeKey = (slug: CitySlug) => `wander.home.${slug}`;
function readHome(slug: CitySlug): LngLat | null {
  try {
    const v = JSON.parse(localStorage.getItem(homeKey(slug)) ?? "null");
    return Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && Number.isFinite(n)) ? { lon: v[0], lat: v[1] } : null;
  } catch {
    return null;
  }
}
const _homes = signal<Readonly<Record<string, LngLat | null>>>({});
/** Where the traveller is staying in this city, kept on this device. Walks that don't start from here and now start there. */
export const home: ReadonlySignal<LngLat | null> = computed(() => {
  const slug = city.value.slug;
  return slug in _homes.value ? _homes.value[slug]! : readHome(slug);
});
export function setHome(pos: LngLat | null): void {
  const slug = city.peek().slug;
  _homes.value = { ..._homes.value, [slug]: pos };
  try {
    if (pos) localStorage.setItem(homeKey(slug), JSON.stringify([+pos.lon.toFixed(5), +pos.lat.toFixed(5)]));
    else localStorage.removeItem(homeKey(slug));
  } catch {}
  // A plan on screen picks up the new starting point, keeping its day.
  const s = _start.peek();
  if (s) planFrom(s.tomorrow ? "tomorrow" : "now");
}

/** Saved places as one plan per day: a single day when they fit, otherwise split by area. */
const savedDays: ReadonlySignal<readonly Plan[]> = computed(() => {
  const s = _start.value;
  return s && toSee.value.length ? planTrip(toSee.value, s, scheduleOf, visitMinutes, RIVERS[city.value.slug], home.value) : [];
});

// ---- Trip: "I have N days here" --------------------------------------------------------------

const daysKey = (slug: CitySlug) => `wander.days.${slug}`;
function readDays(slug: CitySlug): number | null {
  try {
    const n = Number(localStorage.getItem(daysKey(slug)));
    return Number.isInteger(n) && n >= 1 && n <= 14 ? n : null;
  } catch {
    return null;
  }
}
const _tripDays = signal<Readonly<Record<string, number | null>>>({});
/** How many days the traveller has in this city, or null for no trip. Kept on this device per city. */
export const tripDays: ReadonlySignal<number | null> = computed(() => {
  const slug = city.value.slug;
  return slug in _tripDays.value ? _tripDays.value[slug]! : readDays(slug);
});

/** Shows the best of the city for that many days, or every place again with null. */
export function setTripDays(n: number | null): void {
  const slug = city.peek().slug;
  _tripDays.value = { ..._tripDays.value, [slug]: n };
  try {
    if (n) localStorage.setItem(daysKey(slug), String(n));
    else localStorage.removeItem(daysKey(slug));
  } catch {}
  _day.value = ALL;
  // The trip opens over the map, at peek: its routes are the point. The list is a pull away.
  if (n) {
    showList("trip");
    setDetent("peek");
  } else if (listView.peek() === "trip") showList("explore");
}

/** A trip starts today when there's a morning left, otherwise tomorrow. A string, so the minute tick
 *  doesn't re-plan the trip. */
const tripDate = computed(() => {
  const t = cityTime.value;
  const d = planDay(t, t.min >= 11 * 60);
  return `${d.day.year}-${d.day.month}-${d.day.day}-${d.day.dow}`;
});

/** The chip filters a trip chooses within: "3 days of temples". A string, so the trip's own `only`
 *  filter and the open-now tick don't re-plan it. */
const tripFilter = computed(() => {
  const f = filters.value;
  return `${f.gemsOnly}|${f.cats === "all" ? "all" : [...f.cats].sort().join()}`;
});

/** Card details (hours, time to allow) arrive after the map draws; a trip waits for them. */
const hasDetails = computed(() => !!data.value?.places.some((p) => p.visit !== undefined || p.hours !== undefined));

/** The trip, one plan per day, or null while it can't be planned yet. */
export const tripPlans: ReadonlySignal<readonly Plan[] | null> = computed(() => {
  const n = tripDays.value;
  const d = data.value;
  if (!n || !d || !hasDetails.value) return null;
  void tripFilter.value;
  const [year, month, day, dow] = tripDate.value.split("-").map(Number) as [number, number, number, number];
  const f = { ...filters.peek(), closed: null, only: null };
  const been = visitedSet.value;
  return planTripDays({
    places: d.places.filter((p) => matches(p, f)),
    days: n,
    must: toSee.value,
    skip: been,
    start: { day: { year, month, day, dow, min: 9 * 60 }, at: 9 * 60, from: home.value },
    home: home.value,
    scheduleOf,
    visit: visitMinutes,
    rivers: RIVERS[city.value.slug],
  });
});

// A trip remembered for this city opens with the app, and with the city.
let tripCity: CitySlug | null = null;
effect(() => {
  const slug = city.value.slug;
  if (slug === tripCity) return;
  tripCity = slug;
  if (tripDays.peek()) queueMicrotask(() => listView.peek() === "explore" && showList("trip"));
});

/** The day tab meaning every day at once. */
export const ALL = -1;

/** Days take colours --day-1 to --day-7, for their routes, tabs and stop numbers. */
export const DAY_COLORS = 7;
export const dayToken = (i: number) => `--day-${(i % DAY_COLORS) + 1}`;

/** One plan per day: the trip on screen, or the walk through saved places. */
export const walkDays: ReadonlySignal<readonly Plan[]> = computed(() => (listView.value === "trip" ? (tripPlans.value ?? []) : savedDays.value));

const _day = signal(0);
/** Which day of a multi-day plan the sheet and map show: an index, or ALL for the overview. */
export const walkDay: ReadonlySignal<number> = computed(() => {
  const n = walkDays.value.length;
  if (_day.value === ALL) return n > 1 ? ALL : 0;
  return Math.min(_day.value, Math.max(0, n - 1));
});
export function showDay(i: number): void {
  _day.value = i;
}

/** The one day on screen; null for the overview of a trip. */
export const walk: ReadonlySignal<Plan | null> = computed(() => walkDays.value[walkDay.value] ?? null);

/** Snapshots now and where you are, so the times hold still while you read them. */
export function openWalk(): void {
  planFrom("now");
  _day.value = 0;
  showList("plan");
  setDetent("half");
}

/** "now" starts now, or at 9:00 when the day is over; "tomorrow" starts at 9:00 tomorrow. From where you
 *  are when starting now in the city, otherwise from where you're staying, if you said. */
export function planFrom(when: "now" | "tomorrow"): void {
  // Read the clock afresh: the minute tick may not have run since the app came back or a stop was ticked off.
  const d = planDay(localTime(city.peek().zone, new Date()), when === "tomorrow");
  const me = here.peek();
  _day.value = 0;
  _start.value = { ...d, from: d.startsNow && me && insideBBox(me, city.peek().bbox) ? me : home.peek() };
}

/** Ticks a stop off. A plan that runs from now re-plans the rest from this minute and where you are. */
export function markDone(p: Place): void {
  setVisited(p.id, true);
  if (_start.peek()?.startsNow) planFrom("now");
}

// The map shows only the trip's places while the trip is on screen: every day's, or the chosen day's.
effect(() => {
  const plans = listView.value === "trip" ? tripPlans.value : null;
  const shown = plans && walkDay.value !== ALL && plans[walkDay.value] ? [plans[walkDay.value]!] : plans;
  const want = shown ? new Set(shown.flatMap((p) => p.stops.map((s) => s.place.id as string))) : null;
  const cur = filters.value.only;
  if (want === cur || (want && cur && want.size === cur.size && [...want].every((id) => cur.has(id)))) return;
  setFilters((f) => ({ ...f, only: want }));
});
