/**
 * A walking plan through saved places: an order, arrival times, and what the hours mean for each stop.
 * Pure. The order is found by local search over a full simulation of the day, so a museum that shuts
 * at 17:00 moves ahead of a park that never closes, even when that costs a few minutes of walking.
 */
import type { LngLat, Place } from "./domain.ts";
import { spansOn, type LocalTime, type Schedule } from "./hours.ts";
import { distanceM, walkMinutes } from "./places.ts";

export type Issue =
  | { readonly kind: "wait"; readonly until: number }
  | { readonly kind: "closed"; readonly opensAt: number | null }
  | { readonly kind: "lastEntry"; readonly at: number }
  | { readonly kind: "closesSoon"; readonly closes: number };

/** How to get from one stop to the next. "ride" is a metro, taxi or ferry: too far to walk, or across a river. */
export type Leg = { readonly m: number; readonly min: number; readonly mode: "walk" | "ride"; readonly river: boolean };

export type Barriers = readonly (readonly (readonly [number, number])[])[];

const LONG_WALK = 30;

/** Rides cost a wait plus about 20 km/h door to door; a river crossing is never walked as a straight line. */
export function legBetween(a: LngLat, b: LngLat, rivers: Barriers = []): Leg {
  const m = distanceM(a, b);
  const walk = walkMinutes(m);
  const ride = Math.round(12 + m / 1000 * 3);
  const river = rivers.some((line) => line.some((pt, i) => i > 0 && crosses([a.lon, a.lat], [b.lon, b.lat], line[i - 1]!, pt)));
  if (river) return { m, min: ride, mode: "ride", river };
  return walk > LONG_WALK && ride < walk ? { m, min: ride, mode: "ride", river } : { m, min: walk, mode: "walk", river };
}

