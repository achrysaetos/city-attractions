import { city } from "../state.ts";
import { now } from "../clock.ts";
import { openLabel } from "../openNow.ts";
import type { Place } from "../domain.ts";

/** "Open · closes 17:00" in the city's own time. Renders nothing when the hours can't be read. */
export function OpenStatus({ place }: { place: Place }) {
  const label = openLabel(place);
  if (!label) return null;
  return (
    <p class={`open-status tone-${label.tone}`}>
      <span class="open-head">
        <span class="open-dot" aria-hidden="true" />
        {label.head}
      </span>
      {label.tail && <span class="open-tail">{label.tail}{awayFrom(city.value.zone) && ` ${city.value.name} time`}</span>}
    </p>
  );
}

/** True when the phone's clock is set to another zone, so "opens 10:00" needs saying whose 10:00. */
export function awayFrom(zone: string): boolean {
  const at = now.value;
  const offset = (tz: string) => new Date(at.toLocaleString("en-US", { timeZone: tz })).getTime();
  return offset(zone) !== offset(Intl.DateTimeFormat().resolvedOptions().timeZone);
}
