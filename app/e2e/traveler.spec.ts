import { expect, test } from "@playwright/test";
import type { GeoJSONSource } from "maplibre-gl";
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

test("Plan a walk orders the saved places, times each stop, and draws the route", async ({ page }) => {
  const pick = ["Sensō-ji Temple", "Tokyo Skytree", "Ameya-Yokochō", "Tokyo National Museum"].map((n) => places.find((p) => p.name === n)!.id);
  await page.clock.setFixedTime(new Date("2026-12-08T13:12:00+09:00"));
  await page.addInitScript((ids) => localStorage.setItem("wander.saved.tokyo", JSON.stringify(ids)), pick);
  await page.goto("/#/tokyo");
  await page.getByRole("button", { name: "Saved places, 4" }).click();
  await page.getByRole("button", { name: "Plan a walk" }).click();

  await expect(page.getByRole("heading", { name: "Your walk" })).toBeVisible();
  await expect(page.locator(".plan .explore-sub").first()).toContainText("Today from 13:15 Tokyo time · 4 stops");
  const times = await page.locator(".plan-time").allTextContents();
  expect(times).toHaveLength(4);
  const starts = times.map((t) => t.split("–")[0]!).map((t) => Number(t.split(":")[0]) * 60 + Number(t.split(":")[1]));
  expect(starts[0]).toBe(13 * 60 + 15);
  expect([...starts].sort((a, b) => a - b)).toEqual(starts);

  const features = await page.waitForFunction(async () => {
    const src = window.__wander.map?.getSource("walk") as GeoJSONSource | undefined;
    const data = await src?.getData();
    const n = data && "features" in data ? data.features.length : 0;
    return n > 0 && n;
  });
  expect(await features.jsonValue()).toBe(7);

  await page.getByRole("button", { name: "Back to saved places" }).click();
  await expect(page.getByRole("heading", { name: "Saved in Tokyo" })).toBeVisible();
});

test("a shared list link opens the list, and Save all adds it to this phone's list", async ({ page, context }) => {
  const pick = ["Sensō-ji Temple", "Tokyo Skytree"].map((n) => places.find((p) => p.name === n)!);
  await page.goto(`/#/tokyo/list/${pick.map((p) => p.id).join(",")}`);
  await expect(page.getByRole("heading", { name: "A list for Tokyo" })).toBeVisible();
  await expect(page).toHaveURL(/#\/tokyo$/);
  const list = page.getByRole("list", { name: "Shared places in Tokyo" });
  await expect(list.getByRole("button")).toHaveCount(2);
  await page.getByRole("button", { name: "Save all" }).click();
  await expect(page.getByRole("heading", { name: "Saved in Tokyo" })).toBeVisible();
  await expect(page.getByRole("list", { name: /Saved places in Tokyo/ }).getByRole("button")).toHaveCount(2);

  // Sharing it back produces the same link.
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => Object.defineProperty(navigator, "share", { value: undefined }));
  await page.getByRole("button", { name: "Share list" }).click();
  await expect(page.locator(".toast")).toContainText("Link to your list copied");
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toMatch(new RegExp(`#/tokyo/list/(${pick[0]!.id},${pick[1]!.id}|${pick[1]!.id},${pick[0]!.id})$`));
});

test("late in the day, the plan says which stops will be shut and plans tomorrow instead", async ({ page }) => {
  const pick = places.filter((p) => /^(Tue–Sun )?9:00–17:00(, closed Mon)?$/.test(p.hours ?? "")).slice(0, 3);
  expect(pick).toHaveLength(3);
  await page.clock.setFixedTime(new Date("2026-12-08T16:40:00+09:00"));
  await page.addInitScript((ids) => localStorage.setItem("wander.saved.tokyo", JSON.stringify(ids)), pick.map((p) => p.id));
  await page.goto("/#/tokyo");
  await page.getByRole("button", { name: "Saved places, 3" }).click();
  await page.getByRole("button", { name: "Plan a walk" }).click();

  await expect(page.locator(".plan-nudge")).toContainText("closed by the time you'd get there");
  await page.getByRole("button", { name: "Plan tomorrow from 9:00" }).click();
  await expect(page.locator(".plan .explore-sub").first()).toContainText("Tomorrow (Wednesday) from 9:00");
  await expect(page.getByRole("button", { name: "Tomorrow" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".plan-nudge")).toHaveCount(0);
  await expect(page.locator(".plan-issue")).toHaveCount(0);
});
