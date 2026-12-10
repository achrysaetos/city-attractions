import { existsSync, readFileSync } from "node:fs";
import { expect, test as base, type Page } from "@playwright/test";
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import shanghaiData from "../public/data/shanghai.json" with { type: "json" };
import tokyoData from "../public/data/tokyo.json" with { type: "json" };

type Place = { id: string; name: string; lat: number; lon: number; cat: string; tier: string };
type Pin = { id: string; layer: string; x: number; y: number; cx: number; cy: number; w: number; h: number };
type Probe = {
  pinLayers(): Promise<string[]>;
  rendered(): Promise<Pin[]>;
  settle(): Promise<void>;
  jump(center: [number, number], zoom: number): Promise<void>;
  project(points: [number, number][]): { x: number; y: number }[];
  spySetData(): Promise<void>;
};

declare global {
  interface Window {
    __wander: { map: MlMap; state: unknown };
    __probe: Probe;
    __setDataCalls: number;
  }
}

const CITY = {
  tokyo: { places: tokyoData.places as Place[], bbox: tokyoData.bbox as number[] },
  shanghai: { places: shanghaiData.places as Place[], bbox: shanghaiData.bbox as number[] },
};
const byId = new Map([...CITY.tokyo.places, ...CITY.shanghai.places].map((p) => [p.id, p]));
const place = (id: string) => byId.get(id)!;
const TOKYO_TOWER = CITY.tokyo.places.find((p) => p.name === "Tokyo Tower")!;
const SENSOJI = CITY.tokyo.places.find((p) => p.name === "Sensō-ji")!;
const SHIBUYA_CROSSING = CITY.tokyo.places.find((p) => p.name === "Shibuya Crossing")!;
const CENTRAL_TOKYO: [number, number] = [139.765, 35.685];
const AXE_PATH = process.env.AXE_PATH ?? "/tmp/claude-0/axe/axe.min.js";
const AXE_URL = "https://cdnjs.cloudflare.com/ajax/libs/axe-core/4.10.2/axe.min.js";

function installProbe() {
  const map = () => window.__wander.map;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function placesSource(): Promise<string | undefined> {
    if (!window.__wander?.map) return undefined;
    let sources;
    try {
      sources = map().getStyle()?.sources;
    } catch {
      return undefined;
    }
    let best: [string, number] | undefined;
    for (const [id, spec] of Object.entries(sources ?? {})) {
      if (spec.type !== "geojson") continue;
      const data = await (map().getSource(id) as GeoJSONSource).getData().catch(() => null);
      const n = data && "features" in data ? data.features.length : 0;
      if (n > 0 && (!best || n > best[1])) best = [id, n];
    }
    return best?.[0];
  }

  async function pinLayers(): Promise<string[]> {
    const source = await placesSource();
    if (!source) return [];
    return map()
      .getStyle()
      .layers.filter((l) => "source" in l && l.source === source)
      .filter((l) => l.type === "circle" || (l.type === "symbol" && l.layout?.["icon-image"] != null))
      .map((l) => l.id);
  }

  function box(f: { layer: { type: string; layout?: object; paint?: object } }, x: number, y: number) {
    const layout = (f.layer.layout ?? {}) as Record<string, unknown>;
    const paint = (f.layer.paint ?? {}) as Record<string, unknown>;
    if (f.layer.type === "circle") {
      const r = Number(paint["circle-radius"] ?? 5) + Number(paint["circle-stroke-width"] ?? 0);
      return { cx: x, cy: y, w: 2 * r, h: 2 * r };
    }
    const image = layout["icon-image"] as string | { name?: string } | undefined;
    const name = typeof image === "string" ? image : image?.name;
    const styleImage = name ? map().getImage(name) : undefined;
    const size = typeof layout["icon-size"] === "number" ? layout["icon-size"] : 1;
    const w = styleImage ? (styleImage.data.width / styleImage.pixelRatio) * size : 20;
    const h = styleImage ? (styleImage.data.height / styleImage.pixelRatio) * size : 20;
    const anchor = String(layout["icon-anchor"] ?? "center");
    const offset = (layout["icon-offset"] as [number, number] | undefined) ?? [0, 0];
    const cx = x + offset[0] * size + (anchor.includes("left") ? w / 2 : anchor.includes("right") ? -w / 2 : 0);
    const cy = y + offset[1] * size + (anchor.includes("top") ? h / 2 : anchor.includes("bottom") ? -h / 2 : 0);
    return { cx, cy, w, h };
  }

  async function rendered(): Promise<Pin[]> {
    const layers = await pinLayers();
    if (!layers.length) return [];
    const pins = new Map<string, Pin>();
    for (const f of map().queryRenderedFeatures({ layers })) {
      const id = f.properties?.id;
      if (id == null || pins.has(String(id)) || f.geometry.type !== "Point") continue;
      const [lon, lat] = f.geometry.coordinates as [number, number];
      const { x, y } = map().project([lon, lat]);
      pins.set(String(id), { id: String(id), layer: f.layer.id, x, y, ...box(f, x, y) });
    }
    return [...pins.values()];
  }

  async function settle() {
    const m = map();
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 15000);
      m.once("idle", () => {
        clearTimeout(timer);
        resolve();
      });
      m.triggerRepaint();
    });
    await sleep(350);
  }

  async function jump(center: [number, number], zoom: number) {
    map().jumpTo({ center, zoom });
    await settle();
  }

  function project(points: [number, number][]) {
    return points.map((p) => {
      const { x, y } = map().project(p);
      return { x, y };
    });
  }

  async function spySetData() {
    const source = map().getSource((await placesSource())!) as GeoJSONSource;
    window.__setDataCalls = 0;
    for (const method of ["setData", "updateData"] as const) {
      const original = source[method].bind(source) as (...a: unknown[]) => unknown;
      (source as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
        window.__setDataCalls++;
        return original(...args);
      };
    }
  }

  window.__probe = { pinLayers, rendered, settle, jump, project, spySetData };
}

