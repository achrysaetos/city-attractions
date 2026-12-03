import { existsSync, readFileSync } from "node:fs";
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

test.describe("the sheet's content drags the sheet", () => {
  test.use({ hasTouch: true, isMobile: true });

  async function swipe(page: Page, x: number, from: number, to: number) {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x, y, id: 1 }] });
    await touch("touchStart", from);
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      await touch("touchMove", from + ((to - from) * i) / steps);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(150);
    await touch("touchEnd");
    await page.waitForTimeout(500);
  }

  test("up from half goes full, down from the top of the list comes back, a scrolled list scrolls", async ({ page }) => {
    await page.goto("/#tokyo");
    await mapIdle(page);
    const sheet = page.locator(".sheet");
    await page.locator(".sheet-handle").click();
    await expect(sheet).toHaveClass(/is-half/);
    // The class flips before the slide ends; measured mid-slide, the swipe starts off the row.
    await sheet.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
    const row = (await page.locator(".place-row").first().boundingBox())!;
    const x = row.x + row.width / 2;

    await swipe(page, x, row.y + 20, row.y - 260);
    await expect(sheet).toHaveClass(/is-full/);

    const list = page.locator(".sheet-scroll");
    const mid = (await list.boundingBox())!;
    await list.evaluate((e) => (e.scrollTop = 400));
    await swipe(page, x, mid.y + mid.height * 0.4, mid.y + mid.height * 0.7);
    await expect(sheet).toHaveClass(/is-full/);

    await list.evaluate((e) => (e.scrollTop = 0));
    await swipe(page, x, mid.y + 140, mid.y + 420);
    await expect(sheet).not.toHaveClass(/is-full/);
  });
});

