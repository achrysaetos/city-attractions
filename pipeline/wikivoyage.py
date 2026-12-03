import html, re, time
from http_cache import fetch, fetch_json

API = "https://en.wikivoyage.org/w/api.php"
LISTING = re.compile(r"\{\{\s*(see|do|listing)\s*\|", re.I)


def district_titles(prefix):
    titles = [prefix]
    params = {"action": "query", "list": "allpages", "apprefix": prefix + "/",
              "apnamespace": 0, "aplimit": 500, "apfilterredir": "nonredirects", "format": "json"}
    data = fetch_json(API, params)
    titles += [p["title"] for p in data["query"]["allpages"]]
    return titles


def split_template(text, start):
    depth, i = 0, start
    while i < len(text):
        if text.startswith("{{", i):
            depth += 1; i += 2; continue
        if text.startswith("}}", i):
            depth -= 1; i += 2
            if depth == 0:
                return text[start:i], i
            continue
        i += 1
    return text[start:], len(text)


def parse_fields(tpl):
    inner = tpl[2:-2]
    parts, depth, buf = [], 0, ""
    for ch_i, ch in enumerate(inner):
        if inner.startswith(("{{", "[["), ch_i): depth += 1
        if inner.startswith(("}}", "]]"), ch_i) and depth: depth -= 1
        if ch == "|" and depth == 0:
            parts.append(buf); buf = ""
        else:
            buf += ch
    parts.append(buf)
    kind = parts[0].strip().lower()
    fields = {}
    for p in parts[1:]:
        if "=" in p:
            k, v = p.split("=", 1)
            fields[k.strip().lower()] = v.strip()
    if kind == "listing":
        kind = fields.get("type", "").lower()
    return kind, fields


FILE_LINK = re.compile(r"\[\[(?:File|Image):[^\[\]]*(?:\[\[[^\[\]]*\]\][^\[\]]*)*\]\]", re.I)


def clean(text):
    text = FILE_LINK.sub("", text)
    text = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", text)
    text = re.sub(r"\[https?://\S+ ([^\]]*)\]", r"\1", text)
    text = re.sub(r"\[https?://\S+\]", "", text)
    while re.search(r"\{\{[^{}]*\}\}", text):
        text = re.sub(r"\{\{[^{}]*\}\}", "", text)
    text = re.sub(r"<br\s*/?>", " ", text)
    text = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->", "", text, flags=re.S)
    text = re.sub(r"</?\w+[^>]*>", "", text)
    text = re.sub(r"'{2,}", "", text)
    text = html.unescape(text).replace("\xa0", " ")
    text = re.sub(r"\s+([,.;:!?])", r"\1", text)
    return re.sub(r"\s+", " ", text).strip()


def trailing_prose(raw, end):
    para = re.split(r"\n\s*\n|\n(?=[*#=:{])", raw[end:].lstrip(" \t\n"), maxsplit=1)[0]
    return "" if para.startswith(("{{", "*", "#", "=", "|", "[[File", "[[Image")) else clean(para)


def description(content, prose):
    return prose if len(content) < 60 and len(prose) > len(content) else content


def page_texts(prefix):
    for title in district_titles(prefix):
        raw = fetch(f"https://en.wikivoyage.org/w/index.php?title={title.replace(' ', '_')}&action=raw")
        if raw:
            yield title, raw


def fetch_listings(prefix):
    out = []
    for title in district_titles(prefix):
        raw = fetch(f"https://en.wikivoyage.org/w/index.php?title={title.replace(' ', '_')}&action=raw")
        time.sleep(0.2)
        if not raw:
            continue
        for m in LISTING.finditer(raw):
            tpl, end = split_template(raw, m.start())
            kind, f = parse_fields(tpl)
            if kind not in ("see", "do") or not f.get("name"):
                continue
            try:
                lat, lon = float(f.get("lat", "")), float(f.get("long", ""))
            except ValueError:
                lat = lon = None
            out.append({
                "name": clean(f["name"]),
                "alt": clean(f.get("alt", "")),
                "kind": kind,
                "lat": lat, "lon": lon,
                "wikidata": f.get("wikidata") or None,
                "wikipedia": f.get("wikipedia") or None,
                "url": f.get("url") or None,
                "hours": clean(f.get("hours", "")) or None,
                "price": clean(f.get("price", "")) or None,
                "content": description(clean(f.get("content", "")), trailing_prose(raw, end)),
                "page": title,
            })
    return out
