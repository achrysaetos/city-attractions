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
  await expect(status.locator(":scope > span")).toHaveText(["Closed", "opens 9:00 Tokyo time"]);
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
  await expect(list.locator(".place-row")).toHaveCount(1);
  await expect(list.locator(".place-row").first()).toContainText(SPOT.name);

  await list.locator(".place-row").first().click();
  await page.getByRole("button", { name: "Saved", exact: true }).click();
  await expect(page.locator(".toast")).toContainText(`Removed ${SPOT.name}`);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("Plan a walk orders the saved places, times each stop, and draws the route", async ({ page }) => {
  const pick = ["Sensō-ji", "Tokyo Skytree", "Ameya-Yokochō", "Tokyo National Museum"].map((n) => places.find((p) => p.name === n)!.id);
  await page.clock.setFixedTime(new Date("2026-12-08T10:12:00+09:00"));
  await page.addInitScript((ids) => localStorage.setItem("wander.saved.tokyo", JSON.stringify(ids)), pick);
  await page.goto("/#/tokyo");
  await page.getByRole("button", { name: "Saved places, 4" }).click();
  await page.getByRole("button", { name: "Plan a walk" }).click();

  await expect(page.getByRole("heading", { name: "Your walk" })).toBeVisible();
  await expect(page.locator(".plan .explore-sub").first()).toContainText("Today from 10:15 Tokyo time · 4 stops");
  const times = await page.locator(".plan-time").allTextContents();
  expect(times).toHaveLength(4);
  const starts = times.map((t) => t.split("–")[0]!).map((t) => Number(t.split(":")[0]) * 60 + Number(t.split(":")[1]));
  expect(starts[0]).toBe(10 * 60 + 15);
  expect([...starts].sort((a, b) => a - b)).toEqual(starts);

  // Not waitForFunction: it takes an async predicate's pending promise as truthy and returns early.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const src = window.__wander.map?.getSource("walk") as GeoJSONSource | undefined;
        const data = await src?.getData();
        return data && "features" in data ? data.features.length : 0;
      }),
    )
    .toBe(7);

  const route = new URL((await page.getByRole("link", { name: "Open in Google Maps" }).getAttribute("href"))!);
  expect(route.searchParams.get("waypoints")?.split("|")).toHaveLength(2);
  expect(route.searchParams.get("origin")).toMatch(/^35\.\d+,139\.\d+$/);

  await page.getByRole("button", { name: "Back to saved places" }).click();
  await expect(page.getByRole("heading", { name: "Saved in Tokyo" })).toBeVisible();
});

test("a shared list link opens the list, and Save all adds it to this phone's list", async ({ page, context }) => {
  const pick = ["Sensō-ji", "Tokyo Skytree"].map((n) => places.find((p) => p.name === n)!);
  await page.goto(`/#/tokyo/list/${pick.map((p) => p.id).join(",")}`);
  await expect(page.getByRole("heading", { name: "A list for Tokyo" })).toBeVisible();
  await expect(page).toHaveURL(/#\/tokyo$/);
  const list = page.getByRole("list", { name: "Shared places in Tokyo" });
  await expect(list.getByRole("button")).toHaveCount(2);
  await page.getByRole("button", { name: "Save all" }).click();
  await expect(page.getByRole("heading", { name: "Saved in Tokyo" })).toBeVisible();
  await expect(page.getByRole("list", { name: /Saved places in Tokyo/ }).locator(".place-row")).toHaveCount(2);

  // Sharing it back produces the same link.
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => Object.defineProperty(navigator, "share", { value: undefined }));
  await page.getByRole("button", { name: "Share list" }).click();
  await expect(page.locator(".toast")).toContainText("Link to your list copied");
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toMatch(new RegExp(`#/tokyo/list/(${pick[0]!.id},${pick[1]!.id}|${pick[1]!.id},${pick[0]!.id})$`));
});

