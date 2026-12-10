"""Per-place content for the card: why-go line, local name, practical facts, photo credit."""
import hashlib, json, re, urllib.parse
from pathlib import Path

import commons, facts, stations, text, wikipedia, wikivoyage
from wikidata import class_labels

ROOT = Path(__file__).parent
CJK = re.compile(r"[぀-ヿ㐀-鿿]")
LOCAL_NAME_KEYS = {
    "zh": ("wd:zh-hans", "wd:zh-cn", "name:zh-Hans", "name", "name:zh", "wd:zh", "voyage_alt"),
    "ja": ("wd:ja", "name:ja", "name", "voyage_alt"),
}
# Best designation first. Wikidata's labels are lowercase and often say "of Japan" where the city already does.
HERITAGE_RANK = [
    (r"world heritage", "UNESCO World Heritage Site"),
    (r"national treasure", "National Treasure"),
    (r"special historic site", "Special Historic Site"),
    (r"special place of scenic beauty", "Special Place of Scenic Beauty"),
    (r"major historical and cultural site protected at the national level", "National heritage site"),
    (r"important preservation district", "Preserved historic district"),
    (r"important cultural property", "Important Cultural Property"),
    (r"national key buddhist temple", "National key Buddhist temple"),
    (r"special natural monument", "Special Natural Monument"),
    (r"^historic site of japan|^national historic(al)? (site|landmark)", "Historic Site"),
    (r"^place of scenic beauty", "Place of Scenic Beauty"),
    (r"^natural monument", "Natural Monument"),
    (r"ramsar", "Ramsar wetland"),
    (r"war of resistance against japanese aggression", "National war memorial site"),
    (r"shanghai (municipal|cultural relics)|cultural heritage site protected at the provincial", "Shanghai heritage site"),
    (r"(excellent|outstanding) historical building", "Shanghai historic building"),
    (r"tokyo metropolitan|historic sites of tokyo", "Tokyo heritage site"),
    (r"prefectural historic site", "Prefectural Historic Site"),
    (r"jsce civil engineering heritage", "Civil Engineering Heritage"),
    (r"japan heritage", "Japan Heritage"),
    (r"registered tangible cultural property|^cultural property of japan|tangible cultural property of japan",
     "Registered Cultural Property"),
    (r"registered (tangible folk cultural property|monument)|^monument of japan", "Registered Monument"),
    (r"important landscape structure", "Important Landscape Structure"),
    (r"municipal (historic site|natural monument)|municipal government designated", "Local heritage site"),
    (r"maisons des illustres", "Maison des Illustres"),
]
ORDINAL = {"1": "1st", "2": "2nd", "3": "3rd", "4": "4th", "5": "5th", "-1": "last"}
DAYS = {"Mo": "Mon", "Tu": "Tue", "We": "Wed", "Th": "Thu", "Fr": "Fri", "Sa": "Sat", "Su": "Sun"}


class Context:
    def __init__(self, city, places):
        self.lang = city["local_lang"]
        self.stations = stations.fetch_stations(city)
        self.blurbs = {}
        for b in wikivoyage.prose_blurbs(city["wikivoyage_prefix"]):
            self.blurbs.setdefault(_key(b["name"]), []).append(b)
        titles = [p.entity["wiki"]["en"] for p in places if p.entity and "en" in p.entity["wiki"]]
        self.extracts = wikipedia.lead_extracts(titles)
        self.photos = commons.photo_info([f for p in places if (f := photo_file(p))])
        heritage = {q for p in places if p.entity for q in p.entity["heritage"]}
        self.heritage_labels = class_labels(list(heritage))
        path = ROOT / "editorial" / f"{city['slug']}.json"
        self.editorial = json.loads(path.read_text()) if path.exists() else {}
        self.slug = city["slug"]
        self.sources = {}

    def save_sources(self):
        """Every text the card draws on, per place, for writing and checking the editorial overlay."""
        path = ROOT / ".cache" / f"sources-{self.slug}.json"
        path.write_text(json.dumps(self.sources, ensure_ascii=False, indent=1))


