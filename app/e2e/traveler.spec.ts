import { expect, test } from "@playwright/test";
import tokyoData from "../public/data/tokyo.json" with { type: "json" };

type Row = { id: string; name: string; tier: string; hours?: string };
const places = tokyoData.places as Row[];
const TOWER = places.find((p) => p.name === "Tokyo Tower")!;
const SPOT = places.find((p) => p.tier === "spot" && !p.hours)!;

test.use({ timezoneId: "America/Los_Angeles" });

test("a place says whether it is open in the city's own time, and whose time that is", async ({ page }) => {
  expect(TOWER.hours).toBe("Daily 9:00–23:00");
  // 2026-12-07 07:30 in Tokyo is the evening before in Los Angeles.
  await page.clock.setFixedTime(new Date("2026-12-07T07:30:00+09:00"));
  await page.goto(`/#/tokyo/${TOWER.id}`);
  const status = page.locator(".place-detail p.open-status");
  await expect(status).toHaveText(/Closed · opens 9:00 Tokyo time/);
  await expect(status).toHaveClass(/tone-closed/);
});

test("saving a place keeps it on this device, lists it, and keeps it on the map whatever the filters", async ({ page }) => {
  await page.goto(`/#/tokyo/${SPOT.id}`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toHaveAttribute("aria-pressed", "true");

  await page.reload();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Close place" }).click();

  // A filter that hides the spot leaves its saved pin in place.
  await page.getByRole("button", { name: /^Hidden gems/ }).click();
  const filter = await page.waitForFunction(() => window.__wander.map?.getLayer("saved-pins") && JSON.stringify(window.__wander.map.getFilter("saved-pins")));
  expect(await filter.jsonValue()).toContain(SPOT.id);

  await page.getByRole("button", { name: "Saved places, 1" }).click();
  const list = page.getByRole("list", { name: /Saved places in Tokyo/ });
  await expect(list.getByRole("button")).toHaveCount(1);
  await expect(list.getByRole("button").first()).toContainText(SPOT.name);

  await list.getByRole("button").first().click();
  await page.getByRole("button", { name: "Saved", exact: true }).click();
  await expect(page.locator(".toast")).toContainText(`Removed ${SPOT.name}`);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toHaveAttribute("aria-pressed", "true");
});
