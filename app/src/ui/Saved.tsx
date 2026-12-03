import { useMemo } from "preact/hooks";
import type { Place } from "../domain.ts";
import { distanceM } from "../places.ts";
import { openSaved, savedIds, setSaved, showList } from "../saved.ts";
import * as S from "../state.ts";
import { PlaceButton } from "./Explore.tsx";
import { Icon } from "./icons.tsx";
import { openWalk } from "../walk.ts";

/** The traveller's own list for this city. Stays mounted under an open place, like Explore. */
export function Saved({ hidden }: { hidden: boolean }) {
  const data = S.data.value;
  const ids = savedIds.value;
  const me = S.here.value;
  const cityName = S.city.value.name;
  const places = useMemo(() => (data ? ids.map((id) => data.byId.get(id)).filter((p): p is Place => !!p) : []), [data, ids]);

  return (
    <section class="explore saved" aria-labelledby="saved-title" hidden={hidden}>
      <div class="sheet-head saved-head" data-sheet-head>
        <button type="button" class="icon-button back" aria-label="Back to all places" onClick={() => showList("explore")}>
          <Icon name="back" size={20} />
        </button>
        <div class="saved-titles">
          <h2 id="saved-title" class="explore-title">Saved in {cityName}</h2>
          <p class="explore-sub">{places.length === 0 ? "Nothing saved yet" : `${places.length} ${places.length === 1 ? "place" : "places"} · kept on this device`}</p>
        </div>
      </div>
      {places.length >= 2 && (
        <div class="saved-actions">
          <button type="button" class="button primary" onClick={openWalk}>
            <Icon name="walk" size={18} /> Plan a walk
          </button>
        </div>
      )}
      {places.length === 0 ? (
        <p class="saved-empty">
          Tap <strong>Save</strong> on any place to keep it here. Saved places stay on the map whatever filters are on.
        </p>
      ) : (
        <ul class="place-list" aria-label={`Saved places in ${cityName}, newest first`}>
          {places.map((p) => (
            <li key={p.id}>
              <PlaceButton place={p} m={me ? distanceM(me, p) : null} via="list" />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Opens the saved list from the Explore header. Shown once something is saved. */
export function SavedEntry() {
  const n = savedIds.value.filter((id) => S.data.value?.byId.has(id)).length;
  if (!n) return null;
  return (
    <button type="button" class="saved-entry" onClick={openSaved} aria-label={`Saved places, ${n}`}>
      <Icon name="bookmark-on" size={16} />
      <span>Saved</span>
      <span class="count">{n}</span>
    </button>
  );
}

export function SaveButton({ place }: { place: Place }) {
  const on = savedIds.value.includes(place.id);
  const cityName = S.city.value.name;
  return (
    <button
      type="button"
      class={`action save${on ? " is-on" : ""}`}
      aria-pressed={on}
      onClick={() => {
        setSavedWithToast(place, !on, cityName);
      }}
    >
      <Icon name={on ? "bookmark-on" : "bookmark"} size={22} />
      <span>{on ? "Saved" : "Save"}</span>
    </button>
  );
}

function setSavedWithToast(place: Place, on: boolean, cityName: string): void {
  setSaved(place.id, on);
  if (on) S.showToast(`Saved to your ${cityName} list`, { label: "View", run: openSaved });
  else S.showToast(`Removed ${place.name}`, { label: "Undo", run: () => setSaved(place.id, true) });
}
