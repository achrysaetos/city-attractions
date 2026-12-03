/**
 * Places the traveller saved, per city, kept on this device only. Newest first.
 * Another tab's change arrives through the storage event, so two open tabs never fight.
 */
import { computed, effect, signal, type ReadonlySignal } from "@preact/signals";
import type { CitySlug, PlaceId } from "./domain.ts";
import { parseSharedList } from "./route.ts";
import { cities, city, closePlace, detent, dismissToast, route, setDetent, toast } from "./state.ts";

/** A per-city list of place ids in localStorage under `wander.<name>.<city>`, synced across tabs. */
function idStore(name: string) {
  const key = (slug: CitySlug) => `wander.${name}.${slug}`;
  const read = (slug: CitySlug): readonly PlaceId[] => {
    try {
      const v = JSON.parse(localStorage.getItem(key(slug)) ?? "[]");
      return Array.isArray(v) ? v.filter((x): x is PlaceId => typeof x === "string" && /^[\w-]{1,64}$/.test(x)) : [];
    } catch {
      return [];
    }
  };
  const all = signal<Readonly<Record<string, readonly PlaceId[]>>>(Object.fromEntries(cities.map((c) => [c.slug, read(c.slug)])));
  addEventListener("storage", (e) => {
    const c = cities.find((x) => e.key === key(x.slug));
    if (c) all.value = { ...all.value, [c.slug]: read(c.slug) };
  });
  const write = (ids: readonly PlaceId[]): void => {
    const slug = city.peek().slug;
    all.value = { ...all.value, [slug]: ids };
    try {
      if (ids.length) localStorage.setItem(key(slug), JSON.stringify(ids));
      else localStorage.removeItem(key(slug));
    } catch {}
  };
  const ids: ReadonlySignal<readonly PlaceId[]> = computed(() => all.value[city.value.slug] ?? []);
  return { ids, write };
}

const saved = idStore("saved");
const visited = idStore("visited");

/** The current city's saved places, newest first. Ids the city data no longer has are kept, and skipped when shown. */
export const savedIds: ReadonlySignal<readonly PlaceId[]> = saved.ids;
export const savedSet: ReadonlySignal<ReadonlySet<PlaceId>> = computed(() => new Set(savedIds.value));

/** Places the traveller ticked off as been there, in this city. */
export const visitedSet: ReadonlySignal<ReadonlySet<PlaceId>> = computed(() => new Set(visited.ids.value));

export function setSaved(id: PlaceId, on: boolean): void {
  const cur = saved.ids.peek();
  if (cur.includes(id) === on) return;
  saved.write(on ? [id, ...cur] : cur.filter((x) => x !== id));
}

export function setVisited(id: PlaceId, on: boolean): void {
  const cur = visited.ids.peek();
  if (cur.includes(id) === on) return;
  visited.write(on ? [id, ...cur] : cur.filter((x) => x !== id));
}

/** Adds the ids that aren't saved yet, keeping their order, and returns how many were new. */
export function saveAll(ids: readonly PlaceId[]): number {
  const cur = saved.ids.peek();
  const fresh = ids.filter((id) => !cur.includes(id));
  if (fresh.length) saved.write([...fresh, ...cur]);
  return fresh.length;
}

export type ListView = "explore" | "saved" | "plan" | "shared" | "trip";
export type SharedList = { readonly city: CitySlug; readonly ids: readonly PlaceId[] };

/** A list from someone's share link, read once at launch. start() then rewrites the address to the city. */
const opened = parseSharedList(location.hash, cities);
const _shared = signal<SharedList | null>(opened);
export const sharedList: ReadonlySignal<SharedList | null> = _shared;
export function dismissShared(): void {
  _shared.value = null;
  if (_view.peek() === "shared") _view.value = "explore";
}

const _view = signal<ListView>(opened ? "shared" : "explore");
if (opened) setDetent("half");
/** Which list the sheet shows under a closed place. */
export const listView: ReadonlySignal<ListView> = _view;
export function showList(v: ListView): void {
  if (_view.peek() === v) return;
  _view.value = v;
  // A toast about the last view ("Saved to your list · View") would sit over the new one.
  const t = toast.peek();
  if (t) dismissToast(t.id);
}
let shownCity = city.peek().slug;
effect(() => {
  if (city.value.slug === shownCity) return;
  shownCity = city.value.slug;
  _view.value = "explore";
});

/** Shows the saved list at half height, closing an open place first. */
export function openSaved(): void {
  showList("saved");
  if (route.peek().placeId) {
    // Closing a pushed place goes through history.back(); the detent is restored on popstate, so raise after it.
    if ((history.state as { wander?: string } | null)?.wander === "pushed") addEventListener("popstate", () => setDetent("half"), { once: true });
    else queueMicrotask(() => setDetent("half"));
    closePlace();
  } else if (detent.peek() === "peek") setDetent("half");
}
