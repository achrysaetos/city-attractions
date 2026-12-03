// Renders public/icons/icon.svg to the PNG icons the manifest and iOS need, using headless Chrome.
// Run: CHROME=/path/to/chrome node scripts/make-icons.mjs   (defaults to google-chrome on PATH)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const icons = new URL("../public/icons/", import.meta.url).pathname;
const svg = readFileSync(join(icons, "icon.svg"), "utf8");
const chrome = process.env.CHROME ?? "google-chrome";
const work = mkdtempSync(join(tmpdir(), "wander-icons-"));

// The artwork keeps everything inside the maskable safe zone (a centred circle of 80% width),
// so the same drawing serves as the regular, maskable and Apple touch icon.
const outputs = [
  ["icon-192.png", 192],
  ["icon-512.png", 512],
  ["icon-maskable-512.png", 512],
  ["apple-touch-icon.png", 180],
  ["favicon-32.png", 32],
];

for (const [name, size] of outputs) {
  const page = join(work, `${size}.html`);
  writeFileSync(page, `<!doctype html><style>html,body{margin:0;width:${size}px;height:${size}px;overflow:hidden}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  execFileSync(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1", `--window-size=${size},${size}`, `--screenshot=${join(icons, name)}`, `file://${page}`], { stdio: "ignore" });
  console.log(`wrote public/icons/${name} (${size}px)`);
}
