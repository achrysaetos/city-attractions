"""Lint the card text in a built city file: markup leaks, wrong-script names, and field coverage."""
import json, re, sys
from build import OUT

LEAKS = re.compile(r"\{\{|\}\}|\[\[|\]\]|&[a-z]+;|&#\d+;|<[a-z/][^>]*>|\w+=\S|\|")
CJK = re.compile(r"[぀-ヿ㐀-鿿]")
KANA = re.compile(r"[぀-ヿ]")
TRADITIONAL = set("東門廣場華際臺灣觀廟館樓國園區龍鳥書馬體會藝術電視滙豐銀紀蘭賽廈裡庫")
FIELDS = ("why", "local", "img", "hours", "fee", "web", "station", "heritage", "since", "best", "visit", "tip")


def problems(p, lang):
    out = []
    for k in ("why", "hours", "fee", "tip", "best"):
        if p.get(k) and LEAKS.search(p[k]):
            out.append(f"{k} has markup: {p[k][:80]!r}")
    local = p.get("local")
    if local and not CJK.search(local):
        out.append(f"local has no CJK: {local!r}")
    if local and lang == "zh" and (KANA.search(local) or set(local) & TRADITIONAL):
        out.append(f"local not simplified Chinese: {local!r}")
    if p.get("why") and p["why"].lower().startswith(p["name"].lower()):
        out.append("why repeats the name")
    if p.get("img") and not p.get("photo"):
        out.append("photo without credit")
    return out


def audit(slug, top=200):
    doc = json.loads((OUT / f"{slug}.json").read_text())
    lang = "zh" if slug == "shanghai" else "ja"
    places = doc["places"]
    bad = [(p, problems(p, lang)) for p in places]
    bad = [(p, pr) for p, pr in bad if pr]
    print(f"{slug}: {len(places)} places, {len(bad)} with problems")
    for scope, ps in (("all", places), (f"top {top}", places[:top])):
        cov = " ".join(f"{k} {sum(1 for p in ps if p.get(k)) / len(ps):.0%}" for k in FIELDS)
        print(f"  {scope:8} {cov}")
    for p, pr in bad[:40]:
        print(f"  rank {p['rank']:5} {p['name']}: {'; '.join(pr)}")
    return len(bad)


if __name__ == "__main__":
    sys.exit(1 if sum(audit(s) for s in sys.argv[1:]) else 0)
