// Proves planTripDays() picks the city's best for N days and keeps each day to one area that fits.
// Run: node --experimental-strip-types scripts/check-trip.mjs
import { readFileSync } from "node:fs";
import { scheduleOf } from "../src/hours.ts";
import { parseCityData } from "../src/places.ts";
import { distanceM } from "../src/places.ts";
import { visitMinutes } from "../src/plan.ts";
import { RIVERS } from "../src/rivers.ts";
import { MEAL_M, planTripDays, TRIP_DAYS } from "../src/trip.ts";

let failures = 0;
const check = (ok, msg) => {
  if (!ok) {
    failures++;
    console.log(`FAIL ${msg}`);
  }
};

const day = { year: 2026, month: 12, day: 8, dow: 2, min: 540 }; // a Tuesday
const lines = [];
for (const slug of ["tokyo", "shanghai", "kyoto"]) {
  const { places } = parseCityData(slug, JSON.parse(readFileSync(new URL(`../public/data/${slug}.json`, import.meta.url), "utf8")));
  const byName = (re) => places.find((p) => re.test(p.name));
  const trip = (days, extra = {}) =>
    planTripDays({ places, days, must: [], skip: new Set(), start: { day, at: 540, from: null }, home: null, scheduleOf, visit: visitMinutes, rivers: RIVERS[slug], ...extra });

  let prev = 0;
  for (const n of TRIP_DAYS) {
    const t0 = performance.now();
    const plans = trip(n);
    const ms = performance.now() - t0;
    const ids = plans.flatMap((d) => d.stops.map((s) => s.place.id));
    check(plans.length >= 1 && plans.length <= n, `${slug} ${n} days: ${plans.length} day plans`);
    check(new Set(ids).size === ids.length, `${slug} ${n} days: no place twice`);
    check(plans.every((d) => d.endsAt <= 18 * 60), `${slug} ${n} days: every day done by 18:00 (${plans.map((d) => d.endsAt)})`);
    check(plans.every((d) => !d.stops.some((s) => s.issue?.kind === "closed" || s.issue?.kind === "lastEntry")), `${slug} ${n} days: no stop arrives to a shut door`);
    // One part of town a day: every stop within 3 km of the day's centre, give or take a short walk.
    for (const [i, d] of plans.entries()) {
      const pts = d.stops.map((s) => s.place);
      const span = Math.max(0, ...pts.flatMap((a) => pts.map((b) => distanceM(a, b))));
      check(span < 7500, `${slug} ${n} days: day ${i + 1} spans ${(span / 1000).toFixed(1)} km`);
    }
    check(ids.length >= prev, `${slug}: ${n} days hold fewer places (${ids.length}) than fewer days (${prev})`);
    prev = ids.length;
    check(ms < 1500, `${slug} ${n} days took ${ms.toFixed(0)} ms`);
    // The best must-sees are in any trip of two days or more.
    if (n >= 2) {
      const top = places.filter((p) => p.tier === "icon" && visitMinutes(p) <= 120).slice(0, 3);
      check(top.every((p) => ids.includes(p.id)), `${slug} ${n} days: top must-sees in (${top.filter((p) => !ids.includes(p.id)).map((p) => p.name)})`);
    }
    lines.push(`${slug} ${n}d: ${ids.length} places, ${ms.toFixed(0)} ms`);
  }

  // Saved places are always in; visited ones never are.
  const pick = places.filter((p) => p.tier === "spot")[300];
  const seen = byName(/./);
  const withSaved = trip(2, { must: [pick], skip: new Set([seen.id]) });
  const ids = withSaved.flatMap((d) => d.stops.map((s) => s.place.id));
  check(ids.includes(pick.id), `${slug}: saved ${pick.name} is in the trip`);
  check(!ids.includes(seen.id), `${slug}: visited ${seen.name} is left out`);
}

// Tokyo, three days: Tokyo Tower and Shibuya Crossing are both in, on different days.
{
  const { places } = parseCityData("tokyo", JSON.parse(readFileSync(new URL("../public/data/tokyo.json", import.meta.url), "utf8")));
  const plans = planTripDays({ places, days: 3, must: [], skip: new Set(), start: { day, at: 540, from: null }, home: null, scheduleOf, visit: visitMinutes, rivers: RIVERS.tokyo });
  const dayOf = (re) => plans.findIndex((d) => d.stops.some((s) => re.test(s.place.name)));
  const [tower, shibuya] = [dayOf(/^Tokyo Tower$/), dayOf(/^Shibuya Crossing$/)];
  check(tower >= 0 && shibuya >= 0 && tower !== shibuya, `Tokyo 3 days: Tokyo Tower on day ${tower + 1}, Shibuya Crossing on day ${shibuya + 1}`);
}

// Every day eats: in the cities with a food list, each day of a trip has a food stop, at a time it's open.
for (const slug of ["tokyo", "shanghai"]) {
  const { places } = parseCityData(slug, JSON.parse(readFileSync(new URL(`../public/data/${slug}.json`, import.meta.url), "utf8")));
  if (!places.some((p) => p.cat === "food")) continue;
  // The planner times meals by their hours, so a food place's hours must be ones the app can read.
  for (const p of places) if (p.cat === "food" && p.hours) check(scheduleOf(p) !== null, `${slug}: can't read the hours of ${p.name} ("${p.hours}")`);
  for (const n of [1, 3, 5]) {
    const plans = planTripDays({ places, days: n, must: [], skip: new Set(), start: { day, at: 540, from: null }, home: null, scheduleOf, visit: visitMinutes, rivers: RIVERS[slug] });
    // A day can only eat where the list has somewhere near (Pudong's Century Park has nothing listed yet).
    const reach = plans.filter((d) => places.some((p) => p.cat === "food" && d.stops.some((s) => distanceM(s.place, p) <= MEAL_M)));
    const fed = reach.filter((d) => d.stops.some((s) => s.place.cat === "food" && !s.issue));
    check(fed.length === reach.length && reach.length >= plans.length - 1, `${slug} ${n} days: ${plans.length - fed.length} of ${plans.length} days without a food stop (${plans.filter((d) => !fed.includes(d)).map((d) => d.stops.map((s) => s.place.name).join(" / ")).join("; ")})`);
  }
}

console.log(`trip: ${lines.join("; ")}`);
console.log(`trip: ${failures} failures`);
process.exitCode = failures ? 1 : 0;
