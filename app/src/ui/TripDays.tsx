import { TRIP_DAYS } from "../trip.ts";
import { setTripDays, tripDays } from "../walk.ts";
import { tick } from "./haptics.ts";

/** "How many days?" One tap shows the best of the city for that long, with a route a day; tapping the
 *  chosen number again shows every place. Lives in the sheet's header, so it's on screen at peek. */
export function TripDays() {
  const n = tripDays.value;
  return (
    <div class="trip-days">
      <span class="trip-days-label" id="trip-days-label">
        {n ? "Days here" : "How many days?"}
      </span>
      <div class="segmented trip-days-seg" role="group" aria-labelledby="trip-days-label">
        {TRIP_DAYS.map((d) => (
          <button key={d} type="button" aria-pressed={n === d} aria-label={`${d} ${d === 1 ? "day" : "days"}`} onClick={() => (tick(), setTripDays(n === d ? null : d))}>
            {d}
          </button>
        ))}
      </div>
    </div>
  );
}