test("late in the day, what can't fit today moves to tomorrow, and Tomorrow plans it all from 9:00", async ({ page }) => {
  const pick = places.filter((p) => /^(Tue–Sun )?9:00–17:00(, closed Mon)?$/.test(p.hours ?? "")).slice(0, 3);
  expect(pick).toHaveLength(3);
  await page.clock.setFixedTime(new Date("2026-12-08T16:40:00+09:00"));
  await page.addInitScript((ids) => localStorage.setItem("wander.saved.tokyo", JSON.stringify(ids)), pick.map((p) => p.id));
  await page.goto("/#/tokyo");
  await page.getByRole("button", { name: "Saved places, 3" }).click();
  await page.getByRole("button", { name: "Plan a walk" }).click();

  await expect(page.getByRole("heading", { name: "3 places over 2 days" })).toBeVisible();
  await expect(page.locator(".plan-issue.tone-closed")).toHaveCount(0);
  await page.getByRole("tab", { name: /Day 2/ }).click();
  await expect(page.locator(".plan .explore-sub").first()).toContainText("Wednesday from 9:00");

  await page.getByRole("tab", { name: /Day 1/ }).click();
  await page.getByRole("button", { name: "Start tomorrow instead" }).click();
  await expect(page.getByRole("heading", { name: "Your walk" })).toBeVisible();
  await expect(page.locator(".plan .explore-sub").first()).toContainText("Tomorrow (Wednesday) from 9:00 Tokyo time · 3 stops");
  await expect(page.getByRole("button", { name: "Tomorrow" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".plan-issue")).toHaveCount(0);
});

test("more saved than a day can hold splits into days by area, one walk a day on the map", async ({ page }) => {
  const pick = places.filter((p) => p.tier !== "area" && /hour|day/i.test((p as Row & { visit?: string }).visit ?? "")).slice(0, 14).map((p) => p.id);
  await page.clock.setFixedTime(new Date("2026-12-08T08:30:00+09:00"));
  await page.addInitScript((ids) => localStorage.setItem("wander.saved.tokyo", JSON.stringify(ids)), pick);
  await page.goto("/#/tokyo");
  await page.getByRole("button", { name: `Saved places, ${pick.length}` }).click();
  await page.getByRole("button", { name: "Plan a walk" }).click();

  await expect(page.getByRole("heading", { name: new RegExp(`^${pick.length} places over \\d days$`) })).toBeVisible();
  // "All days" comes first; a walk opens on its first day.
  const tabs = page.getByRole("tab");
  expect(await tabs.count()).toBeGreaterThan(2);
  await expect(tabs.first()).toHaveText("All days");
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".plan .explore-sub").first()).toContainText("Today from 8:30");

  await tabs.nth(2).click();
  await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".plan .explore-sub").first()).toContainText("Wednesday from 9:00");
  await expect(page.getByRole("button", { name: "Tomorrow" })).toHaveCount(0);
  const stops = await page.locator(".plan-time").count();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const src = window.__wander.map?.getSource("walk") as GeoJSONSource | undefined;
        const data = await src?.getData();
        return data && "features" in data ? data.features.filter((f) => f.geometry.type === "Point" && f.properties?.on).length : 0;
      }),
    )
    .toBe(stops);
});

test("Open now hides what is shut at this minute in the city, keeps places with unknown hours, and lifts at opening", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-08T20:00:00+09:00") });
  await page.goto("/#/tokyo");
  const title = page.locator("#explore-title");
  await expect(title).toHaveText(/^[\d,]+ places in /);
  const before = Number((await title.textContent())!.replace(/[^\d]/g, ""));

  await page.getByRole("button", { name: "Open now" }).click();
  await expect(page.getByRole("button", { name: "Open now" })).toHaveAttribute("aria-pressed", "true");
  const sub = page.locator(".explore .explore-sub", { hasText: "closed at" });
  await expect(sub).toHaveText(/^Hiding [\d,]+ closed at 20:00 Tokyo time$/);
  const hidden = Number((await sub.textContent())!.match(/Hiding ([\d,]+)/)![1]!.replace(/,/g, ""));
  expect(hidden).toBeGreaterThan(50);
  await expect(title).toHaveText(new RegExp(`^${(before - hidden).toLocaleString("en-US")} places in `));
  await expect(page.locator(".explore .place-row .open-status.tone-closed")).toHaveCount(0);
  // Tokyo Tower runs to 23:00, so it stays.
  expect(await page.evaluate((id) => !window.__wander.state.filters.value.closed!.has(id), TOWER.id)).toBe(true);

  // At 9:00 the museums open, and the filter follows the clock without a tap.
  await page.clock.setSystemTime(new Date("2026-12-09T10:00:00+09:00"));
  await page.clock.runFor(61_000);
  await expect(sub).toHaveText(/closed at 10:01 Tokyo time$/);
  const later = Number((await sub.textContent())!.match(/Hiding ([\d,]+)|Nothing/)![1]?.replace(/,/g, "") ?? 0);
  expect(later).toBeLessThan(hidden);
});

test("ticking off a stop re-plans the rest from now, and the saved list keeps what you've been to", async ({ page }) => {
  const names = ["Sensō-ji", "Tokyo Skytree", "Ameya-Yokochō"];
  const pick = names.map((n) => places.find((p) => p.name === n)!.id);
  await page.clock.install({ time: new Date("2026-12-08T10:12:00+09:00") });
  await page.addInitScript((ids) => localStorage.getItem("wander.saved.tokyo") || localStorage.setItem("wander.saved.tokyo", JSON.stringify(ids)), pick);
  await page.goto("/#/tokyo");
  await page.getByRole("button", { name: "Saved places, 3" }).click();
  await page.getByRole("button", { name: "Plan a walk" }).click();
  await expect(page.locator(".plan-time")).toHaveCount(3);

  const first = (await page.locator(".plan-stop .place-name").first().textContent())!;
  await page.clock.setSystemTime(new Date("2026-12-08T11:40:00+09:00"));
  await page.getByRole("button", { name: `Mark ${first} as visited` }).click();
  await expect(page.locator(".plan-time")).toHaveCount(2);
  await expect(page.locator(".plan .explore-sub").first()).toContainText("Today from 11:40");
  await expect(page.locator(".toast")).toContainText(`Been to ${first}`);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".plan-time")).toHaveCount(3);
  await page.getByRole("button", { name: `Mark ${first} as visited` }).click();
  await expect(page.locator(".plan-time")).toHaveCount(2);

  await page.reload();
  await page.getByRole("button", { name: "Saved places, 3" }).click();
  await expect(page.getByRole("heading", { name: "Been there" })).toBeVisible();
  await expect(page.getByRole("button", { name: `Been to ${first}` })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".explore-sub", { hasText: "1 been" })).toBeVisible();
  await page.getByRole("button", { name: `Been to ${first}` }).click();
  await expect(page.getByRole("heading", { name: "Been there" })).toHaveCount(0);
});

