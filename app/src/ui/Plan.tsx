import type { Place } from "../domain.ts";
import { formatClock } from "../hours.ts";
import { formatDistance } from "../places.ts";
import { formatDuration, missedStops, planDay, type Issue, type Leg, type Stop } from "../plan.ts";
import { cityTime } from "../openNow.ts";
import { showList } from "../saved.ts";
import * as S from "../state.ts";
import { planFrom, walk, walkStart } from "../walk.ts";
import { Icon } from "./icons.tsx";
import { awayFrom } from "./OpenStatus.tsx";
import { Thumb } from "./Photo.tsx";

const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Saved places as one walk: an order, times, and what the hours mean at each stop. */
export function Plan({ hidden }: { hidden: boolean }) {
  const plan = walk.value;
  const start = walkStart.value;
  const city = S.city.value;
  if (!plan || !start) return <section class="explore plan" hidden={hidden} aria-labelledby="plan-title" />;

  const zone = awayFrom(city.zone) ? ` ${city.name} time` : "";
  const when = `${start.tomorrow ? `Tomorrow (${DAY[start.day.dow]})` : "Today"} from ${formatClock(start.at)}${zone}`;
  const n = plan.stops.length;
  return (
    <section class="explore plan" aria-labelledby="plan-title" hidden={hidden}>
      <div class="sheet-head saved-head" data-sheet-head>
        <button type="button" class="icon-button back" aria-label="Back to saved places" onClick={() => showList("saved")}>
          <Icon name="back" size={20} />
        </button>
        <div class="saved-titles">
          <h2 id="plan-title" class="explore-title">Your walk</h2>
          <p class="explore-sub">
            {when} · {n} {n === 1 ? "stop" : "stops"} · done by {formatClock(plan.endsAt)}
          </p>
          <p class="explore-sub">
            {formatDuration(plan.walkMin)} on foot · {formatDistance(plan.walkM)}
            {plan.rides > 0 && ` · ${plan.rides} ${plan.rides === 1 ? "ride" : "rides"}`}
            {start.from ? " · from where you are" : ""}
          </p>
        </div>
      </div>
      <DayChoice tomorrow={start.tomorrow} missed={missedStops(plan)} />
      <ol class="plan-stops">
        {plan.stops.map((s, i) => (
          <li key={s.place.id}>
            {s.leg && <LegRow leg={s.leg} />}
            <StopRow stop={s} n={i + 1} directions={city.directions(s.place)} />
          </li>
        ))}
      </ol>
      {plan.closed.length > 0 && (
        <div class="plan-closed">
          <h3>Closed {start.startsNow ? "today" : `on ${DAY[start.day.dow]}`}</h3>
          <ul class="place-list">
            {plan.closed.map((p) => (
              <li key={p.id}>
                <ClosedRow place={p} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <p class="plan-note">Walking times are straight-line estimates with an allowance for streets. Hours are as listed, so check the ones that matter. Holidays can change them.</p>
    </section>
  );
}

/** Today or tomorrow, with a nudge when today can't fit the saved places. Tomorrow-only after 18:00. */
function DayChoice({ tomorrow, missed }: { tomorrow: boolean; missed: number }) {
  const todayLeft = !planDay(cityTime.value).tomorrow;
  return (
    <div class="plan-day">
      {todayLeft && (
        <div class="segmented" role="group" aria-label="Day to plan">
          <button type="button" aria-pressed={!tomorrow} onClick={() => planFrom("now")}>
            Today
          </button>
          <button type="button" aria-pressed={tomorrow} onClick={() => planFrom("tomorrow")}>
            Tomorrow
          </button>
        </div>
      )}
      {!tomorrow && missed > 0 && (
        <p class="plan-nudge">
          {missed} {missed === 1 ? "stop is" : "stops are"} closed by the time you'd get there.{" "}
          <button type="button" class="link-button" onClick={() => planFrom("tomorrow")}>
            Plan tomorrow from 9:00
          </button>
        </p>
      )}
    </div>
  );
}

function LegRow({ leg }: { leg: Leg }) {
  if (leg.mode === "walk")
    return (
      <p class="plan-leg">
        <Icon name="walk" size={16} />
        {leg.min} min walk · {formatDistance(leg.m)}
      </p>
    );
  return (
    <p class="plan-leg is-ride">
      <Icon name="ride" size={16} />
      {leg.river ? `Across the river: ferry, metro or taxi, about ${leg.min} min` : `${formatDistance(leg.m)}: metro or taxi, about ${leg.min} min`}
    </p>
  );
}

function StopRow({ stop, n, directions }: { stop: Stop; n: number; directions: string }) {
  const p = stop.place;
  const issue = stop.issue ? describe(stop.issue, stop) : null;
  return (
    <div class="plan-stop">
      <button type="button" class="plan-stop-main" onClick={() => S.openPlace(p.id, "list")} aria-label={`Stop ${n}, ${p.name}, ${formatClock(stop.start)} to ${formatClock(stop.leave)}${issue ? `, ${issue.text}` : ""}`}>
        <span class="plan-num" aria-hidden="true">{n}</span>
        <Thumb place={p} />
        <span class="place-text">
          <span class="place-name">{p.name}</span>
          <span class="plan-time">
            {formatClock(stop.start)}–{formatClock(stop.leave)}
          </span>
          {issue && <span class={`plan-issue tone-${issue.tone}`}>{issue.text}</span>}
        </span>
      </button>
      <a class="icon-button plan-go" href={directions} target="_blank" rel="noopener" aria-label={`Directions to ${p.name}`}>
        <Icon name="directions" size={18} />
      </a>
    </div>
  );
}

function ClosedRow({ place }: { place: Place }) {
  return (
    <button type="button" class="place-row" onClick={() => S.openPlace(place.id, "list")}>
      <Thumb place={place} />
      <span class="place-text">
        <span class="place-name">{place.name}</span>
        <span class="place-meta">{place.hours}</span>
      </span>
    </button>
  );
}

function describe(i: Issue, s: Stop): { tone: "soon" | "closed"; text: string } {
  switch (i.kind) {
    case "wait":
      return { tone: "soon", text: `Opens ${formatClock(i.until)}, ${s.start - s.arrive} min after you arrive` };
    case "closed":
      return { tone: "closed", text: "Closed by the time you get there" };
    case "lastEntry":
      return { tone: "closed", text: `Last entry ${formatClock(i.at)}, before you arrive` };
    case "closesSoon":
      return { tone: "soon", text: `Closes ${formatClock(i.closes)}, so the visit is short` };
  }
}
