// Proves parseHours() reads the phrasings it claims and refuses the rest, and reports how many places
// in each city get an open-now status. Run: node --experimental-strip-types scripts/check-hours.mjs
import { readFileSync } from "node:fs";
import { formatClock, openStatus, parseHours, spansOn, statusLabel } from "../src/hours.ts";

// 2026-12-07 is a Monday.
const at = (dow, hhmm, month = 12, day = 6 + (dow === 0 ? 7 : dow)) => {
  const [h, m] = hhmm.split(":").map(Number);
  return { year: 2026, month, day, dow, min: h * 60 + m };
};
const fmt = (spans) => spans.map(([a, b]) => `${formatClock(a)}-${formatClock(b)}`).join(" ") || "closed";

// Each expected week is listed Monday first.
const week = [
  ["Tue–Sun 10:00–17:00", ["closed", "10:00-17:00", "10:00-17:00", "10:00-17:00", "10:00-17:00", "10:00-17:00", "10:00-17:00"]],
  ["Daily 9:00–23:00", Array(7).fill("9:00-23:00")],
  ["Mon closed, Tue–Sun 10:00–17:00, Dec 28-Jan 04 closed", ["closed", ...Array(6).fill("10:00-17:00")]],
  ["9:00–16:00, closed on Mondays", ["closed", ...Array(6).fill("9:00-16:00")]],
  ["9:00–17:00 Closed Monday", ["closed", ...Array(6).fill("9:00-17:00")]],
  ["Tue–Sun 10:00–17:00 (last entry 16:30); closed Mon and Dec 29–Jan 2", ["closed", ...Array(6).fill("10:00-17:00")]],
  ["Tue–Wed, Sat–Sun 10:00–18:00, Thu–Fri 10:00–20:00", ["closed", "10:00-18:00", "10:00-18:00", "10:00-20:00", "10:00-20:00", "10:00-18:00", "10:00-18:00"]],
  ["Daily 10:00–13:00, 14:00–17:00", Array(7).fill("10:00-13:00 14:00-17:00")],
  ["Sun–Thu 12:00–6:00, Fri Sat 12:00–8:00", ["12:00-6:00", "12:00-6:00", "12:00-6:00", "12:00-6:00", "12:00-8:00", "12:00-8:00", "12:00-6:00"]],
  ["7 AM–7 PM everyday", Array(7).fill("7:00-19:00")],
  ["Daily 9:00–17:00, Tue closed, holidays 9:00–17:00", ["9:00-17:00", "closed", "9:00-17:00", "9:00-17:00", "9:00-17:00", "9:00-17:00", "9:00-17:00"]],
  ["Mon–Wed closed, Thu–Sun,holidays 11:00–17:30", ["closed", "closed", "closed", "11:00-17:30", "11:00-17:30", "11:00-17:30", "11:00-17:30"]],
  ["10:00–18:00, no entry after 17:00, closed on Mondays", ["closed", ...Array(6).fill("10:00-18:00")]],
  ["9:30–17:00, Fri–Sat to 20:00; closed Mon", ["closed", "9:30-17:00", "9:30-17:00", "9:30-17:00", "9:30-20:00", "9:30-20:00", "9:30-17:00"]],
  ["10:00–18:00 (Fri to 20:00), closed Mon", ["closed", "10:00-18:00", "10:00-18:00", "10:00-18:00", "10:00-20:00", "10:00-18:00", "10:00-18:00"]],
  ["10:00–17:00, closed Mon, closed Dec 28–Jan 4", ["closed", ...Array(6).fill("10:00-17:00")]],
  ["9:00–17:00 (last entry 16:00), closed Mon except public holidays", ["closed", ...Array(6).fill("9:00-17:00")]],
  ["9:30–16:00; closed Mon (Tue if Mon is a holiday)", ["closed", ...Array(6).fill("9:30-16:00")]],
  ["closed Mon–Wed, Thu–Sun 10:00–16:30", ["closed", "closed", "closed", "10:00-16:30", "10:00-16:30", "10:00-16:30", "10:00-16:30"]],
  ["Tue–Sat 9:30–16:30, closed Sun–Mon", ["closed", "9:30-16:30", "9:30-16:30", "9:30-16:30", "9:30-16:30", "9:30-16:30", "closed"]],
  ["Mon–Fri 11:00–19:00, Sat 11:00–17:00, closed Sun, holidays", ["11:00-19:00", "11:00-19:00", "11:00-19:00", "11:00-19:00", "11:00-19:00", "11:00-17:00", "closed"]],
  ["9:30–16:30 (last entry 16:00); closed Mon and Thu", ["closed", "9:30-16:30", "9:30-16:30", "closed", "9:30-16:30", "9:30-16:30", "9:30-16:30"]],
];
let failures = 0;
const fail = (msg) => {
  failures++;
  console.log(`FAIL ${msg}`);
};
for (const [text, want] of week) {
  const s = parseHours(text);
  if (!s) {
    fail(`refused "${text}"`);
    continue;
  }
  for (let i = 0; i < 7; i++) {
    const dow = (i + 1) % 7;
    const got = fmt(spansOn(s, at(dow, "12:00")));
    if (got !== want[i]) fail(`"${text}" on dow ${dow}: ${got}, want ${want[i]}`);
  }
}

