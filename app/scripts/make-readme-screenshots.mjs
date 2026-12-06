// Captures the README screenshots of Shanghai into docs/screenshots/, from a running build.
// Run: npm run build && npx vite preview --port 4173 & node scripts/make-readme-screenshots.mjs
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright";

const base = process.env.BASE ?? "http://localhost:4173";
const out = new URL("../../docs/screenshots/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
const browser = await chromium.launch({ proxy });

async function shot(name, hash, colorScheme, act) {
  const page = await browser.newPage({ ...devices["Pixel 7"], deviceScaleFactor: 2, colorScheme });
  await page.goto(`${base}/${hash}`);
  await page.waitForFunction(() => window.__wander?.map?.isStyleLoaded?.(), null, { timeout: 60_000 });
  await page.waitForTimeout(2500);
  if (act) await act(page);
  await page.evaluate(() => new Promise((ok) => (window.__wander.map.loaded() ? setTimeout(ok, 1500) : window.__wander.map.once("idle", () => setTimeout(ok, 1500)))));
  // Photos come from Wikimedia Commons; give them time, and settle for the fallback if it rate-limits.
  await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 20_000 }).catch(() => {});
  await page.screenshot({ path: `${out}${name}.jpg`, type: "jpeg", quality: 80 });
  await page.close();
}

await shot("map", "#/shanghai", "light");
await shot("place", "#/shanghai/Q125474", "light");
await shot("trip", "#/shanghai", "light", async (p) => {
  await p.getByRole("group", { name: "How many days?" }).getByRole("button", { name: "3 days" }).click();
  await p.waitForTimeout(1500);
});
await shot("food", "#/shanghai", "light", async (p) => {
  await p.locator("button.chip", { hasText: "Food" }).click();
  await p.waitForTimeout(1000);
  await p.locator(".sheet-handle").click();
  await p.waitForTimeout(1000);
});
await shot("dark", "#/shanghai", "dark");
await browser.close();
console.log("wrote docs/screenshots/{map,place,trip,food,dark}.jpg");
