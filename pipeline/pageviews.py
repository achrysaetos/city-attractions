from http_cache import fetch_json

DAYS = 60


def batch_views(lang, titles):
    api = f"https://{lang}.wikipedia.org/w/api.php"
    params = {"action": "query", "prop": "pageviews", "pvipdays": DAYS, "titles": "|".join(titles),
              "redirects": 1, "format": "json", "formatversion": 2}
    totals, alias = {}, {t: t for t in titles}
    while True:
        data = fetch_json(api, params) or {}
        q = data.get("query", {})
        for kind in ("normalized", "redirects"):
            for m in q.get(kind, []):
                for t, a in alias.items():
                    if a == m["from"]:
                        alias[t] = m["to"]
        for p in q.get("pages", []):
            v = sum(x or 0 for x in (p.get("pageviews") or {}).values())
            totals[p["title"]] = totals.get(p["title"], 0) + v
        if "continue" not in data:
            break
        params = {**params, **data["continue"]}
    return {t: totals.get(a, 0) for t, a in alias.items()}


def views_for(pairs):
    """Yearly-equivalent page views per (lang, title), estimated from the last DAYS days."""
    by_lang = {}
    for lang, title in sorted(set(pairs)):
        by_lang.setdefault(lang, []).append(title)
    out = {}
    for lang, titles in by_lang.items():
        for i in range(0, len(titles), 50):
            for t, v in batch_views(lang, titles[i:i + 50]).items():
                out[(lang, t)] = round(v * 365 / DAYS)
    return out
