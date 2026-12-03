import { useSignalEffect } from "@preact/signals";
import { useState } from "preact/hooks";
import { CATEGORIES, TIERS, type Place } from "../domain.ts";
import { isActive, NO_FILTERS } from "../filters.ts";
import { formatTrip } from "../places.ts";
import * as S from "../state.ts";
import { GemMark, Icon } from "./icons.tsx";
import { Thumb } from "./Photo.tsx";

const PAGE = 40;

/** Places in view that pass the filters, ranked, with distance once location is known. This list is
 *  also the keyboard and screen-reader route to every place on the map. */
/** Stays mounted under an open place, so closing it returns to the same scroll position and focus. */
export function Explore({ hidden }: { hidden: boolean }) {
  const [limit, setLimit] = useState(PAGE);
  const load = S.load.value;
  const { items, mustSee, gems } = S.explore.value;
  const cityName = S.city.value.name;
  const filtered = isActive(S.filters.value);
  const sort = S.sortOrder.value;

  useSignalEffect(() => {
    void S.viewport.value;
    void S.filters.value;
    setLimit(PAGE);
  });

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
          <p class="explore-sub"><span class="shimmer-line" /></p>
        </div>
      </section>
    );
  }

  const shown = items.slice(0, limit);
  const count = items.length;
  return (
    <section class="explore" aria-labelledby="explore-title" hidden={hidden}>
      <div class="sheet-head" data-sheet-head>
        <h2 id="explore-title" class="explore-title">
          {count === 0 ? "No places in view" : `${count.toLocaleString()} ${count === 1 ? "place" : "places"} in view`}
        </h2>
        <p class="explore-sub">
          {count > 0 ? (
            <>
              {mustSee > 0 && <span class="sum-must">{mustSee} must-see</span>}
              {mustSee > 0 && gems > 0 && " · "}
              {gems > 0 && (
                <span class="sum-gem">
                  <GemMark size={12} /> {gems} hidden {gems === 1 ? "gem" : "gems"}
                </span>
              )}
              {mustSee + gems === 0 && (filtered ? "Matching your filters" : count < 8 ? "Zoom out to see more" : "Worth a look")}
            </>
          ) : filtered ? (
            "Nothing here matches your filters."
          ) : (
            "Zoom out or move the map to find more."
          )}
        </p>
        {S.here.value && count > 0 && (
          <div class="segmented" role="group" aria-label="Sort places">
            <button type="button" aria-pressed={sort === "near"} onClick={() => S.setSort("near")}>Nearest</button>
            <button type="button" aria-pressed={sort === "top"} onClick={() => S.setSort("top")}>Top picks</button>
          </div>
        )}
      </div>
      {count === 0 && filtered && (
        <div class="explore-empty">
          <button type="button" class="button" onClick={() => S.setFilters(() => NO_FILTERS)}>Clear filters</button>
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
        <div class="more">
          <button type="button" class="button" onClick={() => setLimit(limit + PAGE)}>
            Show {Math.min(PAGE, count - limit)} more
          </button>
          <p class="hint">Or zoom in to narrow the list.</p>
        </div>
      )}
    </section>
  );
}

export function PlaceButton({ place, m, via }: { place: Place; m: number | null; via: "list" | "nearby" }) {
  const cat = CATEGORIES[place.cat];
  const trip = m !== null ? formatTrip(m) : null;
  return (
    <button
      type="button"
      class="place-row"
      aria-label={`${place.name}, ${cat.label}, ${TIERS[place.tier].label}${trip ? `, ${trip}` : ""}`}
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
        </span>
      </span>
    </button>
  );
}
