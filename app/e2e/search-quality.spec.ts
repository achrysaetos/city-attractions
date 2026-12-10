import { expect, test, type Page } from "@playwright/test";
import { searchCases } from "../scripts/lib/cases.mjs";

type Case = { q: string; how: string; expect: string; accept: string[]; name: string };
type Place = { id: string; name: string };

// The queries come from every name the publisher benchmark gives a place, including aliases the
// city data does not carry ("Waitan" for the Bund). On them the search scores Tokyo 880/1034,
// Shanghai 1041/1481 and Kyoto 673/784 (`npm run check` runs them all). The browser types every
// fourth query; each floor is that sample's score rounded down to a whole percent.
const FLOOR = { tokyo: 0.77, shanghai: 0.65, kyoto: 0.79 } as const;
const HOW_ORDER = ["folded", "compact", "prefix", "local"];
const searchOptions = (page: Page) => page.getByRole("listbox").getByRole("option");

function resolveName(texts: string[], names: string[]): string | undefined {
  const lines = texts.flatMap((t) => t.split("\n")).map((t) => t.trim()).filter(Boolean);
  for (const line of lines) {
    const hit = names.find((n) => line.startsWith(n));
    if (hit) return hit;
  }
  return names.find((n) => lines.some((l) => l.includes(n)));
}

const snapshot = (page: Page) =>
  searchOptions(page).evaluateAll((els) => JSON.stringify(els.map((e) => [e.getAttribute("aria-label") ?? "", (e as HTMLElement).innerText])));

async function settledOptions(page: Page, previous: string) {
  const start = Date.now();
  let current = await snapshot(page);
  while (current === previous && Date.now() - start < 500) current = await snapshot(page);
  for (;;) {
    await page.waitForTimeout(60);
    const next = await snapshot(page);
    if (next === current || Date.now() - start > 3000) return next;
    current = next;
  }
}

for (const slug of ["tokyo", "shanghai", "kyoto"] as const) {
  test(`search puts a right answer in the top three for ${Math.round(FLOOR[slug] * 100)}% of ${slug} benchmark queries`, async ({ page }) => {
    test.setTimeout(240_000);
    const all = searchCases(slug) as { places: Place[]; cases: Case[] };
    const places = all.places;
    const cases = all.cases.filter((_, i) => i % 4 === 0);
    const names = [...new Set(places.map((p) => p.name))].sort((a, b) => b.length - a.length);
    const idsByName = new Map<string, string[]>();
    for (const p of places) idsByName.set(p.name, [...(idsByName.get(p.name) ?? []), p.id]);
    const ordered = [...cases].sort((a, b) => HOW_ORDER.indexOf(a.how) - HOW_ORDER.indexOf(b.how));

    await page.goto(`/#/${slug}`);
    const box = page.getByRole("combobox", { name: "Search places" });
    await expect(async () => {
      await box.fill("");
      await box.fill(ordered[0]!.name);
      await expect(searchOptions(page).first(), "search finds a place by its exact name once the city loads").toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });

    let previous = "";
    const misses: string[] = [];
    for (const c of ordered) {
      await box.fill(c.q);
      previous = await settledOptions(page, previous);
      const top = (JSON.parse(previous) as string[][])
        .map((texts) => resolveName(texts, names))
        .filter((n): n is string => !!n)
        .slice(0, 3);
      const hit = top.some((n) => idsByName.get(n)!.some((id) => c.accept.includes(id)));
      if (!hit) misses.push(`${c.how} "${c.q}" -> ${c.name} [got ${top.join("; ") || "nothing"}]`);
    }

    const score = (cases.length - misses.length) / cases.length;
    console.log(`${slug}: ${cases.length - misses.length}/${cases.length} (${(score * 100).toFixed(1)}%)\n  ${misses.join("\n  ")}`);
    expect(score, `${slug} top-3 hit rate; misses:\n${misses.join("\n")}`).toBeGreaterThanOrEqual(FLOOR[slug]);
  });
}
