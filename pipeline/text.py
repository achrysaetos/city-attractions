import html, re

TEMPLATE_TEXT = {
    "lang": lambda a: a[-1] if a else "",
    "cny": lambda a: "¥" + a[0] if a else "",
    "yen": lambda a: "¥" + a[0] if a else "",
    "km": lambda a: a[0] + " km" if a else "",
    "m": lambda a: a[0] + " m" if a else "",
    "m2": lambda a: a[0] + " m²" if a else "",
    "c": lambda a: a[0] + "°C" if a else "",
    "convert": lambda a: f"{a[0]} {a[1]}" if len(a) > 1 else "",
    "marker": lambda a: next((v.split("=", 1)[1] for v in a if v.startswith("name=")), ""),
    "station": lambda a: next((v for v in a if "=" not in v), ""),
}
ABBREV = re.compile(r"\b(?:St|Mt|No|Nos|Ave|Rd|approx|ca|c|e\.g|i\.e|vs|Dr|Jr|Sr|Mr|Mrs|Ms|A\.D|B\.C|U\.S|etc)\.$", re.I)
LOGISTICS = re.compile(
    r"\b(exit|station|subway|metro line|bus(es)?|take the|minutes?'? walk|min walk|walk from|get off|"
    r"admission|tickets?|entrance fee|¥|yuan|rmb|open(s|ing)? (daily|from|at|hours)|closed (on|for|until)|"
    r"renovat\w*|reservations?|book(ing)? ahead|under construction|currently|as of \d{4}|in \d{4}, (it|the)|"
    r"phone|website|e-?mail|address|located (at|on|near)|is (at|on) the \d|costs? ¥?\d|takes (about )?\d+ ?min)\b", re.I)
# "Next to the Confucius Temple." says where, not why.
WHERE_ONLY = re.compile(r"^(?:next to|near|behind|opposite|across from|beside|located|situated)\b", re.I)
IMPERATIVE = re.compile(r"^(?:buy|take|get|go|use|walk|head|turn|exit|pay|ask|bring|check|call|book)\b", re.I)
# A building that is gone: "X was a Muromachi-period castle" -> "Site of a Muromachi-period castle".
LOST = re.compile(r"^an? \b[^.]{0,80}?\b(castle|temple|shrine|palace|fort|fortress|residence|mansion|gate|pagoda|"
                  r"kofun|mound|tomb|monastery|church|prison)\b", re.I)
APPEAL = re.compile(
    r"\b(oldest|largest|biggest|tallest|best|finest|famous|grand\w*|beautiful|stunning|spectacular|"
    r"iconic|symbol|landmark|unique|historic|ancient|traditional|classic|collection|views?|panoram\w*|"
    r"garden|built|founded|dating|houses|home to|dedicated|treasures?|masterpiece|worth|must|popular|"
    r"quiet|peaceful|charming|atmospher\w*|lively|festival|blossoms?|illuminat\w*)\b", re.I)


# Complaints are honest but do not tell a traveler why to go.
NEGATIVE = re.compile(
    r"\b(choked|crowded|overcrowded|overrated|tourist trap|disappoint\w*|underwhelm\w*|not (much|worth)|"
    r"nothing (much|special)|skip (it|this))\b", re.I)
# Verdicts with nothing behind them ("Definitely worth a visit.").
EMPTY = re.compile(r"^(?:definitely |well |certainly |really )?(?:worth (?:a|the) (?:visit|look|trip|detour)|"
                   r"a must(?:-see)?|recommended|highly recommended)\b", re.I)


def _split_args(inner):
    parts, depth, buf = [], 0, ""
    for i, ch in enumerate(inner):
        if inner.startswith(("{{", "[["), i): depth += 1
        if inner.startswith(("}}", "]]"), i) and depth: depth -= 1
        if ch == "|" and depth == 0:
            parts.append(buf.strip()); buf = ""
        else:
            buf += ch
    return parts + [buf.strip()]


def _render_template(m):
    name, *args = _split_args(m.group(1))
    fn = TEMPLATE_TEXT.get(name.strip().lower())
    return fn(args) if fn else ""


def plain(wikitext):
    t = wikitext or ""
    t = re.sub(r"<!--.*?-->", "", t, flags=re.S)
    t = re.sub(r"<ref[^>]*/>|<ref[^>]*>.*?</ref>", "", t, flags=re.S | re.I)
    t = re.sub(r"<br\s*/?>", " ", t, flags=re.I)
    prev = None
    while prev != t:
        prev = t
        t = re.sub(r"\[\[(?:File|Image):(?:[^\[\]]|\[\[[^\]]*\]\])*\]\]", "", t, flags=re.I)
        t = re.sub(r"\{\{((?:[^{}])*)\}\}", _render_template, t)
    t = re.sub(r"\[\[(?::?[a-z-]{1,12}:)?(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", t)
    t = re.sub(r"\[(?:https?:)?//\S+\s+([^\]]*)\]", r"\1", t)
    t = re.sub(r"\[(?:https?:)?//\S+\]", "", t)
    t = re.sub(r"'{2,}", "", t)
    t = re.sub(r"<[^>]+>", "", t)
    t = html.unescape(t)
    t = re.sub(r"\(\s*[,;]?\s*\)", "", t)
    t = re.sub(r"[ \t\n\r]+([,.;:!?])", r"\1", t)
    return re.sub(r"[ \t\n\r]+", " ", t).strip()