def _key(name):
    return re.sub(r"[\s\W_]+", "", (name or "").lower())


def photo_file(p):
    if p.research and p.research.get("img"):
        return p.research["img"]
    if p.entity and p.entity["image"]:
        return p.entity["image"]
    t = p.osm_tags.get("wikimedia_commons", "")
    if t.startswith("File:"):
        return t[5:]
    if p.voyage and p.voyage.get("image"):
        return p.voyage["image"]


def thumb_url(file, width=500):
    """Direct upload.wikimedia.org thumbnail; Special:FilePath redirects are blocked by Chromium's ORB."""
    name = file.replace(" ", "_")
    md5 = hashlib.md5(name.encode()).hexdigest()
    path = f"{md5[0]}/{md5[:2]}/{urllib.parse.quote(name)}"
    thumb = f"{width}px-{urllib.parse.quote(name)}" + (".png" if name.lower().endswith((".svg", ".tif", ".tiff")) else "")
    return f"https://upload.wikimedia.org/wikipedia/commons/thumb/{path}/{thumb}"


def local_name(p, lang, name):
    for k in LOCAL_NAME_KEYS.get(lang, (f"wd:{lang}", f"name:{lang}", "name")):
        v = (p.names.get(k) or "").split(";")[0].strip()
        if k == "voyage_alt":
            v = next((seg.strip() for seg in re.split(r"[,;(（]", v) if CJK.search(seg)), "")
            v = re.sub(r"(\s+[A-Za-z\u00c0-\u024f\u1e00-\u1eff'’.-]+)+$", "", v)
        if v and v != name and CJK.search(v):
            return v


def why(p, ctx, names):
    ed = ctx.editorial.get(p.qid or "")
    if ed and ed.get("why"):
        return ed["why"], (_site_name(ed["sources"][0]), ed["sources"][0]) if ed.get("sources") else None
    if p.voyage and p.voyage["content"]:
        line = text.why_line(p.voyage["content"])
        if line:
            return text.predicate(line, names), ("Wikivoyage", _voyage_url(p.voyage["page"]))
    line, page = _prose_line(p, ctx, names)
    if line:
        return line, ("Wikivoyage", _voyage_url(page))
    title = p.entity["wiki"].get("en") if p.entity else None
    if title and ctx.extracts.get(title):
        intro = re.sub(r"\s*\[[a-z]{2,3}\]", "", ctx.extracts[title].split("\n")[0])
        lead = text.sentences(_drop_parens(intro))
        keys = [_key(n) for n in names if len(_key(n)) >= 4]
        if lead and (text.predicate(lead[0], names) != lead[0] or any(k in _key(lead[0]) for k in keys)):
            line = text.predicate(lead[0], names)
            if len(line) < 70 and len(lead) > 1 and len(line) + len(lead[1]) < 220:
                line += " " + lead[1]
            return text.clip(line, 220), ("Wikipedia", "https://en.wikipedia.org/wiki/" + title.replace(" ", "_"))
    if p.entity and p.entity["description"] and not _generic(p.entity["description"]):
        d = re.sub(r"\s+in\s+[^,]+(?:,\s*[^,]+)*,\s*(?:Japan|China)$", "", p.entity["description"])
        return d[0].upper() + d[1:], None
    return None, None


def _generic(description):
    """'Shinto shrine in Tokyo, Japan' repeats the category and the city the card already shows."""
    head = re.split(r"\s+in\s+", description, maxsplit=1)[0]
    return len(head.split()) <= 3 and not re.search(r"\d", head)


def _site_name(url):
    host = re.sub(r"^https?://(www\.)?|/.*$", "", url)
    return {"en.wikivoyage.org": "Wikivoyage", "en.wikipedia.org": "Wikipedia"}.get(host, host)


