"""Romanize Chinese (Hanyu Pinyin with tone marks) and Japanese (modified Hepburn) place names.

A name is split into dictionary words by a cheapest-path search. When a word has several readings,
the one that appears in the place's English name wins, so "Tsukiji Outer Market" picks つきじ for 築地.
"""
import re, unicodedata

from dicts import cedict, jdict

HAN = re.compile(r"[㐀-鿿豈-﫿]")
KANA = re.compile(r"[぀-ヿ]")
LATIN = re.compile(r"[A-Za-z]")
MAX_WORD = 12
SEPARATORS = {"·": " ", "・": " ", "(": " (", ")": ") ", ",": ", ", "、": ", ", "-": "-", "/": " / ", " ": " "}


def fold(s):
    """Lowercase ASCII skeleton for comparing romanizations: no tones, macrons, long vowels or spaces."""
    s = unicodedata.normalize("NFKD", s or "").lower()
    s = "".join(c for c in s if c.isascii() and c.isalnum())
    return re.sub(r"ou|oo", "o", s).replace("uu", "u")


def _segment(text, readings, roman, hint, penalty=lambda weight: 0):
    """Cheapest split of text into (surface, reading) pieces; reading is None for characters outside the dictionary."""
    hint = fold(hint)
    n = len(text)
    best = [None] * (n + 1)
    best[0] = (0.0, [])
    for i in range(n):
        if best[i] is None:
            continue
        cost, pieces = best[i]
        options = []
        if not HAN.search(text[i]):
            options.append((i + 1, None, 0.2 if KANA.search(text[i]) else 0.0))
        for j in range(i + 1, min(n, i + MAX_WORD) + 1):
            for rank, (r, weight) in enumerate(readings.get(text[i:j], [])[:8]):
                r_fold = fold(roman(r))
                bonus = 0.7 if hint and len(r_fold) >= 3 and r_fold in hint else 0
                options.append((j, r, 1 + 0.05 * rank + penalty(weight) - bonus))
        for j, r, c in options:
            cand = (cost + c, pieces + [(text[i:j], r)])
            if best[j] is None or cand[0] < best[j][0]:
                best[j] = cand
    return best[n][1] if best[n] else None


def _title(word):
    return word[:1].upper() + word[1:]


def _join(words):
    out = ""
    for w in words:
        if w in SEPARATORS:
            out += SEPARATORS[w]
        else:
            out += ("" if not out or out.endswith((" ", "(", "-")) else " ") + w
    out = re.sub(r"\s+", " ", out).replace("( ", "(").replace(" )", ")").strip(" ,")
    return out if LATIN.search(out) else None


def _clean(name):
    return unicodedata.normalize("NFKC", name).replace("（", "(").replace("）", ")").strip()


# Mandarin

TONE_MARKS = {"a": "āáǎà", "e": "ēéěè", "i": "īíǐì", "o": "ōóǒò", "u": "ūúǔù", "ü": "ǖǘǚǜ"}
ZH_SUFFIX = set("寺庙宫塔桥路街巷门楼湖山岛镇村站")


def _mark(syllable):
    s = syllable.lower().replace("u:", "ü").replace("v", "ü")
    m = re.fullmatch(r"([a-zü]+)([1-5])", s)
    if not m:
        return s
    body, tone = m.group(1), int(m.group(2))
    if tone == 5 or not any(c in TONE_MARKS for c in body):
        return body
    if "a" in body:
        at = body.index("a")
    elif "e" in body:
        at = body.index("e")
    elif "ou" in body:
        at = body.index("o")
    else:
        at = max(i for i, c in enumerate(body) if c in TONE_MARKS)
    return body[:at] + TONE_MARKS[body[at]][tone - 1] + body[at + 1:]


def _pinyin_words(numbered):
    """Numbered syllables to tone-marked words. CC-CEDICT capitalizes the first syllable of each proper-noun word."""
    words = []
    for syl in numbered.split():
        marked = _mark(syl)
        if not words or syl[:1].isupper():
            words.append(marked)
        elif marked[:1] in "aeoāáǎàēéěèōóǒò":
            words[-1] += "'" + marked
        else:
            words[-1] += marked
    return words


