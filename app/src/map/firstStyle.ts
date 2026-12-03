import type { StyleSpecification } from "maplibre-gl";

/** The basemap style with its sprite held back, and the sprite URL to restore once the first view is drawn. */
export type Basemap = { readonly style: StyleSpecification; readonly sprite: string | null };

/** Pin labels are English names in this font: Basic Latin, the macrons of romanised Japanese (Sensō-ji),
 *  and the dashes and ellipsis of shortened names. Every pin waits for these, since MapLibre lays out a
 *  tile's icons and labels together, and otherwise they queue behind 500 KB of basemap tiles. */
const PIN_FONT = "Noto Sans Bold";
const PIN_LABEL_RANGES = ["0-255", "256-511", "8192-8447"];

let pending: Promise<Basemap> | null = null;

/**
 * Called at boot, while MapLibre's 280 KB chunk is still downloading. Starts the requests the first
 * frame of pins waits on (tile index, label font) so MapLibre finds them in the HTTP cache instead of
 * discovering them one round trip at a time, behind the basemap tiles. The sprite only draws highway shields here, yet MapLibre
 * holds every icon, pins included, until it has loaded, so it is restored after the first idle.
 */
export function loadFirstStyle(url: string): Promise<Basemap> {
  pending ??= fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`basemap style: HTTP ${res.status}`);
      return res.json() as Promise<StyleSpecification>;
    })
    .then((style) => {
      for (const src of Object.values(style.sources)) if ("url" in src && src.url) warm(src.url);
      const glyphs = style.glyphs;
      if (glyphs) for (const range of PIN_LABEL_RANGES) warm(glyphs.replace("{fontstack}", encodeURIComponent(PIN_FONT)).replace("{range}", range));
      const sprite = typeof style.sprite === "string" ? style.sprite : null;
      return { style: { ...style, sprite: undefined }, sprite };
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
