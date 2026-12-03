import html, re, urllib.parse
from http_cache import fetch_json

API = "https://commons.wikimedia.org/w/api.php"
PAGE = "https://commons.wikimedia.org/wiki/"
MAX_CREDIT = 40

# Free licenses that a credit line plus a link satisfies. GFDL is free but wants its full
# text shipped with the work, and an allowlist drops any license value not seen before.
FREE = re.compile(r"CC BY(-SA)? [\d.]+( [a-z]{2})?|CC0|Public domain|Copyrighted free use|Attribution")
NO_CREDIT = {"Public domain", "CC0", "Copyrighted free use"}

# (pattern, replacement) applied in order to the plain text of one Artist entry.
CREDIT_RULES = [(re.compile(p, re.I), r) for p, r in [
    (r"^This \w+ was (?:taken|made|created) by (.+?) ?\..*$", r"\1"),
    (r"^The original uploader was (.+?) at .*$", r"\1"),
    (r"^No machine-readable author provided\. (.+?) assumed.*$", r"\1"),
    (r" ?(?:This photo was taken|Taken) with .*$", ""),
    (r"https?://\S+", ""),
    (r"\bUnknown author\b|\(Own\)|\"", ""),
    (r"\( ?talk ?(?:· contribs ?)?\)", ""),
    (r"\( ?[\w-]*:?(?:User|利用者):[^)]*\)|\(WT-shared\)", ""),
    (r" (?:at|@) (?:the )?[\w. ]*?(?:wikipedia|wikivoyage|Mapillary)\b.*$", ""),
    # Flickr imports read "Name from City, Country".
    (r"(?: on Flickr\b| from ).*$", ""),
    (r"^(?:photo(?:graph)?(?: credit| taken)?(?: by)?|(?:originally )?uploaded by|uploader|author|by)\b\s*[:;]?\s*", ""),
    (r"(?:\b[a-z]{2,3}:)?\b(?:wikipedia|user|利用者)\s*:\s*", ""),
    (r"~\w+wiki\b", ""),
    (r"\( (.*?) \)", r"(\1)"),
    # Self-references name the uploader, whom Artist does not give us.
    (r"^(?:Own work|myself|unknown|anonymous|投稿者自身|本人|私)$", ""),
    (r"(?<=\w\w)\.$", ""),
]]


def _clean_one(fragment):
    s = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()
    for pat, rep in CREDIT_RULES:
        s = re.sub(r"\s+", " ", pat.sub(rep, s)).strip(" ,;:-")
    return s


def _truncate(s):
    if len(s) > MAX_CREDIT:
        s = re.sub(r" ?[(（][^()（）]*[)）]$", "", s)
    if len(s) <= MAX_CREDIT:
        return s
    head = s[:MAX_CREDIT]
    return (head.rsplit(" ", 1)[0] if " " in head else head).rstrip(" ,;:(-/") + "…"


def _credit(artist):
    # Derivative works list each source as "<li>File.jpg: author</li>"; credit every author.
    names = []
    for item in re.findall(r"<li>(.*?)</li>", artist, re.S) or [artist]:
        item = re.sub(r"^(?:[\s*]*<a [^>]*>[^<]*\.(?:jpe?g|png|tiff?|gif|svg)</a>\s*:\s*)+", "", item, flags=re.I)
        name = _clean_one(re.sub(r"^\s*derivative work\s*:", "", item, flags=re.I))
        if name and name not in names:
            names.append(name)
    return _truncate(", ".join(names)) or None


def _imageinfo(files):
    """Input name -> (imageinfo, final page title) for files that exist."""
    files = sorted(set(files))
    out = {}
    for i in range(0, len(files), 50):
        batch = files[i:i + 50]
        q = fetch_json(API, {
            "action": "query", "format": "json", "formatversion": 2, "redirects": 1,
            "prop": "imageinfo", "iiprop": "extmetadata|size|user",
            "iiextmetadatafilter": "Artist|LicenseShortName|AttributionRequired|Copyrighted|UsageTerms",
            "titles": "|".join("File:" + f for f in batch),
        })["query"]
        normalized = {n["from"]: n["to"] for n in q.get("normalized", [])}
        redirects = {r["from"]: r["to"] for r in q.get("redirects", [])}
        pages = {p["title"]: p for p in q.get("pages", [])}
        for f in batch:
            t = normalized.get("File:" + f, "File:" + f)
            p = pages.get(redirects.get(t, t))
            if p and p.get("imageinfo"):
                out[f] = (p["imageinfo"][0], p["title"])
    return out


def photo_info(files):
    out = {}
    for f, (ii, title) in _imageinfo(files).items():
        meta = {k: v.get("value") for k, v in ii.get("extmetadata", {}).items()}
        lic = meta.get("LicenseShortName") or ""
        if not FREE.fullmatch(lic):
            continue
        by = None
        if lic != "Public domain":
            # An empty or self-referencing Artist means the uploader is the author.
            by = _credit(meta.get("Artist") or "") or _truncate(re.sub(r"~\w+wiki$", "", ii.get("user", "")))
            # Transfer bots (BetacommandBot) upload and get "assumed" as author; they are not one.
            by = None if not by or re.search(r"Bot$", by) else by
        if by is None and lic not in NO_CREDIT:
            continue
        out[f] = {
            "by": by,
            "license": lic,
            "url": PAGE + urllib.parse.quote(title.replace(" ", "_"), safe=":/(),'"),
            "w": ii["width"], "h": ii["height"],
        }
    return out