def _prose_line(p, ctx, names):
    keys = {_key(n) for n in names if len(_key(n)) >= 3}
    best = None
    for k in keys:
        for b in ctx.blurbs.get(k, []):
            for i, s in enumerate(text.sentences(_drop_parens(b["text"]))):
                pred = text.predicate(s, names)
                if pred == s:
                    continue
                cand = text.why_line(pred)
                if cand and (best is None or i < best[0]):
                    best = (i, cand, b["page"])
    return (best[1], best[2]) if best else (None, None)


def _drop_parens(s):
    prev = None
    while prev != s:
        prev, s = s, re.sub(r"\s*\([^()]*\)(?=(\w)?)", lambda m: " " if m.group(1) else "", s)
    return re.sub(r" {2,}", " ", re.sub(r"\s+([,.;])", r"\1", s))


def _voyage_url(page):
    return "https://en.wikivoyage.org/wiki/" + page.replace(" ", "_")


def hours(p):
    """(text, from_listing): OSM opening_hours when it reads cleanly, else the Wikivoyage listing."""
    oh = humanize_hours(p.osm_tags.get("opening_hours", ""))
    listing = p.voyage and p.voyage.get("hours")
    if oh and not (listing and re.search(r"[\[\]\"]|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b", oh)):
        return oh, False
    listing = listing and _lead_clauses(listing, _schedule_like)
    if listing:
        h = re.sub(r"\b0(\d):", r"\1:", listing)
        return text.clip(re.sub(r"(?<=\d)\s*(?:-|to)\s*(?=\d)", "–", h), 80), True
    return oh, False


DAY = r"(?:mon|tue|wed|thu|fri|sat|sun)\w*"
SCHEDULE = re.compile(rf"\d{{1,2}}[:.]\d{{2}}|\d\s*[ap]\.?m\b|24 ?h(?:ou)?rs|all day|always open|\b{DAY}\b", re.I)
ADVICE = re.compile(r"\b(you|your|listed)\b", re.I)


def _lead_clauses(s, keep):
    """The leading sentences of a listing field that pass `keep`: '¥550; peanuts cost extra, but you ...' -> '¥550'."""
    out = []
    for part in re.split(r"(?<=[.;])\s+", s.strip()):
        if not keep(part):
            break
        out.append(part)
    return " ".join(out).rstrip(";. ") or None


def _schedule_like(s):
    """'Daily 8:30–17:00' is a schedule; 'No times are listed, but if you arrive before 8:00 ...' is advice."""
    return bool(SCHEDULE.search(s)) and not ADVICE.search(s)


def humanize_hours(oh):
    oh = oh.strip()
    if not oh:
        return None
    if oh in ("24/7", "Mo-Su 00:00-24:00", "00:00-24:00"):
        return "Open 24 hours"
    s = re.sub(r"\b(Mo|Tu|We|Th|Fr|Sa|Su)\b", lambda m: DAYS[m.group(1)], oh)
    s = re.sub(r"(\w{3})\[([\d,]+)\]", lambda m: " and ".join(ORDINAL.get(n, n) for n in m.group(2).split(",")) + " " + m.group(1), s)
    s = re.sub(r"\bMon-Sun\b", "Daily", s)
    s = re.sub(r"\b0(\d):", r"\1:", s)
    s = re.sub(r"(?<=\d)-(?=\d)", "–", s)
    s = re.sub(r"(?<=[a-z])-(?=[A-Z])", "–", s)
    s = re.sub(r"\boff\b|\bclosed\b", "closed", s)
    s = s.replace("PH", "holidays").replace(";", ",").replace('"', "")
    return text.clip(re.sub(r"\s+", " ", s).strip(" ,"), 80)


def fee(p):
    """(text, from_listing)."""
    t = p.osm_tags
    if t.get("fee") == "no":
        return "Free", False
    if t.get("charge"):
        return (t["charge"].replace("元", " yuan") if not t["charge"].startswith("¥") else t["charge"]), False
    price = p.voyage.get("price") if p.voyage else None
    if price:
        if re.fullmatch(r"(?i)(free|none|no charge|free of charge|free admission)\.?", price):
            return "Free", True
        price = _lead_clauses(price, lambda c: not ADVICE.search(c))
        if price:
            return text.clip(price, 80), True
    if t.get("fee") == "yes":
        return "Admission charged", False
    return None, False


