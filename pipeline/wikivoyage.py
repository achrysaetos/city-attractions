import re
from urllib.parse import quote
from http_cache import fetch, fetch_json
from text import plain

API = "https://en.wikivoyage.org/w/api.php"
LISTING = re.compile(r"\{\{\s*(see|do|listing)\s*\|", re.I)
HEADING = re.compile(r"^(={2,4})\s*([^=\n]+?)\s*={2,4}\s*$", re.M)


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


clean = plain


def page_texts(prefix):
    for title in district_titles(prefix):
        raw = fetch(f"https://en.wikivoyage.org/w/index.php?title={quote(title.replace(' ', '_'))}&action=raw")
        if raw:
            yield title, raw


def fetch_listings(prefix):
    out = []
    for title, raw in page_texts(prefix):
        heads = [(h.start(), plain(h.group(2)) if len(h.group(1)) > 2 else None) for h in HEADING.finditer(raw)]
        for m in LISTING.finditer(raw):
            tpl, _ = split_template(raw, m.start())
            # The sub-heading a listing sits under: "Sensō-ji" heads the listings for its gates and halls.
            section = next((h for at, h in reversed(heads) if at < m.start()), None)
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
                "content": clean(f.get("content", "")),
                "hours": clean(f.get("hours", "")) or None,
                "price": clean(f.get("price", "")) or None,
                "url": f.get("url") or None,
                "image": f.get("image") or None,
                "lastedit": f.get("lastedit") or None,
                "page": title,
                "section": section,
            })
    return out


BOLD = re.compile(r"'''(.+?)'''")
SKIP_SECTIONS = re.compile(r"^(get in|get around|eat|drink|sleep|buy|connect|stay safe|cope|go next|talk|climate)", re.I)


def prose_blurbs(prefix):
    """Places the guide describes in running prose rather than a listing: [{name, text, page}]."""
    out = []
    for title, raw in page_texts(prefix):
        raw = re.sub(r"<!--.*?-->", "", raw, flags=re.S)
        for m in list(LISTING.finditer(raw))[::-1]:
            _, end = split_template(raw, m.start())
            raw = raw[:m.start()] + raw[end:]
        section, heading = "", None
        for line in raw.split("\n"):
            h = re.match(r"^(=+)\s*(.+?)\s*=+\s*$", line)
            if h:
                if len(h.group(1)) == 2:
                    section = h.group(2)
                heading = plain(h.group(2)) if len(h.group(1)) >= 3 else None
                continue
            if SKIP_SECTIONS.match(section) or not line.strip() or line[0] in "*#{|:;!<[":
                continue
            names = [plain(b) for b in BOLD.findall(line)]
            if heading:
                names.append(heading); heading = None
            for name in dict.fromkeys(n for n in names if 2 <= len(n) <= 60):
                out.append({"name": name, "text": plain(line), "page": title})
    return out
