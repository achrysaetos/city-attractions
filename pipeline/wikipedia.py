from http_cache import fetch_json

API = "https://en.wikipedia.org/w/api.php"


def intros(titles):
    """Plain-text lead of each English Wikipedia article. Titles come from Wikidata sitelinks, so they are canonical."""
    titles = sorted(set(titles))
    out = {}
    for i in range(0, len(titles), 20):
        data = fetch_json(API, {
            "action": "query", "prop": "extracts", "exintro": 1, "explaintext": 1, "exsentences": 3,
            "format": "json", "formatversion": 2, "titles": "|".join(titles[i:i + 20]),
        })
        for page in data.get("query", {}).get("pages", []):
            if page.get("extract"):
                out[page["title"]] = page["extract"]
    return out