const dated = [
  ["Mon closed, Tue–Sun 10:00–17:00, Dec 28-Jan 04 closed", 12, 30, 3, "closed"],
  ["Mon closed, Tue–Sun 10:00–17:00, Dec 28-Jan 04 closed", 1, 5, 1, "closed"],
  ["Mon closed, Tue–Sun 10:00–17:00, Dec 28-Jan 04 closed", 1, 6, 2, "10:00-17:00"],
  ["Tue–Sun 10:00–17:00 (last entry 16:30); closed Mon and Dec 29–Jan 2", 1, 1, 5, "closed"],
  ["Apr–Sep 9:30–17:30, Oct–Mar 9:30–16:30, Mon closed", 7, 14, 2, "9:30-17:30"],
  ["Apr–Sep 9:30–17:30, Oct–Mar 9:30–16:30, Mon closed", 11, 3, 2, "9:30-16:30"],
  ["Apr–Sep 9:30–17:30, Oct–Mar 9:30–16:30, Mon closed", 11, 2, 1, "closed"],
  ["Daily,holidays 10:00–19:00, Dec 31 10:00–17:30, Jan 01 closed", 12, 31, 4, "10:00-17:30"],
  ["Daily,holidays 10:00–19:00, Dec 31 10:00–17:30, Jan 01 closed", 1, 1, 5, "closed"],
  ["Mar 21-Sep 22 Daily 9:00–18:00, Sep 23-Mar 20 Daily 9:00–17:00", 1, 10, 6, "9:00-17:00"],
  ["9:30–17:00 (Nov–Feb to 16:30), closed Mon", 1, 14, 3, "9:30-16:30"],
  ["9:30–17:00 (Nov–Feb to 16:30), closed Mon", 6, 10, 3, "9:30-17:00"],
  ["10:00–17:00, closed Mon, closed Dec 28–Jan 4", 1, 2, 5, "closed"],
  // Seasonal hours: the season's own times, written before or after them, override the base times.
  ["Daily 8:30–17:00 (Nov 16–Mar 9:00–16:00)", 1, 14, 3, "9:00-16:00"],
  ["Daily 8:30–17:00 (Nov 16–Mar 9:00–16:00)", 11, 10, 2, "8:30-17:00"],
  ["Daily 8:30–17:00 (Nov 16–Mar 9:00–16:00)", 3, 31, 2, "9:00-16:00"],
  ["9:00–17:00 (to 16:30 Dec–Feb)", 2, 10, 2, "9:00-16:30"],
  ["9:00–17:00 (to 16:30 Dec–Feb)", 3, 10, 2, "9:00-17:00"],
  ["8:40–17:00 (until 16:30 from Dec to Feb)", 12, 10, 4, "8:40-16:30"],
  ["8:40–17:00 (until 16:30 from Dec to Feb)", 11, 30, 1, "8:40-17:00"],
  ["10:00–16:30 (to 16:00 Dec–Mar), closed Wed", 12, 9, 3, "closed"],
  ["10:00–16:30 (to 16:00 Dec–Mar), closed Wed", 12, 10, 4, "10:00-16:00"],
  ["10:00–18:00 Apr–Oct, 10:00–17:30 Nov–Mar; closed Mon", 5, 5, 2, "10:00-18:00"],
  ["10:00–18:00 Apr–Oct, 10:00–17:30 Nov–Mar; closed Mon", 1, 6, 2, "10:00-17:30"],
  ["10:00–18:00 Apr–Oct, 10:00–17:30 Nov–Mar; closed Mon", 1, 5, 1, "closed"],
  ["7:30–17:00 Mar–Oct, 7:30–16:30 Nov–Feb", 2, 1, 0, "7:30-16:30"],
  ["9:00–17:00, closed Mon (Sep, Mar to 16:30; Oct–Feb to 16:00)", 9, 8, 2, "9:00-16:30"],
  ["9:00–17:00, closed Mon (Sep, Mar to 16:30; Oct–Feb to 16:00)", 11, 3, 2, "9:00-16:00"],
  ["9:00–17:00, closed Mon (Sep, Mar to 16:30; Oct–Feb to 16:00)", 6, 2, 2, "9:00-17:00"],
  ["9:00–17:00, closed Mon (Sep, Mar to 16:30; Oct–Feb to 16:00)", 11, 2, 1, "closed"],
  ["8:30–17:00 (Mar 1–14 and Oct to 17:30; Mar 15–Sep to 18:00)", 3, 10, 2, "8:30-17:30"],
  ["8:30–17:00 (Mar 1–14 and Oct to 17:30; Mar 15–Sep to 18:00)", 7, 10, 5, "8:30-18:00"],
  ["8:30–17:00 (Mar 1–14 and Oct to 17:30; Mar 15–Sep to 18:00)", 12, 10, 4, "8:30-17:00"],
  ["9:00–17:00（16:00停止入馆）", 6, 2, 2, "9:00-17:00"],
  ["09.00 – 11:30 and 14.00 – 16.30", 6, 2, 2, "9:00-11:30 14:00-16:30"],
];
for (const [text, month, day, dow, want] of dated) {
  const s = parseHours(text);
  const got = s ? fmt(spansOn(s, { month, day, dow })) : "refused";
  if (got !== want) fail(`"${text}" on ${month}/${day}: ${got}, want ${want}`);
}

