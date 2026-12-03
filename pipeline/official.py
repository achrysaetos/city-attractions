"""Official registers as evidence that a place is worth visiting: rated parks, A-level scenic areas, rated religious
venues, listed theatres and heritage (official/<city>.json). Wiki readership cannot vouch for Xiangyang Park or
Qibao Temple in a city whose own-language Wikipedia is blocked; the city's own registers can."""
import json, re
from pathlib import Path

from osm import overpass

ROOT = Path(__file__).parent
PREFIX = re.compile(r"^(上海市|上海)")
# Register names carry the operator's framing: "上海鲁迅公园", "七宝教寺（七宝寺）", "上海辰山植物园景区".
SUFFIX = re.compile(r"(旅游区|风景区|景区|旅游景区)$")
CATEGORY = {"park": "nature", "religious": "religious", "theatre": "entertainment", "heritage": "historic"}


def load(slug):
    path = ROOT / "official" / f"{slug}.json"
    return json.loads(path.read_text())["places"] if path.exists() else []


# Traditional characters common in place names: Wikidata's zh label for Qibao Temple is 七寶教寺, the register's 七宝教寺.
SIMPLIFIED = str.maketrans("寶廟園館會東門龍鳳華灣陽橋濱臺豐樓閣廣鐘書聖觀蓮雲靈淨歷紀國禪經興慶壽張陳劉黃島葉萬濟遠頭鎮縣區鄉體藝術場電劇樂歲樹綠灘",
                           "宝庙园馆会东门龙凤华湾阳桥滨台丰楼阁广钟书圣观莲云灵净历纪国禅经兴庆寿张陈刘黄岛叶万济远头镇县区乡体艺术场电剧乐岁树绿滩")


def keys(name):
    """The forms a register name and a map or Wikidata name can share."""
    if not name:
        return set()
    base = re.sub(r"\s+", "", name).translate(SIMPLIFIED)
    out = set()
    for part in [re.sub(r"[（(].*?[)）]", "", base)] + re.findall(r"[（(](.*?)[)）]", base):
        for k in (part, PREFIX.sub("", part), SUFFIX.sub("", part), SUFFIX.sub("", PREFIX.sub("", part))):
            if len(k) >= 2:
                out.add(k)
    return out


def index(entries):
    by_key = {}
    for e in entries:
        for k in keys(e["name"]):
            cur = by_key.get(k)
            if cur is None or e["tier"] < cur["tier"]:
                by_key[k] = e
    return by_key


def match(names, by_key):
    """The best-tier register entry any of these names is, or None."""
    hits = [by_key[k] for n in names for k in keys(n) if k in by_key]
    return min(hits, key=lambda e: e["tier"]) if hits else None


UNWANTED = ("highway", "public_transport", "railway", "shop", "office", "amenity=bus_station")


def locate(entries, bbox):
    """Map features named exactly as a register entry: {register name: osm element}. A bus stop or shop named
    "鲁迅公园" is not the park."""
    s, w, n, e = bbox
    names = sorted({k for x in entries for k in keys(x["name"]) if len(k) >= 3} | {x["name"] for x in entries})
    body = "".join(f'nwr["name"="{nm}"]({s},{w},{n},{e});' for nm in names if '"' not in nm)
    data = overpass(f"[out:json][timeout:300];({body});out center tags;")
    found = {}
    for el in data["elements"]:
        t = el.get("tags", {})
        if any(k in t for k in UNWANTED[:-1]) or not any(k in t for k in ("leisure", "amenity", "tourism", "historic", "building", "landuse", "place")):
            continue
        lat = el.get("lat") or el.get("center", {}).get("lat")
        lon = el.get("lon") or el.get("center", {}).get("lon")
        if lat is None:
            continue
        prev = found.get(t["name"])
        rank = 0 if el["type"] != "node" else 1  # an outline is the place itself; a node may be a gate
        if prev is None or rank < prev[0]:
            found[t["name"]] = (rank, {"osm_id": f"{el['type'][0]}{el['id']}", "lat": lat, "lon": lon, "tags": t})
    return {k: v[1] for k, v in found.items()}