const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installProbe);
      await use(errors);
      expect(errors, "no uncaught page errors").toEqual([]);
    },
    { auto: true },
  ],
});

async function openApp(page: Page, hash: string) {
  await page.goto(`/${hash}`);
  await expect
    .poll(() => page.evaluate(() => window.__probe.rendered().then((r) => r.length)), { message: "pins render", timeout: 30_000 })
    .toBeGreaterThan(0);
  await page.evaluate(() => window.__probe.settle());
}

const rendered = (page: Page) => page.evaluate(() => window.__probe.rendered());
const jump = (page: Page, center: [number, number], zoom: number) => page.evaluate(([c, z]) => window.__probe.jump(c, z), [center, zoom] as const);
const settle = (page: Page) => page.evaluate(() => window.__probe.settle());
const searchBox = (page: Page) => page.getByRole("combobox", { name: "Search places" });
const searchOptions = (page: Page) => page.getByRole("listbox").getByRole("option");
const chip = (page: Page, name: RegExp) => page.getByRole("button", { name }).and(page.locator("[aria-pressed]"));
const placeDialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });

const namesByLength = (places: Place[]) => [...new Set(places.map((p) => p.name))].sort((a, b) => b.length - a.length);
const TOKYO_NAMES = namesByLength(CITY.tokyo.places);

function resolveName(texts: string[], names: string[]): string | undefined {
  const lines = texts.flatMap((t) => t.split("\n")).map((t) => t.trim()).filter(Boolean);
  for (const line of lines) {
    const hit = names.find((n) => line.startsWith(n));
    if (hit) return hit;
  }
  return names.find((n) => lines.some((l) => l.includes(n)));
}

async function optionNames(page: Page, names: string[]) {
  const texts = await searchOptions(page).evaluateAll((els) => els.map((e) => [e.getAttribute("aria-label") ?? "", (e as HTMLElement).innerText]));
  return texts.map((t) => resolveName(t, names));
}

async function pickFromSearch(page: Page, query: string, name: string) {
  await searchBox(page).fill(query);
  const option = searchOptions(page).filter({ hasText: new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) }).first();
  await option.click();
  await expect(placeDialog(page, name), `${name} opens from search`).toBeVisible();
}

