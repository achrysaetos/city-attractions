import { signal, type ReadonlySignal } from "@preact/signals";

const _now = signal(new Date());

/** The current time, updated on each minute boundary and whenever the app comes back to the foreground. */
export const now: ReadonlySignal<Date> = _now;

function tick(): void {
  _now.value = new Date();
  setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
}
setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") _now.value = new Date();
});
