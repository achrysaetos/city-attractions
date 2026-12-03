"""Per-place content for the card: why-go line, local name, practical facts, photo credit."""
import hashlib, json, re, urllib.parse
from pathlib import Path

import commons, stations, text, wikipedia, wikivoyage
from wikidata import class_labels

ROOT = Path(__file__).parent
CJK = re.compile(r"[぀-ヿ㐀-鿿]")
LOCAL_NAME_KEYS = {
    "zh": ("wd:zh-hans", "wd:zh-cn", "name:zh-Hans", "name", "name:zh", "wd:zh", "voyage_alt"),
    "ja": ("wd:ja", "name:ja", "name", "voyage_alt"),
}
HERITAGE_RANK = [
    (r"world heritage", "UNESCO World Heritage Site"),
    (r"national treasure", "National Treasure"),
    (r"special historic site|special place of scenic beauty", None),
    (r"major historical and cultural site protected at the national level", "National heritage site"),
    (r"important cultural property", "Important Cultural Property"),
    (r"national key buddhist temple", "National key Buddhist temple"),
    (r"historic site|place of scenic beauty|natural monument", None),
    (r"shanghai municipal|cultural heritage site protected at the provincial", "Shanghai heritage site"),
    (r"excellent historical building", "Shanghai historic building"),
    (r"tokyo metropolitan", "Tokyo heritage site"),
    (r"registered tangible cultural property", "Registered Cultural Property"),
    (r".", None),
]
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
        if v and v != name and CJK.search(v):
            return v


def why(p, ctx, names):
    ed = ctx.editorial.get(p.qid or "")
    if ed and ed.get("why"):
        return ed["why"], (_site_name(ed["sources"][0]), ed["sources"][0]) if ed.get("sources") else None
    if p.voyage and p.voyage["content"]:
        line = text.why_line(p.voyage["content"])
        if line:
            return line, ("Wikivoyage", _voyage_url(p.voyage["page"]))
    line, page = _prose_line(p, ctx, names)
    if line:
        return line, ("Wikivoyage", _voyage_url(page))
    title = p.entity["wiki"].get("en") if p.entity else None
    if title and ctx.extracts.get(title):
        lead = text.sentences(_drop_parens(ctx.extracts[title].split("\n")[0]))
        if lead:
            line = text.predicate(lead[0], names)
            if len(line) < 70 and len(lead) > 1 and len(line) + len(lead[1]) < 220:
                line += " " + lead[1]
            return text.clip(line, 220), ("Wikipedia", "https://en.wikipedia.org/wiki/" + title.replace(" ", "_"))
    if p.entity and p.entity["description"]:
        d = p.entity["description"]
        return d[0].upper() + d[1:], None
    return None, None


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
        prev, s = s, re.sub(r"\s*\([^()]*\)", "", s)
    return re.sub(r"\s+([,.;])", r"\1", s)


def _voyage_url(page):
    return "https://en.wikivoyage.org/wiki/" + page.replace(" ", "_")


def hours(p):
    oh = p.osm_tags.get("opening_hours")
    if oh:
        return humanize_hours(oh)
    if p.voyage and p.voyage.get("hours"):
        h = re.sub(r"\b0(\d):", r"\1:", p.voyage["hours"])
        return text.clip(re.sub(r"(?<=\d)\s*(?:-|to)\s*(?=\d)", "–", h), 80)


def listing_year(p, ed):
    """Year a Wikivoyage listing's hours or price were last edited, when the card shows them unchecked."""
    if not (p.voyage and p.voyage.get("lastedit")) or (ed.get("hours") and ed.get("fee")):
        return None
    if p.osm_tags.get("opening_hours") and p.osm_tags.get("fee"):
        return None
    if not (p.voyage.get("hours") or p.voyage.get("price")):
        return None
    return p.voyage["lastedit"][:4]


def humanize_hours(oh):
    oh = oh.strip()
    if oh in ("24/7", "Mo-Su 00:00-24:00", "00:00-24:00"):
        return "Open 24 hours"
    s = re.sub(r"\b(Mo|Tu|We|Th|Fr|Sa|Su)\b", lambda m: DAYS[m.group(1)], oh)
    s = re.sub(r"\bMon-Sun\b", "Daily", s)
    s = re.sub(r"\b0(\d):", r"\1:", s)
    s = re.sub(r"(?<=\d)-(?=\d)", "–", s)
    s = re.sub(r"(?<=[a-z])-(?=[A-Z])", "–", s)
    s = re.sub(r"\boff\b|\bclosed\b", "closed", s)
    s = s.replace("PH", "holidays").replace(";", ",")
    return text.clip(s, 80)


def fee(p):
    t = p.osm_tags
    if t.get("fee") == "no":
        return "Free"
    if t.get("charge"):
        return t["charge"].replace("元", " yuan") if not t["charge"].startswith("¥") else t["charge"]
    price = p.voyage.get("price") if p.voyage else None
    if price:
        if re.fullmatch(r"(?i)(free|none|no charge|free of charge|free admission)\.?", price):
            return "Free"
        return text.clip(price, 80)
    if t.get("fee") == "yes":
        return "Admission charged"


def website(p):
    for url in ((p.entity or {}).get("website"), p.osm_tags.get("website"), p.osm_tags.get("contact:website"),
                p.voyage and p.voyage.get("url")):
        if url and re.match(r"https?://", url):
            return url


def heritage(p, ctx):
    labels = [ctx.heritage_labels.get(q, "").lower() for q in (p.entity or {}).get("heritage", [])]
    for pattern, display in HERITAGE_RANK:
        for l in labels:
            if l and re.search(pattern, l):
                return display or l[0].upper() + l[1:]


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
        photo = {**photo, "src": thumb_url(file)}
    station = stations.nearest(ctx.stations, *p.coord())
    if station and station["name"].isupper():
        station = {**station, "name": station["name"].title()}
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
        "hours": ed.get("hours") or hours(p),
        "fee": ed.get("fee") or fee(p),
        "asOf": listing_year(p, ed),
        "web": website(p),
        "station": station,
        "heritage": heritage(p, ctx),
        "since": ed.get("since") or since(p),
        "best": ed.get("best"),
        "visit": ed.get("visit"),
        "tip": ed.get("tip"),
    }
    return {k: v for k, v in out.items() if v is not None or k in ("local", "why", "img")}