function crosses(a: readonly [number, number], b: readonly [number, number], c: readonly [number, number], d: readonly [number, number]): boolean {
  const side = (p: readonly [number, number], q: readonly [number, number], r: readonly [number, number]) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

export type Stop = {
  readonly place: Place;
  /** From the previous stop, or from the start point. Null for a first stop with no start point. */
  readonly leg: Leg | null;
  readonly arrive: number;
  readonly start: number;
  readonly leave: number;
  readonly issue: Issue | null;
};

export type Plan = {
  /** The day, start time and start point this plan was made for. */
  readonly start: PlanStart;
  readonly stops: readonly Stop[];
  /** Saved places that don't open at all on the plan's day. */
  readonly closed: readonly Place[];
  readonly startsAt: number;
  readonly endsAt: number;
  readonly walkM: number;
  readonly walkMin: number;
  readonly rides: number;
};

export type PlanStart = { readonly day: LocalTime; readonly at: number; readonly from: LngLat | null };

const DEFAULT_VISIT: Partial<Record<Place["cat"], number>> = { museum: 75, nature: 45, religious: 40, historic: 40, entertainment: 90 };

/** Minutes to plan for a stop: the middle of the listed "Time to allow", else a default by kind. */
export function visitMinutes(p: Place): number {
  const v = p.visit?.toLowerCase();
  if (v) {
    if (v.includes("full day")) return 300;
    if (v.includes("half a day")) return 180;
    const nums = [...v.matchAll(/(\d+(?:\.\d+)?)\s*(min|hour)?/g)].map((m) => ({ n: Number(m[1]), unit: m[2] }));
    for (let i = nums.length - 2; i >= 0; i--) nums[i]!.unit ??= nums[i + 1]!.unit;
    const mins = nums.filter((x) => x.unit).map((x) => (x.unit === "hour" ? x.n * 60 : x.n));
    if (mins.length) {
      const mid = (Math.min(...mins) + Math.max(...mins)) / 2;
      return Math.min(240, Math.max(10, Math.round(mid / 5) * 5));
    }
  }
  return DEFAULT_VISIT[p.cat] ?? (p.tier === "icon" ? 60 : 30);
}

type Sim = { stops: Stop[]; cost: number };

type LegFn = (a: LngLat, b: LngLat) => Leg;

/** legBetween with its answers kept: local search asks for the same pairs thousands of times. */
function legCache(rivers: Barriers): LegFn {
  const seen = new Map<string, Leg>();
  return (a, b) => {
    const k = `${a.lon},${a.lat},${b.lon},${b.lat}`;
    let l = seen.get(k);
    if (!l) seen.set(k, (l = legBetween(a, b, rivers)));
    return l;
  };
}

function simulate(order: readonly Place[], start: PlanStart, scheduleOf: (p: Place) => Schedule | null, visit: (p: Place) => number, legOf: LegFn): Sim {
  let t = start.at;
  let pos: LngLat | null = start.from;
  let cost = 0;
  const stops: Stop[] = [];
  for (const p of order) {
    const leg = pos ? legOf(pos, p) : null;
    const arrive = t + (leg?.min ?? 0);
    let begin = arrive;
    let issue: Issue | null = null;
    const v = visit(p);
    const s = scheduleOf(p);
    if (s) {
      const spans = [...spansOn(s, start.day)].sort((a, b) => a[0] - b[0]);
      const inside = spans.find(([a, b]) => arrive >= a && arrive < b);
      const next = spans.find(([a]) => a > arrive);
      if (!inside && next) {
        begin = next[0];
        if (begin - arrive >= 10) issue = { kind: "wait", until: begin };
        cost += (begin - arrive) * 0.5;
      } else if (!inside) {
        issue = { kind: "closed", opensAt: null };
        cost += 600;
      }
      const span = inside ?? next;
      if (span) {
        if (s.lastEntry !== null && begin > s.lastEntry && s.lastEntry > span[0]) {
          issue = { kind: "lastEntry", at: s.lastEntry };
          cost += 400;
        } else if (begin + v > span[1]) {
          if (!issue) issue = { kind: "closesSoon", closes: span[1] };
          cost += (begin + v - span[1]) * 3;
        }
      }
    }
    const leave = begin + v;
    stops.push({ place: p, leg, arrive, start: begin, leave, issue });
    t = leave;
    pos = p;
  }
  cost += t - start.at;
  return { stops, cost };
}

function nearestNeighbour(first: Place | null, from: LngLat | null, rest: readonly Place[]): Place[] {
  const left = [...rest];
  const out: Place[] = [];
  let pos: LngLat | null = from;
  if (first) {
    out.push(first);
    left.splice(left.indexOf(first), 1);
    pos = first;
  }
  while (left.length) {
    let bi = 0;
    if (pos) {
      let bd = Infinity;
      left.forEach((q, i) => {
        const d = distanceM(pos!, q);
        if (d < bd) (bd = d), (bi = i);
      });
    }
    const [q] = left.splice(bi, 1);
    out.push(q!);
    pos = q!;
  }
  return out;
}

/** 2-opt reversals and single-stop moves until neither helps. */
function improve(order: Place[], cost: (o: readonly Place[]) => number): Place[] {
  let best = order, bestCost = cost(order);
  for (let round = 0, better = true; better && round < 50; round++) {
    better = false;
    const n = best.length;
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const rev = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)];
        const c = cost(rev);
        if (c < bestCost - 1e-9) (best = rev), (bestCost = c), (better = true);
      }
    }
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const moved = [...best];
        const [x] = moved.splice(i, 1);
        moved.splice(j, 0, x!);
        const c = cost(moved);
        if (c < bestCost - 1e-9) (best = moved), (bestCost = c), (better = true);
      }
    }
  }
  return best;
}

export function planWalk(places: readonly Place[], start: PlanStart, scheduleOf: (p: Place) => Schedule | null, visit: (p: Place) => number = visitMinutes, rivers: Barriers = []): Plan {
  const closed: Place[] = [];
  const open: Place[] = [];
  for (const p of places) {
    const s = scheduleOf(p);
    (s && spansOn(s, start.day).length === 0 ? closed : open).push(p);
  }
  const legOf = legCache(rivers);
  const cost = (o: readonly Place[]) => simulate(o, start, scheduleOf, visit, legOf).cost;
  let order: Place[] = [];
  if (open.length) {
    // With no start point, any stop can come first: try each and keep the best.
    // Each seed costs a full local search, so long lists try fewer.
    const tries = Math.max(2, Math.min(12, Math.floor(96 / open.length)));
    const seeds = start.from ? [nearestNeighbour(null, start.from, open)] : open.slice(0, tries).map((f) => nearestNeighbour(f, null, open));
    order = seeds.map((s) => improve(s, cost)).reduce((a, b) => (cost(b) < cost(a) ? b : a));
  }
  const { stops } = simulate(order, start, scheduleOf, visit, legOf);
  const walks = stops.flatMap((x) => (x.leg?.mode === "walk" ? [x.leg] : []));
  const walkM = walks.reduce((s, l) => s + l.m, 0);
  const walkMin = walks.reduce((s, l) => s + l.min, 0);
  return { start, stops, closed, startsAt: start.at, endsAt: stops.at(-1)?.leave ?? start.at, walkM, walkMin, rides: stops.filter((x) => x.leg?.mode === "ride").length };
}