async function horizontalOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function axeViolations(page: Page) {
  const source = existsSync(AXE_PATH) ? readFileSync(AXE_PATH, "utf8") : await (await fetch(AXE_URL)).text();
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ content: source });
  const violations = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run(ctx: Document, opts: object): Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } }).axe;
    const result = await axe.run(document, { resultTypes: ["violations"] });
    return result.violations;
  });
  return violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.impact} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 5).join(", ")}`);
}

function overlaps(pins: Pin[], slack = 2) {
  const pairs: string[] = [];
  for (let i = 0; i < pins.length; i++) {
    for (let j = i + 1; j < pins.length; j++) {
      const a = pins[i]!;
      const b = pins[j]!;
      if (Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 - slack && Math.abs(a.cy - b.cy) < (a.h + b.h) / 2 - slack) pairs.push(`${place(a.id)?.name ?? a.id} / ${place(b.id)?.name ?? b.id}`);
    }
  }
  return pairs;
}

test("search ignores accents: 'senso' and 'sensoji' both list Sensō-ji first", async ({ page }) => {
  await openApp(page, "#/tokyo");
  for (const query of ["senso", "sensoji"]) {
    await searchBox(page).fill(query);
    await expect.poll(async () => (await optionNames(page, TOKYO_NAMES))[0], { message: `first result for "${query}"` }).toBe(SENSOJI.name);
  }
});

test("search works by keyboard: ArrowDown, Enter opens the first result, Escape closes it", async ({ page }) => {
  await openApp(page, "#/tokyo");
  await searchBox(page).focus();
  await page.keyboard.type("tokyo tower");
  await expect.poll(async () => (await optionNames(page, TOKYO_NAMES))[0], { message: "first result" }).toBe(TOKYO_TOWER.name);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const dialog = placeDialog(page, TOKYO_TOWER.name);
  await expect(dialog, "Enter opens the first result").toBeVisible();
  await expect(dialog.getByRole("heading", { name: TOKYO_TOWER.name })).toBeVisible();
  await expect(dialog.getByRole("link", { name: /Directions/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog, "Escape closes the place").toBeHidden();
});

test("tapping near a must-see pin opens it and the camera keeps the pin above the sheet", async ({ page }) => {
  await openApp(page, "#/tokyo");
  const pins = await rendered(page);
  const must = pins.filter((p) => place(p.id)?.tier === "icon");
  const candidates = await page.evaluate(
    ({ must, all }) => {
      const canvas = window.__wander.map.getCanvas();
      const rect = canvas.getBoundingClientRect();
      const taps = must.flatMap((m) =>
        [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
          const x = m.cx + 15 * Math.cos((deg * Math.PI) / 180);
          const y = m.cy + 15 * Math.sin((deg * Math.PI) / 180);
          const nearestOther = Math.min(...all.filter((o) => o.id !== m.id).map((o) => Math.hypot(o.cx - x, o.cy - y)));
          return { id: m.id, tapX: rect.left + x, tapY: rect.top + y, nearestOther };
        }),
      );
      return taps
        .filter((t) => t.nearestOther >= 30 && t.tapY > rect.top + 0.12 * rect.height && document.elementFromPoint(t.tapX, t.tapY) === canvas)
        .sort((a, b) => b.tapY - a.tapY);
    },
    { must, all: pins },
  );
  const target = candidates[0];
  expect(target, "a must-see pin with a clear 15 px tap point is visible on the open map").toBeTruthy();
  const p = place(target!.id);
  await page.touchscreen.tap(target!.tapX, target!.tapY);
  const dialog = placeDialog(page, p.name);
  await expect(dialog, "a tap 15 px off the pin opens it").toBeVisible();
  await settle(page);
  const sheetTop = (await dialog.boundingBox())!.y;
  const [pinNow] = await page.evaluate((pt) => window.__probe.project([pt]), [p.lon, p.lat] as [number, number]);
  const canvasTop = (await page.locator("canvas.maplibregl-canvas").boundingBox())!.y;
  expect(canvasTop + pinNow!.y, "selected pin sits above the sheet").toBeLessThan(sheetTop);
  expect(canvasTop + pinNow!.y, "selected pin is on screen").toBeGreaterThan(0);
});

test("a deep link opens the place; Back closes it and drops the id; Forward reopens it", async ({ page }) => {
  await page.goto(`/#/tokyo/${TOKYO_TOWER.id}`);
  const dialog = placeDialog(page, TOKYO_TOWER.name);
  await expect(dialog, "cold load opens Tokyo Tower").toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByRole("heading", { name: TOKYO_TOWER.name })).toBeVisible();
  await expect(dialog.getByRole("link", { name: /Directions/ })).toBeVisible();
  await page.evaluate(() => history.back());
  await expect(dialog, "Back closes the place").toBeHidden();
  await expect.poll(() => page.evaluate(() => location.hash), { message: "URL keeps the city and drops the place" }).toMatch(/^#\/?tokyo\/?$/);
  await page.evaluate(() => history.forward());
  await expect(dialog, "Forward reopens the place").toBeVisible();
});

