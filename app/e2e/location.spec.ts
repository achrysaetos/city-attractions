import { expect, test } from "@playwright/test";

const dotShown = () => !!document.querySelector(".me-marker");
const centre = () => window.__wander.map!.getCenter().toArray();

test.describe("location already allowed, in Tokyo", () => {
  test.use({ geolocation: { latitude: 35.664, longitude: 139.7 }, permissions: ["geolocation"] });

  test("the dot shows at launch without moving the map, and the list leads with the nearest place", async ({ page }) => {
    await page.goto("/#/tokyo");
    await expect.poll(() => page.evaluate(dotShown), { message: "location dot at launch", timeout: 30_000 }).toBe(true);
    const [lon, lat] = await page.evaluate(centre);
    expect([lon.toFixed(2), lat.toFixed(2)], "camera stays on the city view").toEqual(["139.75", "35.68"]);
    // No sort toggle: located means nearest-first, with the walk shown on the row.
    await expect(page.getByRole("button", { name: "Nearest" })).toHaveCount(0);
    await expect(page.locator(".explore .place-row").first()).toContainText(/min walk|km/, { timeout: 15_000 });
  });
});

test.describe("location already allowed, far away", () => {
  test.use({ geolocation: { latitude: 37.7749, longitude: -122.4194 }, permissions: ["geolocation"] });

  test("launch stays quiet: no dot, no message", async ({ page }) => {
    await page.goto("/#/tokyo");
    await expect(page.getByRole("heading", { name: /places? in view/ })).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(2000);
    expect(await page.evaluate(dotShown)).toBe(false);
    await expect(page.getByText(/from Tokyo|not Tokyo/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show my location" })).toBeVisible();
  });
});

test("location never asked: nothing is requested at launch", async ({ page }) => {
  await page.goto("/#/tokyo");
  await expect(page.getByRole("heading", { name: /places? in view/ })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(await page.evaluate(dotShown)).toBe(false);
  await expect(page.getByRole("button", { name: "Show my location" })).toBeVisible();
});
