import preact from "@preact/preset-vite";
import { defineConfig, type Plugin } from "vite";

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

export default defineConfig({
  plugins: [preact(), preloadMap()],
  build: {
    rollupOptions: {
      output: { manualChunks: { maplibre: ["maplibre-gl"] } },
    },
  },
});
