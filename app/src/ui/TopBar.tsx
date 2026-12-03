import { useSignalEffect } from "@preact/signals";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { CATEGORIES, TIERS, type Category, type CitySlug, type Place } from "../domain.ts";
import { onlyCategory } from "../filters.ts";
import { formatTrip, distanceM } from "../places.ts";
import { categoryFor, fold, search } from "../search.ts";
import * as S from "../state.ts";
import { GemMark, Icon, KIND_COLOR, PinDisc, PlaceDisc } from "./icons.tsx";

export function TopBar() {
  return (
    <header class="topbar">
      <h1 class="sr-only">Wander · {S.city.value.name}</h1>
      <div class="search-pill">
        <CityMenu />
        <SearchBox />
      </div>
    </header>
  );
}

function CityMenu() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const current = S.city.value;

  useEffect(() => {
    if (!open) return;
    const items = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitemradio]") ?? [])];
    (items.find((i) => i.getAttribute("aria-checked") === "true") ?? items[0])?.focus();
    const away = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener("pointerdown", away, true);
    return () => removeEventListener("pointerdown", away, true);
  }, [open]);

  const choose = (slug: CitySlug) => {
    setOpen(false);
    button.current?.focus();
    S.switchCity(slug);
  };

  const onMenuKey = (e: KeyboardEvent) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitemradio]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => items[(to + items.length) % items.length]?.focus();
    if (e.key === "ArrowDown") move(i + 1);
    else if (e.key === "ArrowUp") move(i - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(items.length - 1);
    else if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
      if (e.key === "Escape") button.current?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div class="city">
      <button
        ref={button}
        type="button"
        class="city-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="city-menu"
        aria-label={`City: ${current.name}. Change city`}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span>{current.name}</span>
        <Icon name="chevron" size={16} />
      </button>
      {open && (
        <ul ref={menu} id="city-menu" role="menu" aria-label="Choose a city" class="city-menu" onKeyDown={onMenuKey}>
          {S.cities.map((c) => (
            <li role="none" key={c.slug}>
              <button type="button" role="menuitemradio" aria-checked={c.slug === current.slug} tabIndex={-1} onClick={() => choose(c.slug)}>
                <span class="city-name">{c.name}</span>
                {c.slug === current.slug && <Icon name="check" size={18} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Option = { kind: "category"; cat: Category; count: number } | { kind: "place"; place: Place };

function SearchBox() {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const index = S.searchIndex.value;
  const counts = S.chipCounts.value;
  const me = S.here.value;

  useSignalEffect(() => {
    void S.route.value.city;
    setQuery("");
    setOpen(false);
  });

  const options = useMemo<Option[]>(() => {
    if (!index) return [];
    const cat = categoryFor(query);
    const places = search(index, query, query.trim() ? 8 : 6).map((place): Option => ({ kind: "place", place }));
    return cat ? [{ kind: "category", cat, count: S.data.peek()?.places.filter((p) => p.cat === cat).length ?? counts.byCat[cat] }, ...places] : places;
  }, [index, query]);

  useEffect(() => setActive(-1), [query, open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener("pointerdown", away, true);
    return () => removeEventListener("pointerdown", away, true);
  }, [open]);

  const pick = (o: Option) => {
    setOpen(false);
    input.current?.blur();
    if (o.kind === "category") {
      setQuery("");
      S.setFilters((f) => onlyCategory({ ...f, gemsOnly: false }, o.cat));
      S.showToast(`Showing ${CATEGORIES[o.cat].label.toLowerCase()} only`);
    } else {
      setQuery(o.place.name);
      S.openPlace(o.place.id, "search");
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) setOpen(true);
      const n = options.length;
      if (n) setActive((a) => (e.key === "ArrowDown" ? (a + 1) % n : a <= 0 ? n - 1 : a - 1));
    } else if (e.key === "Enter") {
      const o = options[active >= 0 ? active : 0];
      if (open && o && (active >= 0 || query.trim())) {
        e.preventDefault();
        pick(o);
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      } else if (query) {
        e.preventDefault();
        e.stopPropagation();
        setQuery("");
      }
    }
  };

  const expanded = open && !!index;
  const q = query.trim();
  const optionId = (i: number) => `search-option-${i}`;
  const placeCount = options.filter((o) => o.kind === "place").length;

  return (
    <div
      class="search"
      ref={root}
      onFocusOut={(e) => {
        if (!root.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <Icon name="search" size={18} />
      <input
        ref={input}
        type="search"
        role="combobox"
        list={undefined}
        aria-label="Search places"
        aria-expanded={expanded}
        aria-controls="search-results"
        aria-autocomplete="list"
        aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
        placeholder={`Search ${S.city.value.name}`}
        autocomplete="off"
        autocapitalize="off"
        spellcheck={false}
        enterkeyhint="search"
        value={query}
        onInput={(e) => {
          setQuery((e.target as HTMLInputElement).value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onKeyDown={onKey}
      />
      {query && (
        <button
          type="button"
          class="clear"
          aria-label="Clear search"
          onClick={() => {
            setQuery("");
            setOpen(true);
            input.current?.focus();
          }}
        >
          <Icon name="close" size={18} />
        </button>
      )}
      <div class="results" hidden={!expanded}>
        {!q && <p class="results-caption">Must-see in {S.city.value.name}</p>}
        <ul id="search-results" role="listbox" aria-label="Search results">
          {options.map((o, i) => (
            <li
              key={o.kind === "place" ? o.place.id : `cat-${o.cat}`}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              class={`result${i === active ? " active" : ""}`}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(o)}
              onPointerMove={() => setActive(i)}
            >
              {o.kind === "category" ? <CategoryRow cat={o.cat} count={o.count} /> : <PlaceRow place={o.place} query={q} meM={me ? distanceM(me, o.place) : null} />}
            </li>
          ))}
        </ul>
        {q && placeCount === 0 && <p class="results-empty">No places match “{q}”. Try another spelling, or the local name.</p>}
      </div>
      <p class="sr-only" role="status" aria-live="polite">
        {expanded && q ? (placeCount ? `${placeCount} result${placeCount === 1 ? "" : "s"}` : "No results") : ""}
      </p>
    </div>
  );
}

function CategoryRow({ cat, count }: { cat: Category; count: number }) {
  const c = CATEGORIES[cat];
  return (
    <>
      <span class="result-icon">
        <PinDisc glyph={c.glyph} color={KIND_COLOR} size={32} />
      </span>
      <span class="result-text">
        <span class="result-name">Show all {c.label.toLowerCase()}</span>
        <span class="result-meta">{count.toLocaleString()} places · filter the map</span>
      </span>
    </>
  );
}

function PlaceRow({ place, query, meM }: { place: Place; query: string; meM: number | null }) {
  return (
    <>
      <span class="result-icon">
        <PlaceDisc place={place} size={32} />
      </span>
      <span class="result-text">
        <span class="result-name">
          <Highlight text={place.name} query={query} />
          {place.local && place.local !== place.name && <span class="result-local" lang={S.city.value.lang}> {place.local}</span>}
        </span>
        <span class="result-meta">
          {CATEGORIES[place.cat].label} · {place.tier === "gem" && <GemMark size={11} />}
          {TIERS[place.tier].label}
          {meM !== null && ` · ${formatTrip(meM)}`}
        </span>
      </span>
    </>
  );
}

/** Bolds the start of each word that a query word is a prefix of, compared accent-folded like search. */
function Highlight({ text, query }: { text: string; query: string }) {
  const words = fold(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length) return <>{text}</>;
  const chars = [...text];
  let folded = "";
  const from: number[] = [];
  chars.forEach((c, i) => {
    for (const f of fold(c)) {
      folded += f;
      from.push(i);
    }
  });
  const bold = new Array<boolean>(chars.length).fill(false);
  const isWord = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
  for (let i = 0; i < folded.length; i++) {
    if (!isWord(folded[i]) || isWord(folded[i - 1])) continue;
    for (const w of words) if (folded.startsWith(w, i)) for (let k = i; k < i + w.length; k++) bold[from[k]!] = true;
  }
  const parts: { text: string; bold: boolean }[] = [];
  chars.forEach((c, i) => {
    const last = parts[parts.length - 1];
    if (last && last.bold === bold[i]) last.text += c;
    else parts.push({ text: c, bold: bold[i]! });
  });
  return <>{parts.map((p, i) => (p.bold ? <b key={i}>{p.text}</b> : p.text))}</>;
}
