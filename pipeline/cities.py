import json
from pathlib import Path

CONFIG = Path(__file__).parent / "cities.json"
DIRECTIONS = {
    "google": "https://www.google.com/maps/search/?api=1&query={lat},{lon}",
    "amap": "https://uri.amap.com/marker?position={lon},{lat}&name={local}&coordinate=wgs84&callnative=1",
}


class ConfigError(ValueError):
    pass


def check(slug, c):
    def need(cond, msg):
        if not cond:
            raise ConfigError(f"cities.json: {slug}: {msg}")

    for k in ("name", "wikidata", "bbox", "center", "local_lang", "wikivoyage_prefix", "directions"):
        need(k in c, f"missing {k!r}")
    need(slug.isascii() and slug.isidentifier() and slug.islower(), "slug must be lowercase ascii, like 'kyoto'")
    need(c["wikidata"].startswith("Q"), "wikidata must be a QID like 'Q34600'")
    s, w, n, e = c["bbox"]
    need(-90 <= s < n <= 90 and -180 <= w < e <= 180, "bbox must be [south, west, north, east]")
    lon, lat = c["center"]
    need(s <= lat <= n and w <= lon <= e, "center must be [lon, lat] inside bbox")
    need(c["directions"] in DIRECTIONS, f"directions must be one of {sorted(DIRECTIONS)}")
    need(isinstance(c.get("extra_langs", []), list), "extra_langs must be a list of language codes")
    return c


def load():
    return {slug: check(slug, c) for slug, c in json.loads(CONFIG.read_text()).items()}


def label_langs(city):
    return list(dict.fromkeys(["en", city["local_lang"], *city.get("extra_langs", [])]))
