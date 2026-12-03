import { readdirSync, readFileSync } from "node:fs";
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
        return chunks.map((c) => ({ tag: "link", attrs: { rel: "modulepreload", href: `/${c.fileName}` }, injectTo: "head" as const }));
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

export default defineConfig({
  plugins: [preact(), preloadMap(), splitCityData()],
  build: {
    rollupOptions: {
      output: { manualChunks: { maplibre: ["maplibre-gl"] } },
    },
  },
});
