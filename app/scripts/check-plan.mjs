// Proves planWalk() orders stops sensibly and respects opening hours.
// Run: node --experimental-strip-types scripts/check-plan.mjs
import { readFileSync } from "node:fs";
import { parseHours } from "../src/hours.ts";
import { DAY_END, legBetween, planDay, planTrip, planWalk, visitMinutes } from "../src/plan.ts";
import { RIVERS } from "../src/rivers.ts";

let failures = 0;
const check = (ok, msg) => {
  if (!ok) {
    failures++;
    console.log(`FAIL ${msg}`);
  }
};

const place = (id, lon, lat, extra = {}) => ({ id, name: id, lon, lat, cat: "sight", tier: "spot", rank: 1, ...extra });
const day = { year: 2026, month: 12, day: 8, dow: 2, min: 0 }; // a Tuesday
const sched = (p) => parseHours(p.hours);
const names = (plan) => plan.stops.map((s) => s.place.id).join(" ");

// Five points on a line, saved in a scrambled order: the walk goes end to end.
const line = ["C", "A", "E", "B", "D"].map((id) => place(id, 139.7 + "ABCDE".indexOf(id) * 0.005, 35.68));
const flat = planWalk(line, { day, at: 600, from: null }, sched, () => 30);
check(names(flat) === "A B C D E" || names(flat) === "E D C B A", `line order: ${names(flat)}`);
check(flat.stops[0].leg === null && flat.stops[1].leg.min > 0, "first stop has no leg, later stops do");

// From a start point beside E, the walk begins at E.
const fromE = planWalk(line, { day, at: 600, from: { lon: 139.7205, lat: 35.68 } }, sched, () => 30);
check(names(fromE) === "E D C B A", `from E: ${names(fromE)}`);

// A museum at the far end that closes at 12:00 comes first, even though it's further away.
const museum = place("M", 139.72, 35.68, { hours: "Tue–Sun 9:00–12:00" });
const park = place("P", 139.7, 35.68);
const near = place("N", 139.701, 35.68);
const timed = planWalk([park, near, museum], { day, at: 600, from: { lon: 139.699, lat: 35.68 } }, sched, () => 60);
check(timed.stops[0].place.id === "M", `closing museum first: ${names(timed)}`);
check(timed.stops.every((s) => s.issue?.kind !== "closed"), "no stop arrives to a shut door");

// Closed all day on Monday: listed apart, not routed.
const monday = { ...day, day: 7, dow: 1 };
const mondayPlan = planWalk([park, museum], { day: monday, at: 600, from: null }, sched, () => 30);
check(mondayPlan.closed.map((p) => p.id).join() === "M" && names(mondayPlan) === "P", `closed Monday: ${names(mondayPlan)} / closed ${mondayPlan.closed.map((p) => p.id)}`);

// Arriving before opening waits for the door.
const early = planWalk([place("L", 139.7, 35.68, { hours: "Daily 10:00–17:00" })], { day, at: 9 * 60, from: null }, sched, () => 30);
check(early.stops[0].start === 600 && early.stops[0].issue?.kind === "wait", "waits for opening");

for (const [visit, want] of [["1–2 hours", 90], ["30 min", 30], ["15–30 min", 25], ["30 min–1 hour", 45], ["Half a day", 180], ["Full day", 300], ["2–3 hours for a performance", 150]]) {
  const got = visitMinutes(place("V", 0, 0, { visit }));
  check(got === want, `visit "${visit}": ${got}, want ${want}`);
}

check(planDay({ ...day, min: 14 * 60 + 2 }).at === 14 * 60 + 5, "starts now, rounded up to 5 min");
const late = planDay({ ...day, min: 20 * 60 });
check(late.tomorrow && late.day.dow === 3 && late.at === 540, "after 18:00 plans tomorrow from 9:00");
const dawn = planDay({ ...day, min: 4 * 60 });
check(!dawn.tomorrow && !dawn.startsNow && dawn.day.dow === 2, "before 6:00 plans today from 9:00");

