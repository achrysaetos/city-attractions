import { expect, test, type Page } from "@playwright/test";

const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

async function countThumbs(page: Page): Promise<() => number> {
  const urls = new Set<string>();
  await page.route("https://upload.wikimedia.org/**", (route) => {
    urls.add(route.request().url());
    return route.fulfill({ contentType: "image/png", body: PIXEL });
  });
  return () => urls.size;
}

test("a collapsed sheet downloads only the thumbnails near its visible rows", async ({ page }) => {
  const thumbs = await countThumbs(page);
  await page.goto("/#/tokyo");
  await expect(page.locator(".place-row").first()).toBeAttached({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(thumbs(), "thumbnails fetched behind the collapsed sheet").toBeLessThanOrEqual(8);

  await page.getByRole("button", { name: "Expand panel" }).click();
  await page.getByRole("button", { name: "Expand panel" }).click();
  await expect.poll(thumbs, { message: "rows on screen get their photos once the sheet opens" }).toBeGreaterThan(8);
});
