import { signal, type ReadonlySignal } from "@preact/signals";

const _online = signal(navigator.onLine);
addEventListener("online", () => (_online.value = true));
addEventListener("offline", () => (_online.value = false));
export const online: ReadonlySignal<boolean> = _online;

/** Registered once the map has drawn, so installing the offline copy never competes with the first
 *  view. Everything fetched before the worker took control (city files, the first map view) is
 *  handed to it to keep. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    .register("/sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => {
      const urls = performance.getEntriesByType("resource").map((e) => e.name).filter((u) => u.startsWith("http"));
      reg.active?.postMessage({ type: "keep", urls });
    })
    .catch(() => {});
}
