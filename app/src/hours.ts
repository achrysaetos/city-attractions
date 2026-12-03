/**
 * Opening hours as a schedule the app can ask "open now?". The card's hours text is written by
 * pipeline/details.py (humanised OSM opening_hours) or copied from a Wikivoyage listing, so it is
 * free text. parseHours() accepts only phrasings it can read completely and returns null for the
 * rest, because a wrong "Open" sends a traveller across town to a shut door.
 *
 * Public holidays are not modelled: a "holidays" rule is ignored, so on a holiday the status can be off.
 */

import type { Place } from "./domain.ts";

const schedules = new WeakMap<Place, Schedule | null>();

/** parseHours() of a place's hours, read once per place. */
export function scheduleOf(p: Place): Schedule | null {
  let s = schedules.get(p);
  if (s === undefined) schedules.set(p, (s = parseHours(p.hours)));
  return s;
}

/** Minutes from midnight. An end past 1440 runs into the next day. */
export type Span = readonly [start: number, end: number];

type DateSel = { readonly from: number; readonly to: number }; // month * 100 + day, inclusive, may wrap the new year

/** `adjust` rules ("Dec–Feb to 16:30") move the closing time on days already open; they never open a closed day. */
type Rule = { readonly dates: readonly DateSel[] | null; readonly days: ReadonlySet<number> | null; readonly spans: readonly Span[] | null; readonly adjust?: boolean };

export type Schedule = { readonly rules: readonly Rule[]; readonly lastEntry: number | null; readonly always: boolean };

/** A moment in the city's own time zone. dow 0 is Sunday. */
export type LocalTime = { readonly year: number; readonly month: number; readonly day: number; readonly dow: number; readonly min: number };

const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const DAY = String.raw`(?:mon|tue|wed|thu|fri|sat|sun)(?:day|nesday|sday|rsday|urday)?s?\b`;
const MONTH = String.raw`(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b`;
const TIME = String.raw`\d{1,2}(?::\d{2}(?:\s?(?:am|pm))?|\s?(?:am|pm))`;

type Token =
  | { t: "always" }
  | { t: "last"; min: number }
  | { t: "dates"; sel: DateSel }
  | { t: "spans"; span: Span }
  | { t: "days"; days: number[] }
  | { t: "holidays" }
  | { t: "closed" }
  | { t: "until"; min: number }
  | { t: "sep" };

const LEXER: [RegExp, (m: RegExpExecArray) => Token | null][] = [
  [/^(?:open 24 hours|24 hours daily|daily 24 ?hrs|always open|all day|24\/7)/, () => ({ t: "always" })],
  [new RegExp(String.raw`^\(?(?:last (?:entry|entrance|admission)|no entry after|tickets until|ticket sales end)(?: at)? (${TIME})\)?`), (m) => ({ t: "last", min: clock(m[1]!) })],
  [new RegExp(String.raw`^\(?last exit at ${TIME}\)?`), () => null],
  [new RegExp(String.raw`^(${TIME})\s?停止入馆`), (m) => ({ t: "last", min: clock(m[1]!) })],
  [new RegExp(String.raw`^(${MONTH}) (\d{1,2})\s?-\s?(?:(${MONTH}) )?(\d{1,2})\b(?!:)`), (m) => ({ t: "dates", sel: { from: md(m[1]!, m[2]!), to: md(m[3] ?? m[1]!, m[4]!) } })],
  // "Nov 16–Mar 9:00–16:00": the range runs to the end of March, and 9:00 is a time.
  [new RegExp(String.raw`^(${MONTH}) (\d{1,2})\s?-\s?(${MONTH})\b`), (m) => ({ t: "dates", sel: { from: md(m[1]!, m[2]!), to: md(m[3]!, "31") } })],
  [new RegExp(String.raw`^from (${MONTH}) to (${MONTH})\b`), (m) => ({ t: "dates", sel: { from: md(m[1]!, "1"), to: md(m[2]!, "31") } })],
  [new RegExp(String.raw`^(${MONTH}) (\d{1,2})\b(?!:)`), (m) => ({ t: "dates", sel: { from: md(m[1]!, m[2]!), to: md(m[1]!, m[2]!) } })],
  [new RegExp(String.raw`^(${MONTH})(?:\s?-\s?(${MONTH}))?:?`), (m) => ({ t: "dates", sel: { from: md(m[1]!, "1"), to: md(m[2] ?? m[1]!, "31") } })],
  [new RegExp(String.raw`^(${TIME})\s?-\s?(${TIME})(?: next day)?`), (m) => ({ t: "spans", span: span(clock(m[1]!), clock(m[2]!)) })],
  [new RegExp(String.raw`^${DAY} if ${DAY} is a (?:public )?holiday`), () => null],
  [new RegExp(String.raw`^(${DAY})(?:\s?-\s?(${DAY}))?`), (m) => ({ t: "days", days: dayRange(m[1]!, m[2] ?? m[1]!) })],
  [/^(?:daily|everyday|every day)\b/, () => ({ t: "days", days: [0, 1, 2, 3, 4, 5, 6] })],
  [/^(?:public )?holidays\b|^ph\b/, () => ({ t: "holidays" })],
  [/^(?:closed|off)\b/, () => ({ t: "closed" })],
  [new RegExp(String.raw`^(?:to|until) (${TIME})`), (m) => ({ t: "until", min: clock(m[1]!) })],
  [/^except (?:on )?(?:public )?holidays\b|^open on (?:public )?holidays\b/, () => null],
  [/^[,;]/, () => ({ t: "sep" })],
  [/^(?:[.:]|and\b|on\b|open\b|all year round\b)/, () => null],
];

