import { computed, type ReadonlySignal } from "@preact/signals";
import { now } from "./clock.ts";
import type { Place } from "./domain.ts";
import { localTime, openStatus, parseHours, statusLabel, type LocalTime, type Schedule, type StatusLabel } from "./hours.ts";
import { city } from "./state.ts";

const schedules = new WeakMap<Place, Schedule | null>();

export function scheduleOf(p: Place): Schedule | null {
  let s = schedules.get(p);
  if (s === undefined) schedules.set(p, (s = parseHours(p.hours)));
  return s;
}

/** Wall-clock time in the city on screen, ticking each minute. */
export const cityTime: ReadonlySignal<LocalTime> = computed(() => localTime(city.value.zone, now.value));

/** Null when the place lists no hours, or lists them in words the app can't read reliably. */
export function openLabel(p: Place, t: LocalTime = cityTime.value): StatusLabel | null {
  const s = scheduleOf(p);
  return s ? statusLabel(openStatus(s, t), t.min) : null;
}
