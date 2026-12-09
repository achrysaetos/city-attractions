import { expect, test } from "@playwright/test";
import cities from "../public/data/cities.json" with { type: "json" };

test("the manifest offers a shortcut per city and install screenshots that load", async ({ request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.shortcuts.map((s: { url: string }) => s.url)).toEqual(cities.map((c) => `/#/${c.slug}`));
  for (const shot of manifest.screenshots) expect((await request.get(shot.src)).status(), shot.src).toBe(200);
});
