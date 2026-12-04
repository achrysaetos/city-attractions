import type { ExpressionSpecification } from "maplibre-gl";
import { CATEGORY_KEYS, type Category, type Place } from "./domain.ts";

/** Filter semantics defined once and emitted twice: matches() for the list and counts,
 *  toExpression() for the pin layers. scripts/check-filters.mjs proves they agree. */
export type Filters = {
  /** "all" is explicit, so no chip pressed and every chip pressed are different states. A set is never empty. */
  readonly cats: "all" | ReadonlySet<Category>;
  readonly gemsOnly: boolean;
  /** "Open now": the places whose listed hours say they're shut at this minute, or null when off.
   *  Places with no hours, or hours the app can't read, stay: unknown is not closed. */
  readonly closed: ReadonlySet<string> | null;
  /** A trip's places, when the map shows only those; null otherwise. Set by the trip, not by chips. */
  readonly only: ReadonlySet<string> | null;
};

export const NO_FILTERS: Filters = { cats: "all", gemsOnly: false, closed: null, only: null };

export const isActive = (f: Filters): boolean => f.cats !== "all" || f.gemsOnly || f.closed !== null || f.only !== null;

export const isPressed = (f: Filters, cat: Category): boolean => f.cats !== "all" && f.cats.has(cat);

export function toggleCategory(f: Filters, cat: Category): Filters {
  if (f.cats === "all") return { ...f, cats: new Set([cat]) };
  const next = new Set(f.cats);
  if (!next.delete(cat)) next.add(cat);
  return { ...f, cats: next.size === 0 || next.size === CATEGORY_KEYS.length ? "all" : next };
}

export const onlyCategory = (f: Filters, cat: Category): Filters => ({ ...f, cats: new Set([cat]) });

export const toggleGems = (f: Filters): Filters => ({ ...f, gemsOnly: !f.gemsOnly });

export function matches(p: Pick<Place, "id" | "cat" | "tier">, f: Filters): boolean {
  if (f.gemsOnly && p.tier !== "gem") return false;
  if (f.closed?.has(p.id)) return false;
  if (f.only && !f.only.has(p.id)) return false;
  return f.cats === "all" || f.cats.has(p.cat);
}

/** MapLibre filter expression with the same meaning as matches(), over feature properties cat and tier. */
export function toExpression(f: Filters): ExpressionSpecification {
  const parts: ExpressionSpecification[] = [];
  if (f.gemsOnly) parts.push(["==", ["get", "tier"], "gem"]);
  if (f.cats !== "all") parts.push(["in", ["get", "cat"], ["literal", [...f.cats]]]);
  if (f.closed?.size) parts.push(["!", ["in", ["get", "id"], ["literal", [...f.closed]]]]);
  if (f.only) parts.push(["in", ["get", "id"], ["literal", [...f.only]]]);
  return ["all", true, ...parts];
}

export type Counts = { readonly byCat: Readonly<Record<Category, number>>; readonly gems: number; readonly shown: number };

/** A chip's count is what the map would show with that chip pressed alone on top of the gems and
 *  open-now toggles. `gems` is what the gems toggle would show under the other filters. */
export function counts(places: readonly Place[], f: Filters): Counts {
  const byCat = Object.fromEntries(CATEGORY_KEYS.map((c) => [c, 0])) as Record<Category, number>;
  let gems = 0, shown = 0;
  for (const p of places) {
    if (f.closed?.has(p.id)) continue;
    if (!f.gemsOnly || p.tier === "gem") byCat[p.cat]++;
    if (p.tier === "gem" && (f.cats === "all" || f.cats.has(p.cat))) gems++;
    if (matches(p, f)) shown++;
  }
  return { byCat, gems, shown };
}