test.describe("located in Shibuya", () => {
  test.use({ geolocation: { latitude: 35.664, longitude: 139.7 }, permissions: ["geolocation"] });

  test("where you're staying becomes the start of days that don't start here and now", async ({ page }) => {
    const pick = ["Sensō-ji", "Tokyo Skytree", "Ameya-Yokochō"].map((n) => places.find((p) => p.name === n)!.id);
    await page.clock.setFixedTime(new Date("2026-12-08T10:12:00+09:00"));
    await page.addInitScript((ids) => localStorage.setItem("wander.saved.tokyo", JSON.stringify(ids)), pick);
    await page.goto("/#/tokyo");
    await page.getByRole("button", { name: /Show my location|Centre on my location/i }).click();
    await page.getByRole("button", { name: "Saved places, 3" }).click();
    await page.getByRole("button", { name: "Plan a walk" }).click();
    await expect(page.locator(".plan .explore-sub").nth(1)).toContainText("from where you are");
    // Framing the walk stops the camera following your dot, so the next location fix doesn't pull it back.
    await expect.poll(() => page.evaluate(() => { const g = window.__wander.state.geo.value; return g.kind === "on" && g.follow; })).toBe(false);

    await page.getByRole("button", { name: "Start other days here" }).click();
    await expect(page.locator(".plan-home")).toContainText("Days start from where you're staying");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("wander.home.tokyo")!))).toEqual([139.7, 35.664]);

    await page.getByRole("button", { name: "Tomorrow" }).click();
    await expect(page.locator(".plan .explore-sub").nth(1)).toContainText("from where you're staying");
    await expect(page.locator(".plan-leg").first()).toBeVisible();
    await expect(page.locator(".plan-stop").first().locator("xpath=..").locator(".plan-leg")).toHaveCount(1);

    await page.getByRole("button", { name: "Forget it" }).click();
    await expect(page.locator(".plan .explore-sub").nth(1)).not.toContainText("from where");
    expect(await page.evaluate(() => localStorage.getItem("wander.home.tokyo"))).toBeNull();
  });
});

async function seriousAxe(page: import("@playwright/test").Page): Promise<string[]> {
  const path = process.env.AXE_PATH ?? "/tmp/claude-0/axe/axe.min.js";
  const { existsSync, readFileSync } = await import("node:fs");
  const source = existsSync(path) ? readFileSync(path, "utf8") : await (await fetch("https://cdnjs.cloudflare.com/ajax/libs/axe-core/4.10.2/axe.min.js")).text();
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ content: source });
  const violations = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run(ctx: Document, opts: object): Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } }).axe;
    return (await axe.run(document, { resultTypes: ["violations"] })).violations;
  });
  return violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 5).join(", ")}`);
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    test("the saved list, a trip plan and the Open now filter have no serious axe violations", async ({ page }) => {
      const pick = places.filter((p) => p.tier !== "area" && /hour|day/i.test((p as Row & { visit?: string }).visit ?? "")).slice(0, 12).map((p) => p.id);
      await page.clock.setFixedTime(new Date("2026-12-08T09:30:00+09:00"));
      await page.addInitScript((ids) => {
        localStorage.setItem("wander.saved.tokyo", JSON.stringify(ids));
        localStorage.setItem("wander.visited.tokyo", JSON.stringify([ids.at(-1)]));
      }, pick);
      await page.goto("/#/tokyo");
      await page.getByRole("button", { name: "Open now" }).click();
      await expect(page.locator(".explore-sub", { hasText: "closed at" })).toBeVisible();
      expect(await seriousAxe(page), "open now").toEqual([]);
      await page.getByRole("button", { name: `Saved places, ${pick.length}` }).click();
      await expect(page.getByRole("heading", { name: "Been there" })).toBeVisible();
      expect(await seriousAxe(page), "saved").toEqual([]);
      await page.getByRole("button", { name: "Plan a walk" }).click();
      await expect(page.getByRole("tab").first()).toBeVisible();
      expect(await seriousAxe(page), "plan").toEqual([]);
      await page.getByRole("tab").first().focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByRole("tab").nth(1)).toBeFocused();
      await expect(page.getByRole("tab").nth(1)).toHaveAttribute("aria-selected", "true");
    });
  });
}
