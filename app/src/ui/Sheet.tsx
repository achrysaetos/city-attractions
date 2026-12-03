import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import * as S from "../state.ts";

const DETENTS: readonly S.Detent[] = ["peek", "half", "full"];
const FLICK = 0.45; // px per ms

/** Phones: a bottom sheet with peek, half and full detents, dragged by its handle and header with a
 *  transform per frame and one state write on release. Wide screens: the same content in a left panel. */
export function Sheet({ children, label, fab }: { children: ComponentChildren; label: string; fab: ComponentChildren }) {
  const el = useRef<HTMLElement>(null);
  const wide = S.wide.value;
  const l = S.layout.value;
  const detent = S.detent.value;
  const full = S.detentPx("full", l);
  const visible = wide ? l.height : S.detentPx(detent, l);
  const suppressClick = useRef(false);

  useLayoutEffect(() => {
    const sheet = el.current!;
    const head = sheet.querySelector<HTMLElement>(".sheet-scroll > :not([hidden]) [data-sheet-head]");
    if (!head) return;
    const ro = new ResizeObserver(() => {
      const handle = sheet.querySelector<HTMLElement>(".sheet-handle")?.offsetHeight ?? 0;
      const safeB = parseFloat(getComputedStyle(sheet).paddingBottom) || 0;
      S.setLayout({ peek: Math.round(handle + head.offsetHeight + safeB) });
    });
    ro.observe(head);
    return () => ro.disconnect();
  });

  const place = (px: number, animate: boolean) => {
    const sheet = el.current!;
    sheet.style.transition = animate ? "" : "none";
    sheet.style.transform = wide ? "" : `translate3d(0, ${Math.round(full - px)}px, 0)`;
  };

  useLayoutEffect(() => {
    place(visible, true);
    el.current!.style.setProperty("--sheet-visible", `${visible}px`);
    el.current!.style.setProperty("--sheet-full", `${full}px`);
    document.documentElement.style.setProperty("--sheet-visible", wide ? "0px" : `${visible}px`);
  }, [visible, full, wide]);

  /** Move and up are tracked on the window: the pointer leaves the sheet's old position at once, and a
   *  pointer capture would retarget the handle's click. */
  const onPointerDown = (e: PointerEvent) => {
    if (wide || e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (!t.closest("[data-sheet-head], .sheet-handle") || (t.closest("button, a, input") && !t.closest(".sheet-handle"))) return;
    const d = { y0: e.clientY, y: e.clientY, t: e.timeStamp, v: 0, moved: false };
    const lo = S.detentPx("peek", l);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!d.moved && Math.abs(ev.clientY - d.y0) < 6) return;
      d.moved = true;
      const dt = Math.max(1, ev.timeStamp - d.t);
      d.v = 0.7 * ((d.y - ev.clientY) / dt) + 0.3 * d.v;
      d.y = ev.clientY;
      d.t = ev.timeStamp;
      const raw = visible + (d.y0 - ev.clientY);
      place(raw < lo ? lo - (lo - raw) * 0.3 : Math.min(full, raw), false);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      if (!d.moved) return;
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false), 0);
      if (ev.timeStamp - d.t > 120) d.v = 0;
      const at = visible + (d.y0 - ev.clientY);
      const stops = DETENTS.map((k) => ({ k, px: S.detentPx(k, l) }));
      let next: S.Detent;
      if (Math.abs(d.v) > FLICK) {
        next = (d.v > 0 ? stops.find((s) => s.px > at + 8) : [...stops].reverse().find((s) => s.px < at - 8))?.k ?? (d.v > 0 ? "full" : "peek");
      } else {
        next = stops.reduce((a, b) => (Math.abs(b.px - at) < Math.abs(a.px - at) ? b : a)).k;
      }
      if (next === detent) place(visible, true);
      else S.setDetent(next);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  };

  const cycle = () => {
    S.setDetent(detent === "peek" ? "half" : detent === "half" ? "full" : "peek");
  };

  return (
    <main
      ref={el}
      class={`sheet ${wide ? "is-panel" : `is-${detent}`}`}
      aria-label={label}
      onPointerDown={onPointerDown}
      onClickCapture={(e) => {
        if (suppressClick.current) {
          suppressClick.current = false;
          e.stopPropagation();
          e.preventDefault();
        }
      }}
    >
      {!wide && <div class="sheet-fab">{fab}</div>}
      {!wide && (
        <button type="button" class="sheet-handle" onClick={cycle} aria-label={detent === "full" ? "Collapse panel" : "Expand panel"} aria-expanded={detent !== "peek"}>
          <span />
        </button>
      )}
      <div
        class="sheet-scroll"
        onFocusIn={(e) => {
          if (!wide && detent === "peek" && !(e.target as Element).closest("[data-sheet-head]")) S.setDetent("half");
        }}
      >
        {children}
      </div>
      {wide && <div class="panel-fab">{fab}</div>}
    </main>
  );
}
