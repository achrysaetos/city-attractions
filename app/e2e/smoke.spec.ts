import { expect, Page, test } from "@playwright/test";
import cities from "../public/data/cities.json" with { type: "json" };
import shanghai from "../public/data/shanghai.json" with { type: "json" };
import tokyo from "../public/data/tokyo.json" with { type: "json" };

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

async function openPlace(page: Page, name: string) {
  const search = page.getByRole("combobox", { name: "Search places" });
  const result = page.getByRole("option").filter({ hasText: name }).first();
  await expect(async () => {
    await search.fill("");
    await search.fill(name);
    await expect(result).toBeVisible({ timeout: 1000 });
  }).toPass();
  await result.click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

test("opens on a full-screen map that fits a phone without sideways scroll", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  const canvas = page.locator("canvas.maplibregl-canvas");
  await expect(canvas).toBeVisible();
  const viewport = page.viewportSize()!;
  const box = (await canvas.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(viewport.width - 1);
  expect(box.height).toBeGreaterThan(viewport.height * 0.6);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  expect(errors).toEqual([]);
});

test("search finds the top Tokyo place and opens its card with directions to it", async ({ page }) => {
  const errors = watchErrors(page);
  const top = tokyo.places[0]!;
  await page.goto("/#tokyo");
  await openPlace(page, top.name);
  const href = await page.getByRole("link", { name: /directions/i }).getAttribute("href");
  expect(href).toContain(`${top.lat},${top.lon}`);
  expect(errors).toEqual([]);
});

test("a Shanghai deep link loads Shanghai and sends WGS84 lon,lat to Amap", async ({ page }) => {
  const errors = watchErrors(page);
  const top = shanghai.places[0]!;
  await page.goto("/#shanghai");
  await openPlace(page, top.name);
  const href = await page.getByRole("link", { name: /directions/i }).getAttribute("href");
  const url = new URL(href!);
  expect(url.hostname).toBe("uri.amap.com");
  expect(url.searchParams.get("position")).toBe(`${top.lon},${top.lat}`);
  expect(url.searchParams.get("coordinate")).toBe("wgs84");
  expect(errors).toEqual([]);
});

test("every city in the pipeline's index loads from its own link", async ({ page }) => {
  for (const city of cities) {
    await page.goto(`/#/${city.slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(city.name);
  }
});
