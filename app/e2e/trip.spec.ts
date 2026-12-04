import { expect, test } from "@playwright/test";
import type { GeoJSONSource } from "maplibre-gl";

test.use({ timezoneId: "Asia/Tokyo" });

// Street routes come from a public router; tests never wait on it, and a failed answer keeps straight legs.
test.beforeEach(async ({ context }) => {
  await context.route("https://routing.openstreetmap.de/**", (r) => r.abort());
});

const layerFilter = (page: import("@playwright/test").Page) => page.evaluate(() => JSON.stringify(window.__wander.map?.getFilter("place-pins-must") ?? null));
const walkFeatures = (page: import("@playwright/test").Page) =>
  page.evaluate(async () => {
    const src = window.__wander.map?.getSource("walk") as GeoJSONSource | undefined;
    const data = (await src?.getData()) as GeoJSON.FeatureCollection | undefined;
    return (data?.features ?? []).map((f) => ({ type: f.geometry.type, day: f.properties?.day as number, on: f.properties?.on as boolean }));
  });

test("picking a number of days shows only the best places, a coloured route a day, and every place again on the way back", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-08T08:00:00+09:00"));
  await page.goto("/#/tokyo");
  const days = page.getByRole("group", { name: "How many days?" });
  await expect(days).toBeVisible();
  await days.getByRole("button", { name: "3 days" }).click();

  await expect(page.getByRole("heading", { name: "3 days in Tokyo" })).toBeVisible();
  await expect(page.locator(".sheet")).toHaveClass(/is-peek/);
  // The map keeps only the trip's places.
  await expect.poll(() => layerFilter(page)).toContain('"in",["get","id"]');
  // Three days, each with a route and numbered stops, all shown at once.
  await expect.poll(async () => new Set((await walkFeatures(page)).map((f) => f.day)).size).toBe(3);
  const all = await walkFeatures(page);
  expect(all.filter((f) => f.type === "Point").length).toBeGreaterThan(12);
  expect(all.every((f) => f.on)).toBe(true);
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveText([/All days/, /Day 1/, /Day 2/, /Day 3/]);

  // A day in focus: its route stays, the others fade, and the map keeps only its places.
  await page.getByRole("tab", { name: /Day 2/ }).click();
  await expect.poll(async () => (await walkFeatures(page)).filter((f) => f.on).every((f) => f.day === 1)).toBe(true);
  await page.locator(".sheet-handle").click();
  await expect(page.locator(".plan-stop").first()).toBeVisible();
  const dayStops = await page.locator(".plan-stop").count();
  expect(dayStops).toBeGreaterThan(2);
  await expect.poll(() => page.evaluate(() => window.__wander.state.filters.value.only?.size)).toBe(dayStops);

  // The trip stays for this city across a reload.
  await page.reload();
  await expect(page.getByRole("heading", { name: "3 days in Tokyo" })).toBeVisible();

  // Tapping the chosen number again, or Back, shows every place.
  await page.getByRole("button", { name: "Back to all places" }).click();
  await expect(page.getByRole("heading", { name: /places (in view|in Tokyo)/ })).toBeVisible();
  await expect.poll(() => layerFilter(page)).not.toContain('"in",["get","id"]');
  await expect.poll(async () => (await walkFeatures(page)).length).toBe(0);
});

test("a saved place is always in the trip", async ({ page }) => {
  const { places } = (await import("../public/data/tokyo.json", { with: { type: "json" } })).default as { places: { id: string; name: string; tier: string; rank: number }[] };
  const quiet = places.find((p) => p.tier === "spot" && p.rank > 600)!;
  await page.clock.setFixedTime(new Date("2026-12-08T08:00:00+09:00"));
  await page.addInitScript((id) => localStorage.setItem("wander.saved.tokyo", JSON.stringify([id])), quiet.id);
  await page.goto("/#/tokyo");
  await page.getByRole("group", { name: "How many days?" }).getByRole("button", { name: "2 days" }).click();
  await page.locator(".sheet-handle").click();
  await expect(page.locator(".trip-stop", { hasText: quiet.name })).toHaveCount(1);
});
