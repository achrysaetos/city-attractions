/** The walking plan the sheet shows: snapshotted start, live saved list. */
import { computed, signal, type ReadonlySignal } from "@preact/signals";
import type { Place } from "./domain.ts";
import { cityTime, scheduleOf } from "./openNow.ts";
import { insideBBox } from "./places.ts";
import { planDay, planWalk, visitMinutes, type Plan, type PlanStart } from "./plan.ts";
import { RIVERS } from "./rivers.ts";
import { savedIds, showList } from "./saved.ts";
import { city, data, here, setDetent } from "./state.ts";

export type WalkStart = PlanStart & { readonly startsNow: boolean; readonly tomorrow: boolean };

const _start = signal<WalkStart | null>(null);
export const walkStart: ReadonlySignal<WalkStart | null> = _start;

/** Saved places of this city that the data still has, newest first. */
export const savedPlaces: ReadonlySignal<readonly Place[]> = computed(() => {
  const d = data.value;
  return d ? savedIds.value.map((id) => d.byId.get(id)).filter((p): p is Place => !!p) : [];
});

export const walk: ReadonlySignal<Plan | null> = computed(() => {
  const s = _start.value;
  return s && savedPlaces.value.length ? planWalk(savedPlaces.value, s, scheduleOf, visitMinutes, RIVERS[city.value.slug]) : null;
});

/** Snapshots now and where you are, so the times hold still while you read them. */
export function openWalk(): void {
  planFrom("now");
  showList("plan");
  setDetent("half");
}

/** "now" starts now, or at 9:00 when the day is over; "tomorrow" starts at 9:00 tomorrow. */
export function planFrom(when: "now" | "tomorrow"): void {
  const d = planDay(cityTime.peek(), when === "tomorrow");
  const me = here.peek();
  _start.value = { ...d, from: d.startsNow && me && insideBBox(me, city.peek().bbox) ? me : null };
}
