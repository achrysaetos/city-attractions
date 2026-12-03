import { Fragment } from "preact";
import { useMemo } from "preact/hooks";
import { CATEGORIES, CATEGORY_KEYS } from "../domain.ts";
import { isPressed, NO_FILTERS, toggleCategory, toggleGems } from "../filters.ts";
import * as S from "../state.ts";
import { GemMark, Icon, PinDisc } from "./icons.tsx";

/** Category chips with the map's own glyphs. Counts follow the active filters; a chip's count is
 *  what pressing it would show. */
export function Chips() {
  const f = S.filters.value;
  const c = S.chipCounts.value;
  const data = S.data.value;
  const order = useMemo(() => {
    if (!data) return CATEGORY_KEYS;
    const total = Object.fromEntries(CATEGORY_KEYS.map((k) => [k, data.places.filter((p) => p.cat === k).length]));
    return [...CATEGORY_KEYS].sort((a, b) => total[b]! - total[a]!);
  }, [data]);
  const loading = !data;
  const lastPressed = [...order].reverse().find((k) => isPressed(f, k)) ?? null;

  return (
    <nav class="chips" aria-label="Filters" aria-busy={loading}>
      <div class="chip-row" role="group" aria-label="Filter places">
        <button type="button" class="chip chip-gem" aria-pressed={f.gemsOnly} disabled={loading} onClick={() => S.setFilters(toggleGems)}>
          <span class="chip-face">
            <GemMark size={16} /> Hidden gems {!loading && <Count n={c.gems} />}
          </span>
        </button>
        {f.gemsOnly && lastPressed === null && <Reset />}
        {order.map((k) => {
          const cat = CATEGORIES[k];
          const n = c.byCat[k];
          return (
            <Fragment key={k}>
              <button type="button" class="chip" aria-pressed={isPressed(f, k)} disabled={loading} onClick={() => S.setFilters((x) => toggleCategory(x, k))}>
                <span class="chip-face">
                  <PinDisc glyph={cat.glyph} color={cat.color} size={20} /> {cat.short} {!loading && <Count n={n} />}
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

/** Sits right after the last pressed chip, so clearing never pushes the pressed chips off-screen. */
function Reset() {
  return (
    <button type="button" class="chip chip-reset" aria-label="Clear filters" onClick={() => S.setFilters(() => NO_FILTERS)}>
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
