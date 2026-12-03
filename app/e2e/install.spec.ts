import { expect, test } from "@playwright/test";
import cities from "../public/data/cities.json" with { type: "json" };

test("iOS gets a launch screen matching the phone and its appearance", async ({ page, request }) => {
  await page.goto("/#/tokyo");
  for (const theme of ["light", "dark"]) {
    const href = await page
      .locator(`link[rel=apple-touch-startup-image][media*="device-width: 393px"][media*="ratio: 3"][media*="${theme}"]`)
      .getAttribute("href");
    const res = await request.get(href!);
    expect(res.status(), `${theme} launch screen for iPhone 15`).toBe(200);
    const png = await res.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)], "1179 x 2556 pixels").toEqual([1179, 2556]);
  }
});

test("the manifest offers a shortcut per city and install screenshots that load", async ({ request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.shortcuts.map((s: { url: string }) => s.url)).toEqual(cities.map((c) => `/#/${c.slug}`));
  for (const shot of manifest.screenshots) expect((await request.get(shot.src)).status(), shot.src).toBe(200);
});
