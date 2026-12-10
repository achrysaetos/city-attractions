import { expect, test } from "@playwright/test";
import tokyoData from "../public/data/tokyo.json" with { type: "json" };

type Row = { id: string; name: string; hours?: string; why?: string };
const places = tokyoData.places as Row[];
const TOWER = places.find((p) => p.name === "Tokyo Tower")!;

test("a place with sources shows a deduplicated Recommended by line of publisher links", async ({ page }) => {
  await page.route("**/data/tokyo.details.json", async (route) => {
    const res = await route.fetch();
    const json = (await res.json()) as Record<string, Record<string, unknown>>;
    const tower = json[TOWER.id];
    if (tower)
      tower.sources = [
        "https://www.japan-guide.com/e/e3000.html",
        "https://en.wikipedia.org/wiki/Tokyo_Tower",
        "https://www.japan-guide.com/e/e3001.html",
        "notaurl",
        "https://example.com/tokyo-tower",
      ];
    await route.fulfill({ response: res, body: JSON.stringify(json) });
  });
  await page.goto(`/#/tokyo/${TOWER.id}`);
  const dialog = page.getByRole("dialog", { name: "Tokyo Tower" });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  const rec = dialog.getByRole("region", { name: "Recommended by" });
  await expect(rec).toBeVisible();
  const links = rec.getByRole("link");
  await expect(links).toHaveText(["Japan Guide", "Wikipedia", "example.com"]);
  await expect(links.nth(0)).toHaveAttribute("href", "https://www.japan-guide.com/e/e3000.html");
});

test("the card leads with why, then the photo, then Directions and Share", async ({ page }) => {
  await page.goto(`/#/tokyo/${TOWER.id}`);
  const dialog = page.getByRole("dialog", { name: "Tokyo Tower" });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog.locator(".why")).toContainText(TOWER.why!);
  const order = await dialog.evaluate((el) => {
    const y = el.querySelector(".why")?.getBoundingClientRect().top ?? -1;
    const photo = el.querySelector(".photo")?.getBoundingClientRect().top ?? -1;
    const dirs = el.querySelector(".action")?.getBoundingClientRect().top ?? -1;
    return { y, photo, dirs };
  });
  expect(order.y).toBeLessThan(order.photo);
  expect(order.photo).toBeLessThan(order.dirs);
  await expect(dialog.getByRole("link", { name: "Directions" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Share" })).toBeVisible();
});

test("a place shows its listed hours as plain text, with no open-now status or filter", async ({ page }) => {
  expect(TOWER.hours).toBe("9:00-23:00, entry until 22:30");
  await page.goto(`/#/tokyo/${TOWER.id}`);
  const dialog = page.getByRole("dialog", { name: "Tokyo Tower" });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("9:00-23:00, entry until 22:30");
  await expect(page.locator(".open-status")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open now" })).toHaveCount(0);
});
