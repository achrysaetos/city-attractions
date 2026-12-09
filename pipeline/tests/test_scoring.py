import unittest

from build import Place, score


def place(views=0, sitelinks=0, voyage=None, mentioned=False, heritage=False, tourism=None):
    p = Place()
    p.views = views
    p.mentioned = mentioned
    p.voyage = {"kind": voyage, "content": ""} if voyage else None
    p.entity = {"sitelinks": sitelinks, "heritage": ["Q1"] if heritage else [], "class_labels": []}
    p.osm_tags = {"tourism": tourism} if tourism else {}
    return p


class Score(unittest.TestCase):
    def test_more_page_views_ranks_higher(self):
        self.assertGreater(score(place(views=200_000)), score(place(views=2_000)))

    def test_more_sitelinks_ranks_higher(self):
        self.assertGreater(score(place(sitelinks=60)), score(place(sitelinks=3)))

    def test_editorial_evidence_ranks_a_see_listing_above_a_prose_mention_above_nothing(self):
        see, mention, none = score(place(voyage="see")), score(place(mentioned=True)), score(place())
        self.assertGreater(see, mention)
        self.assertGreater(mention, none)

    def test_a_do_listing_counts_as_editorial_evidence(self):
        self.assertGreater(score(place(voyage="do")), score(place()))

    def test_heritage_designation_ranks_higher(self):
        self.assertGreater(score(place(heritage=True)), score(place()))

    def test_score_stays_between_zero_and_one(self):
        top = place(views=10**9, sitelinks=10**4, voyage="see", heritage=True, tourism="museum")
        self.assertLessEqual(score(top), 1)
        self.assertGreaterEqual(score(place()), 0)

    def test_place_without_wikidata_can_be_scored(self):
        p = place(voyage="see")
        p.entity = None
        self.assertGreater(score(p), 0)


if __name__ == "__main__":
    unittest.main()
