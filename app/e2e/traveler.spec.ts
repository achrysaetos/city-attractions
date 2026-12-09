import { expect, test } from "@playwright/test";
import tokyoData from "../public/data/tokyo.json" with { type: "json" };

type Row = { id: string; name: string; tier: string; hours?: string };
const places = tokyoData.places as Row[];
const TOWER = places.find((p) => p.name === "Tokyo Tower")!;

test.use({ timezoneId: "America/Los_Angeles" });

test("a place says whether it is open in the city's own time, and whose time that is", async ({ page }) => {
  expect(TOWER.hours).toBe("Daily 9:00–23:00");
  // 2026-12-07 07:30 in Tokyo is the evening before in Los Angeles.
  await page.clock.setFixedTime(new Date("2026-12-07T07:30:00+09:00"));
  await page.goto(`/#/tokyo/${TOWER.id}`);
  const status = page.locator(".place-detail p.open-status");
  await expect(status.locator(":scope > span")).toHaveText(["Closed", "opens 9:00 Tokyo time"]);
  await expect(status).toHaveClass(/tone-closed/);
});