test("a place card lists the things you can do there", async ({ page }) => {
  const yuyuan = (shanghaiData.places as (Place & { do?: string[] })[]).find((p) => p.name === "Yuyuan Garden")!;
  expect(yuyuan.do?.length, "Yuyuan Garden has things to do in the data").toBeGreaterThan(0);
  await page.goto(`/#/shanghai/${yuyuan.id}`);
  const dialog = placeDialog(page, yuyuan.name);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  const todo = dialog.getByRole("region", { name: "Things to do" });
  await expect(todo.getByRole("listitem")).toHaveText(yuyuan.do!);
});

test("the legacy #shanghai link loads Shanghai", async ({ page }) => {
  await openApp(page, "#shanghai");
  const ids = (await rendered(page)).map((p) => p.id);
  const shanghaiIds = new Set(CITY.shanghai.places.map((p) => p.id));
  expect(ids.filter((id) => !shanghaiIds.has(id)), "every rendered pin is a Shanghai place").toEqual([]);
  const center = await page.evaluate(() => window.__wander.map.getCenter().toArray());
  const [s, w, n, e] = CITY.shanghai.bbox as [number, number, number, number];
  expect(center[0], "camera is over Shanghai").toBeGreaterThan(w);
  expect(center[0]).toBeLessThan(e);
  expect(center[1]).toBeGreaterThan(s);
  expect(center[1]).toBeLessThan(n);
});

test("pins never pile up over central Tokyo from zoom 10 to 17 and must-sees are never dropped", async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page, "#/tokyo");
  for (let zoom = 10; zoom <= 17; zoom++) {
    await jump(page, CENTRAL_TOKYO, zoom);
    const pins = await rendered(page);
    const ids = new Set(pins.map((p) => p.id));
    const size = await page.evaluate(() => {
      const c = window.__wander.map.getCanvas();
      return { w: c.clientWidth, h: c.clientHeight };
    });
    const projected = await page.evaluate((pts) => window.__probe.project(pts), CITY.tokyo.places.map((p) => [p.lon, p.lat] as [number, number]));
    const inView = CITY.tokyo.places.filter((_, i) => {
      const pt = projected[i]!;
      return pt.x > 4 && pt.x < size.w - 4 && pt.y > 4 && pt.y < size.h - 4;
    });
    const missing = inView.filter((p) => p.tier === "icon" && !ids.has(p.id));
    expect.soft(missing.map((p) => p.name), `must-sees in view are rendered at z${zoom}`).toEqual([]);
    const regular = pins.filter((p) => place(p.id)?.tier !== "icon");
    expect.soft(overlaps(regular), `no overlapping pins at z${zoom}`).toEqual([]);
    if (zoom >= 15) {
      const drawn = inView.filter((p) => ids.has(p.id)).length;
      expect.soft(drawn, `most of the ${inView.length} places in view are drawn at z${zoom}`).toBeGreaterThanOrEqual(Math.ceil(inView.length * 0.75));
    }
  }
});

test("zooming never rebuilds the places source", async ({ page }) => {
  test.setTimeout(90_000);
  await openApp(page, "#/tokyo");
  await page.evaluate(() => window.__probe.spySetData());
  for (const zoom of [10, 11.5, 13, 14.5, 16, 12]) await jump(page, CENTRAL_TOKYO, zoom);
  await page.evaluate(() => window.__wander.map.easeTo({ zoom: 15, duration: 300 }));
  await settle(page);
  expect(await page.evaluate(() => window.__setDataCalls), "setData calls during the zoom sweep").toBe(0);
});

test("the Museums chip shows only museums, enough of them, and toggles back", async ({ page }) => {
  await openApp(page, "#/tokyo");
  await jump(page, CENTRAL_TOKYO, 11.5);
  const catsOf = (pins: Pin[]) => [...new Set(pins.map((p) => place(p.id)?.cat))].sort();
  const before = catsOf(await rendered(page));
  const museums = chip(page, /Museums/);
  await museums.click();
  await expect(museums).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => catsOf(await rendered(page)), { message: "only museum pins render" }).toEqual(["museum"]);
  await settle(page);
  expect((await rendered(page)).length, "museum pins at z11.5 over central Tokyo").toBeGreaterThanOrEqual(15);
  await museums.click();
  await expect(museums).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(
      async () => {
        const now = catsOf(await rendered(page));
        return before.filter((c) => !now.includes(c));
      },
      { message: "all categories return" },
    )
    .toEqual([]);
});