for (const text of [
  "Tue-Sun",
  "9:30–17:00 (to 16:00 in winter); closed Aug 13–17 and Dec 29–31",
  "9:00–17:00, 2nd and 4th Mon closed",
  "Mon-Sat 5:00–17:00; closed holidays and most Wednesdays",
  "Observation Deck 10:09–21:00 (last admission 20:30)",
  "Mar–Oct Tue–Sun 10:00–18:00, Nov–Feb Tue–Sun 10:00–16:30, Mon closed, Dec…",
  "12:00-sunset",
  "Museum: 10:00–17:00 (last entry 16:30); closed Tue (Wed if Tue is a holiday)",
  "by appointment",
  "Last Sun of each month, doors 19:00",
  "Daily 8:15–20:30, Dec29-Jan 03 closed, May Sun [3] closed",
  "5:00–19:00 (summer), 6:00–18:00 (winter)",
  "10:00–17:00, closed Tue (whole museum closed until mid-April 2027)",
  "10:00–19:00 (Sat, Sun and holidays to 20:00); closed some Wed",
]) {
  if (parseHours(text)) fail(`accepted "${text}"`);
}

const label = (text, now) => {
  const s = parseHours(text);
  return s ? statusLabel(openStatus(s, now), now.min).text : "refused";
};
for (const [text, now, want] of [
  ["Tue–Sun 10:00–17:00", at(2, "11:00"), "Open · closes 17:00"],
  ["Tue–Sun 10:00–17:00", at(2, "16:20"), "Closes soon · 17:00"],
  ["Tue–Sun 10:00–17:00", at(2, "8:00"), "Closed · opens 10:00"],
  ["Tue–Sun 10:00–17:00", at(1, "11:00"), "Closed today · opens tomorrow 10:00"],
  ["Tue–Sun 10:00–17:00", at(0, "18:00"), "Closed · opens Tue 10:00"],
  ["Tue–Sun 10:00–17:00 (last entry 16:30); closed Mon", at(3, "16:40"), "Last entry was 16:30 · closes 17:00"],
  ["Tue–Sun 10:00–17:00 (last entry 16:30); closed Mon", at(3, "15:45"), "Last entry 16:30 · closes 17:00"],
  ["Daily 10:00–1:00", at(3, "0:30"), "Closes soon · 1:00"],
  ["Daily 7:00–3:00 next day", at(3, "1:00"), "Open · closes 3:00"],
  ["Open 24 hours", at(3, "4:00"), "Open 24 hours"],
]) {
  const got = label(text, now);
  if (got !== want) fail(`"${text}" at ${formatClock(now.min)} dow ${now.dow}: "${got}", want "${want}"`);
}

for (const slug of ["tokyo", "shanghai", "kyoto"]) {
  const { places } = JSON.parse(readFileSync(new URL(`../public/data/${slug}.json`, import.meta.url), "utf8"));
  const withHours = places.filter((p) => p.hours);
  const read = withHours.filter((p) => parseHours(p.hours));
  const top = places.filter((p) => p.rank <= 200 && p.hours);
  console.log(`hours ${slug}: ${read.length} of ${withHours.length} hours texts read (${top.filter((p) => parseHours(p.hours)).length} of ${top.length} in the top 200)`);
}
console.log(`hours: ${failures} failures`);
process.exitCode = failures ? 1 : 0;
