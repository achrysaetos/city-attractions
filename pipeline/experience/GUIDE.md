# Experience overlay

Cal's bar for every place: a visitor must be able to *do* or *experience* something meaningful or fun there, not only look at it. `<city>.json` records that judgment per place id, with the concrete things to do that the place card shows.

```json
{ "Q1144403": { "level": "rich", "do": ["Draw an omikuji fortune at the main hall", "Snack down Nakamise-dōri's 89 stalls"], "sources": ["https://…"] } }
```

## Levels

- `rich`: several meaningful or fun things to do beyond looking. Taking part (a workshop, tea ceremony, zazen, a cooking class), eating or drinking as the point (a food market, a food street, a famous teahouse), bathing (onsen, sentō), riding (a boat, ropeway, heritage tram), a real walk or hike with a payoff, rituals open to visitors (incense, fortunes, ema, goshuin stamps), hands-on or interactive exhibits, live performance, play (a theme park, arcade), a park with boating, picnics and seasonal flowers.
- `some`: one or two real things to do. Exploring a substantial museum collection, strolling a garden or temple grounds, riding up an observation deck, browsing a distinctive shopping street.
- `look`: looking is essentially the whole visit and it is over in minutes: a statue, monument, bridge, gate, building exterior, a small shrine with nothing else, a house seen only from outside. Fine as a stop on a walk, not as a destination.
- `none`: nothing a visitor can do. Closed to the public, private, offices, a marker or plaque where something used to stand, a ruin with nothing left to see. The build drops these places.

Food matters a great deal to Cal. A place where eating is part of the experience (a market's stalls, a temple's shōjin-ryōri lunch, a garden teahouse serving matcha and wagashi, a shrine approach famous for a snack, a water town's local dishes) counts that as a real thing to do, and a good food experience on site often lifts `some` to `rich`. When a place has a notable food experience, make it one of the `do` items.

Cal also values places where people congregate or share a purposeful experience: a neighbourhood market, a shrine on its festival or market day, a public bath, a park where locals dance, practise tai chi, play music or picnic under the blossoms, a live-music or sports venue, a temple where people come to pray rather than to look. Joining in counts as doing. Name the specific gathering in `do` ("Join the morning tai chi groups by the lake").

When in doubt between `rich` and `some`, choose `some`. A famous name does not raise the level; what you can do there does.

`look` and `none` lower a place, so they need positive evidence of what the place is (a statue, a plaque, an office building, a house not open to visitors), never just a failed search. A museum, gallery or memorial hall open to visitors is at least `some`; so is a park or garden you can walk into, and a street lined with shops, cafés or food. A place you know too little about stays `some` with an empty `do` list and a `note` saying it is unverified.

## `do`

- Up to three items, each at most 60 characters, most compelling first.
- Start with a verb. Name the specific thing at this place: "Ride a rowboat under the cherry trees on Chidori-ga-fuchi", not "Enjoy the scenery".
- Only things a visitor can do now (checked against a 2024 or later source for anything that can change: workshops, boat rentals, rides, tastings, performances). Add the season or day in brackets when it only happens then: "Watch the cormorant fishing (Jul–Sep)". Yearly events keep their date ("Join the Setsubun bean-throwing (Feb 3)"); one-off dates (an exhibition "to Mar 2027", a workshop on one day) go stale, and `check.py` drops them.
- No marketing words, no exclamation marks, no "Take photos" or "Admire the architecture" (that is looking).
- `look` places get at most one item; `none` places get none.

## `sources`

Pages that support the `do` items: the place's Wikipedia or Wikivoyage article, its official site, or another page found by search. Omit an item rather than guess.

## Effect

`build.py` (`experience_adjust`) drops `none` places and moves the score by level: `rich` up, `look` down. Places without an entry keep their score.
