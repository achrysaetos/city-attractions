/**
 * Walking routes along streets, from the OSRM foot router that FOSSGIS runs on OpenStreetMap data.
 * An enhancement only: the map draws straight legs at once and swaps in streets when they arrive, and
 * keeps the straight legs when the router can't be reached (offline, or a network that blocks it).
 * The service worker keeps answers, so a route seen once draws offline.
 */
import { signal, type ReadonlySignal } from "@preact/signals";
import type { LngLat } from "./domain.ts";

const ROUTER = "https://routing.openstreetmap.de/routed-foot/route/v1/foot/";
/** A run of walks longer than this is left straight: the router would take a detour for minutes. */
const MAX_POINTS = 25;

type Path = readonly (readonly [number, number])[];
const found = new Map<string, Path | null>();
const queue: { key: string; pts: readonly LngLat[] }[] = [];
let running = 0;

const _arrived = signal(0);
/** Bumps whenever a street route arrives, so the map redraws. */
export const routesArrived: ReadonlySignal<number> = _arrived;

const keyOf = (pts: readonly LngLat[]) => pts.map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`).join(";");

/** The street path through these points in order, or null while it's on its way or can't be had. */
export function streetPath(pts: readonly LngLat[]): Path | null {
  if (pts.length < 2 || pts.length > MAX_POINTS) return null;
  const key = keyOf(pts);
  if (found.has(key)) return found.get(key)!;
  found.set(key, null);
  queue.push({ key, pts });
  pump();
  return null;
}

/** Two at a time, so a week's trip doesn't land on a volunteer-run server as a burst. */
function pump(): void {
  while (running < 2 && queue.length) {
    const job = queue.shift()!;
    running++;
    fetch(`${ROUTER}${job.key}?overview=full&geometries=geojson&steps=false`, { signal: AbortSignal.timeout(8000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { code?: string; routes?: { geometry?: { coordinates?: [number, number][] } }[] } | null) => {
        const line = j?.code === "Ok" ? j.routes?.[0]?.geometry?.coordinates : undefined;
        if (line && line.length >= 2) {
          found.set(job.key, line);
          _arrived.value++;
        }
      })
      .catch(() => {
        // Failed: a redraw a minute or more later may ask again, once the network may be back.
        setTimeout(() => found.delete(job.key), 60_000);
      })
      .finally(() => {
        running--;
        pump();
      });
  }
}