/** Plan from now while there's a useful day left; before 6:00 from 9:00 today, after 18:00 from 9:00 tomorrow. */
export function planDay(now: LocalTime, forceTomorrow = false): { day: LocalTime; at: number; startsNow: boolean; tomorrow: boolean } {
  if (forceTomorrow) {
    const d = new Date(Date.UTC(now.year, now.month - 1, now.day + 1));
    return { day: { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), dow: d.getUTCDay(), min: 9 * 60 }, at: 9 * 60, startsNow: false, tomorrow: true };
  }
  if (now.min >= 6 * 60 && now.min <= 18 * 60) return { day: now, at: Math.ceil(now.min / 5) * 5, startsNow: true, tomorrow: false };
  const tomorrow = now.min > 18 * 60;
  const d = new Date(Date.UTC(now.year, now.month - 1, now.day + (tomorrow ? 1 : 0)));
  return { day: { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), dow: d.getUTCDay(), min: 9 * 60 }, at: 9 * 60, startsNow: false, tomorrow };
}

/** Stops the plan can't really visit: shut on arrival, past last entry, or shut all day. */
export function missedStops(plan: Plan): number {
  return plan.closed.length + plan.stops.filter((s) => s.issue?.kind === "closed" || s.issue?.kind === "lastEntry").length;
}

export function formatDuration(min: number): string {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

export const DAY_START = 9 * 60;
/** A plan that runs past this is more than a day. */
export const DAY_END = 19 * 60 + 30;

export function addDays(t: LocalTime, n: number): LocalTime {
  const d = new Date(Date.UTC(t.year, t.month - 1, t.day + n));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), dow: d.getUTCDay(), min: DAY_START };
}

/**
 * Saved places as one plan per day: grouped by area so each day is a walk, balanced by time, and a
 * place shut on its day moves to a day it's open. Later days set out from `home` when there is one.
 * One day when everything fits.
 */
export function planTrip(places: readonly Place[], start: PlanStart, scheduleOf: (p: Place) => Schedule | null, visit: (p: Place) => number = visitMinutes, rivers: Barriers = [], home: LngLat | null = null): Plan[] {
  // Visits alone already overflow the day: skip planning it as one, which is the slow case.
  const rough = start.at + places.reduce((s, p) => s + visit(p) + 10, 0);
  const one = rough > DAY_END + 90 ? null : planWalk(places, start, scheduleOf, visit, rivers);
  if (one && (one.endsAt <= DAY_END || places.length < 3)) return [one];
  const need = (one?.endsAt ?? rough) - DAY_START;
  let best: Plan[] = one ? [one] : [];
  for (let k = Math.min(7, places.length, Math.max(2, Math.ceil(need / (DAY_END - DAY_START)))); k <= Math.min(places.length, 7); k++) {
    const starts = Array.from({ length: k }, (_, i): PlanStart => (i === 0 ? start : { day: addDays(start.day, i), at: DAY_START, from: home }));
    let groups = cluster(places, k, visit, start.at > DAY_START + 60 ? (DAY_END - start.at) / (DAY_END - DAY_START) : 1);
    groups = orderDays(groups, start);
    groups = moveClosed(groups, starts, scheduleOf);
    best = groups.map((g, i) => planWalk(g, starts[i]!, scheduleOf, visit, rivers));
    if (best.every((p) => p.endsAt <= DAY_END + 30)) return best;
  }
  return best;
}