test("the Hidden gems chip shows only gems and some are visible over central Tokyo at z11.5", async ({ page }) => {
  await openApp(page, "#/tokyo");
  await jump(page, CENTRAL_TOKYO, 11.5);
  const gems = chip(page, /Hidden gems/);
  await gems.click();
  await expect(gems).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(async () => (await rendered(page)).filter((p) => place(p.id)?.tier !== "gem").map((p) => place(p.id)?.name), { message: "only gem pins render" })
    .toEqual([]);
  await settle(page);
  expect((await rendered(page)).length, "gem pins at z11.5").toBeGreaterThan(0);
});

test("the explore list lists places in view and works by keyboard with focus restored", async ({ page }) => {
  await openApp(page, "#/tokyo");
  const controls = page.locator("button, a[href]");
  const texts = await controls.evaluateAll((els) =>
    els.map((e) => (e.closest('[role="listbox"]') || e.hasAttribute("aria-pressed") || !e.getClientRects().length ? ["", ""] : [e.getAttribute("aria-label") ?? "", (e as HTMLElement).innerText])),
  );
  const items = texts.map((t, i) => ({ i, name: t[0] || t[1] ? resolveName(t, TOKYO_NAMES) : undefined })).filter((x) => x.name && x.name.length >= 4);
  expect(items.length, "the sheet lists places").toBeGreaterThan(0);
  const bounds = await page.evaluate(() => window.__wander.map.getBounds().toArray());
  const inView = (name: string) =>
    CITY.tokyo.places.some((p) => p.name === name && p.lon >= bounds[0][0] && p.lon <= bounds[1][0] && p.lat >= bounds[0][1] && p.lat <= bounds[1][1]);
  expect(items.slice(0, 5).filter((x) => !inView(x.name!)).map((x) => x.name), "listed places are in view").toEqual([]);

  const first = items[0]!;
  const item = controls.nth(first.i);
  for (let n = 0; n < 80 && !(await item.evaluate((el) => el === document.activeElement)); n++) await page.keyboard.press("Tab");
  expect(await item.evaluate((el) => el === document.activeElement), "Tab reaches the first listed place").toBe(true);
  await page.keyboard.press("Enter");
  const dialog = placeDialog(page, first.name!);
  await expect(dialog, "Enter opens the listed place").toBeVisible();
  await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement)), { message: "focus moves into the dialog" }).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect
    .poll(
      async () => resolveName(await page.evaluate(() => [document.activeElement?.getAttribute("aria-label") ?? "", (document.activeElement as HTMLElement | null)?.innerText ?? ""]), TOKYO_NAMES),
      { message: "focus returns to the list item" },
    )
    .toBe(first.name);
});

test.describe("located in San Francisco", () => {
  test.use({ geolocation: { latitude: 37.7749, longitude: -122.4194 }, permissions: ["geolocation"] });

  test("locate says you are away from the city and keeps the camera on it", async ({ page }) => {
    await openApp(page, "#/tokyo");
    await page.getByRole("button", { name: /Show my location/i }).click();
    const message = page.getByText(/(outside|away|far|not in|\bkm\b|isn.t in|aren.t in)[^]*Tokyo|Tokyo[^]*(outside|away|far from|\bkm\b)/i);
    await expect(message.first(), "a message mentions Tokyo").toBeVisible();
    await page.waitForTimeout(1500);
    const [lon, lat] = await page.evaluate(() => window.__wander.map.getCenter().toArray());
    const [s, w, n, e] = CITY.tokyo.bbox as [number, number, number, number];
    expect(lon >= w && lon <= e && lat >= s && lat <= n, `camera stays in Tokyo (at ${lon}, ${lat})`).toBe(true);
  });
});

test.describe("located near Shibuya", () => {
  test.use({ geolocation: { latitude: 35.664, longitude: 139.7 }, permissions: ["geolocation"] });

  test("a place shows the walking time from you", async ({ page }) => {
    await openApp(page, "#/tokyo");
    await page.getByRole("button", { name: /Show my location|Centre on my location/i }).click();
    await settle(page);
    await pickFromSearch(page, "shibuya crossing", SHIBUYA_CROSSING.name);
    await expect(placeDialog(page, SHIBUYA_CROSSING.name), "walking time shown").toContainText(/\d+\s*min\b/);
  });
});

