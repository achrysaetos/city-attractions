import { expect, test } from "@playwright/test";

test("after one visit, the app opens offline with its places, pins and map", async ({ page, context }) => {
  await page.goto("/#/tokyo");
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          if (!navigator.serviceWorker.controller) return false;
          const keys = await caches.keys();
          const data = keys.find((k) => k.startsWith("data-"));
          return !!data && (await (await caches.open(data)).keys()).map((r) => new URL(r.url).pathname).filter((p) => p.startsWith("/data/tokyo.")).length === 2;
        }),
      { message: "the worker keeps Tokyo's pins and details", timeout: 45_000 },
    )
    .toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: /^[\d,]+ .*in view/ })).toBeVisible({ timeout: 20_000 });
  await expect
    .poll(() => page.evaluate(() => window.__wander.map?.queryRenderedFeatures({ layers: ["place-pins-must"] }).length ?? 0), { message: "pins draw offline", timeout: 30_000 })
    .toBeGreaterThan(0);
  await expect(page.getByRole("status").filter({ hasText: "Offline" }), "says it is offline").toBeVisible();
  await expect(page.getByText(/couldn't load|aren't loading/), "no map error once the first view is kept").toBeHidden();
});

test("with the worker running, a direct link to a file opens the file, not the app", async ({ page }) => {
  await page.goto("/#/tokyo");
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 45_000 }).toBe(true);
  const res = await page.goto("/manifest.webmanifest");
  expect(await res!.text()).toContain('"short_name"');
});

test("on a connection that hangs, a returning visit still opens the map from its saved style", async ({ page, context }) => {
  await page.goto("/#/tokyo");
  await expect.poll(() => page.evaluate(async () => !!navigator.serviceWorker.controller && (await caches.has("map"))), { timeout: 45_000 }).toBe(true);
  await page.waitForTimeout(1000);
  await context.route("https://tiles.openfreemap.org/styles/**", () => new Promise(() => {}));
  const t0 = Date.now();
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => window.__wander.map?.queryRenderedFeatures({ layers: ["place-pins-must"] }).length ?? 0), { message: "pins draw despite a hung style request", timeout: 20_000 })
    .toBeGreaterThan(0);
  expect(Date.now() - t0, "well before the browser gives up on the request").toBeLessThan(12_000);
});

test("after one visit, another city opens with its places offline", async ({ page, context }) => {
  await page.goto("/#/tokyo");
  await expect
    .poll(() => page.evaluate(async () => !!navigator.serviceWorker.controller && !!(await caches.match("/data/kyoto.pins.json"))), { message: "other cities' pins are kept", timeout: 45_000 })
    .toBe(true);
  await context.setOffline(true);
  await page.goto("/#/kyoto");
  await expect(page.getByRole("heading", { name: /^[\d,]+ .*(in view|in Kyoto)/ })).toBeVisible({ timeout: 20_000 });
});

test.describe("a stalled first download", () => {
  test.use({ serviceWorkers: "block" });

  test("offers to try again, and trying again loads the places", async ({ page }) => {
    let hang = true;
    await page.route("**/data/tokyo.pins.json", (route) => (hang ? new Promise(() => {}) : route.continue()));
    await page.goto("/#/tokyo");
    const again = page.getByRole("button", { name: "Try again" });
    await expect(again, "a retry appears while the download hangs").toBeVisible({ timeout: 20_000 });
    hang = false;
    await again.click();
    await expect(page.getByRole("heading", { name: /^[\d,]+ .*(in view|in Tokyo)/ })).toBeVisible({ timeout: 20_000 });
  });
});