type Pt = { lon: number; lat: number };
const centroid = (ps: readonly Pt[]): Pt => ({ lon: ps.reduce((s, p) => s + p.lon, 0) / ps.length, lat: ps.reduce((s, p) => s + p.lat, 0) / ps.length });

/** k-means from spread-out seeds, then members move out of overfull days to the nearest day with room.
 *  `firstShare` is how much of a full day the first day has, when it starts late. */
export function cluster(places: readonly Place[], k: number, visit: (p: Place) => number, firstShare: number): Place[][] {
  const mid = centroid(places);
  const seeds: Pt[] = [places.reduce((a, b) => (distanceM(mid, b) > distanceM(mid, a) ? b : a))];
  while (seeds.length < k) seeds.push(places.reduce((a, b) => (Math.min(...seeds.map((s) => distanceM(s, b))) > Math.min(...seeds.map((s) => distanceM(s, a))) ? b : a)));
  let centres = seeds.map((s) => ({ lon: s.lon, lat: s.lat }));
  let groups: Place[][] = [];
  for (let round = 0; round < 12; round++) {
    groups = centres.map(() => []);
    for (const p of places) groups[nearest(centres, p)]!.push(p);
    centres = groups.map((g, i) => (g.length ? centroid(g) : centres[i]!));
  }
  const load = (g: readonly Place[]) => g.reduce((s, p) => s + visit(p) + 15, 0);
  const total = load(places);
  const cap = (i: number) => Math.max((total / (k - 1 + firstShare)) * (i === 0 ? firstShare : 1) * 1.15, ...places.map((p) => visit(p) + 15));
  // The smallest group takes the shortened first day.
  groups.sort((a, b) => load(a) - load(b));
  for (let guard = 0; guard < places.length * k; guard++) {
    const over = groups.findIndex((g, i) => load(g) > cap(i));
    if (over < 0) break;
    let move: { p: Place; to: number; d: number } | null = null;
    for (const p of groups[over]!) {
      groups.forEach((g, j) => {
        if (j === over || load(g) + visit(p) + 15 > cap(j)) return;
        const d = distanceM(p, g.length ? centroid(g) : p);
        if (!move || d < move.d) move = { p, to: j, d };
      });
    }
    if (!move) break;
    const { p, to } = move;
    groups[over] = groups[over]!.filter((x) => x !== p);
    groups[to]!.push(p);
  }
  return groups.filter((g) => g.length);
}

function nearest(centres: readonly Pt[], p: Pt): number {
  let bi = 0, bd = Infinity;
  centres.forEach((c, i) => {
    const d = distanceM(c, p);
    if (d < bd) (bd = d), (bi = i);
  });
  return bi;
}

/** Day one starts where you are when there's a start point; the rest follow by proximity. */
export function orderDays(groups: Place[][], start: PlanStart): Place[][] {
  if (!start.from || groups.length < 2) return groups;
  const from = start.from;
  const [first, ...rest] = groups;
  // Keep the smallest group first (it may be a short day), unless another group is right where you are.
  const here = groups.reduce((a, b) => (distanceM(from, centroid(b)) < distanceM(from, centroid(a)) ? b : a));
  return here === first || distanceM(from, centroid(here)) > 1500 ? groups : [here, ...[first!, ...rest].filter((g) => g !== here)];
}

/** A place shut all day on its day moves to the open day whose group is nearest. */
export function moveClosed(groups: Place[][], starts: readonly PlanStart[], scheduleOf: (p: Place) => Schedule | null): Place[][] {
  const out = groups.map((g) => [...g]);
  const openOn = (p: Place, i: number) => {
    const s = scheduleOf(p);
    return !s || spansOn(s, starts[i]!.day).length > 0;
  };
  out.forEach((g, i) => {
    for (const p of [...g]) {
      if (openOn(p, i)) continue;
      const options = out.map((h, j) => ({ j, d: h.length ? distanceM(p, centroid(h)) : Infinity })).filter(({ j }) => j !== i && openOn(p, j));
      if (!options.length) continue;
      const to = options.reduce((a, b) => (b.d < a.d ? b : a)).j;
      out[i] = out[i]!.filter((x) => x !== p);
      out[to]!.push(p);
    }
  });
  return out.filter((g) => g.length);
}