function tokenize(text: string): Token[] | null {
  // A parenthesis is read as its own clause: "(last entry 16:30)", "(Fri to 20:00)".
  let s = text
    .toLowerCase()
    .replace(/[–—~]/g, "-")
    .replace(/[()（）]/g, ",")
    .replace(/\b(\d{1,2})\.(\d{2})\b/g, "$1:$2")
    .replace(/\s+/g, " ")
    .trim();
  if (s.endsWith("…")) return null;
  const out: Token[] = [];
  while (s) {
    s = s.trimStart();
    if (!s) break;
    let hit = false;
    for (const [re, make] of LEXER) {
      const m = re.exec(s);
      if (!m) continue;
      const tok = make(m);
      if (tok) out.push(tok);
      s = s.slice(m[0].length);
      hit = true;
      break;
    }
    if (!hit) return null;
  }
  return out;
}

/** `trailing`: the days or dates came after the times ("10:00–18:00 Apr–Oct"), so the next times start a new rule. */
type Draft = { dates: DateSel[] | null; days: Set<number> | null; holidays: boolean; spans: Span[]; closed: "none" | "lead" | "trail"; adjust: boolean; trailing: boolean };

const blank = (): Draft => ({ dates: null, days: null, holidays: false, spans: [], closed: "none", adjust: false, trailing: false });

