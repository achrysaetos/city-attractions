"""What a traveller needs to say or show a place's name locally: native script, romanization, kana, address."""
import unicodedata

from romanize import HAN, KANA, LATIN, fold, japanese, pinyin, to_hiragana, to_simplified

LOCAL_KEYS = {
    "zh": ["wd:zh-hans", "wd:zh-cn", "name:zh-Hans", "name:zh-CN", "name", "name:zh", "wd:zh", "voyage_alt"],
    "ja": ["wd:ja", "name:ja", "name", "voyage_alt"],
}
ROMAN_KEYS = {
    "zh": ["name:zh_pinyin", "name:zh-Latn-pinyin"],
    "ja": ["name:ja-Latn", "name:ja_rm"],
}
KANA_KEYS = ["wd:kana", "name:ja-Hira", "name:ja_kana", "name:ja-Kana"]
ALT_TAGS = ["alt_name:en", "alt_name", "old_name:en", "short_name:en", "official_name:en", "old_name", "short_name"]
ALT_LANGS = {"zh": ["en", "zh-hans", "zh-cn", "zh"], "ja": ["en", "ja"]}
MAX_ALT = 5


def is_native(s, lang):
    if not s or LATIN.search(s):
        return False
    return bool(HAN.search(s)) or (lang == "ja" and bool(KANA.search(s)))


def _nfkc(s):
    return unicodedata.normalize("NFKC", s).strip()


def local_name(names, lang):
    for k in LOCAL_KEYS[lang]:
        if is_native(names.get(k), lang):
            v = _nfkc(names[k])
            return to_simplified(v) if lang == "zh" else v
    return None


def source_kana(names):
    for k in KANA_KEYS:
        v = names.get(k)
        if v and KANA.search(v) and not HAN.search(v):
            return to_hiragana(v.replace(" ", "").replace("・", ""))
    return None


def source_roman(names, lang):
    for k in ROMAN_KEYS[lang]:
        v = names.get(k)
        if v and LATIN.search(v) and not HAN.search(v):
            return _nfkc(v)
    return None


def address(tags, entity, lang):
    """Local-script street address from Wikidata P6375 or OSM addr:* tags."""
    for a in (entity or {}).get("addresses", []):
        if a["language"].split("-")[0] == lang and is_native(a["text"], lang):
            return _nfkc(a["text"])
    full = tags.get(f"addr:full:{lang}") or tags.get("addr:full")
    if is_native(full, lang):
        return _nfkc(full)
    if lang == "ja":
        area = [tags.get(k, "") for k in ("addr:province", "addr:city", "addr:suburb", "addr:quarter", "addr:neighbourhood")]
        number = "-".join(x for x in (tags.get("addr:block_number"), tags.get("addr:housenumber")) if x)
        specific = tags.get("addr:quarter") or tags.get("addr:neighbourhood")
    else:
        area = [tags.get(k, "") for k in ("addr:province", "addr:city", "addr:district", "addr:street")]
        number = tags.get("addr:housenumber", "")
        number += "号" if number[-1:].isdigit() else ""
        specific = tags.get("addr:street")
    text = _nfkc("".join(area) + number)
    return text if specific and is_native(text, lang) else None


def alternate_names(tags, entity, lang, known):
    """Other names people search by (Wikidata aliases, OSM alt/old/short names), minus ones already shown."""
    seen = {fold(k) or k for k in known if k}
    candidates = [v for k in ALT_TAGS for v in (tags.get(k) or "").split(";")]
    for l in ALT_LANGS[lang]:
        candidates += (entity or {}).get("aliases", {}).get(l, [])
    out = []
    for c in candidates:
        c = _nfkc(c)
        if lang == "zh" and HAN.search(c):
            c = to_simplified(c)
        key = fold(c) or c
        if c and key not in seen and len(c) <= 60:
            seen.add(key)
            out.append(c)
    return out[:MAX_ALT]


def resolve(names, tags, entity, lang, english):
    """Names for one place. english is the best Latin-script display name, or None when the sources lack one.

    Returns name (what the English UI shows), local (native script, Simplified for Chinese), roman
    (pinyin or Hepburn), kana (Japanese reading), addr (local-script address) and alt (search aliases).
    """
    local = local_name(names, lang)
    hint = english or ""
    if lang == "ja":
        kana, roman = japanese(local, hint, source_kana(names)) if local else (None, None)
        roman = source_roman(names, lang) or roman
    else:
        kana = None
        roman = source_roman(names, lang) or (pinyin(local, hint) if local else None)
    name = english if english and LATIN.search(english) else roman or local
    return {
        "name": name, "local": local, "roman": roman, "kana": kana,
        "addr": address(tags, entity, lang),
        "alt": alternate_names(tags, entity, lang, [name, local, roman, kana]),
    }