// A river in the way is never walked as a straight line; a long leg becomes a ride; a short one stays a walk.
const river = [[[139.705, 35.6], [139.705, 35.8]]];
const westBank = { lon: 139.703, lat: 35.68 }, eastBank = { lon: 139.707, lat: 35.68 }, alsoWest = { lon: 139.703, lat: 35.683 };
check(legBetween(westBank, eastBank, river).mode === "ride" && legBetween(westBank, eastBank, river).river, "crossing the river is a ride");
check(legBetween(westBank, alsoWest, river).mode === "walk", "same bank is a walk");
const far = legBetween({ lon: 139.7, lat: 35.68 }, { lon: 139.75, lat: 35.68 });
check(far.mode === "ride" && far.min < 40, `4.5 km is a ride of ${far.min} min`);
// The Bund to the Oriental Pearl Tower crosses the Huangpu; the Bund to Yuyuan Garden doesn't.
const sh = JSON.parse(readFileSync(new URL("../public/data/shanghai.json", import.meta.url), "utf8")).places;
const [bund, pearl, yuyuan] = [/^The Bund/, /^Oriental Pearl/, /^Yuyuan Garden/].map((re) => sh.find((p) => re.test(p.name)));
check(legBetween(bund, pearl, RIVERS.shanghai).river, "Bund to Oriental Pearl crosses the Huangpu");
check(!legBetween(bund, yuyuan, RIVERS.shanghai).river, "Bund to Yuyuan stays in Puxi");

// Twenty stops plan quickly.
const many = Array.from({ length: 20 }, (_, i) => place(`S${i}`, 139.7 + Math.sin(i * 7) * 0.03, 35.68 + Math.cos(i * 3) * 0.03));
const t0 = performance.now();
planWalk(many, { day, at: 600, from: null }, sched, () => 30);
const ms = performance.now() - t0;
check(ms < 1500, `20 stops took ${ms.toFixed(0)} ms`);

// A day that fits stays one day.
check(planTrip(line, { day, at: 600, from: null }, sched, () => 30).length === 1, "five short stops are one day");

// Two far-apart neighbourhoods of long visits split into two days, one area each, each done by evening.
const west = Array.from({ length: 5 }, (_, i) => place(`W${i}`, 139.60 + i * 0.002, 35.68));
const east = Array.from({ length: 5 }, (_, i) => place(`E${i}`, 139.80 + i * 0.002, 35.68));
const trip = planTrip([...west, ...east].sort(() => 0.5 - Math.random()), { day, at: 540, from: null }, sched, () => 100);
check(trip.length === 2, `two areas of long visits take ${trip.length} days`);
check(trip.every((d) => new Set(d.stops.map((s) => s.place.id[0])).size === 1), `each day keeps to one area: ${trip.map(names).join(" | ")}`);
check(trip.every((d) => d.endsAt <= DAY_END + 30), `each day ends by evening: ${trip.map((d) => d.endsAt)}`);
check(trip[1].stops.length && trip[1].startsAt === 540, "day two starts at 9:00");

// Later days set out from where you're staying: their first stop has a leg from there.
const stay = { lon: 139.70, lat: 35.69 };
const homeTrip = planTrip([...west, ...east], { day, at: 540, from: null }, sched, () => 100, [], stay);
check(homeTrip.length >= 2 && homeTrip.slice(1).every((d) => d.start.from === stay && d.stops[0].leg !== null), "later days start from home");

// A place shut on day one's weekday moves to a day it's open.
const shutTue = place("W9", 139.601, 35.681, { hours: "Wed–Mon 9:00–17:00, closed Tue" });
const moved = planTrip([...west, ...east, shutTue], { day, at: 540, from: null }, sched, () => 100);
const dayOf = moved.findIndex((d) => d.stops.some((s) => s.place.id === "W9"));
check(dayOf >= 0 && moved.every((d) => !d.closed.length), `closed-Tuesday place routed on day ${dayOf + 1}, none left closed`);

// Every Tokyo place with a visit time, saved at once: every place lands on exactly one day.
const tk = JSON.parse(readFileSync(new URL("../public/data/tokyo.json", import.meta.url), "utf8")).places.filter((p) => p.tier !== "area").slice(0, 25);
const t1 = performance.now();
const tkTrip = planTrip(tk, { day, at: 540, from: null }, sched);
const tkMs = performance.now() - t1;
const seen = tkTrip.flatMap((d) => [...d.stops.map((s) => s.place.id), ...d.closed.map((p) => p.id)]);
check(seen.length === tk.length && new Set(seen).size === tk.length, `25 Tokyo places each on one day (${seen.length})`);
check(tkMs < 1500, `25-place trip took ${tkMs.toFixed(0)} ms`);
console.log(`trip: 25 Tokyo places in ${tkTrip.length} days (${tkTrip.map((d) => d.stops.length).join("/")}), ${tkMs.toFixed(0)} ms`);
console.log(`plan: 20 stops in ${ms.toFixed(0)} ms, ${failures} failures`);
process.exitCode = failures ? 1 : 0;
