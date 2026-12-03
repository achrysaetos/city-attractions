import type { BBox, LngLat } from "./domain.ts";
import { insideBBox } from "./places.ts";

export type GeoState =
  | { readonly kind: "off" }
  | { readonly kind: "locating"; readonly quiet?: true }
  | { readonly kind: "on"; readonly pos: LngLat; readonly accuracyM: number; readonly follow: boolean }
  | { readonly kind: "error"; readonly reason: "denied" | "unavailable" | "outside"; readonly pos?: LngLat };

export type GeoEvent =
  | { readonly type: "press" }
  /** At launch, when location is already allowed: shows the dot without moving the map or toasting. */
  | { readonly type: "resume" }
  | { readonly type: "fix"; readonly pos: LngLat; readonly accuracyM: number }
  | { readonly type: "fail"; readonly reason: "denied" | "unavailable" }
  | { readonly type: "userPanned" }
  | { readonly type: "cityChanged" };

export type GeoEffect = "startWatch" | "stopWatch" | "toastOutside" | "toastDenied" | "toastUnavailable" | null;

type Step = { readonly state: GeoState; readonly effect: GeoEffect };
const OFF: GeoState = { kind: "off" };

/** Total and pure: an event that does not apply returns the same state and no effect.
 *  A press while following recentres instead of switching location off. */
export function step(s: GeoState, e: GeoEvent, bbox: BBox): Step {
  switch (e.type) {
    case "press":
      if (s.kind === "off" || s.kind === "error") return { state: { kind: "locating" }, effect: "startWatch" };
      if (s.kind === "on") return { state: { ...s, follow: true }, effect: null };
      if (s.quiet) return { state: { kind: "locating" }, effect: null };
      return { state: s, effect: null };
    case "resume":
      return s.kind === "off" ? { state: { kind: "locating", quiet: true }, effect: "startWatch" } : { state: s, effect: null };
    case "fix":
      if (s.kind !== "locating" && s.kind !== "on") return { state: s, effect: null };
      if (s.kind === "locating" && s.quiet && !insideBBox(e.pos, bbox)) return { state: OFF, effect: "stopWatch" };
      if (!insideBBox(e.pos, bbox)) return { state: { kind: "error", reason: "outside", pos: e.pos }, effect: "toastOutside" };
      return { state: { kind: "on", pos: e.pos, accuracyM: e.accuracyM, follow: s.kind === "locating" ? !s.quiet : s.follow }, effect: null };
    case "fail":
      if (s.kind !== "locating" && !(s.kind === "on" && e.reason === "denied")) return { state: s, effect: null };
      if (s.kind === "locating" && s.quiet) return { state: OFF, effect: "stopWatch" };
      return { state: { kind: "error", reason: e.reason }, effect: e.reason === "denied" ? "toastDenied" : "toastUnavailable" };
    case "userPanned":
      return s.kind === "on" && s.follow ? { state: { ...s, follow: false }, effect: null } : { state: s, effect: null };
    case "cityChanged":
      return s.kind === "off" ? { state: s, effect: null } : { state: OFF, effect: "stopWatch" };
  }
}

/** Effects that end the watch. The shell stops the watch for these too. */
export const endsWatch = (e: GeoEffect): boolean => e === "stopWatch" || e === "toastOutside" || e === "toastDenied" || e === "toastUnavailable";

export function watchPosition(onEvent: (e: GeoEvent) => void): () => void {
  if (!("geolocation" in navigator)) {
    queueMicrotask(() => onEvent({ type: "fail", reason: "unavailable" }));
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    (p) => onEvent({ type: "fix", pos: { lat: p.coords.latitude, lon: p.coords.longitude }, accuracyM: p.coords.accuracy }),
    (err) => onEvent({ type: "fail", reason: err.code === err.PERMISSION_DENIED ? "denied" : "unavailable" }),
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}
