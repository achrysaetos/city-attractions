import unittest

import research
from build import Place


class Verdict(unittest.TestCase):
    def test_added_entry_wins_over_the_candidates_dup(self):
        r = research.Research([{"id": "Q1", "verdict": "skip", "dup": "Q1"}])
        p = Place()
        p.research = {"id": None, "verdict": "worth", "name": "Sumida Park"}
        self.assertEqual(r.verdict(p, "Q1")["verdict"], "worth")

    def test_own_keep_stands(self):
        r = research.Research([{"id": "Q1", "verdict": "gem", "name": "A"}])
        p = Place()
        p.research = {"id": None, "verdict": "worth", "name": "B"}
        self.assertEqual(r.verdict(p, "Q1")["verdict"], "gem")

    def test_own_skip_stands_without_an_added_entry(self):
        r = research.Research([{"id": "Q1", "verdict": "skip", "skip": "office"}])
        self.assertFalse(research.keep(r.verdict(Place(), "Q1")))


class AddedPlace(unittest.TestCase):
    def test_a_place_only_research_knows_keeps_its_name(self):
        import build
        p = Place()
        p.names["research"] = "Nonbei Yokochō"
        self.assertEqual(build.display_name(p, "ja"), "Nonbei Yokochō")


if __name__ == "__main__":
    unittest.main()
