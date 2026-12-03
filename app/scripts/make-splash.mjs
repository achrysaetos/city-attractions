// Renders the iOS launch screens listed in splash-devices.mjs into public/splash/.
// Run: node scripts/make-splash.mjs
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { SPLASH_DEVICES, SPLASH_THEMES, splashFile } from "./splash-devices.mjs";

const out = new URL("../public/", import.meta.url).pathname;
mkdirSync(`${out}/splash`, { recursive: true });
const svg = readFileSync(new URL("../public/icons/icon.svg", import.meta.url), "utf8");
// The pin alone, without the icon's tile, on the app's own background.
const pin = svg.replace(/<rect[^>]*\/>/, "").replace(/<ellipse[^>]*\/>/, "");

const browser = await chromium.launch();
for (const [w, h, dpr] of SPLASH_DEVICES) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
  for (const [theme, bg] of Object.entries(SPLASH_THEMES)) {
    const size = Math.round(Math.min(w, h) * 0.3);
    await page.setContent(`<!doctype html><style>html,body{margin:0;height:100%;background:${bg}}body{display:grid;place-items:center}svg{width:${size}px;height:${size}px}</style>${pin}`);
    await page.screenshot({ path: out + splashFile(w, h, dpr, theme).slice(1) });
  }
  await page.close();
}
await browser.close();
console.log(`wrote ${SPLASH_DEVICES.length * 2} launch screens to public/splash/`);