def sentences(text):
    out, buf = [], ""
    for piece in re.split(r"(?<=[.!?])\s+", text or ""):
        buf = f"{buf} {piece}".strip()
        if ABBREV.search(piece) or re.search(r"\b[A-Z]\.$", piece):
            continue
        out.append(buf); buf = ""
    return out + ([buf] if buf else [])


def _sentence_score(s, i):
    words = len(s.split())
    score = -0.6 * i
    score += 1.2 * min(2, len(APPEAL.findall(s)))
    score -= 2.5 * len(LOGISTICS.findall(s))
    if words < 5 or words > 45: score -= 1.5
    if words < 7 and EMPTY.match(s): score -= 4
    if words < 12 and WHERE_ONLY.match(s): score -= 3
    if IMPERATIVE.match(s): score -= 3
    score -= 2.5 * len(NEGATIVE.findall(s))
    # A listing whose subject was the bolded name starts mid-sentence: ", with its ..." / "with its ...".
    if not s[:1].isupper() and not s[:1].isdigit() and s[:1] not in "'\"‘“(": score -= 5
    if re.match(r"(it|this|they|the (area|site|building)) (is|was|has|are) (also )?(currently|now|under|closed)", s, re.I):
        score -= 2
    return score


def why_line(text, limit=200):
    ss = [s for s in sentences(text) if len(s) > 15 and not re.search(r"[{}|=\[\]]", s)]
    if not ss:
        return None
    best_i = max(range(len(ss)), key=lambda i: _sentence_score(ss[i], i))
    if _sentence_score(ss[best_i], best_i) < -2:
        return None
    line = ss[best_i]
    nxt = ss[best_i + 1] if best_i + 1 < len(ss) else None
    if nxt and len(line) < 70 and len(line) + len(nxt) < limit and _sentence_score(nxt, 0) > 0:
        line = f"{line} {nxt}"
    return clip(line, limit)


def clip(s, limit):
    s = re.sub(r"\s*:$", ".", s)
    if len(s) <= limit:
        return s
    cut = s[:limit - 1].rsplit(" ", 1)[0].rstrip(",;:—–- ")
    return cut + "…"


SUBJECT = re.compile(
    r"^(?:the\s+)?(?P<subj>(?:[^,.()]|(?<=\b(?:St|Mt))\.){3,80}?)(?:\s*\([^)]*\))?(?:(?:,[^,]{2,90}?)+,|,\s*(?:or|also known as)\s+[^,]{2,60}?,?|,)?"
    r"\s+(?P<verb>is|was|are|were|opened)\s+(?P<rest>.+)$", re.I)


CLAUSE_START = re.compile(r"(?:although|though|while|when|if|because|since|after|before|as|whereas)\b", re.I)
PREPOSITION_START = re.compile(r"(?:for|to|from|by|about|where)\b", re.I)


def predicate(sentence, names):
    """'Sensō-ji (浅草寺), also known as Asakusa Kannon, is Tokyo's largest temple.' -> 'Tokyo's largest temple.'"""
    m = SUBJECT.match(sentence)
    verb = m and m.group("verb").lower()
    if not m or not (verb in ("is", "are", "opened") or verb == "was" and LOST.match(m.group("rest"))):
        return sentence
    subj = re.sub(r"\W+", "", m.group("subj").lower())
    keys = [k for k in (re.sub(r"\W+", "", x.lower()) for x in names) if len(k) >= 4]
    if len(subj) < 4 or not any(subj in k or k in subj for k in keys):
        return sentence
    rest = m.group("rest")
    # "Although X is rarely visited, it is ..." and "X is for animation" do not stand alone.
    if CLAUSE_START.match(m.group("subj")) or (m.group("verb").lower() != "opened" and PREPOSITION_START.match(rest)):
        return sentence
    if m.group("verb").lower() == "opened":
        rest = "opened " + rest
    if m.group("verb").lower() == "was":
        rest = "site of " + rest
    rest = re.sub(r"^(?:one of|also|now|currently)\s+", lambda x: x.group(0) if x.group(0).lower().startswith("one") else "", rest)
    return rest[0].upper() + rest[1:]
