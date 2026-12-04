"""Evidence packs for judging what a visitor can do at each place (GUIDE.md).

    python3 experience/evidence.py <places.json> <out.json>

For every place: the English and local-language Wikipedia article text, and for well-ranked places the
official site's own words. Judges must quote a pack verbatim for every `do` item (check.py verifies it),
so the judgment rests on sources rather than memory.
"""
import html, json, re, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from http_cache import fetch_json  # noqa: E402
from text import plain  # noqa: E402

PREFIX = {"tokyo": "Tokyo", "kyoto": "Kyoto", "shanghai": "Shanghai"}
LOCAL = {"tokyo": "ja", "kyoto": "ja", "shanghai": "zh"}
WIKI_CHARS = {"en": 20000, "ja": 12000, "zh": 12000}
SITE_RANK = 500
SITE_CHARS = 2500


def sitelinks(qids, lang):
    out = {}
    qids = sorted(q for q in qids if re.fullmatch(r"Q\d+", q))
    for i in range(0, len(qids), 50):
        data = fetch_json("https://www.wikidata.org/w/api.php", {
            "action": "wbgetentities", "ids": "|".join(qids[i:i + 50]), "props": "sitelinks|claims",
            "sitefilter": f"enwiki|{lang}wiki", "format": "json"})
        for q, e in (data or {}).get("entities", {}).items():
            links = {k[:-4]: v["title"] for k, v in e.get("sitelinks", {}).items()}
            site = [c["mainsnak"].get("datavalue", {}).get("value") for c in e.get("claims", {}).get("P856", [])]
            out[q] = {"wiki": links, "site": next((s for s in site if isinstance(s, str)), None)}
    return out


TAIL = re.compile(r"\n==+ *(See also|References|External links|Notes|Further reading|Sources|Gallery|脚注|出典|参考文献|関連項目|外部リンク|"
                  r"参考资料|参考文献|参见|外部链接|注释|相关条目) *==+.*", re.S)


def articles(lang, titles):
    """Plain article text per title, 50 titles a request (wikitext through text.plain, so quotes match it)."""
    out = {}
    titles = sorted(set(titles))
    for i in range(0, len(titles), 50):
        data = fetch_json(f"https://{lang}.wikipedia.org/w/api.php", {
            "action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main", "redirects": 1,
            "titles": "|".join(titles[i:i + 50]), "format": "json", "formatversion": 2})
        q = (data or {}).get("query", {})
        back = {n["to"]: n["from"] for n in q.get("normalized", []) + q.get("redirects", [])}
        for page in q.get("pages", []):
            revs = page.get("revisions")
            if not revs:
                continue
            raw = TAIL.sub("", revs[0]["slots"]["main"].get("content", ""))
            raw = re.sub(r"\{\|.*?\n\|\}", "", raw, flags=re.S)  # tables
            raw = re.sub(r"(?m)^=+\s*(.*?)\s*=+\s*$", r"\n\1:", raw)
            title = page["title"]
            while title in back and back[title] != title:
                title = back.pop(title)
            out[title] = plain(raw)[:WIKI_CHARS[lang]]
    return out


def site_text(url):
    """A site's visible text. One plain attempt: a site that throttles or stalls is skipped, not waited on."""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (city-attractions evidence)"})
        with urllib.request.urlopen(req, timeout=15) as r:
            raw = r.read(2_000_000).decode(r.headers.get_content_charset() or "utf-8", "replace")
    except Exception:
        return ""
    if not raw:
        return ""
    raw = re.sub(r"(?is)<(script|style|noscript|svg)[^>]*>.*?</\1>", " ", raw)
    text = html.unescape(re.sub(r"<[^>]+>", " ", raw))
    return re.sub(r"\s+", " ", text).strip()[:SITE_CHARS]


def _key(name):
    return re.sub(r"[\s\W_]+", "", (name or "").lower())


def voyage_pages(prefix, places):
    """Wikivoyage's see/do listings and prose for each place, matched by Wikidata ID or name."""
    import wikivoyage
    by_qid, by_name = {}, {}
    for v in wikivoyage.fetch_listings(prefix):
        text = " ".join(x for x in (v["content"], v["hours"] and f"Hours: {v['hours']}", v["price"] and f"Price: {v['price']}") if x)
        if not text:
            continue
        url = "https://en.wikivoyage.org/wiki/" + v["page"].replace(" ", "_")
        if v["wikidata"]:
            by_qid.setdefault(v["wikidata"], {})[url] = text
        for n in (v["name"], v["alt"]):
            if _key(n):
                by_name.setdefault(_key(n), {})[url] = text
    for b in wikivoyage.prose_blurbs(prefix):
        if not _key(b["name"]):
            continue
        by_name.setdefault(_key(b["name"]), {}).setdefault("https://en.wikivoyage.org/wiki/" + b["page"].replace(" ", "_"), b["text"])
    out = {}
    for p in places:
        pages = dict(by_qid.get(p["id"], {}))
        for n in [p["name"], *(p.get("aka") or [])]:
            for url, text in by_name.get(_key(n), {}).items() if _key(n) else ():
                pages.setdefault(url, text)
        if pages:
            out[p["id"]] = pages
    return out


def main(src, dst):
    doc = json.loads(Path(src).read_text())
    city, places = doc["city"], doc["places"]
    lang = LOCAL[city]
    links = sitelinks([p["id"] for p in places], lang)
    urllib.request.socket.setdefaulttimeout(20)

    texts = {l: articles(l, [m["wiki"][l] for m in links.values() if l in m["wiki"]]) for l in ("en", lang)}

    def pack(p):
        meta = links.get(p["id"], {"wiki": {}, "site": None})
        out = {"id": p["id"], "pages": {}}
        for l in ("en", lang):
            t = meta["wiki"].get(l)
            if t and texts[l].get(t):
                out["pages"][f"https://{l}.wikipedia.org/wiki/{t.replace(' ', '_')}"] = texts[l][t]
        site = p.get("web") or meta["site"]
        if site and p["rank"] <= SITE_RANK:
            text = site_text(site)
            if len(text) > 200:
                out["pages"][site] = text
        return out

    with ThreadPoolExecutor(6) as ex:
        packs = list(ex.map(pack, places))
    voyage = voyage_pages(PREFIX[city], places)
    for p in packs:
        p["pages"].update(voyage.get(p["id"], {}))
    Path(dst).write_text(json.dumps({p["id"]: p["pages"] for p in packs}, ensure_ascii=False))
    print(f"{city}: {sum(bool(p['pages']) for p in packs)}/{len(packs)} places with evidence", file=sys.stderr)


if __name__ == "__main__":
    main(*sys.argv[1:3])
