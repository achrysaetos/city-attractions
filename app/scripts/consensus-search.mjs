// Can a traveller find the places publishers recommend, by the names the publishers use?
// For every place in pipeline/benchmarks/consensus/<city>.json with 2+ publishers that the city file has,
// each English name a publisher printed ("Senso-ji Temple", "Tokyo Central Railway Station") must return
// that place in the top 3.
// Run: node --experimental-strip-types scripts/consensus-search.mjs [city...] [--misses]
import { existsSync } from "node:fs";
import { readJson } from "./lib/cases.mjs";
import { parseCityData } from "../src/places.ts";
import { buildIndex, search } from "../src/search.ts";

const args = process.argv.slice(2);
const showMisses = args.includes("--misses");
const cities = args.filter((a) => !a.startsWith("--"));
const isLatin = (s) => /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}]+$/u.test(s);
const FLOOR = 0.85; // 87% on 2026-12-03; the rest are mostly publisher phrasings ("Nakamise-dori (early am or late pm)")
let failed = false;

for (const slug of cities.length ? cities : ["tokyo", "shanghai", "kyoto"]) {
  if (!existsSync(new URL(`../../pipeline/benchmarks/consensus/${slug}.json`, import.meta.url))) continue;
  const raw = readJson(`app/public/data/${slug}.json`).places;
  const consensus = readJson(`pipeline/benchmarks/consensus/${slug}.json`).places;
  const places = parseCityData(slug, { places: raw }).places;
  const index = buildIndex(places, [slug]);
  const ids = new Set(raw.map((p) => p.id));
  let ok = 0, total = 0;
  const misses = [];
  for (const c of consensus) {
    if (c.votes < 2 || !ids.has(c.qid)) continue;
    for (const q of new Set(c.names.filter(isLatin).map((n) => n.toLowerCase()))) {
      total++;
      const got = search(index, q, 3);
      if (got.some((p) => p.id === c.qid)) ok++;
      else misses.push(`${q} -> ${raw.find((p) => p.id === c.qid).name} [got ${got.map((p) => p.name).join("; ")}]`);
    }
  }
  console.log(`${slug}: publisher names find their place in the top 3 for ${ok}/${total} (${((100 * ok) / total).toFixed(1)}%)`);
  if (showMisses) for (const m of misses) console.log(`  miss: ${m}`);
  if (ok / total < FLOOR) {
    console.error(`  regression: ${slug} fell below ${FLOOR * 100}%`);
    failed = true;
  }
}
process.exitCode = failed ? 1 : 0;
