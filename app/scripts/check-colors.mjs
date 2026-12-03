// Fails when a colour literal appears in the UI outside the token blocks, which would break dark mode.
// Run: node scripts/check-colors.mjs
import { readdirSync, readFileSync } from "node:fs";

const COLOUR = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi;
// Black, white at any alpha (the photo viewer is always black), and the shadows and photo scrims that are dark in both appearances; the gem gold is a brand mark.
const ALLOWED = [/^#000(000)?$/i, /^#fff(fff)?$/i, /^rgba?\((0[, ]+0[, ]+0|255[, ]+255[, ]+255|28[, ]+25[, ]+23|15[, ]+23[, ]+42)[,/ )]/i, /^#f2b705$/i, /^#e0a100$/i];

const bad = [];
const src = new URL("../src/", import.meta.url);
for (const f of readdirSync(src).filter((f) => f.endsWith(".css"))) {
  const css = readFileSync(new URL(f, src), "utf8");
  // Token definitions: every `:root {...}` block, including the ones inside the dark-mode media query.
  const outside = css.replace(/:root\s*\{[^}]*\}/g, (m) => "\n".repeat(m.split("\n").length - 1));
  outside.split("\n").forEach((line, i) => {
    for (const m of line.match(COLOUR) ?? []) if (!ALLOWED.some((re) => re.test(m))) bad.push(`src/${f}:${i + 1} ${m}`);
  });
}

const ui = new URL("../src/ui/", import.meta.url);
for (const f of readdirSync(ui).filter((f) => f.endsWith(".tsx") && f !== "icons.tsx")) {
  readFileSync(new URL(f, ui), "utf8").split("\n").forEach((line, i) => {
    for (const m of line.match(COLOUR) ?? []) if (!ALLOWED.some((re) => re.test(m))) bad.push(`src/ui/${f}:${i + 1} ${m}`);
  });
}

if (bad.length) {
  console.error(`Colour literals outside the tokens in a stylesheet's :root (use a token, and give it a dark value):\n${bad.join("\n")}`);
  process.exit(1);
}
console.log("colors: every UI colour comes from a token");
