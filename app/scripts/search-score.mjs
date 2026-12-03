// Scores search on the benchmark query set: a hit is any benchmark-matching place in the top 3.
// Run: node --experimental-strip-types scripts/search-score.mjs [--misses]
import { searchCases } from "./lib/cases.mjs";
import { oldSearch } from "./lib/old-search.mjs";
import { parseCityData } from "../src/places.ts";
import { buildIndex, search } from "../src/search.ts";

const showMisses = process.argv.includes("--misses");
let failed = false;
for (const slug of ["tokyo", "shanghai", "kyoto"]) {
  const { places: raw, cases } = searchCases(slug);
  const places = parseCityData(slug, { places: raw }).places;
  const index = buildIndex(places, [slug]);
  const score = (run) => {
    const misses = cases.filter((c) => !run(c.q).slice(0, 3).some((p) => c.accept.includes(p.id)));
    return { ok: cases.length - misses.length, misses };
  };
  const t0 = performance.now();
  const now = score((q) => search(index, q, 3));
  const ms = (performance.now() - t0) / cases.length;
  const old = score((q) => oldSearch(raw, q));
  console.log(`${slug}: old ${old.ok}/${cases.length}, new ${now.ok}/${cases.length} (${ms.toFixed(2)} ms/query)`);
  if (showMisses) for (const c of now.misses) console.log(`  miss: ${c.q} -> ${c.name} [got ${search(index, c.q, 3).map((p) => p.name).join("; ")}]`);
  const floor = { tokyo: 0.77, shanghai: 0.65, kyoto: 0.79 }[slug];
  if (now.ok / cases.length < floor) {
    console.error(`  regression: ${slug} fell below ${floor * 100}%`);
    failed = true;
  }
}
process.exitCode = failed ? 1 : 0;