def website(p):
    for url in ((p.entity or {}).get("website"), p.osm_tags.get("website"), p.osm_tags.get("contact:website"),
                p.voyage and p.voyage.get("url")):
        url = (url or "").split(";")[0].strip()
        host = urllib.parse.urlparse(url).hostname or ""
        if re.match(r"https?://", url) and "." in host.strip(".") and not re.search(r"\s", url):
            # "https://www.teamlab.art./jp" carries the DNS root dot, which the card's hostname would show.
            return re.sub(r"^(https?://[^/]+?)\.(?=/|$)", r"\1", url.rstrip("."))


def heritage(p, ctx):
    labels = [ctx.heritage_labels.get(q, "").lower() for q in (p.entity or {}).get("heritage", [])]
    for pattern, display in HERITAGE_RANK:
        for l in labels:
            if l and re.search(pattern, l):
                return display


def since(p):
    s = (p.entity or {}).get("since")
    if not s:
        return None
    year, precision = s
    if year > 2030 or precision < 7:
        return None
    era = " BC" if year < 0 else ""
    year = abs(year)
    if precision == 7:
        c = (year - 1) // 100 + 1
        return f"{c}{'th' if 10 <= c % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(c % 10, 'th')} century{era}"
    if precision == 8:
        return f"{year // 10 * 10}s{era}"
    return f"{year}{era}"


def describe(p, ctx, name):
    names = [name] + [v for v in p.names.values() if v]
    line, src = why(p, ctx, names)
    ed = ctx.editorial.get(p.qid or "", {})
    file = photo_file(p)
    photo = ctx.photos.get(file) if file else None
    if photo:
        photo = {**photo, "src": thumb_url(urllib.parse.unquote(photo["url"].split("File:", 1)[1]))}
    station = stations.nearest(ctx.stations, *p.coord())
    if station and station["name"].isupper():
        station = {**station, "name": station["name"].title()}
    hours_text, hours_listed = (ed["hours"], False) if ed.get("hours") else hours(p)
    fee_text, fee_listed = (ed["fee"], False) if ed.get("fee") else fee(p)
    listed = (p.voyage.get("lastedit") or "")[:4] or None if p.voyage else None
    title = p.entity["wiki"].get("en") if p.entity else None
    ctx.sources[p.qid or name] = {
        "name": name,
        "listing": {k: p.voyage.get(k) for k in ("kind", "content", "hours", "price", "lastedit", "page")} if p.voyage else None,
        "prose": [b["text"] for n in names for b in ctx.blurbs.get(_key(n), [])][:4],
        "wikipedia": ctx.extracts.get(title) if title else None,
        "wikidata": p.entity and {k: p.entity.get(k) for k in ("description", "since", "height", "website")},
        "osm": {k: v for k, v in p.osm_tags.items() if k in ("opening_hours", "fee", "charge", "website", "tourism", "historic")},
    }
    out = {
        "local": local_name(p, ctx.lang, name),
        "why": line,
        "whySrc": {"name": src[0], "url": src[1]} if src else None,
        "img": file if photo else None,
        "photo": photo,
        "hours": facts.tidy_hours(hours_text),
        "hoursAsOf": listed if hours_listed else None,
        "fee": facts.tidy_fee(fee_text),
        "feeAsOf": listed if fee_listed else None,
        "web": ed["web"] or None if "web" in ed else website(p),
        "station": station,
        "heritage": heritage(p, ctx),
        "since": ed.get("since") or since(p),
        "best": ed.get("best"),
        "visit": ed.get("visit"),
        "tip": ed.get("tip"),
    }
    return {k: v for k, v in out.items() if v is not None or k in ("local", "why", "img")}
