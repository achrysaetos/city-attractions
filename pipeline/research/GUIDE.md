# Research guide

Every pin on the map must be a place a well-informed local friend would send a visitor to. This guide is the contract for the research that decides which places those are. One research run covers one area of one city and writes `research/<city>/<area>.json`. The build trusts that file: a place the research skips is not on the map, and a place it adds is.

The traveller cares about two failures equally. Missing a place worth the trip is a failure. Sending them somewhere not worth their time is a failure.

## Inputs

- `research/<city>/_candidates/<area>.json`. These are the places the open-data pipeline found in the area, with its current guess at category, tier and description. Some are excellent and some are noise. Each has an `id` (a Wikidata QID, an OSM id or a `wv:` slug).
- The open web. Read widely and in the local language too. Good sources include Wikivoyage district articles (See, Do, Eat, Buy), the official city and ward or district tourism sites, Japan Guide, Time Out, Lonely Planet, the Michelin Green Guide, Atlas Obscura, specialist food, architecture and art writers, and the local-language Wikipedia articles and lists of sights for the area. For Shanghai, also SmartShanghai, That's Shanghai and the Shanghai municipal culture and tourism pages. For Tokyo, also GO TOKYO, Tokyo Cheapo and Japanese ward tourism pages.

## What to do

1. Judge every candidate. Every candidate `id` appears exactly once in your output, with a verdict.
2. Find what is missing. Work through the area systematically: each neighbourhood, each source above, each kind of place (below). Add every place that earns `essential`, `gem` or `worth` and is not already a candidate. Search the candidates by English and local name before adding, so you do not add a duplicate.
3. Do not open anything under `pipeline/benchmarks/`. It is the independent yardstick the results are scored against.
4. Run `python3 research/check.py <city> <area>` from `pipeline/` and fix everything it reports. Do not stop until it prints `ok`.

## Verdicts

Ask: would a well-informed friend who lives here tell a visitor to go?

- `essential`. On the short list of nearly every good guide to the city (at least three of the major guides above feature it as a top sight). A first-time visitor with four or five days would regret missing it. Most areas have between zero and five. Tokyo examples: Sensō-ji, Meiji Jingū, Shibuya Crossing, the Tokyo National Museum, Tsukiji Outer Market. Shanghai examples: the Bund, Yu Garden, the Shanghai Museum, the Lujiazui skyline and riverside, the Former French Concession.
- `gem`. Less famous, but a friend who knows the city would send a curious visitor out of their way for it. It is distinctive and memorable, and no better version of it sits nearby. At least one knowledgeable source praises it. Obscurity alone does not make a gem. Tokyo examples: Yanaka, the Meguro Parasitological Museum, Gōtoku-ji, Todoroki Valley, Intermediatheque. Shanghai examples: Wukang Road, the Propaganda Poster Art Centre, 1933 Old Millfun, Duolun Road.
- `worth`. A good visit if you are nearby or into the subject. A friend would say "it's good, go if you're in the area". It has real substance: a collection worth an hour, a garden to walk, a street with life, a view.
- `skip`. A friend would not mention it. Give the reason in `skip`, in a few words. Skip these unless a source shows they are a real draw:
  - ordinary neighbourhood parks, playgrounds and sports grounds;
  - minor local shrines, temples and churches with nothing distinctive;
  - office towers, malls, hotels and stations;
  - roads and junctions, unless the street itself is the experience;
  - stadiums, arenas and concert halls that you can only enter for an event;
  - universities, unless the campus is itself a sight;
  - corporate showrooms and small ward or company museums of narrow interest;
  - a part of a larger place that the larger place already covers (a temple's minor gate, a park's pond). A part keeps its own pin when guides recommend it by name and it gives the visitor something of its own: an interior open to visitors, a view, a separate experience. The HSBC Building's banking hall on the Bund and Kaminarimon at Sensō-ji keep pins; a side gate does not;
  - places that are closed, demolished or moved. Cite the source that says so;
  - duplicates. Set `dup` to the `id` of the entry that stays.

Between `essential`, `gem` and `worth`, when unsure choose the lower one. Between `worth` and `skip`, keep the place as `worth` when a knowledgeable source recommends it to visitors: a `worth` pin is small and gives way to better places on a crowded map, while a skipped place is gone. A famous name does not raise the verdict. Page views do not matter.

`gem` is about being less known, not about being second best. A famous place that is not essential is `worth`, however good it is: a major national museum that most guides mention but few call a top sight is `worth`. A place that nearly every guide recommends and that crowds of visitors go to, such as a market street, is `essential` even if it is not grand. Count how many independent guides feature a place, and let that count decide between `essential` and `worth`.

A place belongs to the area it stands in. Do not add places outside your area; the neighbouring area's research covers them.

## Kinds of place to cover

Landmarks and views. Temples, shrines, churches and mosques. Museums and galleries, including small and specialist ones. Gardens, parks and nature, including hikes, rivers and waterfronts. Historic sites, old houses and lanes (hutong-style lanes, lilong and shikumen, Edo-era streets). Architecture. Neighbourhoods to wander, pinned at their heart. Food. Markets, food streets, yokochō, depachika food halls and old eateries that are destinations in their own right. Experiences, such as public baths and onsen, river ferries and heritage trams, theatres with a traditional art form, teamLab-style installations, theme parks, zoos and aquariums. Seasonal places, such as the best cherry-blossom, plum, iris and autumn-leaf spots.

