import * as S from "../state.ts";
import { Icon } from "./icons.tsx";

const LOCATE_LABEL: Record<string, string> = {
  off: "Show my location",
  locating: "Finding your location",
  follow: "Following your location",
  on: "Centre on my location",
  denied: "Location blocked. Try again",
  unavailable: "Location unavailable. Try again",
  outside: "You're outside this city. Try again",
};

export function LocateButton() {
  const g = S.geo.value;
  const key = g.kind === "on" ? (g.follow ? "follow" : "on") : g.kind === "error" ? g.reason : g.kind === "locating" && g.quiet ? "off" : g.kind;
  return (
    <button
      type="button"
      class={`fab locate is-${key}`}
      aria-label={LOCATE_LABEL[key]}
      title={LOCATE_LABEL[key]}
      aria-pressed={g.kind === "on" && g.follow}
      aria-busy={g.kind === "locating" && !g.quiet}
      onClick={() => S.geoEvent({ type: "press" })}
    >
      <Icon name={g.kind === "on" && g.follow ? "locate-on" : g.kind === "on" ? "locate-off" : "locate"} size={22} />
    </button>
  );
}

