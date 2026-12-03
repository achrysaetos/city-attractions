"""Reading dictionaries for romanization: CC-CEDICT (Mandarin) and JMnedict + JMdict (Japanese), all CC BY-SA.

Each index maps a written word to [reading, weight] candidates, most likely first, and is cached as JSON.
"""
import gzip, json, re, sys, urllib.request
import xml.etree.ElementTree as ET
from functools import lru_cache

from http_cache import CACHE, UA

DICTS = CACHE / "dicts"
CEDICT_URL = "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz"
JMNEDICT_URL = "https://www.edrdg.org/pub/Nihongo/JMnedict.xml.gz"
JMDICT_URL = "https://www.edrdg.org/pub/Nihongo/JMdict_e.gz"
INDEX_VERSION = 4

ZH_EXTRA = {"古镇": "gu3 zhen4", "老街": "lao3 jie1", "故居": "gu4 ju1", "旧址": "jiu4 zhi3"}
JA_NAME_TYPES = {"place name": 2.5, "railway station": 2.5, "organization name": 1.5, "company name": 1.5}


def _download(url):
    path = DICTS / url.rsplit("/", 1)[1]
    if not path.exists():
        print(f"downloading {url}", file=sys.stderr)
        DICTS.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=600) as r:
            path.write_bytes(r.read())
    return path


def _cached(name, build):
    path = DICTS / f"{name}.v{INDEX_VERSION}.json"
    if path.exists():
        return json.loads(path.read_text())
    index = build()
    path.write_text(json.dumps(index, ensure_ascii=False))
    return index


def _ranked(scores):
    return {k: sorted(([r, round(w, 3)] for r, w in v.items()), key=lambda x: -x[1]) for k, v in scores.items()}


def _build_cedict():
    """Simplified word -> numbered pinyin candidates, and traditional -> simplified."""
    scores, t2s, votes = {}, {}, {}
    with gzip.open(_download(CEDICT_URL), "rt", encoding="utf-8") as f:
        for line in f:
            m = re.match(r"(\S+) (\S+) \[([^\]]+)\] /(.*)/$", line.strip())
            if not m or re.search(r"[A-Za-z0-9]", m.group(2)) or "xx" in m.group(3):
                continue
            trad, simp, pinyin, defs = m.groups()
            t2s.setdefault(trad, simp)
            minor = re.search(r"\b(variant of|surname|old variant|used in|erhua)\b", defs)
            weight = 0 if minor else 1 + defs.count("/")
            syllables = pinyin.split()
            if len(simp) > 1 and len(syllables) == len(simp) and not minor:
                for ch, syl in zip(simp, syllables):
                    votes.setdefault(ch, {}).setdefault(syl.lower(), 0)
                    votes[ch][syl.lower()] += 1
            entry = scores.setdefault(simp, {})
            entry[pinyin] = max(entry.get(pinyin, -1), weight)
    for ch, v in votes.items():
        for syl, n in v.items():
            scores.setdefault(ch, {})[syl] = scores.get(ch, {}).get(syl, 0) + 1000 + n
    for word, pinyin in ZH_EXTRA.items():
        scores.setdefault(word, {})[pinyin] = 10 ** 6
    return {"readings": _ranked(scores), "t2s": t2s}


def _build_jdict():
    """Japanese written form -> kana reading candidates. Common words beat place names beat other names."""
    scores = {}
    for url in (JMDICT_URL, JMNEDICT_URL):
        with gzip.open(_download(url), "rb") as f:
            for _, el in ET.iterparse(f):
                if el.tag != "entry":
                    continue
                if url == JMDICT_URL:
                    common = el.find("k_ele/ke_pri") is not None or el.find("r_ele/re_pri") is not None
                    weight = 3 if common else 2
                else:
                    weight = max((JA_NAME_TYPES.get(t.text, 1) for t in el.iter("name_type")), default=1)
                for r in el.iterfind("r_ele"):
                    reb, restr = r.findtext("reb"), {x.text for x in r.iterfind("re_restr")}
                    for keb in el.iterfind("k_ele/keb"):
                        if not restr or keb.text in restr:
                            entry = scores.setdefault(keb.text, {})
                            entry[reb] = max(entry.get(reb, 0), weight)
                    weight -= 0.01
                el.clear()
    return _ranked(scores)


@lru_cache(None)
def cedict():
    return _cached("cedict", _build_cedict)


@lru_cache(None)
def jdict():
    return _cached("jdict", _build_jdict)
