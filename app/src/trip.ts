/**
 * A trip of N days: the places most worth the time, then one walk a day through them. Pure.
 *
 * Choosing is a small orienteering problem. Each place has a value (its tier and rank) and a cost
 * (the time to see it plus the time to get there from the nearest place already chosen), and the
 * days hold a fixed number of minutes. Greedy by value per minute picks clusters over scatter, so a
 * day in Ueno beats a day spent riding between the top five. Days are then split by area and each is
 * planned by planWalk; a day that overruns drops its least valuable stop, and a day with room takes
 * the best unchosen places near its route.
 */
import type { LngLat, Place, PlaceId } from "./domain.ts";
import { spansOn, type Schedule } from "./hours.ts";
import { addDays, DAY_START, moveClosed, orderDays, planWalk, type Barriers, type Plan, type PlanStart } from "./plan.ts";
import { distanceM, walkMinutes } from "./places.ts";

export const TRIP_DAYS = [1, 2, 3, 4, 5, 7] as const;

/** Minutes of seeing and getting about in a day, 9:00 to 19:00. Choosing fills most of it, and leaves
 *  the rest for what the rough legs used while choosing don't foresee. */
const DAY_MIN = 540;
/** Days end by 18:00 on paper, which leaves an hour for lunch and the unplanned. */
const TRIP_END = 18 * 60;
const FILL = 0.82;
/** Only the best few hundred places are ever worth a day of a short trip. */
const POOL = 400;
/** A day stays within this of where it's centred, so it's one part of town and not a tour of the city. */
const AREA_M = 3000;
/** Finding the door, the queue, the toilets: every stop costs this on top of its visit. */
const STOP_MIN = 10;
/** A must-see left out can join a day with a stop this near, or half this beyond the day's area. */
const NEAR_SWAP_M = 2500;
/** Days start at least this far apart while they can. */
const SEEDS_APART_M = 4000;
/** A place nearer than this to a day's route can join that day when there's room. */
const NEAR_M = 1200;

/** A food place this near a day's stops can be that day's meal. */
export const MEAL_M = 2000;
/** A place the guide says to go to in the morning or after dark ("Early morning; stalls close as the afternoon goes
 *  on", "After sunset") is no lunch, even when it lists no hours to say so. */
const NOT_LUNCH = /^(early morning|morning|after sunset|evening|late night)/i;
/** A meal fits a day when the place is open for an hour somewhere in these minutes: lunch to early evening. */
const MEAL_FROM = 11 * 60 + 30;
const MEAL_TO = 17 * 60 + 30;

const isFood = (p: Pick<Place, "cat">) => p.cat === "food";

/** How much a place is worth seeing. Tier first, as the curated label; rank within it. */
export function worth(p: Pick<Place, "tier" | "rank">): number {
  const base = p.tier === "icon" ? 3 : p.tier === "gem" ? 1.6 : 1;
  return base / Math.max(1, p.rank) ** 0.3;
}

/** Rough door-to-door minutes between two points while choosing: walk, or ride when far. */
function hop(a: LngLat, b: LngLat): number {
  const m = distanceM(a, b);
  const walk = walkMinutes(m);
  // A ride costs more than its minutes: the wait, the fare, the station maze.
  return walk > 30 ? Math.min(walk, Math.round((12 + (m / 1000) * 3) * 2)) : walk;
}

/** Must-sees and gems always qualify. Other places only with a "time to allow" from the guides, which
 *  is how the app knows they're somewhere to spend time and not a district name or a ride in a park. */
const qualifies = (p: Place) => p.tier !== "spot" || !!p.visit;

export type TripInput = {
  /** Candidates, best first: the city's places under the active filters. */
  readonly places: readonly Place[];
  readonly days: number;
  /** Saved places still to see: always in the trip, whatever they cost. */
  readonly must: readonly Place[];
  /** Ticked off as visited: never picked. */
  readonly skip: ReadonlySet<PlaceId>;
  /** Day one; later days follow it at 9:00. */
  readonly start: PlanStart;
  readonly home: LngLat | null;
  readonly scheduleOf: (p: Place) => Schedule | null;
  readonly visit: (p: Place) => number;
  readonly rivers?: Barriers;
};

/** The chosen places, a group per day. Each day grows from a seed, by value per minute, until its
 *  minutes are spent; then must-sees left out take the place of less valuable stops near them.
 *  Saved places seed days first, and any that no day reached join the day nearest them. */