async function axeViolations(page: Page) {
  const path = process.env.AXE_PATH ?? "/tmp/claude-0/axe/axe.min.js";
  const source = existsSync(path) ? readFileSync(path, "utf8") : await (await fetch("https://cdnjs.cloudflare.com/ajax/libs/axe-core/4.10.2/axe.min.js")).text();
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ content: source });
  const violations = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run(ctx: Document, opts: object): Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } }).axe;
    return (await axe.run(document, { resultTypes: ["violations"] })).violations;
  });
  return violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 5).join(", ")}`);
}

test.describe("in dark mode", () => {
  test.use({ colorScheme: "dark" });

  test("no serious axe violations on the map, the full list, search and a place", async ({ page }) => {
    await page.goto("/#tokyo");
    await mapIdle(page);
    expect(await axeViolations(page), "map").toEqual([]);
    await page.locator(".sheet-handle").click();
    await page.locator(".sheet-handle").click();
    await expect(page.locator(".sheet")).toHaveClass(/is-full/);
    expect(await axeViolations(page), "full list").toEqual([]);
    await page.getByRole("combobox", { name: "Search places" }).fill("senso");
    await expect(page.getByRole("option").first()).toBeVisible();
    expect(await axeViolations(page), "search").toEqual([]);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.waitForTimeout(800);
    expect(await axeViolations(page), "place").toEqual([]);
  });
});

test("other names clear out from under the selected place's marker and name", async ({ page }) => {
  await page.goto("/#tokyo");
  await mapIdle(page);
  await page.getByRole("combobox", { name: "Search places" }).fill("senso");
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(".selected-label")).toBeVisible();
  await page.waitForFunction(() => !window.__wander.map.isMoving());
  await mapIdle(page);
  const covered = () =>
    page.evaluate(() => {
      const map = window.__wander.map;
      const canvas = map.getCanvas().getBoundingClientRect();
      return [".selected-marker svg", ".selected-label"].flatMap((sel) => {
        const r = document.querySelector(sel)!.getBoundingClientRect();
        const box: [[number, number], [number, number]] = [
          [r.left - canvas.left + 4, r.top - canvas.top + 4],
          [r.right - canvas.left - 4, r.bottom - canvas.top - 4],
        ];
        return map.queryRenderedFeatures(box, { layers: ["place-pins", "place-labels-must"] }).map((f) => `${sel}: ${f.properties?.label}`);
      });
    });
  // Placement settles a few frames after the camera does.
  await expect.poll(covered, { timeout: 4000 }).toEqual([]);
});

test("scrolling to the end of the list loads more places without a tap", async ({ page }) => {
  await page.goto("/#tokyo");
  await mapIdle(page);
  await page.locator(".sheet-handle").click();
  await page.locator(".sheet-handle").click();
  await expect(page.locator(".sheet")).toHaveClass(/is-full/);
  const rows = page.locator(".explore .place-row");
  const first = await rows.count();
  expect(first).toBeGreaterThan(0);
  await page.locator(".sheet-scroll").evaluate((e) => (e.scrollTop = e.scrollHeight));
  await expect.poll(() => rows.count()).toBeGreaterThan(first);
});

test.describe("a place card", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("pulled down past peek, it closes", async ({ page }) => {
    await page.goto("/#tokyo");
    await mapIdle(page);
    await page.keyboard.press("/");
    await expect(page.getByRole("combobox", { name: "Search places" })).toBeFocused();
    await page.keyboard.type("senso");
    await expect(page.getByRole("option").first()).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.locator(".sheet")).toHaveClass(/is-half/);
    await page.waitForTimeout(400);
    const handle = (await page.locator(".sheet-handle").boundingBox())!;
    const x = handle.x + handle.width / 2;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x, y, id: 1 }] });
    const to = page.viewportSize()!.height - 4;
    await touch("touchStart", handle.y + 10);
    for (let i = 1; i <= 20; i++) {
      await touch("touchMove", handle.y + 10 + ((to - handle.y - 10) * i) / 20);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(200);
    await touch("touchEnd");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});

test("a place's photo opens full screen, and Escape closes only the photo", async ({ page, context }) => {
  test.setTimeout(60_000);
  // Commons rate-limits test runs; any image will do. The context route also covers the service
  // worker, which fetches photos itself once it controls the page.
  const png = readFileSync("public/icons/icon-512.png");
  await context.route("https://upload.wikimedia.org/**", (r) => r.fulfill({ body: png, contentType: "image/png", headers: { "access-control-allow-origin": "*" } }));
  await page.goto("/#tokyo");
  await page.waitForFunction(() => window.__wander?.map?.loaded());
  await page.getByRole("combobox", { name: "Search places" }).fill("senso");
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Enter");
  const open = page.getByRole("button", { name: /View the photo of .* full screen/ });
  await open.click();
  const viewer = page.getByRole("dialog", { name: /Photo of/ });
  await expect(viewer).toBeVisible();
  await expect(viewer.locator("img.is-sharp")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  await expect(page.locator(".place-detail")).toBeVisible();
  await expect(open).toBeFocused();
});

test("Tab goes city, search, filters as one stop, then the sheet; arrows move between filters", async ({ page }) => {
  await page.goto("/#tokyo");
  await expect(page.locator(".chip:not(:disabled)").first()).toBeVisible();
  await expect(page.locator(".place-row").first()).toBeVisible();
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.className ?? "");
  await page.keyboard.press("Tab");
  expect(await focused()).toMatch(/City/);
  await page.keyboard.press("Tab");
  expect(await focused()).toMatch(/Search/);
  await page.keyboard.press("Tab");
  await expect(page.locator(".chip-gem")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".chip").nth(1)).toBeFocused();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest(".sheet")), "the next stop is in the sheet").toBe(true);
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator(".chip").nth(1)).toBeFocused();
});

test("when Commons refuses the large photo, the small one still opens full screen", async ({ page, context }) => {
  test.setTimeout(60_000);
  const png = readFileSync("public/icons/icon-512.png");
  await context.route("https://upload.wikimedia.org/**", (r) =>
    /\/250px-/.test(r.request().url()) ? r.fulfill({ body: png, contentType: "image/png", headers: { "access-control-allow-origin": "*" } }) : r.fulfill({ status: 429 }),
  );
  await page.goto("/#tokyo");
  await page.waitForFunction(() => window.__wander?.map?.loaded());
  await page.getByRole("combobox", { name: "Search places" }).fill("senso");
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /View the photo of .* full screen/ }).click();
  const viewer = page.getByRole("dialog", { name: /Photo of/ });
  await expect(viewer.getByRole("img")).toHaveJSProperty("naturalWidth", 512);
});

test("a new city opens with its map showing, even when the last city's list was left at full", async ({ page }) => {
  await page.goto("/#/kyoto");
  await page.locator(".sheet-handle").click();
  await page.locator(".sheet-handle").click();
  await expect(page.locator(".sheet")).toHaveClass(/is-full/);
  await page.evaluate(() => (location.hash = "#/shanghai"));
  await expect(page.locator(".sheet")).toHaveClass(/is-peek/);
});
