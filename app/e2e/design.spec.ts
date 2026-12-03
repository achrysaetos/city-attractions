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