def pinyin(name, hint=None):
    if not name:
        return None
    text = _clean(name)
    pieces = _segment(text, cedict()["readings"], lambda r: "".join(_pinyin_words(r)), hint)
    if pieces is None:
        return None
    words, run, glue = [], [], False

    def flush():
        if run:
            words.append(" ".join(_pinyin_words(" ".join(run))))
            run.clear()

    for surface, reading in pieces:
        if reading is None:
            flush()
            if glue and surface not in SEPARATORS:
                words[-1] += surface
            else:
                words.append(surface)
            glue = surface not in SEPARATORS
            continue
        glue = False
        if len(surface) == 1 and not (surface in ZH_SUFFIX and len(run) >= 2):
            run.append(reading.lower())
        else:
            flush()
            syllables = reading.split()
            if len(surface) >= 3 and surface[-1] in ZH_SUFFIX and len(syllables) == len(surface):
                words.append(" ".join(_pinyin_words(" ".join(syllables[:-1]))))
                words.append(_mark(syllables[-1]))
            else:
                words.append(" ".join(_pinyin_words(reading)))
    flush()
    if any(HAN.search(w) for w in words):
        return None
    return _join([" ".join(_title(p) for p in w.split(" ")) if w not in SEPARATORS else w for w in words])


def to_simplified(s):
    t2s = cedict()["t2s"]
    out, i = [], 0
    while i < len(s):
        for n in range(min(MAX_WORD, len(s) - i), 0, -1):
            if s[i:i + n] in t2s:
                out.append(t2s[s[i:i + n]])
                i += n
                break
        else:
            out.append(s[i])
            i += 1
    return "".join(out)


# Japanese

ROMAJI = {
    "きゃ": "kya", "きゅ": "kyu", "きょ": "kyo", "しゃ": "sha", "しゅ": "shu", "しょ": "sho", "しぇ": "she",
    "ちゃ": "cha", "ちゅ": "chu", "ちょ": "cho", "ちぇ": "che", "にゃ": "nya", "にゅ": "nyu", "にょ": "nyo",
    "ひゃ": "hya", "ひゅ": "hyu", "ひょ": "hyo", "みゃ": "mya", "みゅ": "myu", "みょ": "myo",
    "りゃ": "rya", "りゅ": "ryu", "りょ": "ryo", "ぎゃ": "gya", "ぎゅ": "gyu", "ぎょ": "gyo",
    "じゃ": "ja", "じゅ": "ju", "じょ": "jo", "じぇ": "je", "びゃ": "bya", "びゅ": "byu", "びょ": "byo",
    "ぴゃ": "pya", "ぴゅ": "pyu", "ぴょ": "pyo", "ふぁ": "fa", "ふぃ": "fi", "ふぇ": "fe", "ふぉ": "fo",
    "てぃ": "ti", "でぃ": "di", "とぅ": "tu", "どぅ": "du", "うぃ": "wi", "うぇ": "we", "うぉ": "wo",
    "ゔぁ": "va", "ゔぃ": "vi", "ゔぇ": "ve", "ゔぉ": "vo", "ぢゃ": "ja", "ぢゅ": "ju", "ぢょ": "jo",
    "あ": "a", "い": "i", "う": "u", "え": "e", "お": "o", "か": "ka", "き": "ki", "く": "ku", "け": "ke", "こ": "ko",
    "さ": "sa", "し": "shi", "す": "su", "せ": "se", "そ": "so", "た": "ta", "ち": "chi", "つ": "tsu", "て": "te", "と": "to",
    "な": "na", "に": "ni", "ぬ": "nu", "ね": "ne", "の": "no", "は": "ha", "ひ": "hi", "ふ": "fu", "へ": "he", "ほ": "ho",
    "ま": "ma", "み": "mi", "む": "mu", "め": "me", "も": "mo", "や": "ya", "ゆ": "yu", "よ": "yo",
    "ら": "ra", "り": "ri", "る": "ru", "れ": "re", "ろ": "ro", "わ": "wa", "ゐ": "i", "ゑ": "e", "を": "o",
    "が": "ga", "ぎ": "gi", "ぐ": "gu", "げ": "ge", "ご": "go", "ざ": "za", "じ": "ji", "ず": "zu", "ぜ": "ze", "ぞ": "zo",
    "だ": "da", "ぢ": "ji", "づ": "zu", "で": "de", "ど": "do", "ば": "ba", "び": "bi", "ぶ": "bu", "べ": "be", "ぼ": "bo",
    "ぱ": "pa", "ぴ": "pi", "ぷ": "pu", "ぺ": "pe", "ぽ": "po", "ゔ": "vu",
    "ぁ": "a", "ぃ": "i", "ぅ": "u", "ぇ": "e", "ぉ": "o", "ゃ": "ya", "ゅ": "yu", "ょ": "yo", "ゎ": "wa",
}
JA_PENALTY = lambda weight: 0.3 * (3 - weight)
MACRON = {"a": "ā", "i": "ī", "u": "ū", "e": "ē", "o": "ō"}


