"""The rules in editorial/GUIDE.md, checked on every overlay file."""
import json
import re
import unittest
from pathlib import Path

EDITORIAL = Path(__file__).resolve().parent.parent / "editorial"
DATA = Path(__file__).resolve().parents[2] / "app" / "public" / "data"
FIELDS = {"why", "best", "visit", "tip", "hours", "fee", "since", "web", "skip", "sources"}
LIMITS = {"why": 200, "best": 80, "tip": 120, "hours": 80, "fee": 80}
MARKETING = re.compile(r"\b(stunning|must-see|must see|breathtaking|hidden gem|world-class|unmissable|amazing)\b", re.I)


def overlays():
    for path in sorted(EDITORIAL.glob("*.json")):
        yield path.stem, json.loads(path.read_text())


class EditorialOverlay(unittest.TestCase):
    def test_entries_are_keyed_by_qid_and_use_only_known_fields(self):
        for city, entries in overlays():
            for qid, e in entries.items():
                with self.subTest(city=city, qid=qid):
                    self.assertRegex(qid, r"^Q\d+$")
                    self.assertLessEqual(set(e), FIELDS)

    def test_text_fits_the_card(self):
        for city, entries in overlays():
            for qid, e in entries.items():
                for field, limit in LIMITS.items():
                    with self.subTest(city=city, qid=qid, field=field):
                        self.assertLessEqual(len(e.get(field, "")), limit)

    def test_claims_cite_their_sources(self):
        for city, entries in overlays():
            for qid, e in entries.items():
                if "skip" not in e and {"why", "best", "tip", "hours", "fee", "since"} & set(e):
                    with self.subTest(city=city, qid=qid):
                        self.assertTrue(e.get("sources"))
                        for url in e["sources"]:
                            self.assertRegex(url, r"^https?://")

    def test_one_style_for_time_to_allow_and_sentences(self):
        visit = re.compile(r"^(?:Up to )?(?:\d+(?:\.\d)?(?:–\d+(?:\.\d)?)? (?:min|hours?)|\d+ min–\d+ hours?|Half a day|Full day|"
                           r"The length of a performance)(?: [a-z][\w ]*)?$")
        for city, entries in overlays():
            for qid, e in entries.items():
                with self.subTest(city=city, qid=qid):
                    if e.get("visit"):
                        self.assertRegex(e["visit"], visit)
                    for field in ("why", "tip"):
                        if e.get(field):
                            self.assertRegex(e[field], r"[.…]$")
                    self.assertFalse(e.get("best", "").endswith("."))

    def test_plain_english_without_marketing_or_exclamations(self):
        for city, entries in overlays():
            for qid, e in entries.items():
                for field in ("why", "best", "tip"):
                    with self.subTest(city=city, qid=qid, field=field):
                        self.assertNotRegex(e.get(field, ""), MARKETING)
                        self.assertNotIn("!", e.get(field, ""))

    def test_why_does_not_open_with_the_place_name(self):
        for city, entries in overlays():
            path = DATA / f"{city}.json"
            if not path.exists():
                continue
            names = {p["id"]: p["name"] for p in json.loads(path.read_text())["places"]}
            for qid, e in entries.items():
                if qid in names and e.get("why"):
                    with self.subTest(city=city, qid=qid):
                        self.assertFalse(e["why"].lower().startswith(names[qid].lower()))


if __name__ == "__main__":
    unittest.main()
