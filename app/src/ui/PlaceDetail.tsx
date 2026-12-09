import { useLayoutEffect, useMemo, useRef } from "preact/hooks";
import { CATEGORIES, TIERS, type Place } from "../domain.ts";
import { formatDistance, formatWalk, distanceM, nearby, walkMinutes } from "../places.ts";
import { formatHash } from "../route.ts";
import * as S from "../state.ts";
import { recommendedBy } from "../details.ts";
import { PlaceButton } from "./Explore.tsx";
import { GemMark, Icon, PlaceDisc } from "./icons.tsx";
import { Photo, type PhotoCredit } from "./Photo.tsx";

type FactRow = { readonly kind: string; readonly label: string; readonly value: string; readonly href?: string; readonly note?: string };

/** Mounted with key={place.id}: focus moves to the heading on open and back to the opener on close. */
export function PlaceDetail({ place, facts = [], credit }: { place: Place; facts?: readonly FactRow[]; credit?: PhotoCredit | null }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const city = S.city.value;
  const data = S.data.value;
  const me = S.here.value;
  const cat = CATEGORIES[place.cat];
  const m = me ? distanceM(me, place) : null;

  // A layout effect, so the opener is read before hiding the list blurs it.
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const scroller = heading.current?.closest<HTMLElement>(".sheet-scroll");
    const listTop = scroller?.scrollTop ?? 0;
    if (scroller) scroller.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
    return () => {
      // After the commit that unmounts this, so the list is visible again and can take focus.
      setTimeout(() => {
        if (document.querySelector(".place-detail")) return;
        if (scroller) scroller.scrollTop = listTop;
        if (opener && opener !== document.body && opener.isConnected) opener.focus({ preventScroll: true });
      });
    };
  }, []);

  const recommends = recommendedBy(place);
  const near = useMemo(() => (data ? nearby(data.places, place, 6) : []), [data, place]);
  const anchor = useMemo(() => (data && !place.why ? nearestMustSee(data.places, place) : null), [data, place]);

  const share = async () => {
    const url = `${location.origin}${location.pathname}${formatHash({ city: city.slug, placeId: place.id })}`;
    const text = `${place.name}, ${city.name}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: place.name, text, url });
        return;
      }
    } catch (e) {
      if ((e as DOMException).name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      S.showToast("Link copied");
    } catch {
      S.showToast(url);
    }
  };

  const copyLocal = async () => {
    if (!place.local) return;
    try {
      await navigator.clipboard.writeText(place.local);
      S.showToast(`Copied ${place.local}`);
    } catch {
      S.showToast("Couldn't copy. Press and hold the name to copy it.");
    }
  };

  const titleId = `place-title-${place.id}`;
  return (
    <section class="place-detail" role="dialog" aria-modal="false" aria-labelledby={titleId}>
      <div class="sheet-head detail-head" data-sheet-head>
        <PlaceDisc place={place} size={40} />
        <div class="detail-title">
          <h2 id={titleId} ref={heading} tabIndex={-1}>
            {place.name}
          </h2>
          {place.local && place.local !== place.name && (
            <p class="detail-local">
              <span class="local" lang={city.lang}>
                {place.local}
              </span>
              <button type="button" class="copy-local" onClick={copyLocal} aria-label="Copy local name">
                <Icon name="copy" size={16} />
              </button>
            </p>
          )}
          <p class="detail-meta">
            <span class={`tier-badge tier-${place.tier}`}>
              {place.tier === "gem" && <GemMark size={11} />}
              {TIERS[place.tier].label}
            </span>
            <span>{cat.label}</span>
            {m !== null && <span class="walk-time">{formatWalk(m)}</span>}
          </p>
        </div>
        <button type="button" class="icon-button close" aria-label="Close place" onClick={S.closePlace}>
          <Icon name="close" size={20} />
        </button>
      </div>

      <div class="detail-body">
        {place.why ? (
          <p class="why">
            {place.why}
            {place.whySrc && (
              <>
                {" "}
                <a class="why-source" href={place.whySrc.url} target="_blank" rel="noopener">
                  {place.whySrc.name}
                </a>
              </>
            )}
          </p>
        ) : (
          <p class="why why-fallback">
            {anchor && anchor.m < 6000
              ? `${TIERS[place.tier].label} in ${city.name}, ${anchor.m < 1500 ? `${walkMinutes(anchor.m)} min walk` : formatDistance(anchor.m)} from ${anchor.place.name}.`
              : `${TIERS[place.tier].label} in ${city.name}.`}
          </p>
        )}

        <Photo key={place.id} place={place} credit={credit} />

        <div class="actions">
          <a class="action primary" href={city.directions(place)} target="_blank" rel="noopener">
            <Icon name="directions" size={22} />
            <span>Directions</span>
          </a>
          <button type="button" class="action" onClick={share}>
            <Icon name="share" size={22} />
            <span>Share</span>
          </button>
        </div>

        {facts.length > 0 && (
          <dl class="facts">
            {facts.map((f) => (
              <div class="fact" key={f.kind}>
                <dt>{f.label}</dt>
                <dd>
                  {f.href ? (
                    <a href={f.href} target="_blank" rel="noopener">
                      {f.value}
                    </a>
                  ) : (
                    f.value
                  )}
                  {f.note && <span class="fact-note">{f.note}</span>}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {place.eat && (
          <section class="eat" aria-labelledby={`${titleId}-eat`}>
            <h3 id={`${titleId}-eat`}>What to eat</h3>
            <p>{place.eat}</p>
          </section>
        )}

        {place.do && place.do.length > 0 && (
          <section class="things-to-do" aria-labelledby={`${titleId}-do`}>
            <h3 id={`${titleId}-do`}>Things to do</h3>
            <ul>
              {place.do.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </section>
        )}

        {recommends.length > 0 && (
          <section class="recommended" aria-labelledby={`${titleId}-rec`}>
            <h3 id={`${titleId}-rec`}>Recommended by</h3>
            <p>
              {recommends.map((r, i) => (
                <span key={r.url}>
                  {i > 0 && ", "}
                  <a href={r.url} target="_blank" rel="noopener">
                    {r.name}
                  </a>
                </span>
              ))}
            </p>
          </section>
        )}

        {near.length > 0 && (
          <section class="nearby" aria-labelledby={`${titleId}-near`}>
            <h3 id={`${titleId}-near`}>Nearby</h3>
            <ul class="place-list">
              {near.map((n) => (
                <li key={n.place.id}>
                  <PlaceButton place={n.place} m={n.m} via="nearby" />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </section>
  );
}

function nearestMustSee(places: readonly Place[], p: Place): { place: Place; m: number } | null {
  let best: { place: Place; m: number } | null = null;
  for (const q of places) {
    if (q.tier !== "icon" || q.id === p.id) continue;
    const m = distanceM(p, q);
    if (!best || m < best.m) best = { place: q, m };
  }
  return best;
}
