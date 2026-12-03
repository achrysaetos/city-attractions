# Editorial overlay

`<city>.json` maps a Wikidata ID to hand-checked card text for the most visited places. The pipeline uses it in place of the text it extracts from the sources, and leaves every other place to the extracted text.

```json
{ "Q1144403": { "why": "…", "best": "…", "visit": "…", "tip": "…", "sources": ["https://…"] } }
```

Every field is optional. Omit a field rather than guess.

## Fields

- `why`: why a traveler should go, in one or two sentences and at most 200 characters. Lead with what makes this place worth the trip, not with what kind of place it is. Concrete beats superlative: "Tokyo's oldest temple, entered through the giant red lantern of the Thunder Gate" beats "a famous and beautiful temple".
- `best`: when to go, at most 80 characters. A season, time of day or day of week, with the reason: "Early morning, before the tour groups", "Late March to early April, for cherry blossoms". Omit it when no time is better than another.
- `visit`: time to allow on site, excluding travel: "30 min", "1–2 hours", "Half a day", "Full day".
- `tip`: one practical thing a first-time visitor would want to know, at most 120 characters: a closing day, a booking requirement, the best entrance. Omit it when there is nothing beyond the hours and fee already on the card.
- `hours`, `fee`, `since`: replace the extracted opening hours, admission or year when a current source (2024 or later) shows it is wrong or missing. Keep each under 80 characters.
- `web`: replace the extracted website when it is dead or wrong; an empty string removes it.
- `skip`: the reason a place is not something visitors go to (a district, an office tower, a closed museum). The pipeline uses no other field of a skipped entry.
- `sources`: the pages that support the facts in `why`, `best` and `tip`.

## Rules

1. Every factual claim (dates, sizes, records, rankings, closing days, bookings) must be supported by the place's source bundle (Wikivoyage, Wikipedia, Wikidata, OSM) or by a page listed in `sources`. No claim that might have changed since 2024 without a source dated 2024 or later.
2. Judgment is allowed in `best` and `visit` where the sources are silent, but it must be the kind a seasoned local guide would give without hesitation. When unsure, omit.
3. Plain English, no marketing words (stunning, must-see, breathtaking, hidden gem), no exclamation marks, no second person in `why`.
4. Never repeat the name or the category at the start of `why`.
