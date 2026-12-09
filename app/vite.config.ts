import { createHash } from "node:crypto";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import preact from "@preact/preset-vite";
import { defineConfig, type Plugin } from "vite";
import { detailsPath, pinsPath, splitCity } from "./src/cityFiles.ts";

/** The map chunks are imported dynamically so the UI paints first, but nothing should wait for the
 *  entry script to run before they start downloading. */
function preloadMap(): Plugin {
  return {
    name: "preload-map",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const chunks = Object.values(ctx.bundle ?? {}).filter((c) => c.type === "chunk" && /^(maplibre|MapController)$/.test(c.name));
        return chunks.map((c) => ({ tag: "link", attrs: { rel: "modulepreload", href: `/${c.fileName}`, fetchpriority: "low" }, injectTo: "head" as const }));
      },
    },
  };
}

const DATA = new URL("./public/data/", import.meta.url);
const citySlugs = () => readdirSync(DATA).filter((f) => f.endsWith(".json") && f !== "cities.json").map((f) => f.slice(0, -5));
const cityFiles = (slug: string) => {
  const { pins, details } = splitCity(JSON.parse(readFileSync(new URL(`${slug}.json`, DATA), "utf8")));
  return [[pinsPath(slug), JSON.stringify(pins)], [detailsPath(slug), JSON.stringify(details)]] as const;
};

/** Serves public/data/<city>.json as the pins and details files of src/cityFiles.ts. */
function splitCityData(): Plugin {
  return {
    name: "split-city-data",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const slug = /^\/data\/([\w-]+)\.(pins|details)\.json$/.exec(req.url ?? "")?.[1];
        const file = slug && citySlugs().includes(slug) ? cityFiles(slug).find(([path]) => path === req.url) : undefined;
        if (!file) return next();
        res.setHeader("Content-Type", "application/json");
        res.end(file[1]);
      });
    },
    generateBundle() {
      for (const slug of citySlugs()) for (const [path, source] of cityFiles(slug)) this.emitFile({ type: "asset", fileName: path.slice(1), source });
    },
  };
}

/** Vite copies public/ verbatim, including the unsplit data/<city>.json the app never fetches
 *  (it fetches the generated .pins/.details files). Drop the unsplit copies from dist;
 *  scripts/check-budget.mjs fails the build's checks if they come back. Dev is unaffected. */
function dropUnsplitCityData(): Plugin {
  let outDir = "";
  return {
    name: "drop-unsplit-city-data",
    apply: "build",
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      for (const slug of citySlugs()) rmSync(join(outDir, "data", `${slug}.json`), { force: true });
    },
  };
}

/** Writes sw.js with this build's app shell to precache, versioned by the shell's file names. */
function serviceWorker(): Plugin {
  return {
    name: "service-worker",
    apply: "build",
    writeBundle(options, bundle) {
      const built = Object.keys(bundle).filter((f) => f === "index.html" || f.startsWith("assets/"));
      const icons = readdirSync(new URL("./public/icons/", import.meta.url)).map((f) => `icons/${f}`);
      const shell = [...built, ...icons, "manifest.webmanifest", "data/cities.json"].map((f) => `/${f}`).sort();
      const version = createHash("sha256").update(shell.join("\n")).update(readdirSync(DATA).map((f) => readFileSync(new URL(f, DATA))).join("")).digest("hex").slice(0, 12);
      const source = readFileSync(new URL("./sw.js", import.meta.url), "utf8").replace("__VERSION__", version).replace("__SHELL__", JSON.stringify(shell));
      writeFileSync(`${options.dir}/sw.js`, source);
    },
  };
}

/** Home-screen polish: a long-press shortcut per city in the installed app's manifest. */
function installable(): Plugin {
  return {
    name: "installable",
    writeBundle(options) {
      const file = `${options.dir}/manifest.webmanifest`;
      const manifest = JSON.parse(readFileSync(file, "utf8"));
      const cities: { slug: string; name: string }[] = JSON.parse(readFileSync(new URL("cities.json", DATA), "utf8"));
      manifest.shortcuts = cities.map((c) => ({ name: c.name, url: `/#/${c.slug}`, icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] }));
      writeFileSync(file, JSON.stringify(manifest, null, 2));
    },
  };
}

export default defineConfig({
  plugins: [preact(), preloadMap(), splitCityData(), dropUnsplitCityData(), serviceWorker(), installable()],
  build: {
    rollupOptions: {
      output: { manualChunks: { maplibre: ["maplibre-gl"] } },
    },
  },
});
