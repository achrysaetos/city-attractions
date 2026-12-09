import { expect, test } from "@playwright/test";
import tokyoData from "../public/data/tokyo.json" with { type: "json" };

type Row = { id: string; name: string; hours?: string };
const places = tokyoData.places as Row[];
const TOWER = places.find((p) => p.name === "Tokyo Tower")!;

test("a place shows its listed hours as plain text, with no open-now status or filter", async ({ page }) => {
  expect(TOWER.hours).toBe("Daily 9:00–23:00");
  await page.goto(`/#/tokyo/${TOWER.id}`);
  const dialog = page.getByRole("dialog", { name: "Tokyo Tower" });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("Daily 9:00–23:00");
  await expect(page.locator(".open-status")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open now" })).toHaveCount(0);
});
