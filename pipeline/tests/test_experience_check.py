import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "experience"))
from check import check, transient  # noqa: E402

PLACE = {"id": "Q1", "name": "Sensō-ji", "why": "Tokyo's oldest temple"}
EVIDENCE = {"Q1": {"https://en.wikipedia.org/wiki/Sens%C5%8D-ji": "Visitors draw omikuji fortunes at the main hall."}}


class Check(unittest.TestCase):
    def judged(self, level, *items):
        return {"Q1": {"level": level, "do": [{"text": t, "quote": q} for t, q in items]}}

    def test_quote_in_evidence_keeps_item_and_source(self):
        out, dropped = check([PLACE], EVIDENCE, self.judged("rich", ("Draw an omikuji fortune", "draw omikuji  fortunes")))
        self.assertEqual(out["Q1"]["do"], ["Draw an omikuji fortune"])
        self.assertEqual(out["Q1"]["sources"], list(EVIDENCE["Q1"]))
        self.assertEqual(dropped, [])

    def test_unquoted_item_is_dropped(self):
        out, dropped = check([PLACE], EVIDENCE, self.judged("rich", ("Ride a boat", "boats for hire on the pond")))
        self.assertNotIn("do", out["Q1"])
        self.assertEqual(len(dropped), 1)

    def test_none_and_look_limits(self):
        item = ("Draw an omikuji fortune", "omikuji fortunes")
        self.assertNotIn("do", check([PLACE], EVIDENCE, self.judged("none", item))[0]["Q1"])
        self.assertEqual(len(check([PLACE], EVIDENCE, self.judged("look", item, item))[0]["Q1"]["do"]), 1)

    def test_one_off_dates_are_transient_yearly_events_are_not(self):
        self.assertTrue(transient("See the Musée d'Orsay show (to Mar 2027)"))
        self.assertTrue(transient("Taste flower-yeast sake at a tasting (Dec 5)"))
        self.assertFalse(transient("Join the Setsubun bean-throwing (Feb 3)"))
        self.assertFalse(transient("Watch the cormorant fishing (Jul–Sep)"))


if __name__ == "__main__":
    unittest.main()
