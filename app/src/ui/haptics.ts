/** A light tick on a snap or a pick. Android has the Vibration API. iOS Safari has none, but since
 *  iOS 18 toggling a native switch control plays the system's selection haptic, and a hidden one
 *  toggled from inside a gesture works too. Elsewhere both are no-ops. */
export function tick(): void {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if ("vibrate" in navigator) {
    navigator.vibrate(8);
    return;
  }
  const label = document.createElement("label");
  label.ariaHidden = "true";
  label.style.display = "none";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("switch", "");
  label.append(input);
  document.head.append(label);
  label.click();
  label.remove();
}
