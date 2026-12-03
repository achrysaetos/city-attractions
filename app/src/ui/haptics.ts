/** A light tick on a snap or a pick, where the platform offers one (Android). Elsewhere a no-op. */
export function tick(): void {
  if ("vibrate" in navigator && !matchMedia("(prefers-reduced-motion: reduce)").matches) navigator.vibrate(8);
}
