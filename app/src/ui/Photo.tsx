import { useState } from "preact/hooks";
import { CATEGORIES, type Place } from "../domain.ts";
import { commonsPage, photoSrcset, photoUrl } from "../places.ts";
import { PlaceDisc } from "./icons.tsx";

type Status = "loading" | "loaded" | "failed";
export type PhotoCredit = { readonly text: string; readonly href: string };

/** Fixed 16:9 box: shimmer while loading, fade in on load, a category-tinted glyph card on failure,
 *  so the sheet never jumps. Keyed by place, so a new place starts fresh. */
export function Photo({ place, credit }: { place: Place; credit?: PhotoCredit | null }) {
  const [status, setStatus] = useState<Status>(place.img ? "loading" : "failed");
  const [small, setSmall] = useState(false);
  const color = CATEGORIES[place.cat].color;
  return (
    <figure class={`photo is-${status}`} style={{ "--tint": color }}>
      {place.img && status !== "failed" && (
        <img
          key={small ? "small" : "full"}
          src={small ? photoUrl(place.img, 250) : (place.photo?.src ?? photoUrl(place.img, 500))}
          srcset={small ? undefined : photoSrcset(place.img)}
          sizes="(min-width: 768px) 380px, 100vw"
          alt=""
          crossOrigin="anonymous"
          decoding="async"
          onLoad={() => setStatus("loaded")}
          // Commons rate-limits thumbnails (429); the list row has usually cached the 250 px one already.
          onError={() => (small ? setStatus("failed") : setSmall(true))}
        />
      )}
      {status === "failed" && (
        <div class="photo-fallback" aria-hidden="true">
          <PlaceDisc place={place} size={56} />
        </div>
      )}
      {place.img && status === "loaded" && (
        <figcaption>
          <a href={credit?.href ?? commonsPage(place.img)} target="_blank" rel="noopener">
            <span>{credit?.text ?? "Photo · Wikimedia Commons"}</span>
          </a>
        </figcaption>
      )}
    </figure>
  );
}

export function Thumb({ place }: { place: Place }) {
  const [status, setStatus] = useState<Status>(place.img ? "loading" : "failed");
  return (
    <span class={`thumb is-${status}`} style={{ "--tint": CATEGORIES[place.cat].color }} aria-hidden="true">
      {place.img && status !== "failed" && (
        <img src={photoUrl(place.img, 250)} alt="" crossOrigin="anonymous" loading="lazy" decoding="async" onLoad={() => setStatus("loaded")} onError={() => setStatus("failed")} />
      )}
      <span class="thumb-badge">
        <PlaceDisc place={place} size={status === "failed" ? 30 : 22} />
      </span>
    </span>
  );
}
