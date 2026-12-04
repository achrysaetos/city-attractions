import type { ComponentChildren } from "preact";
import { TIERS, type CityEntry, type LngLat, type Place } from "../domain.ts";
import { worth } from "../trip.ts";
import { formatClock } from "../hours.ts";
import { formatDistance, insideBBox } from "../places.ts";
import { formatDuration, missedStops, planDay, type Issue, type Leg, type Plan as PlanT, type Stop } from "../plan.ts";
import { listView, setVisited, showList } from "../saved.ts";
import * as S from "../state.ts";
import { ALL, dayToken, home, markDone, planFrom, setHome, setTripDays, showDay, tripDays, tripPlans, walk, walkDay, walkDays, walkStart } from "../walk.ts";
import { tick } from "./haptics.ts";
import { Icon, TierMark } from "./icons.tsx";
import { TripDays } from "./TripDays.tsx";
import { awayFrom } from "./OpenStatus.tsx";
import { Thumb } from "./Photo.tsx";

const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A trip of N days, or saved places as a walk (one walk a day when they don't fit): an overview of
 *  the days, then each day's order, times, and what the hours mean at each stop. */
export function Plan({ hidden }: { hidden: boolean }) {
  const trip = listView.value === "trip";
  const days = walkDays.value;
  const dayIndex = walkDay.value;
  const plan = walk.value;
  const start = walkStart.value;
  const city = S.city.value;
  const section = (body: ComponentChildren) => (
    <section class={`explore plan${trip ? " is-trip" : ""}`} hidden={hidden} aria-labelledby="plan-title" style={{ "--day": `var(${dayToken(Math.max(0, dayIndex))})` }}>
      {body}
    </section>
  );

  if (trip) {
    const n = tripDays.value ?? 0;
    const planned = tripPlans.value;
    const stops = days.flatMap((d) => d.stops.map((s) => s.place));
    const must = stops.filter((p) => p.tier === "icon").length, gems = stops.filter((p) => p.tier === "gem").length;
    const head = (
      <div class="sheet-head trip-head" data-sheet-head>
        <div class="saved-head">
        <button type="button" class="icon-button back" aria-label="Back to all places" onClick={() => setTripDays(null)}>
          <Icon name="back" size={20} />
        </button>
        <div class="saved-titles">
          <h2 id="plan-title" class="explore-title">
            {n} {n === 1 ? "day" : "days"} in {city.name}
          </h2>
          <p class="explore-sub">
            {!planned
              ? "Picking the best places…"
              : !stops.length
                ? "Nothing matches your filters."
                : [`${stops.length} places`, must && `${must} must-see`, gems && `${gems} hidden ${gems === 1 ? "gem" : "gems"}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        </div>
        <TripDays />
        {planned && days.length > 1 && <DayTabs days={days} index={dayIndex} />}
      </div>
    );
    if (!planned || !days.length) return section(head);
    return section(
      <>
        {head}
        {dayIndex === ALL ? <Overview days={days} /> : plan && <Day plan={plan} first={dayIndex === 0} trip />}
        <p class="plan-note">Picked by how much each place is worth the time it takes, then grouped so each day is one area. Saved places are always in. Walking times are estimates, and hours are as listed: check the ones that matter.</p>
      </>,
    );
  }

  if (!start) return section(null);
  if (!days.length)
    return section(
      <div class="sheet-head saved-head" data-sheet-head>
        <button type="button" class="icon-button back" aria-label="Back to saved places" onClick={() => showList("saved")}>
          <Icon name="back" size={20} />
        </button>
        <div class="saved-titles">
          <h2 id="plan-title" class="explore-title">All done</h2>
          <p class="explore-sub">You've been to every place on your {city.name} list.</p>
        </div>
      </div>,
    );

  const zone = awayFrom(city.zone) ? ` ${city.name} time` : "";
  const total = days.reduce((s, d) => s + d.stops.length + d.closed.length, 0);
  const head = plan && dayIndex !== ALL ? plan : days[0]!;
  const first = dayIndex === 0 || dayIndex === ALL;
  const dayName = first ? (start.tomorrow ? `Tomorrow (${DAY[start.day.dow]})` : "Today") : DAY[head.start.day.dow]!;
  const n = head.stops.length;
  return section(
    <>
      <div class="sheet-head saved-head" data-sheet-head>
        <button type="button" class="icon-button back" aria-label="Back to saved places" onClick={() => showList("saved")}>
          <Icon name="back" size={20} />
        </button>
        <div class="saved-titles">
          <h2 id="plan-title" class="explore-title">{days.length > 1 ? `${total} places over ${days.length} days` : "Your walk"}</h2>
          <p class="explore-sub">
            {dayName} from {formatClock(head.startsAt)}
            {zone} · {n} {n === 1 ? "stop" : "stops"} · done by {formatClock(head.endsAt)}
          </p>
          <p class="explore-sub">
            {[head.walkM >= 100 && `${formatDuration(head.walkMin)} on foot · ${formatDistance(head.walkM)}`, head.rides > 0 && `${head.rides} ${head.rides === 1 ? "ride" : "rides"}`, head.start.from && (same(head.start.from, home.value) ? "from where you're staying" : "from where you are")].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
      {days.length > 1 && <DayTabs days={days} index={dayIndex} />}
      {first && <DayChoice tomorrow={start.tomorrow} missed={missedStops(head)} trip={days.length > 1} />}
      {dayIndex === ALL ? <Overview days={days} /> : plan && <Day plan={plan} first={first} startsNow={start.startsNow} />}
    </>,
  );
}

/** "All" and one tab a day, each with its route colour. */
function DayTabs({ days, index }: { days: readonly PlanT[]; index: number }) {
  const tabs = [ALL, ...days.map((_, i) => i)];
  return (
    <div class="segmented plan-days" role="tablist" aria-label="Days" onKeyDown={(e) => dayKey(e, tabs, index)}>
      {tabs.map((t) => (
        <button key={t} type="button" role="tab" aria-selected={t === index} tabIndex={t === index ? 0 : -1} onClick={() => (tick(), showDay(t))}>
          {t === ALL ? (
            "All days"
          ) : (
            <>
              <span class="day-dot" style={{ "--day": `var(${dayToken(t)})` }} aria-hidden="true" />
              Day {t + 1}
              <span class="plan-day-dow">{DAY[days[t]!.start.day.dow]!.slice(0, 3)}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}

/** Every day at a glance: its colour, where it goes, how long it takes, and its stops in order. */
function Overview({ days }: { days: readonly PlanT[] }) {
  return (
    <ol class="trip-overview">
      {days.map((d, i) => {
        const top = [...d.stops].sort((a, b) => worth(b.place) - worth(a.place)).slice(0, 2).map((s) => s.place.name);
        return (
          <li key={i} style={{ "--day": `var(${dayToken(i)})` }}>
            <button type="button" class="trip-day-head" onClick={() => (tick(), showDay(i))} aria-label={`Day ${i + 1}, ${DAY[d.start.day.dow]}: ${top.join(" and ")}. Show this day`}>
              <span class="day-dot" aria-hidden="true" />
              <span class="trip-day-text">
                <span class="trip-day-title">
                  Day {i + 1} · {DAY[d.start.day.dow]}
                </span>
                <span class="trip-day-sub">
                  {[`${d.stops.length} ${d.stops.length === 1 ? "stop" : "stops"}`, d.walkM >= 100 && `${formatDuration(d.walkMin)} on foot`, d.rides > 0 && `${d.rides} ${d.rides === 1 ? "ride" : "rides"}`, `done by ${formatClock(d.endsAt)}`].filter(Boolean).join(" · ")}
                </span>
              </span>
              <Icon name="chevron" size={18} />
            </button>
            <ol class="trip-day-stops">
              {d.stops.map((s, n) => (
                <li key={s.place.id}>
                  <button type="button" class="trip-stop" onClick={() => S.openPlace(s.place.id, "list")} aria-label={`Stop ${n + 1}, ${s.place.name}, ${TIERS[s.place.tier].label}`}>
                    <span class="plan-num" aria-hidden="true">
                      {n + 1}
                    </span>
                    <span class="trip-stop-name">{s.place.name}</span>
                    <TierMark tier={s.place.tier} />
                  </button>
                </li>
              ))}
            </ol>
          </li>
        );
      })}
    </ol>
  );
}

/** One day: where it starts, each stop with the walk or ride to it, what's shut, and the maps app link. */
function Day({ plan, first, trip = false, startsNow = false }: { plan: PlanT; first: boolean; trip?: boolean; startsNow?: boolean }) {
  const city = S.city.value;
  return (
    <>
      {trip && (
        <p class="plan-day-when">
          {DAY[plan.start.day.dow]} from {formatClock(plan.startsAt)} · {plan.stops.length} stops · done by {formatClock(plan.endsAt)}
          {plan.walkM >= 100 && ` · ${formatDuration(plan.walkMin)} on foot`}
          {plan.rides > 0 && ` · ${plan.rides} ${plan.rides === 1 ? "ride" : "rides"}`}
        </p>
      )}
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
          <h3>Closed {first && startsNow ? "today" : `on ${DAY[plan.start.day.dow]}`}</h3>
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
      {!trip && <p class="plan-note">Walking times are straight-line estimates with an allowance for streets. Hours are as listed, so check the ones that matter. Holidays can change them.</p>}
    </>
  );
}

/** Arrow keys move between day tabs, as tabs do, and focus follows. */
function dayKey(e: KeyboardEvent, tabs: readonly number[], selected: number): void {
  const n = tabs.length;
  // Move from the tab that has focus, which need not be the selected one.
  const all = [...(e.currentTarget as HTMLElement).querySelectorAll("[role=tab]")];
  const focused = all.indexOf(e.target as Element);
  const i = focused >= 0 ? focused : tabs.indexOf(selected);
  const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
  if (next === null) return;
  e.preventDefault();
  const to = Math.max(0, Math.min(n - 1, next));
  showDay(tabs[to]!);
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
            {p.cat === "food" && ` · ${mealAt(stop.start)}`}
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

/** What a food stop is for at the time the plan gets there. */
function mealAt(min: number): string {
  return min < 10 * 60 + 30 ? "Breakfast" : min < 15 * 60 ? "Lunch" : min < 17 * 60 ? "Snack" : "Dinner";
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
