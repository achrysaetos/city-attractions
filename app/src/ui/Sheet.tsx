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

  // The head element is replaced when a place opens or the load state flips; between those, the
  // ResizeObserver itself reports height changes, so the effect need not rerun on every render.
  const placeId = S.route.value.placeId;
  const loadStatus = S.load.value.status;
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
  }, [placeId, loadStatus]);

  /** Reads wide/full at call time, so drag handlers created once stay correct as detents change. */
  const place = (px: number, animate: boolean) => {
    const sheet = el.current!;
    sheet.style.transition = animate ? "" : "none";
    sheet.style.transform = S.wide.peek() ? "" : `translate3d(0, ${Math.round(S.detentPx("full", S.layout.peek()) - px)}px, 0)`;
  };

  useLayoutEffect(() => {
    place(visible, true);
    el.current!.style.setProperty("--sheet-visible", `${visible}px`);
    el.current!.style.setProperty("--sheet-full", `${full}px`);
    document.documentElement.style.setProperty("--sheet-visible", wide ? "0px" : `${visible}px`);
  }, [visible, full, wide]);

  /** One drag of the sheet from y0: follows the finger with rubber-banding below peek, then settles
   *  on the nearest detent, or the next one in the flick's direction. */
  const beginDrag = (y0: number, t0: number) => {
    const d = { y: y0, t: t0, v: 0 };
    // Snapshot at drag start: detent and layout do not change mid-drag (writes happen on release).
    const l0 = S.layout.peek();
    const det = S.detent.peek();
    const vis = S.wide.peek() ? l0.height : S.detentPx(det, l0);
    const fullPx = S.detentPx("full", l0);
    const lo = S.detentPx("peek", l0);
    return {
      move(y: number, t: number) {
        const dt = Math.max(1, t - d.t);
        d.v = 0.7 * ((d.y - y) / dt) + 0.3 * d.v;
        d.y = y;
        d.t = t;
        const raw = vis + (y0 - y);
        place(raw < lo ? lo - (lo - raw) * 0.3 : Math.min(fullPx, raw), false);
      },
      end(y: number, t: number) {
        suppressClick.current = true;
        setTimeout(() => (suppressClick.current = false), 0);
        if (t - d.t > 120) d.v = 0;
        const at = vis + (y0 - y);
        // Pulled well below peek with a place open: put the place away, as Maps does.
        if (at < lo - 48 && S.route.peek().placeId) {
          S.closePlace();
          place(vis, true);
          return;
        }
        const stops = DETENTS.map((k) => ({ k, px: S.detentPx(k, l0) }));
        let next: S.Detent;
        if (Math.abs(d.v) > FLICK) {
          next = (d.v > 0 ? stops.find((s) => s.px > at + 8) : [...stops].reverse().find((s) => s.px < at - 8))?.k ?? (d.v > 0 ? "full" : "peek");
        } else {
          next = stops.reduce((a, b) => (Math.abs(b.px - at) < Math.abs(a.px - at) ? b : a)).k;
        }
        if (next === det) place(vis, true);
        else S.setDetent(next);
      },
    };
  };

  /** The handle and header drag with any pointer. Move and up are tracked on the window: the pointer
   *  leaves the sheet's old position at once, and a pointer capture would retarget the handle's click. */
  const onPointerDown = (e: PointerEvent) => {
    if (wide || e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (!t.closest("[data-sheet-head], .sheet-handle") || (t.closest("button, a, input") && !t.closest(".sheet-handle"))) return;
    let drag: ReturnType<typeof beginDrag> | null = null;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!drag && Math.abs(ev.clientY - e.clientY) < 6) return;
      drag ??= beginDrag(e.clientY, e.timeStamp);
      drag.move(ev.clientY, ev.timeStamp);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      drag?.end(ev.clientY, ev.timeStamp);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  };

  /** The content drags the sheet too, as in Maps: below full, any vertical drag moves the sheet; at
   *  full, the list scrolls, and pulling down from its top brings the sheet down. Touch events, because
   *  only a cancelable touchmove can take a gesture back from native scrolling. */
  useLayoutEffect(() => {
    const scroller = el.current?.querySelector<HTMLElement>(".sheet-scroll");
    if (!scroller || wide) return;
    let start: { y: number; t: number; id: number; scrollTop: number } | null = null;
    let drag: ReturnType<typeof beginDrag> | null = null;
    let native = false;
    const onStart = (e: TouchEvent) => {
      const touch = e.touches[0]!;
      start = e.touches.length === 1 && !(e.target as Element).closest("[data-sheet-head], input, dialog") ? { y: touch.clientY, t: e.timeStamp, id: touch.identifier, scrollTop: scroller.scrollTop } : null;
      drag = null;
      native = false;
    };
    const onMove = (e: TouchEvent) => {
      const touch = start && [...e.changedTouches].find((x) => x.identifier === start!.id);
      if (!start || !touch || native) return;
      if (!drag) {
        const dy = touch.clientY - start.y;
        if (Math.abs(dy) < 4) return;
        if (S.detent.peek() === "full" && !(start.scrollTop <= 0 && scroller.scrollTop <= 0 && dy > 0)) {
          native = true;
          return;
        }
        drag = beginDrag(start.y, start.t);
      }
      if (e.cancelable) e.preventDefault();
      drag.move(touch.clientY, e.timeStamp);
    };
    const onEnd = (e: TouchEvent) => {
      const touch = start && [...e.changedTouches].find((x) => x.identifier === start!.id);
      if (!touch) return;
      drag?.end(touch.clientY, e.timeStamp);
      start = drag = null;
    };
    scroller.addEventListener("touchstart", onStart, { passive: true });
    scroller.addEventListener("touchmove", onMove, { passive: false });
    scroller.addEventListener("touchend", onEnd);
    scroller.addEventListener("touchcancel", onEnd);
    return () => {
      scroller.removeEventListener("touchstart", onStart);
      scroller.removeEventListener("touchmove", onMove);
      scroller.removeEventListener("touchend", onEnd);
      scroller.removeEventListener("touchcancel", onEnd);
    };
    // Listeners are attached once per layout mode; handlers read detent/layout at event time.
  }, [wide]);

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