The traveller loves food and places where people gather: markets, food streets, a temple on its fair day, a park where locals dance or play music. Count eating, joining in and taking part as real reasons to go.

## Output

`research/<city>/<area>.json`:

```json
{
  "city": "tokyo",
  "area": "taito",
  "places": [
    {"id": "Q1144403", "verdict": "essential", "name": "Sensō-ji", "local": "浅草寺", "cat": "religious",
     "why": "Tokyo's oldest temple, entered through the giant red lantern of the Thunder Gate and the snack stalls of Nakamise.",
     "do": ["Draw an omikuji fortune at the main hall", "Snack down Nakamise-dōri"],
     "best": "Early morning or after dark, when the crowds thin and the buildings are lit",
     "visit": "1–2 hours", "tip": "The main hall closes at 17:00 but the grounds stay open all night.",
     "sources": ["https://www.japan-guide.com/e/e3001.html", "https://en.wikivoyage.org/wiki/Tokyo/Asakusa"]},
    {"id": "Q11500807", "verdict": "skip", "skip": "Ward office building"},
    {"id": "Q123", "verdict": "skip", "dup": "Q1144403"},
    {"id": null, "qid": "Q11586957", "verdict": "gem", "name": "Kappabashi Dōgu Street", "local": "かっぱ橋道具街",
     "cat": "neighborhood", "lat": 35.7128, "lon": 139.7881, "coords": "https://ja.wikipedia.org/wiki/かっぱ橋道具街",
     "img": "Kappabashi dogu-gai 2019.jpg",
     "why": "Half a mile of shops selling everything a restaurant needs, from knives and lacquerware to the plastic food in the windows.",
     "sources": ["https://www.japan-guide.com/e/e3011.html"]}
  ]
}
```

### Fields

- `id`. The candidate's id, or `null` for a place you add.
- `verdict`. `essential`, `gem`, `worth` or `skip`.
- `skip`. For a skipped place, the reason in a few words. `dup` replaces it for a duplicate.
- `name`. The English name travellers use. `local` is the name in Japanese or Chinese script.
- `cat`. One of `religious`, `museum`, `nature`, `view`, `historic`, `architecture`, `neighborhood`, `food`, `entertainment`. Choose by what the visitor does there: a garden is `nature`, a tower with an observation deck is `view`, a market is `food`, a theme park, zoo, onsen or theatre is `entertainment`.
- `why`. Why a traveller should go, in one or two sentences and at most 200 characters. Lead with what makes it worth the trip, not with what kind of place it is. Concrete beats superlative.
- `do`. Up to three things to do there, each at most 60 characters, each starting with a verb. Only things a visitor can do now.
- `best`, `visit`, `tip`. When to go (at most 80 characters), time to allow on site ("30 min", "1–2 hours", "Half a day"), and one practical tip a first-time visitor would want (at most 120 characters). Omit any you cannot support.
- `hours`, `fee`. Only from a source dated 2024 or later, at most 80 characters each.
- `sources`. The pages that support the verdict and the facts in the text. At least one for every place that is not skipped. A skip for closure needs one too. Never cite a page you did not read.
- For a place you add, include `qid` when a Wikidata item exists for the place itself (not for the company that runs it), and coordinates in `lat` and `lon` with `coords` naming where they came from: the Wikidata item, the Wikipedia article, or an OpenStreetMap element URL. Never put coordinates from a Chinese map service in `lat` and `lon`: Amap, Tencent and Apple or Google inside China use GCJ-02, offset by about 500 m. A GCJ-02 coordinate you read from such a map or from a page that embeds one goes in `gcj` as `[lat, lon]`, with `coords` naming where you read it; the build converts it. Baidu uses a different offset (BD-09): never use Baidu. Never guess. When neither Wikidata nor Photon gives coordinates, do not drop the place: set `geocode` to the name OpenStreetMap most likely knows it by, in the local script ("四新汤圆", "かっぱ橋道具街"), and the build looks it up. It also tries `local` and `name`.
- `img`. Optional. The file name of a Wikimedia Commons photo that shows the place. Only use a file you have confirmed exists.
- A candidate you keep may also correct `name`, `local`, `cat`, `lat` and `lon` (with `coords`) when the candidate's value is wrong.

### Writing rules

- Every factual claim must come from a page in `sources`. Anything that can change (opening hours, fees, closures, things to do) needs a source from 2024 or later.
- Plain English. No marketing words (stunning, must-see, breathtaking, hidden gem, iconic, nestled, vibrant). No exclamation marks. No second person in `why`. Do not start `why` with the place's name.
- When you cannot verify something, leave it out.

### Tools

Fetch pages with your web tools. The Wikipedia and Wikidata APIs are fine to use freely: a Wikidata item's coordinates are claim P625 (`https://www.wikidata.org/wiki/Special:EntityData/Q123.json`). For OpenStreetMap lookups use Photon, `https://photon.komoot.io/api/?q=<name>&lat=<lat>&lon=<lon>&limit=5`, which returns the OSM element and its coordinates. Do not use Nominatim: many research runs share one network address and Nominatim blocks it.
