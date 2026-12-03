import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { CATEGORIES, type Place } from "../domain.ts";
import { commonsPage, photoSrcset, photoUrl } from "../places.ts";
import { Icon, PlaceDisc } from "./icons.tsx";

type Status = "loading" | "loaded" | "failed";
export type PhotoCredit = { readonly text: string; readonly href: string };

/** Fixed 16:9 box: shimmer while loading, fade in on load, a category-tinted glyph card on failure,
 *  so the sheet never jumps. Keyed by place, so a new place starts fresh. */
export function Photo({ place, credit }: { place: Place; credit?: PhotoCredit | null }) {
  const [status, setStatus] = useState<Status>(place.img ? "loading" : "failed");
  const [small, setSmall] = useState(false);
  const [viewing, setViewing] = useState(false);
  const color = CATEGORIES[place.cat].color;
  const shown = place.img && (small ? photoUrl(place.img, 250) : (place.photo?.src ?? photoUrl(place.img, 500)));
  const caption = place.img && (
    <a href={credit?.href ?? commonsPage(place.img)} target="_blank" rel="noopener">
      <span>{credit?.text ?? "Photo · Wikimedia Commons"}</span>
    </a>
  );
  return (
    <figure class={`photo is-${status}`} style={{ "--tint": color }}>
      {place.img && status === "loaded" && (
        <button type="button" class="photo-open" aria-label={`View the photo of ${place.name} full screen`} onClick={() => setViewing(true)} />
      )}
      {place.img && status !== "failed" && (
        <img
          key={small ? "small" : "full"}
          src={shown!}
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
      {place.img && status === "loaded" && <figcaption>{caption}</figcaption>}
      {viewing && place.img && <PhotoViewer file={place.img} preview={shown!} name={place.name} caption={caption} onClose={() => setViewing(false)} />}
    </figure>
  );
}

/** The photo at screen size on black, in a modal dialog: a tap anywhere, the button or Escape closes it.
 *  Opens on the card's own image at once, then sharpens when the large one arrives. If Commons
 *  rate-limits the large one, the card's image stays. */
function PhotoViewer({ file, preview, name, caption, onClose }: { file: string; preview: string; name: string; caption: ComponentChildren; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [sharp, setSharp] = useState(false);
  useEffect(() => {
    const d = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    d.showModal();
    return () => opener?.focus({ preventScroll: true });
  }, []);
  return (
    <dialog
      ref={ref}
      class="photo-viewer"
      aria-label={`Photo of ${name}`}
      onClose={onClose}
      // The app closes the place on Escape; here Escape only closes the photo.
      onKeyDown={(e) => e.key === "Escape" && e.stopPropagation()}
      onClick={(e) => !(e.target as Element).closest("a") && ref.current?.close()}
    >
      <img class="photo-viewer-preview" src={preview} alt={sharp ? "" : name} crossOrigin="anonymous" />
      <img class={sharp ? "is-sharp" : ""} src={photoUrl(file, 960)} srcset={photoSrcset(file)} sizes="100vw" alt={sharp ? name : ""} crossOrigin="anonymous" decoding="async" onLoad={() => setSharp(true)} />
      <button type="button" class="photo-viewer-close" aria-label="Close photo">
        <Icon name="close" size={20} />
      </button>
      <p class="photo-viewer-credit">{caption}</p>
    </dialog>
  );
}

export function Thumb({ place }: { place: Place }) {
  const [status, setStatus] = useState<Status>(place.img ? "loading" : "failed");
  const ref = useRef<HTMLSpanElement>(null);
  const near = useNearScrollport(ref);
  return (
    <span ref={ref} class={`thumb is-${status}`} style={{ "--tint": CATEGORIES[place.cat].color }} aria-hidden="true">
      {place.img && near && status !== "failed" && (
        <img src={photoUrl(place.img, 250)} alt="" crossOrigin="anonymous" decoding="async" onLoad={() => setStatus("loaded")} onError={() => setStatus("failed")} />
      )}
      <span class="thumb-badge">
        <PlaceDisc place={place} size={status === "failed" ? 30 : 22} />
      </span>
    </span>
  );
}

/** True once the element comes within a screen of its scroll container's visible box. `loading="lazy"`
 *  measures against the window, so it fetched every row of a collapsed sheet at launch: about 40
 *  thumbnails competing with the map and city data on a phone connection. */
function useNearScrollport(ref: { current: HTMLElement | null }): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const root = el.closest<HTMLElement>(".sheet-scroll");
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { root, rootMargin: "300px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return near;
}
