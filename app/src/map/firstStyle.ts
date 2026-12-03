import type { StyleSpecification } from "maplibre-gl";

/** Pin labels are English names in this font: Basic Latin, the macrons of romanised Japanese (Sensō-ji),
 *  and the dashes and ellipsis of shortened names. Every pin waits for these, since MapLibre lays out a
 *  tile's icons and labels together, and otherwise they queue behind 500 KB of basemap tiles. */
const PIN_FONT = "Noto Sans Bold";
const PIN_LABEL_RANGES = ["0-255", "256-511", "8192-8447"];

let pending: Promise<StyleSpecification> | null = null;

/**
 * Called at boot, while MapLibre's 280 KB chunk is still downloading. Starts the requests the first
 * frame of pins waits on (tile index, label font) so MapLibre finds them in the HTTP cache instead
 * of discovering them one round trip at a time, behind the basemap tiles. The sprite is left to
 * MapLibre: warming it took bandwidth from the city data, and holding it back until the first idle
 * showed pins 0.2 s sooner but relaid out every tile as people started to pan (about 3 s of main
 * thread at 4x CPU throttle).
 */
export function loadFirstStyle(url: string): Promise<StyleSpecification> {
  pending ??= fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`basemap style: HTTP ${res.status}`);
      return res.json() as Promise<StyleSpecification>;
    })
    .then((style) => {
      for (const src of Object.values(style.sources)) if ("url" in src && src.url) warm(src.url);
      const glyphs = style.glyphs;
      if (glyphs) for (const range of PIN_LABEL_RANGES) warm(glyphs.replace("{fontstack}", encodeURIComponent(PIN_FONT)).replace("{range}", range));
      return style;
    })
    .catch((e: unknown) => {
      pending = null;
      throw e;
    });
  return pending;
}

function warm(url: string): void {
  fetch(url).catch(() => {});
}
