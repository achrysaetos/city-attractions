// Captures the install-sheet screenshots the manifest lists, from a running build.
// Run: npm run build && npx vite preview --port 4173 & node scripts/make-screenshots.mjs
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright";

const base = process.env.BASE ?? "http://localhost:4173";
const out = new URL("../public/screenshots/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
const browser = await chromium.launch({ proxy });
const page = await browser.newPage({ ...devices["Pixel 7"], deviceScaleFactor: 2, colorScheme: "light" });
const idle = () => page.evaluate(() => new Promise((ok) => (window.__wander.map.loaded() ? setTimeout(ok, 1500) : window.__wander.map.once("idle", () => setTimeout(ok, 1500)))));

await page.goto(`${base}/#/tokyo`);
await page.waitForFunction(() => window.__wander?.map?.isStyleLoaded?.(), null, { timeout: 60_000 });
await idle();
await page.screenshot({ path: `${out}map.jpg`, type: "jpeg", quality: 82 });

await page.goto(`${base}/#/tokyo/Q183536`);
await page.waitForFunction(() => window.__wander?.map?.isStyleLoaded?.(), null, { timeout: 60_000 });
await page.waitForTimeout(3000);
await idle();
await page.screenshot({ path: `${out}place.jpg`, type: "jpeg", quality: 82 });
await browser.close();
console.log("wrote public/screenshots/map.jpg and place.jpg");
