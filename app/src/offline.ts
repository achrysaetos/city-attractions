import { signal, type ReadonlySignal } from "@preact/signals";
import { pinsPath } from "./cityFiles.ts";
import { cityList } from "./domain.ts";

const _online = signal(navigator.onLine);
addEventListener("online", () => (_online.value = true));
addEventListener("offline", () => (_online.value = false));
export const online: ReadonlySignal<boolean> = _online;

/** Registered once the map has drawn, so installing the offline copy never competes with the first
 *  view. Everything fetched before the worker took control (city files, the first map view) is
 *  handed to it to keep, with the other cities' pins files (30 to 100 KB each) so switching city is
 *  instant, unless the connection is slow or Data Saver is on. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  // Installed to the home screen: ask that saved places and the offline copy survive storage
  // pressure. Browsers grant this silently for installed apps, so a browser tab never sees a prompt.
  if (matchMedia("(display-mode: standalone)").matches) void navigator.storage?.persist?.().catch(() => {});
  navigator.serviceWorker
    .register("/sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => {
      const seen = performance.getEntriesByType("resource").map((e) => e.name).filter((u) => u.startsWith("http"));
      reg.active?.postMessage({ type: "keep", urls: [...seen, ...(roomy() ? cityList().map((c) => new URL(pinsPath(c.slug), location.href).href) : [])] });
    })
    .catch(() => {});
}

type Connection = { readonly saveData?: boolean; readonly effectiveType?: string };

function roomy(): boolean {
  const c = (navigator as Navigator & { connection?: Connection }).connection;
  return !c?.saveData && !/2g/.test(c?.effectiveType ?? "");
}
