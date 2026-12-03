import type { CityEntry, LngLat, Place } from "../domain.ts";
import { formatClock } from "../hours.ts";
import { formatDistance, insideBBox } from "../places.ts";
import { formatDuration, missedStops, planDay, type Issue, type Leg, type Plan as PlanT, type Stop } from "../plan.ts";
import { setVisited, showList } from "../saved.ts";
import * as S from "../state.ts";
import { home, markDone, planFrom, setHome, showDay, walk, walkDay, walkDays, walkStart } from "../walk.ts";
import { Icon } from "./icons.tsx";
import { awayFrom } from "./OpenStatus.tsx";
import { Thumb } from "./Photo.tsx";

const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Saved places as a walk (or one walk a day when they don't fit): an order, times, and what the hours mean at each stop. */
export function Plan({ hidden }: { hidden: boolean }) {
  const plan = walk.value;
  const start = walkStart.value;
  const city = S.city.value;
  if (!start) return <section class="explore plan" hidden={hidden} aria-labelledby="plan-title" />;
  if (!plan)
    return (
      <section class="explore plan" hidden={hidden} aria-labelledby="plan-title">
        <div class="sheet-head saved-head" data-sheet-head>
          <button type="button" class="icon-button back" aria-label="Back to saved places" onClick={() => showList("saved")}>
            <Icon name="back" size={20} />
          </button>
          <div class="saved-titles">
            <h2 id="plan-title" class="explore-title">All done</h2>
            <p class="explore-sub">You've been to every place on your {city.name} list.</p>
          </div>
        </div>
      </section>
    );

  const days = walkDays.value;
  const dayIndex = walkDay.value;
  const first = dayIndex === 0;
  const zone = awayFrom(city.zone) ? ` ${city.name} time` : "";
  const dayName = first ? (start.tomorrow ? `Tomorrow (${DAY[start.day.dow]})` : "Today") : DAY[plan.start.day.dow]!;
  const when = `${dayName} from ${formatClock(plan.startsAt)}${zone}`;
  const n = plan.stops.length;
  const total = days.reduce((s, d) => s + d.stops.length + d.closed.length, 0);
  return (
    <section class="explore plan" aria-labelledby="plan-title" hidden={hidden}>
      <div class="sheet-head saved-head" data-sheet-head>
        <button type="button" class="icon-button back" aria-label="Back to saved places" onClick={() => showList("saved")}>
          <Icon name="back" size={20} />
        </button>
        <div class="saved-titles">
          <h2 id="plan-title" class="explore-title">{days.length > 1 ? `${total} places over ${days.length} days` : "Your walk"}</h2>
          <p class="explore-sub">
            {when} · {n} {n === 1 ? "stop" : "stops"} · done by {formatClock(plan.endsAt)}
          </p>
          <p class="explore-sub">
            {[plan.walkM >= 100 && `${formatDuration(plan.walkMin)} on foot · ${formatDistance(plan.walkM)}`, plan.rides > 0 && `${plan.rides} ${plan.rides === 1 ? "ride" : "rides"}`, plan.start.from && (same(plan.start.from, home.value) ? "from where you're staying" : "from where you are")].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
      {days.length > 1 && (
        <div class="segmented plan-days" role="tablist" aria-label="Days" onKeyDown={(e) => dayKey(e, dayIndex, days.length)}>
          {days.map((d, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === dayIndex} tabIndex={i === dayIndex ? 0 : -1} onClick={() => showDay(i)}>
              Day {i + 1}
              <span class="plan-day-dow">{DAY[d.start.day.dow]!.slice(0, 3)}</span>
            </button>
          ))}
        </div>
      )}
      {first && <DayChoice tomorrow={start.tomorrow} missed={missedStops(plan)} trip={days.length > 1} />}
      <HomeRow />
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
          <h3>Closed {first && start.startsNow ? "today" : `on ${DAY[plan.start.day.dow]}`}</h3>
          <ul class="place-list">
            {plan.closed.map((p) => (
              <li key={p.id}>
                <ClosedRow place={p} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {city.route && plan.stops.length > 0 && <RouteLinks plan={plan} route={city.route} />}
      <p class="plan-note">Walking times are straight-line estimates with an allowance for streets. Hours are as listed, so check the ones that matter. Holidays can change them.</p>
    </section>
  );
}

/** Arrow keys move between day tabs, as tabs do, and focus follows. */
function dayKey(e: KeyboardEvent, i: number, n: number): void {
  const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
  if (next === null) return;
  e.preventDefault();
  const to = Math.max(0, Math.min(n - 1, next));
  showDay(to);
  requestAnimationFrame(() => document.querySelectorAll<HTMLElement>(".plan-days [role=tab]")[to]?.focus());
}

/** Today or tomorrow, with a nudge when today can't fit the saved places. Tomorrow-only after 18:00. */
function DayChoice({ tomorrow, missed, trip }: { tomorrow: boolean; missed: number; trip: boolean }) {
  const todayLeft = !planDay(S.cityTime.value).tomorrow;
  // Under day tabs a second segmented control would read as more tabs: offer the switch as a link.
  if (trip)
    return todayLeft ? (
      <p class="plan-day plan-switch">
        <button type="button" class="link-button" onClick={() => planFrom(tomorrow ? "now" : "tomorrow")}>
          {tomorrow ? "Start today instead" : "Start tomorrow instead"}
        </button>
      </p>
    ) : null;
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

/** The day's walk in the maps app, for turn-by-turn. Long days go in pieces of five points, the most a phone's browser takes. */
function RouteLinks({ plan, route }: { plan: PlanT; route: NonNullable<CityEntry["route"]> }) {
  const stops = plan.stops.map((s) => s.place);
  const walking = plan.rides === 0;
  const links: { from: number; to: number; href: string }[] = [];
  // From where you are, the maps app starts at your location and the first piece takes four stops.
  if (plan.start.from) links.push({ from: 1, to: Math.min(4, stops.length), href: route(null, stops.slice(0, 4), walking) });
  for (let i = links.length ? 3 : 0; i < stops.length - 1; i += 4) {
    const piece = stops.slice(i, i + 5);
    links.push({ from: i + 1, to: i + piece.length, href: route(piece[0]!, piece.slice(1), walking) });
  }
  return (
    <div class="plan-route">
      {links.map((l) => (
        <a key={l.from} class="plan-route-link" href={l.href} target="_blank" rel="noopener">
          <Icon name="directions" size={18} />
          {links.length === 1 ? "Open in Google Maps" : `Stops ${l.from}–${l.to} in Google Maps`}
        </a>
      ))}
    </div>
  );
}

const same = (a: LngLat, b: LngLat | null) => !!b && Math.abs(a.lon - b.lon) < 1e-5 && Math.abs(a.lat - b.lat) < 1e-5;

/** Where days set out from when it isn't here and now: the place you're staying, set from where you stand. */
function HomeRow() {
  const h = home.value;
  const me = S.here.value;
  const inCity = !!me && insideBBox(me, S.city.value.bbox);
  if (h)
    return (
      <p class="plan-home">
        <Icon name="home" size={16} /> Days start from where you're staying.{" "}
        {inCity && !same(me!, h) && (
          <button type="button" class="link-button" onClick={() => (setHome(me), S.showToast("Moved where you're staying to here"))}>
            Move it here
          </button>
        )}{" "}
        <button type="button" class="link-button" onClick={() => setHome(null)}>
          Forget it
        </button>
      </p>
    );
  if (!inCity) return null;
  return (
    <p class="plan-home">
      <Icon name="home" size={16} /> Staying near here?{" "}
      <button type="button" class="link-button" onClick={() => (setHome(me), S.showToast("Walks on other days start here"))}>
        Start other days here
      </button>
    </p>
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
      <button type="button" class="icon-button plan-done" aria-label={`Mark ${p.name} as visited`} onClick={() => done(p)}>
        <Icon name="check" size={20} />
      </button>
      <a class="icon-button plan-go" href={directions} target="_blank" rel="noopener" aria-label={`Directions to ${p.name}`}>
        <Icon name="directions" size={18} />
      </a>
    </div>
  );
}

function done(p: Place): void {
  markDone(p);
  S.showToast(`Been to ${p.name}`, {
    label: "Undo",
    run: () => {
      setVisited(p.id, false);
      if (walkStart.peek()?.startsNow) planFrom("now");
    },
  });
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
