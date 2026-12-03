import { signal, type ReadonlySignal } from "@preact/signals";

const query = matchMedia("(prefers-color-scheme: dark)");
const _dark = signal(query.matches);
query.addEventListener("change", (e) => (_dark.value = e.matches));

/** Follows the system appearance, live. CSS reads the same media query; this is for the map, which can't. */
export const dark: ReadonlySignal<boolean> = _dark;