export function chooseDays(t: Pick<TripInput, "places" | "days" | "must" | "skip" | "visit">): Place[][] {
  const budget = DAY_MIN * FILL;
  // A full-day park is worth a day of a long trip, never a third of a short one.
  const longest = t.days >= 4 ? 330 : t.days >= 2 ? 200 : 150;
  const taken = new Set<PlaceId>();
  const must = new Set<PlaceId>(t.must.map((p) => p.id));
  const pool = [...t.must, ...t.places.filter((p) => !must.has(p.id) && qualifies(p) && !t.skip.has(p.id) && t.visit(p) <= longest).slice(0, POOL)];
  const sameCat = new Map<string, number>();
  // A third museum is worth less than the first: variety is part of a good trip. Saved places come first.
  const value = (p: Place, extra: ReadonlyMap<string, number>) => (must.has(p.id) ? 50 : 1) * worth(p) * 0.85 ** ((sameCat.get(p.cat) ?? 0) + (extra.get(p.cat) ?? 0));

  /** A day from `seed`, grown by value per minute until its minutes are spent, within reach of the seed. */
  const grow = (seed: Place) => {
    const day = [seed];
    const ids = new Set([seed.id]);
    const cats = new Map([[seed.cat, 1]]);
    let used = t.visit(seed) + STOP_MIN, total = value(seed, new Map());
    for (;;) {
      let best: { p: Place; cost: number; score: number; v: number } | null = null;
      for (const p of pool) {
        if (taken.has(p.id) || ids.has(p.id)) continue;
        if (!must.has(p.id) && distanceM(seed, p) > AREA_M) continue;
        let reach = Infinity;
        for (const q of day) reach = Math.min(reach, hop(q, p));
        const cost = t.visit(p) + reach + STOP_MIN;
        if (used + cost > budget) continue;
        const v = value(p, cats);
        if (!best || v / cost > best.score) best = { p, cost, score: v / cost, v };
      }
      if (!best) return { day, total };
      day.push(best.p);
      ids.add(best.p.id);
      cats.set(best.p.cat, (cats.get(best.p.cat) ?? 0) + 1);
      used += best.cost;
      total += best.v;
    }
  };

  // Day by day, the richest day that starts somewhere new: from one of the best few places left, at
  // least a district from where earlier days started while such places remain.
  const days: Place[][] = [];
  const seeds: Place[] = [];
  for (let d = 0; d < t.days; d++) {
    const free = pool.filter((p) => !taken.has(p.id));
    if (!free.length) break;
    const firstMust = free.find((p) => must.has(p.id));
    const apart = free.filter((p) => seeds.every((q) => distanceM(p, q) > SEEDS_APART_M));
    const options = firstMust ? [firstMust] : (apart.length ? apart : free).slice(0, 6);
    const best = options.map(grow).reduce((a, b) => (b.total > a.total ? b : a));
    days.push(best.day);
    seeds.push(best.day[0]!);
    for (const p of best.day) {
      taken.add(p.id);
      sameCat.set(p.cat, (sameCat.get(p.cat) ?? 0) + 1);
    }
  }

  // A must-see that no day grew to takes the place of lesser stops in the day it's in the area of, or a
  // short walk from: how Tokyo Skytree joins a day in Asakusa that filled up on smaller places first.
  const load = (day: readonly Place[]) => day.reduce((sum, p, i) => sum + t.visit(p) + STOP_MIN + (i ? Math.min(...day.slice(0, i).map((q) => hop(q, p))) : 0), 0);
  for (const p of pool) {
    if (p.tier !== "icon" || taken.has(p.id) || !days.length) continue;
    const gap = (day: readonly Place[]) => Math.min(distanceM(p, day[0]!) - AREA_M - NEAR_SWAP_M / 2, ...day.map((q) => distanceM(p, q) - NEAR_SWAP_M));
    const day = days.reduce((a, b) => (gap(b) < gap(a) ? b : a));
    if (gap(day) > 0) continue;
    const next = [...day, p];
    const out: Place[] = [];
    while (load(next) > budget) {
      const drop = next.filter((q) => q !== p && worth(q) < worth(p) && !must.has(q.id)).reduce<Place | null>((a, b) => (!a || worth(b) < worth(a) ? b : a), null);
      if (!drop) break;
      next.splice(next.indexOf(drop), 1);
      out.push(drop);
    }
    if (load(next) > budget) continue;
    day.splice(0, day.length, ...next);
    taken.add(p.id);
    for (const q of out) taken.delete(q.id);
  }

  for (const p of t.must) {
    if (taken.has(p.id) || !days.length) continue;
    const near = days.reduce((a, b) => (Math.min(...b.map((q) => distanceM(p, q))) < Math.min(...a.map((q) => distanceM(p, q))) ? b : a));
    near.push(p);
    taken.add(p.id);
  }
  return days;
}

