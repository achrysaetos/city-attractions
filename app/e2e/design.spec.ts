import { expect, test, type Page } from "@playwright/test";
import type { Map as MlMap } from "maplibre-gl";

declare global {
  interface Window {
    __wander: { map: MlMap; state: unknown };
  }
}

async function mapIdle(page: Page) {
  await page.waitForFunction(() => window.__wander?.map?.isStyleLoaded() && window.__wander.map.getLayer("place-pins"));
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const m = window.__wander.map;
        const t = setTimeout(resolve, 8000);
        m.once("idle", () => (clearTimeout(t), resolve()));
        m.triggerRepaint();
      }),
  );
}

/** Lightness 0..1 of the basemap's background layer. */
function mapLightness(page: Page): Promise<number> {
  return page.evaluate(() => {
    const bg = window.__wander.map.getStyle()?.layers.find((l) => l.type === "background");
    const g = new OffscreenCanvas(1, 1).getContext("2d")!;
    g.fillStyle = String((bg?.paint as Record<string, unknown> | undefined)?.["background-color"] ?? "#808080");
    g.fillRect(0, 0, 1, 1);
    const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
    return (0.2126 * r! + 0.7152 * gr! + 0.0722 * b!) / 255;
  });
}

test("the app follows the system appearance live, map included", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/#tokyo");
  await mapIdle(page);
  const surface = () => page.evaluate(() => getComputedStyle(document.querySelector(".search-pill")!).backgroundColor);
  const light = await surface();
  expect(await mapLightness(page)).toBeGreaterThan(0.6);

  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => mapLightness(page)).toBeLessThan(0.3);
  await mapIdle(page);
  expect(await surface()).not.toBe(light);
  expect(await page.evaluate(() => window.__wander.map.getPaintProperty("place-pins", "text-halo-color"))).toMatch(/^rgba\(18/);
  expect(await page.evaluate(() => window.__wander.map.queryRenderedFeatures({ layers: ["place-pins", "place-pins-must"] }).length)).toBeGreaterThan(20);
});

test.describe("the sheet's content drags the sheet", () => {
  test.use({ hasTouch: true, isMobile: true });

  async function swipe(page: Page, x: number, from: number, to: number) {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x, y, id: 1 }] });
    await touch("touchStart", from);
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      await touch("touchMove", from + ((to - from) * i) / steps);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(150);
    await touch("touchEnd");
    await page.waitForTimeout(500);
  }

  test("up from half goes full, down from the top of the list comes back, a scrolled list scrolls", async ({ page }) => {
    await page.goto("/#tokyo");
    await mapIdle(page);
    const sheet = page.locator(".sheet");
    await page.locator(".sheet-handle").click();
    await expect(sheet).toHaveClass(/is-half/);
    const row = (await page.locator(".place-row").first().boundingBox())!;
    const x = row.x + row.width / 2;

    await swipe(page, x, row.y + 20, row.y - 260);
    await expect(sheet).toHaveClass(/is-full/);

    const list = page.locator(".sheet-scroll");
    const mid = (await list.boundingBox())!;
    await list.evaluate((e) => (e.scrollTop = 400));
    await swipe(page, x, mid.y + mid.height * 0.4, mid.y + mid.height * 0.7);
    await expect(sheet).toHaveClass(/is-full/);

    await list.evaluate((e) => (e.scrollTop = 0));
    await swipe(page, x, mid.y + 140, mid.y + 420);
    await expect(sheet).not.toHaveClass(/is-full/);
  });
});
