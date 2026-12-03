// Proves matches() (list and counts) and toExpression() (pin layers) agree on every place in both cities.
// Run: node --experimental-strip-types scripts/check-filters.mjs
import { readFileSync } from "node:fs";
import { featureFilter } from "@maplibre/maplibre-gl-style-spec";
import { CATEGORY_KEYS } from "../src/domain.ts";
import { matches, NO_FILTERS, toExpression, toggleCategory, toggleGems } from "../src/filters.ts";
import { parseCityData } from "../src/places.ts";

// "Open now" hides a set of ids: every third place stands in for the closed ones.
const shut = (f, places) => ({ ...f, closed: new Set(places.filter((_, i) => i % 3 === 0).map((p) => p.id)) });
const samples = [NO_FILTERS, toggleGems(NO_FILTERS)];
for (const c of CATEGORY_KEYS) {
  samples.push(toggleCategory(NO_FILTERS, c), toggleGems(toggleCategory(NO_FILTERS, c)));
  samples.push(toggleCategory(toggleCategory(NO_FILTERS, c), CATEGORY_KEYS[(CATEGORY_KEYS.indexOf(c) + 3) % CATEGORY_KEYS.length]));
}

let checked = 0, disagreements = 0;
for (const slug of ["tokyo", "shanghai"]) {
  const json = JSON.parse(readFileSync(new URL(`../public/data/${slug}.json`, import.meta.url), "utf8"));
  const { places } = parseCityData(slug, json);
  // A trip shows only its places: every fifth place stands in for them.
  const trip = (f) => ({ ...f, only: new Set(places.filter((_, i) => i % 5 === 0).map((p) => p.id)) });
  for (const f of [...samples, ...samples.map((f) => shut(f, places)), ...samples.map((f) => trip(shut(f, places)))]) {
    const compiled = featureFilter(toExpression(f));
    for (const p of places) {
      const feature = { type: 1, properties: { id: p.id, cat: p.cat, tier: p.tier } };
      checked++;
      if (compiled.filter({ zoom: 12 }, feature) !== matches(p, f)) disagreements++;
    }
  }
}
console.log(`filters: ${checked} place x filter pairs checked, ${disagreements} disagreements`);
process.exitCode = disagreements ? 1 : 0;