/** The trip as one plan per day, each a walk through one area. */
export function planTripDays(input: TripInput): Plan[] {
  let t = input;
  const best = [...t.places].sort((a, b) => worth(b) - worth(a));
  t = { ...t, places: best };
  let groups = chooseDays(t);
  if (!groups.length) return [];
  const rivers = t.rivers ?? [];
  const starts = groups.map((_, i): PlanStart => (i === 0 ? t.start : { day: addDays(t.start.day, i), at: DAY_START, from: t.home }));
  groups = orderDays(groups, t.start);
  groups = moveClosed(groups, starts, t.scheduleOf);
  const must = new Set(t.must.map((p) => p.id));
  const picked = new Set(groups.flat().map((p) => p.id));
  const meals = addMeals(groups, starts, t, picked);
  const plan = (g: readonly Place[], i: number) => planWalk(g, starts[i]!, t.scheduleOf, t.visit, rivers);
  const fits = (p: Plan) => p.endsAt <= TRIP_END && !p.stops.some((s) => s.issue?.kind === "closed" || s.issue?.kind === "lastEntry");

  return groups
    .map((g, i) => {
      let group = [...g];
      let day = plan(group, i);
      // Room left: the best places near the day's stops that weren't chosen, while a rough sum says they
      // fit. Not after a half-day stop, whose neighbours are usually part of it (rides inside a theme park).
      let room = TRIP_END - 30 - day.endsAt;
      if (room > 0 && !group.some((q) => t.visit(q) >= 240)) {
        const before = group.length;
        for (const p of t.places) {
          if (room <= 0 || group.length - before >= 4) break;
          if (picked.has(p.id) || t.skip.has(p.id) || !qualifies(p) || t.visit(p) > 120) continue;
          let near = Infinity;
          for (const q of group) near = Math.min(near, distanceM(p, q));
          if (near > NEAR_M) continue;
          const cost = t.visit(p) + walkMinutes(near) + 5;
          if (cost > room) continue;
          group.push(p);
          picked.add(p.id);
          room -= cost;
        }
        if (group.length > before) day = plan(group, i);
      }
      // Too much for the day: the least valuable stop that isn't saved or the day's meal goes, until it fits.
      while (!fits(day)) {
        // A meal that arrives to a shut door goes first; otherwise it's the last to go.
        const shut = day.stops.find((s) => meals.has(s.place.id) && (s.issue?.kind === "closed" || s.issue?.kind === "lastEntry"))?.place;
        const least = (ps: readonly Place[]) => ps.reduce<Place | null>((a, b) => (!a || worth(b) < worth(a) ? b : a), null);
        const free = group.filter((p) => !must.has(p.id));
        const drop = shut ?? least(free.filter((p) => !meals.has(p.id))) ?? least(free);
        if (!drop) break;
        group = group.filter((p) => p !== drop);
        day = plan(group, i);
      }
      return day;
    })
    .filter((d) => d.stops.length || d.closed.length);
}

/**
 * Every day eats somewhere worth it. A day whose places hold no food stop takes the best one near its route that
 * is open around lunch on that day: a market, a food street, an alley of counters. Nearer beats better a little,
 * since a meal is a break in the day, not a trip of its own. Returns the ids of the meals added.
 */
function addMeals(groups: Place[][], starts: readonly PlanStart[], t: TripInput, picked: Set<PlaceId>): Set<PlaceId> {
  const meals = new Set<PlaceId>();
  const foods = t.places.filter((p) => isFood(p) && qualifies(p) && !t.skip.has(p.id) && t.visit(p) <= 120);
  groups.forEach((group, i) => {
    if (!group.length || group.some(isFood)) {
      for (const p of group) if (isFood(p)) meals.add(p.id);
      return;
    }
    const lunch = (p: Place) => {
      if (NOT_LUNCH.test(p.best ?? "")) return false;
      const s = t.scheduleOf(p);
      return !s || spansOn(s, starts[i]!.day).some(([a, b]) => Math.min(b, MEAL_TO) - Math.max(a, MEAL_FROM) >= 60);
    };
    let best: { p: Place; v: number } | null = null;
    for (const p of foods) {
      if (picked.has(p.id)) continue;
      let near = Infinity;
      for (const q of group) near = Math.min(near, distanceM(p, q));
      if (near > MEAL_M) continue;
      const v = worth(p) * 0.5 ** (near / 1000);
      if ((!best || v > best.v) && lunch(p)) best = { p, v };
    }
    if (!best) return;
    group.push(best.p);
    picked.add(best.p.id);
    meals.add(best.p.id);
  });
  return meals;
}

const middle = (ps: readonly LngLat[]): LngLat => ({ lon: ps.reduce((s, p) => s + p.lon, 0) / ps.length, lat: ps.reduce((s, p) => s + p.lat, 0) / ps.length });
