import { useMemo } from "preact/hooks";
import type { Place } from "../domain.ts";
import { distanceM } from "../places.ts";
import { dismissShared, openSaved, saveAll, savedIds, setSaved, setVisited, sharedList, showList, visitedSet } from "../saved.ts";
import { formatSharedList } from "../route.ts";
import * as S from "../state.ts";
import { PlaceButton } from "./Explore.tsx";
import { tick } from "./haptics.ts";
import { Icon } from "./icons.tsx";
import { openWalk } from "../walk.ts";

/** The traveller's own list for this city. Stays mounted under an open place, like Explore. */
export function Saved({ hidden }: { hidden: boolean }) {
  const data = S.data.value;
  const ids = savedIds.value;
  const me = S.here.value;
  const cityName = S.city.value.name;
  const places = useMemo(() => (data ? ids.map((id) => data.byId.get(id)).filter((p): p is Place => !!p) : []), [data, ids]);
  const been = visitedSet.value;
  const toSee = places.filter((p) => !been.has(p.id));
  const seen = places.filter((p) => been.has(p.id));
  const row = (p: Place) => (
    <li key={p.id} class={`saved-row${been.has(p.id) ? " is-been" : ""}`}>
      <PlaceButton place={p} m={me ? distanceM(me, p) : null} via="list" />
      <BeenButton place={p} on={been.has(p.id)} />
    </li>
  );

  return (
    <section class="explore saved" aria-labelledby="saved-title" hidden={hidden}>
      <div class="sheet-head saved-head" data-sheet-head>
        <button type="button" class="icon-button back" aria-label="Back to all places" onClick={() => showList("explore")}>
          <Icon name="back" size={20} />
        </button>
        <div class="saved-titles">
          <h2 id="saved-title" class="explore-title">Saved in {cityName}</h2>
          <p class="explore-sub">
            {places.length === 0 ? "Nothing saved yet" : `${places.length} ${places.length === 1 ? "place" : "places"}${seen.length ? ` · ${seen.length} been` : ""} · kept on this device`}
          </p>
        </div>
      </div>
      {places.length > 0 && (
        <div class="saved-actions">
          {toSee.length >= 2 && (
            <button type="button" class="button primary" onClick={openWalk}>
              <Icon name="walk" size={18} /> Plan a walk
            </button>
          )}
          <button type="button" class="button" onClick={() => shareList(places)}>
            <Icon name="share" size={18} /> Share list
          </button>
        </div>
      )}
      {places.length === 0 ? (
        <p class="saved-empty">
          Tap <strong>Save</strong> on any place to keep it here. Saved places stay on the map whatever filters are on.
        </p>
      ) : (
        <>
          {toSee.length > 0 && (
            <ul class="place-list" aria-label={`Saved places in ${cityName}, newest first`}>
              {toSee.map(row)}
            </ul>
          )}
          {seen.length > 0 && (
            <>
              <h3 class="saved-section">Been there</h3>
              <ul class="place-list" aria-label={`Places you've been in ${cityName}`}>
                {seen.map(row)}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}

/** Ticks a saved place off as visited, or back onto the list. */
function BeenButton({ place, on }: { place: Place; on: boolean }) {
  return (
    <button
      type="button"
      class={`icon-button been${on ? " is-on" : ""}`}
      aria-pressed={on}
      aria-label={`Been to ${place.name}`}
      onClick={() => {
        tick();
        setVisited(place.id, !on);
      }}
    >
      <Icon name="check" size={18} />
    </button>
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
        tick();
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

/** A link that opens this list on another phone, where it can be saved in one tap. */
async function shareList(places: readonly Place[]): Promise<void> {
  const c = S.city.peek();
  const url = `${location.origin}${location.pathname}${formatSharedList(c.slug, places.map((p) => p.id))}`;
  const title = `${places.length} ${places.length === 1 ? "place" : "places"} in ${c.name}`;
  try {
    if (navigator.share) {
      await navigator.share({ title, text: `${title}: ${places.slice(0, 3).map((p) => p.name).join(", ")}${places.length > 3 ? "…" : ""}`, url });
      return;
    }
  } catch (e) {
    if ((e as DOMException).name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(url);
    S.showToast("Link to your list copied");
  } catch {
    S.showToast(url);
  }
}

/** A list someone shared, opened from their link. Saving merges it into this phone's list. */
export function Shared({ hidden }: { hidden: boolean }) {
  const shared = sharedList.value;
  const data = S.data.value;
  const city = S.city.value;
  const places = shared && data && shared.city === city.slug ? shared.ids.map((id) => data.byId.get(id)).filter((p): p is Place => !!p) : [];
  if (!shared || shared.city !== city.slug) return null;
  const saved = new Set(savedIds.value);
  const fresh = places.filter((p) => !saved.has(p.id)).length;
  return (
    <section class="explore saved" aria-labelledby="shared-title" hidden={hidden}>
      <div class="sheet-head saved-head" data-sheet-head>
        <button type="button" class="icon-button back" aria-label="Close shared list" onClick={dismissShared}>
          <Icon name="back" size={20} />
        </button>
        <div class="saved-titles">
          <h2 id="shared-title" class="explore-title">A list for {city.name}</h2>
          <p class="explore-sub">{data ? `${places.length} ${places.length === 1 ? "place" : "places"} shared with you` : "Loading…"}</p>
        </div>
      </div>
      {places.length > 0 && (
        <div class="saved-actions">
          <button
            type="button"
            class="button primary"
            disabled={fresh === 0}
            onClick={() => {
              const n = saveAll(places.map((p) => p.id));
              dismissShared();
              openSaved();
              S.showToast(`Saved ${n} ${n === 1 ? "place" : "places"} to your ${city.name} list`);
            }}
          >
            <Icon name="bookmark-on" size={18} /> {fresh === 0 ? "All saved" : fresh === places.length ? "Save all" : `Save ${fresh} new`}
          </button>
        </div>
      )}
      <ul class="place-list" aria-label={`Shared places in ${city.name}`}>
        {places.map((p) => (
          <li key={p.id}>
            <PlaceButton place={p} m={S.here.value ? distanceM(S.here.value, p) : null} via="list" />
          </li>
        ))}
      </ul>
    </section>
  );
}
