/**
 * Places the traveller saved, per city, kept on this device only. Newest first.
 * Another tab's change arrives through the storage event, so two open tabs never fight.
 */
import { computed, effect, signal, type ReadonlySignal } from "@preact/signals";
import type { CitySlug, PlaceId } from "./domain.ts";
import { parseSharedList } from "./route.ts";
import { cities, city, closePlace, detent, dismissToast, route, setDetent, toast } from "./state.ts";

const key = (slug: CitySlug) => `wander.saved.${slug}`;

function read(slug: CitySlug): readonly PlaceId[] {
  try {
    const v = JSON.parse(localStorage.getItem(key(slug)) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is PlaceId => typeof x === "string" && /^[\w-]{1,64}$/.test(x)) : [];
  } catch {
    return [];
  }
}

const _saved = signal<Readonly<Record<string, readonly PlaceId[]>>>(Object.fromEntries(cities.map((c) => [c.slug, read(c.slug)])));

function write(slug: CitySlug, ids: readonly PlaceId[]): void {
  _saved.value = { ..._saved.value, [slug]: ids };
  try {
    if (ids.length) localStorage.setItem(key(slug), JSON.stringify(ids));
    else localStorage.removeItem(key(slug));
  } catch {}
}

addEventListener("storage", (e) => {
  const c = cities.find((x) => e.key === key(x.slug));
  if (c) _saved.value = { ..._saved.value, [c.slug]: read(c.slug) };
});

/** The current city's saved places, newest first. Ids the city data no longer has are kept, and skipped when shown. */
export const savedIds: ReadonlySignal<readonly PlaceId[]> = computed(() => _saved.value[city.value.slug] ?? []);
export const savedSet: ReadonlySignal<ReadonlySet<PlaceId>> = computed(() => new Set(savedIds.value));

export function setSaved(id: PlaceId, on: boolean): void {
  const slug = city.peek().slug;
  const cur = _saved.peek()[slug] ?? [];
  if (cur.includes(id) === on) return;
  write(slug, on ? [id, ...cur] : cur.filter((x) => x !== id));
}

/** Adds the ids that aren't saved yet, keeping their order, and returns how many were new. */
export function saveAll(ids: readonly PlaceId[]): number {
  const slug = city.peek().slug;
  const cur = _saved.peek()[slug] ?? [];
  const fresh = ids.filter((id) => !cur.includes(id));
  if (fresh.length) write(slug, [...fresh, ...cur]);
  return fresh.length;
}

export type ListView = "explore" | "saved" | "plan" | "shared";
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
