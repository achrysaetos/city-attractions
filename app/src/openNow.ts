import type { Place } from "./domain.ts";
import { openStatus, scheduleOf, statusLabel, type LocalTime, type StatusLabel } from "./hours.ts";
import { cityTime } from "./state.ts";

/** Null when the place lists no hours, or lists them in words the app can't read reliably. */
export function openLabel(p: Place, t: LocalTime = cityTime.value): StatusLabel | null {
  const s = scheduleOf(p);
  return s ? statusLabel(openStatus(s, t), t.min) : null;
}
