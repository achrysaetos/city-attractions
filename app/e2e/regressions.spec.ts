import { devices, expect, type Page, test } from "@playwright/test";

const { defaultBrowserType: _, ...iPhone } = devices["iPhone 13"];

/** Longest run of screenshot rows that are one flat colour across the full width. A map never has one;
 *  a canvas region Chrome culled under the sheet does. */
async function longestFlatBand(page: Page, png: Buffer, fromCss: number, toCss: number): Promise<number> {
  return page.evaluate(async ([b64, from, to]) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height);
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, img.width, img.height);
    let run = 0, best = 0;
    const dpr = devicePixelRatio;
    for (let y = Math.round(from * dpr); y < Math.round(to * dpr); y++) {
      const row = y * img.width * 4;
      let flat = true;
      for (let x = 4; x < img.width * 4 && flat; x += 4) {
        for (let k = 0; k < 3; k++) if (Math.abs(data[row + x + k]! - data[row + k]!) > 6) flat = false;
      }
      run = flat ? run + 1 : 0;
      best = Math.max(best, run);
    }
    return best;
  }, [png.toString("base64"), fromCss, toCss] as const);
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`on an iPhone-sized screen in ${colorScheme} mode`, () => {
    test.use({ ...iPhone, colorScheme });

    test("the map stays drawn above the sheet at half height", async ({ page }) => {
      await page.goto("/#tokyo");
      await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
      await page.waitForFunction(() => (window as unknown as { __wander: { map: { areTilesLoaded(): boolean } | null } }).__wander.map?.areTilesLoaded());
      await page.getByRole("button", { name: "Expand panel" }).click();
      await page.waitForTimeout(800);
      const sheetTop = await page.locator(".sheet-head:visible").first().evaluate((e) => e.getBoundingClientRect().top);
      const shot = await page.screenshot();
      expect(await longestFlatBand(page, shot, 140, sheetTop - 20)).toBeLessThan(40);
    });
  });
}

test("a malformed hash does not crash boot", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/#/tokyo/%E0%A4%A");
  await expect(page.getByRole("heading", { name: /places? in view|finding places/i })).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});

test("search by alias works before the details load, and details do not rebuild the index", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((ok) => (release = ok));
  await page.route("**/data/tokyo.details.json", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/#/tokyo");
  const box = page.getByRole("combobox", { name: "Search places" });
  await box.fill("kannon");
  // "Kannon Hall" is an aka of Sensō-ji: only findable if the pins file carries aliases.
  await expect(page.getByRole("option").filter({ hasText: "Sensō-ji" }).first(), "alias search at first paint").toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => ((window as unknown as { __idx: unknown }).__idx = window.__wander.state.searchIndex.value));
  release();
  await page.waitForFunction(() => !!window.__wander.state.data.value?.byId.get("Q183536")?.hours, null, { timeout: 20_000 });
  expect(await page.evaluate(() => window.__wander.state.searchIndex.value === (window as unknown as { __idx: unknown }).__idx), "search index identity across the details load").toBe(true);
  await box.fill("kannon");
  await expect(page.getByRole("option").filter({ hasText: "Sensō-ji" }).first()).toBeVisible();
});

test.describe("map credits on an iPhone-sized screen in dark mode", () => {
  test.use({ ...iPhone, colorScheme: "dark" });

  test("sit above the sheet as a dark (i) button that opens the credits", async ({ page }) => {
    await page.goto("/#tokyo");
    const credits = page.locator(".maplibregl-ctrl-attrib");
    const button = page.locator(".maplibregl-ctrl-attrib-button");
    await expect(credits).not.toHaveClass(/maplibregl-compact-show/);
    const sheetTop = await page.locator(".sheet").evaluate((e) => e.getBoundingClientRect().top);
    const box = (await button.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(sheetTop);
    await button.click();
    await expect(credits).toContainText("OpenStreetMap");
    const bg = await credits.evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(bg).not.toBe("rgb(255, 255, 255)");
  });
});
