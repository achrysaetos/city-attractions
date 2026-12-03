import unittest

import categories
from build import Place, green_sizes, large_parks, osm_only_worth
from osm import area_ha, inside

SQUARE = [(0, 0), (0, 1), (1, 1), (1, 0), (0, 0)]


def pin(within=(), **tags):
    p = Place()
    p.osm_tags = tags
    p.within = set(within)
    return p


class Inside(unittest.TestCase):
    def test_a_point_in_a_closed_way(self):
        self.assertTrue(inside((0.5, 0.5), [SQUARE]))
        self.assertFalse(inside((1.5, 0.5), [SQUARE]))

    def test_a_multipolygon_whose_outer_ways_only_close_together(self):
        self.assertTrue(inside((0.5, 0.5), [[(0, 0), (0, 1), (1, 1)], [(1, 1), (1, 0), (0, 0)]]))

    def test_area_of_a_way_and_of_outer_ways_that_close_together(self):
        d = 0.009  # about 1 km of latitude
        square = [(31, 121), (31 + d, 121), (31 + d, 121 + d), (31, 121 + d), (31, 121)]
        self.assertAlmostEqual(area_ha([square]), 100 * 0.995 * 0.855, delta=2)
        self.assertAlmostEqual(area_ha([square[:3], square[2:][::-1]]), area_ha([square]), places=6)


class OsmOnlyPins(unittest.TestCase):
    def test_a_ride_inside_a_theme_park_is_part_of_the_park(self):
        self.assertFalse(osm_only_worth(pin({"theme_park"}, name="Siren's Revenge", tourism="attraction")))

    def test_a_history_hall_on_a_campus_is_part_of_the_campus(self):
        self.assertFalse(osm_only_worth(pin({"campus"}, name="School History Hall", tourism="museum")))

    def test_a_flower_bed_in_a_park_is_part_of_the_park_but_a_museum_there_is_its_own_visit(self):
        self.assertFalse(osm_only_worth(pin({"park"}, name="Rose Garden", tourism="viewpoint")))
        self.assertTrue(osm_only_worth(pin({"park"}, name="Bund History Museum", tourism="museum")))

    def test_a_traveller_must_be_able_to_read_the_name(self):
        self.assertFalse(osm_only_worth(pin(name="上海奶牛科普馆", tourism="museum")))
        self.assertTrue(osm_only_worth(pin(name="上海琉璃艺术博物馆", **{"name:en": "Shanghai Liuli Art Museum"}, tourism="museum")))


class ListedClasses(unittest.TestCase):
    def test_a_guide_listing_lifts_the_veto_on_a_tunnel_or_island(self):
        self.assertTrue(categories.rejected(["tunnel"]))
        self.assertFalse(categories.rejected(["tunnel"], listed=True))
        self.assertFalse(categories.rejected(["island"], listed=True))

    def test_a_listed_station_school_or_zone_stays_out(self):
        for labels in (["railway station"], ["public university"], ["free-trade zone"]):
            self.assertTrue(categories.rejected(labels, listed=True), labels)


def ground(oid, size_deg, **tags):
    d = size_deg
    return ("park", oid, [[(31, 121), (31 + d, 121), (31 + d, 121 + d), (31, 121 + d), (31, 121)]], tags)


class BigParks(unittest.TestCase):
    def test_a_wiki_park_gets_its_mapped_size_and_a_big_unknown_park_enters(self):
        known = Place()
        known.qid, known.coords["wikidata"], known.names["wd:en"] = "Q1", (31.001, 121.001), "Gucun Park"
        grounds = [ground("r1", 0.01, name="顾村公园", wikidata="Q1"), ground("w2", 0.01, name="顾村公园三期"),
                   ground("w3", 0.01, name="Songnan Country Park"), ground("w4", 0.001, name="Pocket Park"),
                   ground("w5", 0.01, name="上海市公安局七五一基地")]
        matched = green_sizes(grounds, [known])
        self.assertGreater(known.green_ha, 90)
        added = large_parks(grounds, [known], lambda pt: True, matched)
        self.assertEqual([p.names["name"] for p in added], ["Songnan Country Park"])


if __name__ == "__main__":
    unittest.main()