test("a failed city download shows Retry, and Retry loads the pins", async ({ page }) => {
  const block = (route: { abort(): Promise<void> }) => route.abort();
  await page.route("**/data/tokyo*.json", block);
  await page.goto("/#/tokyo");
  const retry = page.getByRole("button", { name: /retry|try again/i });
  await expect(retry, "error offers Retry").toBeVisible({ timeout: 30_000 });
  await page.unroute("**/data/tokyo*.json", block);
  await retry.click();
  await expect
    .poll(() => page.evaluate(() => window.__probe.rendered().then((r) => r.length)), { message: "pins load after Retry", timeout: 30_000 })
    .toBeGreaterThan(0);
  await expect(retry).toBeHidden();
});

test("no serious or critical axe violations on the map, search and a place", async ({ page }) => {
  await openApp(page, "#/tokyo");
  expect(await axeViolations(page), "initial view").toEqual([]);
  await searchBox(page).fill("temple");
  await expect(searchOptions(page).first()).toBeVisible();
  expect(await axeViolations(page), "search open").toEqual([]);
  await pickFromSearch(page, "senso", SENSOJI.name);
  await settle(page);
  expect(await axeViolations(page), "place open").toEqual([]);
});

test("touch gestures never rotate or tilt the map", async ({ page }) => {
  await openApp(page, "#/tokyo");
  const cdp = await page.context().newCDPSession(page);
  const box = (await page.locator("canvas.maplibregl-canvas").boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height * 0.4;
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", points: [number, number][]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const twist = (deg: number): [number, number][] => {
    const a = (deg * Math.PI) / 180;
    return [
      [cx + 90 * Math.cos(a), cy + 90 * Math.sin(a)],
      [cx - 90 * Math.cos(a), cy - 90 * Math.sin(a)],
    ];
  };
  await touch("touchStart", twist(0));
  for (let d = 4; d <= 60; d += 4) await touch("touchMove", twist(d));
  await touch("touchEnd", []);
  await settle(page);
  expect.soft(await page.evaluate(() => window.__wander.map.getBearing()), "bearing after a two-finger twist").toBe(0);

  const pair = (dy: number): [number, number][] => [
    [cx - 60, cy + dy],
    [cx + 60, cy + dy],
  ];
  await touch("touchStart", pair(0));
  for (let dy = -10; dy >= -150; dy -= 10) await touch("touchMove", pair(dy));
  await touch("touchEnd", []);
  await settle(page);
  expect.soft(await page.evaluate(() => window.__wander.map.getPitch()), "pitch after a two-finger drag").toBe(0);
});

test("the app is installable with proper icons", async ({ page }) => {
  await page.goto("/");
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifestHref, "manifest link").toBeTruthy();
  const manifestUrl = new URL(manifestHref!, page.url()).href;
  const response = await page.request.get(manifestUrl);
  expect(response.ok(), "manifest resolves").toBe(true);
  const manifest = (await response.json()) as { name?: string; start_url?: string; display?: string; icons?: { src: string; sizes?: string; purpose?: string }[] };
  expect(manifest.name, "name").toBeTruthy();
  expect(manifest.start_url, "start_url").toBeTruthy();
  expect(manifest.display, "display").toBe("standalone");
  const icons = manifest.icons ?? [];
  const sizes = icons.flatMap((i) => (i.sizes ?? "").split(/\s+/));
  expect(sizes, "192 px icon").toContain("192x192");
  expect(sizes, "512 px icon").toContain("512x512");
  expect(icons.some((i) => (i.purpose ?? "").split(/\s+/).includes("maskable")), "maskable icon").toBe(true);
  for (const icon of icons) expect((await page.request.get(new URL(icon.src, manifestUrl).href)).ok(), `icon ${icon.src} resolves`).toBe(true);
  const touchIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  expect(touchIcon, "apple-touch-icon link").toBeTruthy();
  expect((await page.request.get(new URL(touchIcon!, page.url()).href)).ok(), "apple-touch-icon resolves").toBe(true);
});

test.describe("at 390 px wide", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("nothing scrolls sideways with the map, search or a place open", async ({ page }) => {
    await openApp(page, "#/tokyo");
    expect(await horizontalOverflow(page), "initial view").toBeLessThanOrEqual(0);
    await searchBox(page).fill("tokyo");
    await expect(searchOptions(page).first()).toBeVisible();
    expect(await horizontalOverflow(page), "search open").toBeLessThanOrEqual(0);
    await pickFromSearch(page, "tokyo tower", TOKYO_TOWER.name);
    expect(await horizontalOverflow(page), "place open").toBeLessThanOrEqual(0);
  });
});