/** Null unless every word of the text was understood. */
export function parseHours(text: string | undefined): Schedule | null {
  if (!text) return null;
  const tokens = tokenize(text);
  if (!tokens?.some((t) => t.t !== "sep")) return null;
  let lastEntry: number | null = null;
  let always = false;
  const drafts: Draft[] = [];
  let cur = blank();
  const finished = (d: Draft) => d.spans.length > 0 || d.closed === "trail";
  const push = () => {
    if (cur.spans.length || cur.closed !== "none" || cur.days || cur.dates || cur.holidays) drafts.push(cur);
    cur = blank();
  };

  const taken = new Set<number>();
  for (const [i, tok] of tokens.entries()) {
    if (taken.has(i)) continue;
    switch (tok.t) {
      case "always":
        always = true;
        break;
      case "last":
        lastEntry = tok.min;
        break;
      case "sep":
        break;
      case "spans":
        if (cur.closed !== "none" || cur.trailing) push();
        cur.spans.push(tok.span);
        break;
      case "closed":
        if (cur.spans.length || (cur.closed !== "none" && (cur.days || cur.dates))) push();
        if (cur.closed !== "none") return null;
        cur.closed = cur.days || cur.dates || cur.holidays ? "trail" : "lead";
        break;
      case "dates":
      case "days": {
        // "closed Mon and Dec 29-Jan 2" is two closures, not Mondays between those dates.
        const lead = cur.closed === "lead";
        // "closed Mon–Wed, Thu–Sun 10:00–16:30": days that lead into times start a new rule.
        const next = tokens.slice(i + 1).find((t) => t.t !== "days" && t.t !== "dates" && t.t !== "holidays" && t.t !== "sep");
        // "10:00–18:00 Apr–Oct, …": a scope written right after the times, ending the clause, belongs to them.
        const after = tokens.slice(i + 1).find((t) => t.t !== "days" && t.t !== "dates");
        const trails = tokens[i - 1]?.t === "spans" && !cur.days && !cur.dates && cur.closed === "none" && (!after || after.t === "sep" || after.t === "last");
        if (trails) cur.trailing = true;
        else if (lead && (cur.days || cur.dates) && (next?.t === "spans" || next?.t === "until")) {
          push();
        } else if (finished(cur)) push();
        else if (lead && (tok.t === "dates" ? cur.days : cur.dates)) {
          push();
          cur.closed = "lead";
        }
        if (tok.t === "dates") (cur.dates ??= []).push(tok.sel);
        else for (const d of tok.days) (cur.days ??= new Set()).add(d);
        break;
      }
      case "until": {
        // "Fri to 20:00": the usual opening time, a different closing time on the days named.
        // "to 16:30 Dec–Feb": the days or dates can follow.
        if (!(cur.days || cur.dates)) {
          if (finished(cur)) push();
          for (let j = i + 1; tokens[j]?.t === "dates" || tokens[j]?.t === "days"; j++) {
            const t = tokens[j]!;
            if (t.t === "dates") (cur.dates ??= []).push(t.sel);
            else if (t.t === "days") for (const d of t.days) (cur.days ??= new Set()).add(d);
            taken.add(j);
          }
        }
        const base = [...drafts].reverse().find((d) => d.spans.length);
        if (!base || cur.spans.length || cur.closed !== "none" || !(cur.days || cur.dates)) return null;
        cur.spans = base.spans.map(([a]) => span(a, tok.min));
        cur.adjust = true;
        break;
      }
      case "holidays":
        if (finished(cur)) push();
        cur.holidays = true;
        break;
    }
  }
  push();
  // "8:00-10:00 daily", "10:00–18:00 Apr–Oct, …": a bare day or date list after unscoped times scopes them.
  for (let i = drafts.length - 1; i > 0; i--) {
    const d = drafts[i]!, prev = drafts[i - 1]!;
    const bare = !d.spans.length && d.closed === "none" && !d.holidays && (d.days || d.dates);
    if (bare && prev.spans.length && prev.closed === "none" && !prev.days && !prev.dates) {
      prev.days = d.days;
      prev.dates = d.dates;
      drafts.splice(i, 1);
    }
  }

  if (always) {
    return drafts.every((d) => d.closed !== "none" && (d.days || d.dates)) ? { rules: drafts.map(toRule).filter((r) => r !== null), lastEntry, always: true } : null;
  }
  const rules: Rule[] = [];
  for (const d of drafts) {
    if (d.holidays && !d.days && !d.dates && !d.spans.length && d.closed === "none") continue;
    if (!d.spans.length && d.closed === "none") return null;
    if (d.closed !== "none" && !d.days && !d.dates && !d.holidays) return null;
    const r = toRule(d);
    if (r) rules.push(r);
  }
  if (!rules.some((r) => r.spans)) return null;
  return { rules, lastEntry, always: false };
}

/** A rule that names only public holidays can't be placed on a calendar, so it is dropped. */
function toRule(d: Draft): Rule | null {
  if (d.holidays && !d.days && !d.dates) return null;
  return { dates: d.dates, days: d.days, spans: d.closed !== "none" ? null : d.spans, ...(d.adjust ? { adjust: true } : {}) };
}

function clock(s: string): number {
  const m = /^(\d{1,2})(?::(\d{2}))?\s?(am|pm)?$/.exec(s.trim())!;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (m[3] === "pm" && h < 12) h += 12;
  if (m[3] === "am" && h === 12) h = 0;
  return h * 60 + min;
}

function span(a: number, b: number): Span {
  return [a, b <= a ? b + 1440 : b];
}

function md(month: string, day: string): number {
  return (MONTHS.indexOf(month.slice(0, 3)) + 1) * 100 + Number(day);
}

function dayRange(a: string, b: string): number[] {
  const i = DAY_NAMES.indexOf(a.slice(0, 3)), j = DAY_NAMES.indexOf(b.slice(0, 3));
  const out: number[] = [];
  for (let k = i; ; k = (k + 1) % 7) {
    out.push(k);
    if (k === j) return out;
  }
}

const inDates = (sel: DateSel, key: number): boolean => (sel.from <= sel.to ? key >= sel.from && key <= sel.to : key >= sel.from || key <= sel.to);

/** Later rules override earlier ones for the days they name, as in OSM opening_hours. */
export function spansOn(s: Schedule, date: Pick<LocalTime, "month" | "day" | "dow">): readonly Span[] {
  const key = date.month * 100 + date.day;
  let spans: readonly Span[] = s.always ? [[0, 1440]] : [];
  for (const r of s.rules) {
    if (r.dates && !r.dates.some((d) => inDates(d, key))) continue;
    if (r.days && !r.days.has(date.dow)) continue;
    if (r.adjust && !spans.length) continue;
    spans = r.spans ?? [];
  }
  return spans;
}

