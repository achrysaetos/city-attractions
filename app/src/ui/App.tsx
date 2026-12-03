import { useSignalEffect } from "@preact/signals";
import { useEffect, useLayoutEffect } from "preact/hooks";
import * as S from "../state.ts";
import { Chips } from "./Chips.tsx";
import { Explore } from "./Explore.tsx";
import { LocateButton } from "./LocateButton.tsx";
import { photoCredit, placeFacts } from "../details.ts";
import { PlaceDetail } from "./PlaceDetail.tsx";
import { listView } from "../saved.ts";
import { Saved, Shared } from "./Saved.tsx";
import { Plan } from "./Plan.tsx";
import { Sheet } from "./Sheet.tsx";
import { MapStatus, Toast } from "./Toast.tsx";
import { TopBar } from "./TopBar.tsx";

/** Wide screens and phones in landscape get a left panel instead of a bottom sheet. */
const WIDE = "(min-width: 768px), (orientation: landscape) and (max-height: 540px) and (min-width: 560px)";

export function App() {
  useLayout();
  const place = S.selected.value;
  const cityName = S.city.value.name;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && S.route.peek().placeId) {
        e.preventDefault();
        S.closePlace();
      } else if (e.key === "/" && !e.metaKey && !e.ctrlKey && !(e.target as Element).closest("input, textarea, [contenteditable]")) {
        e.preventDefault();
        document.querySelector<HTMLInputElement>(".search input")?.focus();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  useSignalEffect(() => {
    document.getElementById("map")?.classList.toggle("is-loading", S.load.value.status === "loading");
  });

  return (
    <>
      <TopBar />
      <Chips />
      <MapStatus />
      <Sheet label={place ? place.name : `Places in ${cityName}`} fab={<LocateButton />}>
        <Explore hidden={!!place || listView.value !== "explore"} />
        {listView.value === "saved" && <Saved hidden={!!place} />}
        {(listView.value === "plan" || listView.value === "trip") && <Plan hidden={!!place} />}
        {listView.value === "shared" && <Shared hidden={!!place} />}
        {place && <PlaceDetail key={place.id} place={place} facts={placeFacts(place)} credit={photoCredit(place)} />}
      </Sheet>
      <Toast />
    </>
  );
}

function useLayout(): void {
  useLayoutEffect(() => {
    const mq = matchMedia(WIDE);
    const root = document.documentElement;
    const measure = () => {
      const width = innerWidth, height = innerHeight;
      const panel = mq.matches ? Math.round(Math.min(400, Math.max(320, width * 0.4))) : 0;
      root.style.setProperty("--panel-w", `${panel}px`);
      root.classList.toggle("wide", panel > 0);
      const chips = document.querySelector(".chips")?.getBoundingClientRect();
      const bar = document.querySelector(".search-pill")?.getBoundingClientRect();
      S.setLayout({ width, height, panel, top: Math.round(chips?.bottom ?? 120), bar: Math.round(bar?.bottom ?? 64) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    for (const sel of [".chips", ".topbar"]) {
      const el = document.querySelector(sel);
      if (el) ro.observe(el);
    }
    addEventListener("resize", measure);
    mq.addEventListener("change", measure);
    return () => {
      ro.disconnect();
      removeEventListener("resize", measure);
      mq.removeEventListener("change", measure);
    };
  }, []);
}
