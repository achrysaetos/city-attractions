import { useState } from "preact/hooks";
import { CATEGORIES, type Place } from "../domain.ts";
import { commonsPage, photoSrcset, photoUrl } from "../places.ts";
import { PlaceDisc } from "./icons.tsx";

type Status = "loading" | "loaded" | "failed";

/** Fixed 16:9 box: shimmer while loading, fade in on load, a category-tinted glyph card on failure,
 *  so the sheet never jumps. Keyed by place, so a new place starts fresh. */
export function Photo({ place }: { place: Place }) {
  const [status, setStatus] = useState<Status>(place.img ? "loading" : "failed");
  const color = CATEGORIES[place.cat].color;
  return (
    <figure class={`photo is-${status}`} style={{ "--tint": color }}>
      {place.img && status !== "failed" && (
        <img
          src={photoUrl(place.img, 500)}
          srcset={photoSrcset(place.img)}
          sizes="(min-width: 768px) 380px, 100vw"
          alt=""
          decoding="async"
          onLoad={() => setStatus("loaded")}
          onError={() => setStatus("failed")}
        />
      )}
      {status === "failed" && (
        <div class="photo-fallback" aria-hidden="true">
          <PlaceDisc place={place} size={56} />
        </div>
      )}
      {place.img && status === "loaded" && (
        <figcaption>
          <a href={commonsPage(place.img)} target="_blank" rel="noopener">
            Photo · Wikimedia Commons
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
        <img src={photoUrl(place.img, 250)} alt="" loading="lazy" decoding="async" onLoad={() => setStatus("loaded")} onError={() => setStatus("failed")} />
      )}
      <span class="thumb-badge">
        <PlaceDisc place={place} size={status === "failed" ? 30 : 22} />
      </span>
    </span>
  );
}
