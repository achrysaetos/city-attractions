import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
export const readJson = (rel) => JSON.parse(readFileSync(root + rel, "utf8"));

export function norm(s) {
  return [...(s ?? "").normalize("NFKC").toLowerCase()]
    .map((ch) => (ch.codePointAt(0) < 0x250 ? ch.normalize("NFKD")[0] : ch))
    .join("")
    .replace(/[\s\p{P}\p{S}_]+/gu, "");
}

export function km(a, b) {
  const rad = Math.PI / 180;
  const dlat = (b[0] - a[0]) * rad;
  const dlon = (b[1] - a[1]) * rad * Math.cos(a[0] * rad);
  return 6371 * Math.hypot(dlat, dlon);
}

// The match rule of pipeline/evaluate.py: within 2 km and one name contains the other.
export function matchesBenchmark(bench, p) {
  if (bench.lat == null || bench.kind === "closed") return false;
  if (km([bench.lat, bench.lon], [p.lat, p.lon]) > 2) return false;
  const names = [norm(p.name), norm(p.local)].filter((n) => n.length >= 2);
  return bench.names.some((b) => names.some((n) => norm(b).includes(n) || n.includes(norm(b))));
}

// evaluate.py takes the first match by rank, which can be a whole neighbourhood ("Shinjuku" for
// "Golden Gai"). A search answer is right if it is any place the benchmark matches; the closest
// name match is reported as the expected one.
export function benchmarkPlaces(bench, places) {
  const hits = places.filter((p) => matchesBenchmark(bench, p));
  const gap = (p) => Math.min(...bench.names.map((b) => Math.abs(norm(b).length - norm(p.name).length)));
  return hits.sort((a, b) => gap(a) - gap(b));
}

const fold = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
const isLatin = (s) => /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}]+$/u.test(s);

// How a traveller types: no diacritics, lowercase, sometimes without spaces or hyphens,
// sometimes only the start of the name, sometimes in the local script.
export function searchCases(slug) {
  const places = readJson(`app/public/data/${slug}.json`).places;
  const bench = readJson(`pipeline/benchmarks/${slug}.json`);
  const cases = [];
  for (const b of bench) {
    const accept = benchmarkPlaces(b, places);
    const target = accept[0];
    if (!target) continue;
    const add = (q, how) => {
      if (q.length >= 2 && !cases.some((c) => c.q === q && c.expect === target.id)) cases.push({ q, how, expect: target.id, accept: accept.map((p) => p.id), name: target.name });
    };
    for (const n of b.names) {
      if (isLatin(n)) {
        const f = fold(n);
        add(f, "folded");
        add(f.replace(/[\s'-]+/g, ""), "compact");
        add(f.slice(0, Math.max(4, Math.ceil(f.length * 0.6))).trim(), "prefix");
      } else {
        add(n, "local");
      }
    }
  }
  return { places, cases };
}
