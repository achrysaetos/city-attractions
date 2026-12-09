"""Contract between the pipeline's output files and the app that reads them."""
import json
import re
import unittest
from collections import defaultdict

import categories
import research
from build import GEM_MAX_VIEWS, ICONS, OUT, ROOT, km, norm

CITIES = json.loads((ROOT / "cities.json").read_text())
FIELDS = {"id": str, "name": str, "lat": float, "lon": float, "cat": str, "tier": str, "rank": int, "score": float}
MARKUP = re.compile(r"&[a-z]+;|&#\d+;|<[a-z/][^>]*>|\[\[|'''")


TIER_ORDER = {"icon": 0, "gem": 1, "spot": 2}


def researched(slug):
    return bool(research.load(slug))


def load(slug):
    return json.loads((OUT / f"{slug}.json").read_text())


DATA = {slug: load(slug) for slug in CITIES}


class CityData(unittest.TestCase):
    maxDiff = None

    def each_city(self):
        for slug, doc in DATA.items():
            with self.subTest(city=slug):
                yield slug, doc

    def test_every_configured_city_has_a_data_file_with_places(self):
        for slug, doc in self.each_city():
            self.assertEqual(doc["city"], slug)
            self.assertGreater(len(doc["places"]), 100)

    def test_every_place_has_the_fields_the_app_reads(self):
        for _, doc in self.each_city():
            for p in doc["places"]:
                for field, kind in FIELDS.items():
                    self.assertIsInstance(p.get(field), (int, float) if kind is float else kind, f"{p.get('id')}.{field}")
                self.assertTrue(p["name"].strip(), p["id"])

    def test_categories_and_tiers_are_ones_the_app_knows(self):
        known = set(categories.CATEGORIES) | {"sight"}
        for _, doc in self.each_city():
            for p in doc["places"]:
                self.assertIn(p["cat"], known, p["id"])
                self.assertIn(p["tier"], {"icon", "gem", "spot"}, p["id"])

    def test_ids_are_unique(self):
        for _, doc in self.each_city():
            ids = [p["id"] for p in doc["places"]]
            self.assertEqual(len(ids), len(set(ids)))

    def test_places_are_ranked_one_to_n_by_tier_then_score(self):
        for slug, doc in self.each_city():
            places = doc["places"]
            self.assertEqual([p["rank"] for p in places], list(range(1, len(places) + 1)))
            # A researched city ranks must-sees, then gems, then the rest (within a tier, by what there is to do,
            # which the file does not carry); an unresearched city ranks by score alone.
            key = (lambda p: (TIER_ORDER[p["tier"]],)) if researched(slug) \
                else (lambda p: (-p["score"], p["id"]))
            self.assertEqual(places, sorted(places, key=key))

    def test_must_see_tier_is_exactly_the_top_ranked_places(self):
        for slug, doc in self.each_city():
            icons = [p["rank"] for p in doc["places"] if p["tier"] == "icon"]
            self.assertEqual(icons, list(range(1, len(icons) + 1)))
            if not researched(slug):
                self.assertEqual(len(icons), ICONS)

    def test_tiers_are_the_research_verdicts(self):
        for slug, doc in self.each_city():
            if not researched(slug):
                continue
            verdicts = research.load(slug)
            wrong = [p["name"] for p in doc["places"]
                     if p["id"] in verdicts.by_id and research.keep(verdicts.by_id[p["id"]])
                     and research.TIER[verdicts.by_id[p["id"]]["verdict"]] != p["tier"]]
            self.assertEqual(wrong, [])

    def test_hidden_gems_are_not_heavily_viewed_where_page_views_choose_them(self):
        for slug, doc in self.each_city():
            if researched(slug):
                continue
            loud = [p["name"] for p in doc["places"] if p["tier"] == "gem" and p["views"] >= GEM_MAX_VIEWS]
            self.assertEqual(loud, [])

    def test_city_frame_uses_lon_lat_centre_inside_a_lat_lon_bbox(self):
        for _, doc in self.each_city():
            s, w, n, e = doc["bbox"]
            lon, lat = doc["center"]
            self.assertTrue(s < lat < n and w < lon < e, (doc["center"], doc["bbox"]))

    def test_every_place_is_inside_the_city(self):
        def outside(doc):
            s, w, n, e = doc["bbox"]
            return [p["name"] for p in doc["places"] if not (s <= p["lat"] <= n and w <= p["lon"] <= e)]
        self.assertNoneIn(outside)

    def test_no_two_places_share_a_name_within_400_m(self):
        def dupes(doc):
            by_name = defaultdict(list)
            for p in doc["places"]:
                by_name[norm(p["name"])].append(p)
            return [group[0]["name"] for group in by_name.values()
                    if any(km((a["lat"], a["lon"]), (b["lat"], b["lon"])) < 0.4
                           for i, a in enumerate(group) for b in group[i + 1:])]
        self.assertNoneIn(dupes)

    def test_card_text_has_no_markup(self):
        self.assertNoneIn(lambda doc: [p["name"] for p in doc["places"]
                                       for t in (p["name"], p.get("local"), p.get("why")) if t and MARKUP.search(t)])

    def assertNoneIn(self, offenders):
        found = {slug: offenders(doc) for slug, doc in DATA.items()}
        self.assertEqual({slug: names for slug, names in found.items() if names}, {})


if __name__ == "__main__":
    unittest.main()
