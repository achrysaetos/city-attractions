import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from http_cache import fetch_json

BASE = "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article"
START, END = "2025110100", "2026103100"


def annual_views(lang, title):
    t = urllib.parse.quote(title.replace(" ", "_"), safe="")
    data = fetch_json(f"{BASE}/{lang}.wikipedia/all-access/user/{t}/monthly/{START}/{END}")
    return sum(i["views"] for i in data["items"]) if data else 0


def views_for(pairs, workers=3):
    pairs = sorted(set(pairs))
    with ThreadPoolExecutor(workers) as ex:
        return dict(zip(pairs, ex.map(lambda p: annual_views(*p), pairs)))
