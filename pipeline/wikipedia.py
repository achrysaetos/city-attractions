from http_cache import fetch_json

API = "https://en.wikipedia.org/w/api.php"


def lead_extracts(titles):
    """English Wikipedia intro paragraph as plain text, keyed by the requested title."""
    titles = sorted(set(titles))
    out = {}
    for i in range(0, len(titles), 20):
        batch = titles[i:i + 20]
        data = fetch_json(API, {"action": "query", "prop": "extracts", "exintro": 1, "explaintext": 1,
                                "exsentences": 3, "exlimit": 20, "redirects": 1, "titles": "|".join(batch),
                                "format": "json", "formatversion": 2})
        q = data.get("query", {})
        alias = {n["to"]: n["from"] for n in q.get("normalized", []) + q.get("redirects", [])}
        for page in q.get("pages", []):
            title = page.get("title")
            while title in alias and title not in batch:
                title = alias[title]
            if page.get("extract"):
                out[title] = page["extract"].strip()
    return out
