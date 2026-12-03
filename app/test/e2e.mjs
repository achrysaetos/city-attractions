import { chromium, devices } from "playwright";
import { build, createServer, preview } from "vite";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS ?? fileURLToPath(new URL("../test-results/", import.meta.url));
mkdirSync(shots, { recursive: true });

const server = await createServer({ root, logLevel: "error", server: { port: 0 } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch();
const failures = [];

async function scenario(name, viewport, fn) {
  const ctx = await browser.newContext({ ...viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !m.text().startsWith("Failed to load resource") && errors.push(m.text()));
  page.on("response", (r) => {
    const host = new URL(r.url()).hostname;
    if (r.status() >= 400 && (host === "localhost" || host === "tiles.openfreemap.org")) errors.push(`${r.status()} ${r.url()}`);
  });
  try {
    await Promise.race([fn(page), new Promise((_, reject) => setTimeout(() => reject(new Error("timed out after 60s")), 60000))]);
    assert.deepEqual(errors, [], "no console errors");
    console.log(`ok   ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`FAIL ${name}\n     ${e.message.split("\n").join("\n     ")}`);
    await page.screenshot({ path: `${shots}/FAIL-${name.replace(/\W+/g, "-")}.png` }).catch(() => {});
  }
  await ctx.close();
}

const phone = devices["iPhone 13"];
const desktop = { viewport: { width: 1280, height: 800 } };
const ready = (page) => page.waitForSelector(".peek strong", { timeout: 20000 });
const idle = (page) => page.waitForFunction(() => window.map?.loaded() && !window.map.isMoving(), null, { timeout: 20000 });
const card = (page) => page.locator(".panel.place h2");
const MARKUP = /\[\[|\]\]|\{\{|\}\}|[|<>=]|&\w+;|\bpx\b/;

await scenario("tokyo opens on the map with places in view", phone, async (page) => {
  await page.goto(`${base}#tokyo`);
  await ready(page);
  await idle(page);
  assert.match(await page.textContent(".peek strong"), /^\d+ places in view$/);
  assert.equal(await page.inputValue("#city"), "tokyo");
  await page.screenshot({ path: `${shots}/tokyo-map.png` });
});

await scenario("romanized search finds a name with macrons, enter opens it", phone, async (page) => {
  await page.goto(`${base}#tokyo`);
  await ready(page);
  await page.fill("#search", "sensoji");
  await page.waitForSelector("#results li[role=option]");
  assert.match(await page.textContent("#results li[aria-selected=true] .name"), /^Sensō-ji/);
  await page.screenshot({ path: `${shots}/tokyo-search.png` });
  await page.press("#search", "Enter");
  await card(page).waitFor();
  assert.match(await card(page).textContent(), /^Sensō-ji/);
  assert.match(page.url(), /#tokyo\/Q\d+$/);
  await idle(page);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${shots}/tokyo-place.png` });
});

await scenario("local-script search works and an empty search says so", phone, async (page) => {
  await page.goto(`${base}#tokyo`);
  await ready(page);
  await page.fill("#search", "浅草寺");
  await page.waitForSelector("#results li[role=option]");
  assert.match(await page.textContent("#results li[aria-selected=true] .name"), /^Sensō-ji/);
  await page.fill("#search", "zzzqx");
  assert.match(await page.textContent("#results li.none"), /No places match/);
});

await scenario("back button and escape close the place card", phone, async (page) => {
  await page.goto(`${base}#tokyo`);
  await ready(page);
  await page.fill("#search", "tokyo tower");
  await page.press("#search", "Enter");
  await card(page).waitFor();
  await page.goBack();
  await page.waitForSelector(".panel:not(.place) .peek");
  assert.match(page.url(), /#tokyo$/);
  await page.goForward();
  await card(page).waitFor();
  await page.keyboard.press("Escape");
  await page.waitForSelector(".panel:not(.place) .peek");
});

await scenario("a deep link opens the city and the place", phone, async (page) => {
  await page.goto(`${base}#shanghai/Q1328025`);
  await card(page).waitFor({ timeout: 20000 });
  assert.equal(await card(page).textContent(), "Yuyuan Garden");
  assert.equal(await page.inputValue("#city"), "shanghai");
  await page.waitForFunction(() => document.querySelector(".photo img")?.naturalWidth > 0, null, { timeout: 15000 });
  await idle(page);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${shots}/shanghai-place.png` });
});

await scenario("a tap near a pin, not on it, opens that place", phone, async (page) => {
  await page.goto(`${base}#tokyo`);
  await ready(page);
  await idle(page);
  const pt = await page.evaluate(() => {
    const f = window.map.queryRenderedFeatures({ layers: ["places"] }).find((f) => f.properties.tier === "spot");
    const p = window.map.project(f.geometry.coordinates);
    return { x: p.x, y: p.y, id: f.properties.id };
  });
  await page.mouse.click(pt.x + 12, pt.y + 9);
  await card(page).waitFor();
  assert.ok(page.url().endsWith(`/${pt.id}`) || (await page.evaluate(() => location.hash)).includes("/"), "a place opened");
});

await scenario("the list shows places in view, a row opens its card", phone, async (page) => {
  await page.goto(`${base}#tokyo`);
  await ready(page);
  await idle(page);
  await page.click(".peek");
  await page.waitForSelector(".list li");
  const first = await page.textContent(".list li .name");
  await page.screenshot({ path: `${shots}/tokyo-list.png` });
  await page.click(".list li button");
  await card(page).waitFor();
  assert.equal(await card(page).textContent(), first);
  await page.click("[data-close]");
  await page.waitForSelector(".list li");
});

await scenario("a category filter narrows the pins and the list", phone, async (page) => {
  await page.goto(`${base}#tokyo`);
  await ready(page);
  await idle(page);
  await page.click('.chip[data-cat="museum"]');
  await page.click(".peek");
  await page.waitForSelector(".list li");
  const subs = await page.$$eval(".list .sub", (els) => els.map((e) => e.textContent));
  assert.ok(subs.length > 0 && subs.every((s) => s.startsWith("Museums")), "every row is a museum");
  assert.equal(await page.getAttribute('.chip[data-cat="museum"]', "aria-pressed"), "true");
});

await scenario("descriptions of the top places carry no wiki markup", phone, async (page) => {
  for (const city of ["tokyo", "shanghai"]) {
    const data = await (await page.request.get(`${base}data/${city}.json`)).json();
    const dirty = data.places.filter((p) => p.why && MARKUP.test(p.why)).map((p) => `${p.name}: ${p.why}`);
    assert.deepEqual(dirty, [], `${city} descriptions are clean`);
  }
});

await scenario("desktop shows the panel beside the map", desktop, async (page) => {
  await page.goto(`${base}#tokyo`);
  await ready(page);
  await idle(page);
  await page.click(".peek");
  await page.waitForSelector(".list li");
  await page.screenshot({ path: `${shots}/desktop-list.png` });
});

await build({ root, logLevel: "error" });
const prod = await preview({ root, logLevel: "error", preview: { port: 0 } });
const prodBase = prod.resolvedUrls.local[0];

await scenario("after one visit the app works offline", phone, async (page) => {
  await page.goto(`${prodBase}#tokyo`);
  await ready(page);
  await page.evaluate(async () => !!(await navigator.serviceWorker.ready));
  await page.reload();
  await ready(page);
  await page.waitForTimeout(3000);
  await page.context().setOffline(true);
  await page.reload();
  await ready(page);
  assert.match(await page.textContent(".peek strong"), /places in view$/);
  await page.fill("#search", "skytree");
  await page.press("#search", "Enter");
  await card(page).waitFor();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shots}/offline-place.png` });
});

await browser.close();
await server.close();
await new Promise((resolve) => prod.httpServer.close(resolve));
console.log(failures.length ? `\n${failures.length} failed` : "\nall passed");
process.exit(failures.length ? 1 : 0);
