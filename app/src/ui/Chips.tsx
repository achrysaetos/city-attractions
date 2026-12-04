import { Fragment } from "preact";
import { useMemo } from "preact/hooks";
import { CATEGORIES, CATEGORY_KEYS } from "../domain.ts";
import { isPressed, NO_FILTERS, toggleCategory, toggleGems } from "../filters.ts";
import * as S from "../state.ts";
import { tick } from "./haptics.ts";
import { GemMark, Icon, KIND_COLOR, PinDisc } from "./icons.tsx";

/** Category chips with the map's own glyphs. Counts follow the active filters; a chip's count is
 *  what pressing it would show. */
export function Chips() {
  const f = S.filters.value;
  const c = S.chipCounts.value;
  const data = S.data.value;
  const order = useMemo(() => {
    if (!data) return CATEGORY_KEYS;
    const total = Object.fromEntries(CATEGORY_KEYS.map((k) => [k, data.places.filter((p) => p.cat === k).length]));
    // A kind the city has none of (food, where no food list is written yet) gets no chip.
    return CATEGORY_KEYS.filter((k) => total[k]! > 0).sort((a, b) => total[b]! - total[a]!);
  }, [data]);
  const loading = !data;
  const lastPressed = [...order].reverse().find((k) => isPressed(f, k)) ?? null;

  return (
    <nav class="chips" aria-label="Filters" aria-busy={loading}>
      <div class="chip-row" role="toolbar" aria-label="Filter places" onKeyDown={rove} onFocusIn={settle}>
        <button type="button" class="chip chip-gem" tabIndex={0} aria-pressed={f.gemsOnly} disabled={loading} onClick={() => (tick(), S.setFilters(toggleGems))}>
          <span class="chip-face">
            <GemMark size={16} /> Hidden gems {!loading && <Count n={c.gems} />}
          </span>
        </button>
        <button type="button" class="chip chip-open" tabIndex={-1} aria-pressed={f.closed !== null} disabled={loading} onClick={S.toggleOpenNow}>
          <span class="chip-face">
            <Icon name="clock" size={16} /> Open now
          </span>
        </button>
        {(f.gemsOnly || f.closed !== null) && lastPressed === null && <Reset />}
        {order.map((k) => {
          const cat = CATEGORIES[k];
          const n = c.byCat[k];
          return (
            <Fragment key={k}>
              <button type="button" class="chip" tabIndex={-1} aria-pressed={isPressed(f, k)} disabled={loading} onClick={() => (tick(), S.setFilters((x) => toggleCategory(x, k)))}>
                <span class="chip-face">
                  <PinDisc glyph={cat.glyph} color={KIND_COLOR} size={20} /> {cat.short} {!loading && <Count n={n} />}
                </span>
              </button>
              {k === lastPressed && <Reset />}
            </Fragment>
          );
        })}
      </div>
    </nav>
  );
}

/** One tab stop for the whole row, arrows between chips, as a toolbar should: otherwise a keyboard
 *  user tabs through every category to reach the list. */
function chips(row: Element): HTMLButtonElement[] {
  return [...row.querySelectorAll<HTMLButtonElement>("button.chip:not(:disabled)")];
}

function settle(e: FocusEvent) {
  const row = e.currentTarget as HTMLElement;
  for (const b of chips(row)) b.tabIndex = b === e.target ? 0 : -1;
}

function rove(e: KeyboardEvent) {
  const row = e.currentTarget as HTMLElement;
  const all = chips(row);
  const i = all.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0) return;
  const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : null;
  if (next === null) return;
  e.preventDefault();
  all[Math.max(0, Math.min(all.length - 1, next))]!.focus();
}

/** Sits right after the last pressed chip, so clearing never pushes the pressed chips off-screen. */
function Reset() {
  return (
    <button type="button" class="chip chip-reset" tabIndex={-1} aria-label="Clear filters" onClick={() => S.setFilters((f) => ({ ...NO_FILTERS, only: f.only }))}>
      <span class="chip-face">
        <Icon name="close" size={16} />
      </span>
    </button>
  );
}

function Count({ n }: { n: number }) {
  return (
    <span class="count">
      {n.toLocaleString()}
      <span class="sr-only"> places</span>
    </span>
  );
}
