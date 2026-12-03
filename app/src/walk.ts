/** The walking plan the sheet shows: snapshotted start, live saved list. */
import { computed, signal, type ReadonlySignal } from "@preact/signals";
import type { CitySlug, LngLat, Place } from "./domain.ts";
import { localTime, scheduleOf } from "./hours.ts";
import { insideBBox } from "./places.ts";
import { planDay, planTrip, visitMinutes, type Plan, type PlanStart } from "./plan.ts";
import { RIVERS } from "./rivers.ts";
import { savedIds, setVisited, showList, visitedSet } from "./saved.ts";
import { city, data, here, setDetent } from "./state.ts";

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

/** One plan per day: a single day when the saved places fit, otherwise split by area. */
export const walkDays: ReadonlySignal<readonly Plan[]> = computed(() => {
  const s = _start.value;
  return s && toSee.value.length ? planTrip(toSee.value, s, scheduleOf, visitMinutes, RIVERS[city.value.slug], home.value) : [];
});

const _day = signal(0);
/** Which day of a multi-day plan the sheet and map show. */
export const walkDay: ReadonlySignal<number> = computed(() => Math.min(_day.value, Math.max(0, walkDays.value.length - 1)));
export function showDay(i: number): void {
  _day.value = i;
}

export const walk: ReadonlySignal<Plan | null> = computed(() => walkDays.value[walkDay.value] ?? null);

/** Snapshots now and where you are, so the times hold still while you read them. */
export function openWalk(): void {
  planFrom("now");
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
