import { LEVELS, levelOf, type Place, type Tier } from "../domain.ts";
import { GLYPHS, type Glyph } from "../glyphs.ts";

/** The map pin as a DOM element: the same disc, ring and glyph, so the list and the map read as one legend. */
export function PinDisc({ glyph, color, tier = "spot", size = 28 }: { glyph: Glyph; color: string; tier?: Tier; size?: number }) {
  const gem = tier === "gem";
  return (
    <svg class="pin-disc" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="15" fill={gem ? LEVELS.gem.ring : "#fff"} />
      <circle cx="16" cy="16" r={gem ? 12.6 : 13} fill={color} />
      <g transform="translate(7.6 7.6) scale(1.12)">
        <path fill="#fff" d={GLYPHS[glyph]} />
      </g>
      {gem && <Spark x={26} y={6} r={5.5} />}
    </svg>
  );
}

/** A kind of place, not a place: the glyph on a neutral disc, since colour on the map means value. */
export const KIND_COLOR = "#6b7280";

export function PlaceDisc({ place, size }: { place: Place; size?: number }) {
  return <PinDisc glyph={place.glyph} color={LEVELS[levelOf(place)].fill} tier={place.tier} size={size} />;
}

export function Spark({ x, y, r }: { x: number; y: number; r: number }) {
  const pts = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.38;
    return `${(x + Math.cos(a) * rr).toFixed(2)},${(y + Math.sin(a) * rr).toFixed(2)}`;
  }).join(" ");
  return <polygon points={pts} fill="#e0a100" stroke="#fff" stroke-width="1.6" stroke-linejoin="round" />;
}

/** The map's tier language in miniature: a big ringed disc, a gold-ringed disc with a spark, a small dot. */
export function TierMark({ tier }: { tier: Tier }) {
  const r = tier === "icon" ? 6.5 : tier === "gem" ? 5 : 3.6;
  return (
    <svg class={`tier-mark tier-mark-${tier}`} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r={r + 1.5} class="tier-mark-ring" />
      <circle cx="8" cy="8" r={r} class="tier-mark-fill" />
      {tier === "gem" && <Spark x={13} y={3} r={3} />}
    </svg>
  );
}

export function GemMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden="true" class="gem-mark">
      <Spark x={7} y={7} r={6.2} />
    </svg>
  );
}

type IconName = "close" | "chevron" | "search" | "copy" | "share" | "directions" | "wiki" | "locate" | "locate-on" | "locate-off" | "check" | "retry" | "bookmark" | "bookmark-on" | "back" | "walk" | "ride" | "clock" | "home";

const ICON_PATHS: Record<IconName, string> = {
  close: "M6 6l12 12M18 6L6 18",
  chevron: "M6 9l6 6 6-6",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  copy: "M9 9h10v11H9zM5 15V4h10",
  share: "M12 15V3M8 7l4-4 4 4M5 12v8h14v-8",
  directions: "M12 2l10 10-10 10L2 12zM9 14v-3h5M12 8.5l2.5 2.5L12 13.5",
  wiki: "M3 6l4.5 12L12 8l4.5 10L21 6",
  locate: "M12 2v3M12 19v3M2 12h3M19 12h3M12 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z",
  "locate-on": "M3 11l18-8-8 18-2-8z",
  "locate-off": "M3 11l18-8-8 18-2-8z",
  check: "M5 12l5 5L19 7",
  retry: "M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5",
  bookmark: "M6.5 3.5h11v17L12 16.2l-5.5 4.3z",
  "bookmark-on": "M6.5 3.5h11v17L12 16.2l-5.5 4.3z",
  back: "M15 5l-7 7 7 7",
  home: "M4 11l8-7 8 7M6 9.5V20h4.5v-5.5h3V20H18V9.5",
  clock: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7.5V12l3 2",
  ride: "M7 3h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM5 11h14M8.5 14h.01M15.5 14h.01M8 17l-2 4M16 17l2 4",
  walk: "M13 4.5a1.5 1.5 0 1 0 0-.01M9.5 21l2.5-7 3 3v5M8 12l2-4.5 4 1.5 2 3.5h3M12 14l-1.5-4",
};

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const filled = name === "locate-on" || name === "bookmark-on";
  return (
    <svg class={`icon icon-${name}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={filled ? "currentColor" : "none"} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