def to_hiragana(s):
    return "".join(chr(ord(c) - 0x60) if "ァ" <= c <= "ヶ" else c for c in s)


def hepburn(kana):
    """Modified Hepburn of one word: おう and おお become ō, うう becomes ū, a katakana ー lengthens the vowel."""
    s = to_hiragana(unicodedata.normalize("NFKC", kana))
    out, i, geminate = "", 0, False
    while i < len(s):
        if s[i] == "っ":
            geminate, i = True, i + 1
            continue
        if s[i] == "ー":
            if out[-1:] in MACRON:
                out = out[:-1] + MACRON[out[-1]]
            i += 1
            continue
        if s[i] == "ん":
            nxt = ROMAJI.get(s[i + 1:i + 3]) or ROMAJI.get(s[i + 1:i + 2]) or ""
            out += "n'" if nxt[:1] in ("a", "i", "u", "e", "o", "y") and nxt else "n"
            i += 1
            continue
        step = 2 if s[i:i + 2] in ROMAJI else 1
        syl = ROMAJI.get(s[i:i + step])
        i += step
        if syl is None:
            out += s[i - step:i]
            continue
        if geminate:
            out += "t" if syl.startswith("ch") else syl[0]
            geminate = False
        if (syl == "u" and out[-1:] in ("o", "u")) or (syl == "o" and out[-1:] == "o" and not out.endswith("n'o")):
            out = out[:-1] + MACRON[out[-1]]
        else:
            out += syl
    return out


def _split_reading(surface, reading, readings):
    """Split a long dictionary word into shorter words whose readings spell the same kana, for word spacing."""
    best = {(0, 0): (0.0, [])}
    for i in range(len(surface)):
        for (si, ri), (cost, path) in sorted(best.items()):
            if si != i:
                continue
            options = [(i + 1, to_hiragana(surface[i]), 0.2)] if not HAN.search(surface[i]) else []
            for j in range(i + 1, min(len(surface), i + MAX_WORD) + 1):
                if j - i < len(surface):
                    options += [(j, r, 1 + JA_PENALTY(w)) for r, w in readings.get(surface[i:j], [])]
            for j, r, c in options:
                if reading.startswith(r, ri):
                    key, cand = (j, ri + len(r)), (cost + c, path + [(surface[i:j], r)])
                    if key not in best or cand[0] < best[key][0]:
                        best[key] = cand
    found = best.get((len(surface), len(reading)))
    return found[1] if found else None


def _ja_words(surface, reading, readings):
    if len(surface) < 4:
        return [(surface, reading)]
    parts = _split_reading(surface, reading, readings)
    if not parts or len(parts) < 2:
        return [(surface, reading)]
    return [w for s, r in parts for w in _ja_words(s, r, readings)]


def japanese(name, hint=None, reading=None):
    """Return (hiragana reading, Hepburn romanization) of a Japanese name, or (None, None).

    A known reading (from Wikidata or OSM) is kept as is and only used to place word breaks.
    """
    if not name:
        return None, None
    text = _clean(name)
    readings = jdict()
    if reading:
        reading = to_hiragana(_clean(reading).replace(" ", "").replace("・", ""))
        pieces = [(text, reading)] if HAN.search(text) else None
    else:
        pieces = _segment(text, readings, hepburn, hint, penalty=JA_PENALTY)
    if pieces is None:
        return None, None
    words, kana = [], ""
    for surface, reading in pieces:
        if reading is None:
            if KANA.search(surface):
                kana += to_hiragana(surface)
                if words and words[-1][0] == "kana":
                    words[-1] = ("kana", words[-1][1] + surface)
                else:
                    words.append(("kana", surface))
            elif HAN.search(surface):
                return None, None
            else:
                kana += surface
                words.append(("sep" if surface in SEPARATORS else "text", surface))
            continue
        kana += to_hiragana(reading)
        for s, r in _ja_words(surface, to_hiragana(reading), readings):
            if not HAN.search(s) and words and words[-1][0] == "kana":
                words[-1] = ("kana", words[-1][1] + s)
            else:
                words.append(("kana", s) if not HAN.search(s) else ("han", s, r))
    out = []
    for w in words:
        if w[0] == "han":
            roman = hepburn(w[2])
            if w[1].endswith("寺") and len(w[1]) >= 2 and roman.endswith(("ji", "dera", "tera")):
                cut = 2 if roman.endswith("ji") else 4
                roman = roman[:-cut] + "-" + roman[-cut:]
            out.append(_title(roman))
        elif w[0] == "kana":
            out.append(_title(hepburn(w[1])))
        else:
            out.append(w[1])
    return kana, _join(out)
