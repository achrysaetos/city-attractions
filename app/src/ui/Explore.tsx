import { useSignalEffect } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { CATEGORIES, TIERS, type Place } from "../domain.ts";
import { isActive, NO_FILTERS, type Filters } from "../filters.ts";
import { formatTrip } from "../places.ts";
import * as S from "../state.ts";
import { GemMark, Icon, TierMark } from "./icons.tsx";
import { formatClock } from "../hours.ts";
import { openLabel } from "../openNow.ts";
import { awayFrom } from "./OpenStatus.tsx";
import { Thumb } from "./Photo.tsx";
import { SavedEntry } from "./Saved.tsx";
import { TripDays } from "./TripDays.tsx";

const PAGE = 40;
const SLOW_MS = 12_000;

/** The keyboard and screen-reader route to every place on the map. Stays mounted under an open place,
 *  so closing it returns to the same scroll position and focus. */
export function Explore({ hidden }: { hidden: boolean }) {
  const [limit, setLimit] = useState(PAGE);
  const load = S.load.value;
  const { items, mustSee, gems, shut } = S.explore.value;
  const cityName = S.city.value.name;
  const filtered = isActive(S.filters.value);
  const sort = S.sortOrder.value;

  const more = useRef<HTMLDivElement>(null);
  // Scrolling near the end loads the next page, as a native list would; the button stays for keyboards.
  useEffect(() => {
    const el = more.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && setLimit((n) => n + PAGE), { root: el.closest(".sheet-scroll"), rootMargin: "0px 0px 400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  });

  useSignalEffect(() => {
    void S.viewport.value;
    void S.filters.value;
    setLimit(PAGE);
  });

  // A download that stalls (a captive portal, one bar of signal) never errors, so offer a retry after a while.
  const [slow, setSlow] = useState(false);
  const loading = load.status === "loading";
  useEffect(() => {
    setSlow(false);
    if (!loading) return;
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, [load]);

  if (load.status === "error") {
    return (
      <section class="explore" aria-labelledby="explore-title" hidden={hidden}>
        <div class="sheet-head" data-sheet-head>
          <h2 id="explore-title" class="explore-title">Couldn't load {cityName} places</h2>
          <p class="explore-sub">Check your connection. The map still works.</p>
          <button type="button" class="button primary retry" onClick={S.retryLoad}>
            <Icon name="retry" size={18} /> Retry
          </button>
        </div>
      </section>
    );
  }

  if (load.status === "loading" || !S.data.value) {
    return (
      <section class="explore" aria-labelledby="explore-title" aria-busy="true" hidden={hidden}>
        <div class="sheet-head" data-sheet-head>
          <h2 id="explore-title" class="explore-title">Finding places in {cityName}…</h2>
          {slow ? (
            <>
              <p class="explore-sub" role="status">This is taking longer than usual.</p>
              <button type="button" class="button primary retry" onClick={S.retryLoad}>
                <Icon name="retry" size={18} /> Try again
              </button>
            </>
          ) : (
            <p class="explore-sub"><span class="shimmer-line" /></p>
          )}
        </div>
        <ul class="place-list skeleton" aria-hidden="true">
          {[62, 48, 70, 55, 44, 66].map((w, i) => (
            <li key={i} class="place-row">
              <span class="thumb is-loading" />
              <span class="place-text">
                <span class="shimmer-line" style={{ width: `${w}%` }} />
                <span class="shimmer-line short" />
              </span>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  const where = S.viewport.value ? "in view" : `in ${cityName}`;
  const shown = items.slice(0, limit);
  const count = items.length;
  return (
    <section class="explore" aria-labelledby="explore-title" hidden={hidden}>
      <div class="sheet-head" data-sheet-head>
        <SavedEntry />
        <h2 id="explore-title" class="explore-title">
          {/* Until the map has drawn, the list holds the whole city, so it says so rather than "in view". */}
          {count === 0 ? `No ${noun(S.filters.value, 2)} ${where}` : `${count.toLocaleString()} ${noun(S.filters.value, count)} ${where}`}
        </h2>
        {S.filters.value.closed && (
          <p class="explore-sub">
            {shut > 0 ? `Hiding ${shut.toLocaleString()} closed at` : "Nothing here is closed at"} {formatClock(S.cityTime.value.min)}
            {awayFrom(S.city.value.zone) && ` ${cityName} time`}
          </p>
        )}
        {count === 0 ? (
          <p class="explore-sub">{filtered ? "Nothing here matches your filters." : "Zoom out or move the map to find more."}</p>
        ) : (
          !filtered && (
            <p class="explore-sub tier-key">
              {mustSee > 0 && (
                <span class="sum-must">
                  <TierMark tier="icon" /> {mustSee} must-see
                </span>
              )}
              {gems > 0 && (
                <span class="sum-gem">
                  <TierMark tier="gem" /> {gems} hidden {gems === 1 ? "gem" : "gems"}
                </span>
              )}
              {count - mustSee - gems > 0 && (
                <span class="sum-spot">
                  <TierMark tier="spot" /> {(count - mustSee - gems).toLocaleString()} {mustSee + gems === 0 ? "worth a look" : "more"}
                </span>
              )}
            </p>
          )
        )}
        <TripDays />
        {S.here.value && count > 0 && (
          <div class="segmented" role="group" aria-label="Sort places">
            <button type="button" aria-pressed={sort === "near"} onClick={() => S.setSort("near")}>Nearest</button>
            <button type="button" aria-pressed={sort === "top"} onClick={() => S.setSort("top")}>Top picks</button>
          </div>
        )}
      </div>
      {count === 0 && filtered && (
        <div class="explore-empty">
          <button type="button" class="button" onClick={() => S.setFilters((f) => ({ ...NO_FILTERS, only: f.only }))}>Clear filters</button>
        </div>
      )}
      {count > 0 && (
        <ul class="place-list" aria-label={`Places in view, ${sort === "near" ? "nearest first" : "best first"}`}>
          {shown.map(({ place, m }) => (
            <li key={place.id}>
              <PlaceButton place={place} m={m} via="list" />
            </li>
          ))}
        </ul>
      )}
      {count > limit && (
        <div class="more" ref={more}>
          <button type="button" class="button" onClick={() => setLimit(limit + PAGE)}>
            Show {Math.min(PAGE, count - limit)} more
          </button>
          <p class="hint">Or zoom in to narrow the list.</p>
        </div>
      )}
    </section>
  );
}

/** What the places in view are, in the words of the active filter: "hidden gems", "museums". */
function noun(f: Filters, n: number): string {
  const i = n === 1 ? 0 : 1;
  const cat = f.cats !== "all" && f.cats.size === 1 ? CATEGORIES[[...f.cats][0]!] : null;
  if (cat) return f.gemsOnly ? `hidden-gem ${cat.nouns[i]}` : cat.nouns[i];
  if (f.gemsOnly) return f.cats === "all" ? ["hidden gem", "hidden gems"][i]! : ["matching hidden gem", "matching hidden gems"][i]!;
  return f.cats === "all" ? ["place", "places"][i]! : ["matching place", "matching places"][i]!;
}

export function PlaceButton({ place, m, via }: { place: Place; m: number | null; via: "list" | "nearby" }) {
  const cat = CATEGORIES[place.cat];
  const trip = m !== null ? formatTrip(m) : null;
  const open = openLabel(place);
  return (
    <button
      type="button"
      class="place-row"
      aria-label={`${place.name}, ${cat.label}, ${TIERS[place.tier].label}${trip ? `, ${trip}` : ""}${open ? `, ${open.short}` : ""}`}
      onClick={() => S.openPlace(place.id, via)}
    >
      <Thumb place={place} />
      <span class="place-text">
        <span class="place-name">{place.name}</span>
        {place.local && place.local !== place.name && (
          <span class="place-local" lang={S.city.value.lang}>
            {place.local}
          </span>
        )}
        <span class="place-meta">
          <span class={`tier-badge tier-${place.tier}`}>
            {place.tier === "gem" && <GemMark size={11} />}
            {TIERS[place.tier].label}
          </span>
          <span>{cat.label}</span>
          {trip && <span>{trip}</span>}
          {open && <span class={`open-status tone-${open.tone}`} aria-hidden="true">{open.short}</span>}
        </span>
      </span>
    </button>
  );
}
