import { expect, test, type Page } from "@playwright/test";

// Requests a service worker makes bypass page.route, and the worker registers a second after the map settles.
test.use({ serviceWorkers: "block" });

const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

async function countThumbs(page: Page): Promise<() => number> {
  const urls = new Set<string>();
  await page.route("https://upload.wikimedia.org/**", (route) => {
    urls.add(route.request().url());
    return route.fulfill({ contentType: "image/png", body: PIXEL });
  });
  return () => urls.size;
}

test("a collapsed sheet downloads only the thumbnails near its visible rows", async ({ page }) => {
  const thumbs = await countThumbs(page);
  await page.goto("/#/tokyo");
  await expect(page.locator(".place-row").first()).toBeAttached({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(thumbs(), "thumbnails fetched behind the collapsed sheet").toBeLessThanOrEqual(8);

  await page.getByRole("button", { name: "Expand panel" }).click();
  await page.getByRole("button", { name: "Expand panel" }).click();
  await expect.poll(thumbs, { message: "rows on screen get their photos once the sheet opens" }).toBeGreaterThan(8);
});

test("pins draw from the pins file alone, and a place card fills in from the details file", async ({ page }) => {
  let releaseDetails = () => {};
  const held = new Promise<void>((ok) => (releaseDetails = ok));
  await page.route("**/data/tokyo.details.json", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/#/tokyo");
  await expect
    .poll(() => page.evaluate(() => window.__wander.map?.queryRenderedFeatures({ layers: ["place-pins-must"] }).length ?? 0), { message: "must-see pins drawn while details are held", timeout: 30_000 })
    .toBeGreaterThan(0);

  await page.getByRole("combobox", { name: "Search places" }).fill("Tokyo Tower");
  await page.getByRole("option").filter({ hasText: "Tokyo Tower" }).first().click();
  await expect(page.getByRole("heading", { name: "Tokyo Tower" }), "the card opens before its details arrive").toBeVisible();
  releaseDetails();
  await expect(page.locator(".sheet"), "hours arrive with the details file").toContainText("9:00");
});

test("opening and closing a place never lays out the city's pins again", async ({ page }) => {
  await page.goto("/#/tokyo");
  await page.waitForFunction(() => window.__wander.map?.loaded() && window.__wander.state.data.value, null, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  const reloads = await page.evaluate(async () => {
    const m = window.__wander.map!;
    const S = window.__wander.state;
    let n = 0;
    const count = (e: { sourceId?: string; tile?: unknown }) => e.sourceId === "places" && e.tile && n++;
    m.on("sourcedataloading", count);
    const c = m.getCanvas();
    const onScreen = (p: { lon: number; lat: number }) => {
      const { x, y } = m.project([p.lon, p.lat]);
      return x > 60 && x < c.clientWidth - 60 && y > 60 && y < c.clientHeight / 2;
    };
    const ids = S.data.value!.places.filter(onScreen).slice(0, 3).map((p) => p.id);
    if (ids.length < 3) throw new Error("fewer than three places on screen");
    for (const id of ids) {
      S.openPlace(id, "list");
      await new Promise((r) => setTimeout(r, 500));
    }
    S.closePlace();
    await new Promise((r) => setTimeout(r, 800));
    m.off("sourcedataloading", count);
    return n;
  });
  expect(reloads, "tiles of the 'places' source reloaded").toBe(0);
});

test("floating controls drop their blur while the map moves and get it back when it settles", async ({ page }) => {
  await page.goto("/#/tokyo");
  await page.waitForFunction(() => window.__wander.map?.loaded(), null, { timeout: 30_000 });
  const blur = () => page.evaluate(() => getComputedStyle(document.querySelector(".chip-face")!).backdropFilter);
  test.skip((await blur()) === "none", "this browser draws no backdrop blur");
  const moving = await page.evaluate(
    () =>
      new Promise<string>((ok) => {
        const m = window.__wander.map!;
        m.once("move", () => ok(getComputedStyle(document.querySelector(".chip-face")!).backdropFilter));
        m.panBy([200, 0], { duration: 600 });
      }),
  );
  expect(moving, "no blur mid-pan").toBe("none");
  await page.waitForFunction(() => !document.documentElement.classList.contains("map-moving"));
  expect(await blur(), "blur back at rest").not.toBe("none");
});
