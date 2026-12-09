// Fails when a build would make first load slower: gzip sizes against budgets set on 2026-12-03,
// with room to grow. Run after `npm run build`.
// Everything in dist/assets loads at launch today (the map chunks are preloaded), so it is one budget.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const dist = new URL("../dist/", import.meta.url);
if (!existsSync(new URL("index.html", dist))) {
  console.error("budget: no dist/ build. Run `npm run build` first.");
  process.exit(1);
}

// The app fetches only the generated .pins/.details files; the unsplit public/data/<city>.json
// files Vite copies verbatim must not ship.
const unsplit = readdirSync(new URL("data/", dist)).filter((f) => f.endsWith(".json") && f !== "cities.json" && !/\.(pins|details)\.json$/.test(f));
if (unsplit.length) {
  console.error(`budget: unsplit city files in dist/data (nothing fetches them): ${unsplit.join(", ")}`);
  process.exit(1);
}

const KB = 1024;
const gz = (dir, f) => gzipSync(readFileSync(new URL(`${dir}/${f}`, dist)), { level: 9 }).length;
const assets = readdirSync(new URL("assets/", dist)).filter((f) => /\.(js|css)$/.test(f));
const entry = assets.filter((f) => /^index-.*\.js$/.test(f));
const pins = readdirSync(new URL("data/", dist)).filter((f) => f.endsWith(".pins.json"));

const checks = [
  // Measured 347 KB: MapLibre is 283 KB of it.
  ["launch JS and CSS", assets.reduce((a, f) => a + gz("assets", f), 0), 400 * KB],
  // Measured 45 KB. Code the first view doesn't need can be a dynamic import.
  ["entry script", entry.reduce((a, f) => a + gz("assets", f), 0), 64 * KB],
  // Measured 101 KB for Tokyo. A field only the place card reads belongs outside PIN_FIELDS (src/cityFiles.ts).
  ...pins.map((f) => [`${f} (first-view city data)`, gz("data", f), 140 * KB]),
];

let failed = false;
for (const [name, size, budget] of checks) {
  const over = size > budget;
  failed ||= over;
  console.log(`${over ? "OVER" : "ok  "} ${name}: ${(size / KB).toFixed(1)} KB gzip of ${budget / KB} KB`);
}
if (failed) process.exit(1);
