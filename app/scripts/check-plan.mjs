// Proves planWalk() orders stops sensibly and respects opening hours.
// Run: node --experimental-strip-types scripts/check-plan.mjs
import { parseHours } from "../src/hours.ts";
import { planDay, planWalk, visitMinutes } from "../src/plan.ts";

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

// Twenty stops plan quickly.
const many = Array.from({ length: 20 }, (_, i) => place(`S${i}`, 139.7 + Math.sin(i * 7) * 0.03, 35.68 + Math.cos(i * 3) * 0.03));
const t0 = performance.now();
planWalk(many, { day, at: 600, from: null }, sched, () => 30);
const ms = performance.now() - t0;
check(ms < 1500, `20 stops took ${ms.toFixed(0)} ms`);
console.log(`plan: 20 stops in ${ms.toFixed(0)} ms, ${failures} failures`);
process.exitCode = failures ? 1 : 0;