export type OpenStatus =
  | { readonly kind: "always" }
  | { readonly kind: "open"; readonly closes: number; readonly lastEntry: number | null }
  | { readonly kind: "closed"; readonly opens: { readonly inDays: number; readonly at: number; readonly dow: number } | null; readonly todayClosed: boolean };

function shift(t: LocalTime, days: number): LocalTime {
  const d = new Date(Date.UTC(t.year, t.month - 1, t.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), dow: d.getUTCDay(), min: 0 };
}

export function openStatus(s: Schedule, now: LocalTime): OpenStatus {
  const today = spansOn(s, now);
  const yesterday = spansOn(s, shift(now, -1));
  if (today.length === 1 && today[0]![0] === 0 && today[0]![1] >= 1440 && s.always) return { kind: "always" };
  for (const [, b] of yesterday) if (b > 1440 && now.min < b - 1440) return { kind: "open", closes: b - 1440, lastEntry: null };
  for (const [a, b] of today) if (now.min >= a && now.min < b) return { kind: "open", closes: b, lastEntry: s.lastEntry !== null && s.lastEntry > a && s.lastEntry < b ? s.lastEntry : null };
  const later = today.filter(([a]) => a > now.min).sort((x, y) => x[0] - y[0])[0];
  if (later) return { kind: "closed", opens: { inDays: 0, at: later[0], dow: now.dow }, todayClosed: false };
  for (let i = 1; i <= 7; i++) {
    const d = shift(now, i);
    const first = [...spansOn(s, d)].sort((x, y) => x[0] - y[0])[0];
    if (first) return { kind: "closed", opens: { inDays: i, at: first[0], dow: d.dow }, todayClosed: today.length === 0 };
  }
  return { kind: "closed", opens: null, todayClosed: today.length === 0 };
}

export type StatusTone = "open" | "soon" | "closed";
export type StatusLabel = {
  readonly tone: StatusTone;
  /** The coloured word or two: "Open", "Closes soon", "Closed today". */
  readonly head: string;
  /** What to know next: "closes 17:00", "opens Tue 9:00". Empty when there is nothing to add. */
  readonly tail: string;
  /** For list rows: "Open until 17:00", "Closed". */
  readonly short: string;
  readonly text: string;
};

const SOON = 60;
const DOW_LABEL = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function formatClock(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

const label = (tone: StatusTone, head: string, tail: string, short: string): StatusLabel => ({ tone, head, tail, short, text: tail ? `${head} · ${tail}` : head });

/** "Open · closes 17:00", "Closes soon · 16:30", "Closed today · opens Tue 9:00". */
export function statusLabel(st: OpenStatus, nowMin: number): StatusLabel {
  if (st.kind === "always") return label("open", "Open 24 hours", "", "Open 24 hours");
  if (st.kind === "open") {
    const closes = formatClock(st.closes);
    const minsLeft = (st.closes - nowMin + 1440) % 1440;
    if (st.lastEntry !== null && nowMin >= st.lastEntry) return label("soon", `Last entry was ${formatClock(st.lastEntry)}`, `closes ${closes}`, "Last entry passed");
    if (st.lastEntry !== null && st.lastEntry - nowMin <= SOON) return label("soon", `Last entry ${formatClock(st.lastEntry)}`, `closes ${closes}`, `Last entry ${formatClock(st.lastEntry)}`);
    if (minsLeft <= SOON) return label("soon", "Closes soon", closes, `Closes ${closes}`);
    return label("open", "Open", `closes ${closes}`, `Open until ${closes}`);
  }
  const head = st.todayClosed ? "Closed today" : "Closed";
  if (!st.opens) return label("closed", head, "", head);
  const at = formatClock(st.opens.at);
  const when = st.opens.inDays === 0 ? at : st.opens.inDays === 1 ? `tomorrow ${at}` : `${DOW_LABEL[st.opens.dow]} ${at}`;
  return label("closed", head, `opens ${when}`, st.opens.inDays === 0 ? `Opens ${at}` : head);
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Wall-clock time in a time zone, whatever zone the phone is set to. */
export function localTime(zone: string, at: Date = new Date()): LocalTime {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric", weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" });
    formatters.set(zone, f);
  }
  const parts = Object.fromEntries(f.formatToParts(at).map((p) => [p.type, p.value]));
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), dow: DOW_LABEL.indexOf(parts.weekday!), min: Number(parts.hour) * 60 + Number(parts.minute) };
}
