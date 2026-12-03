import unittest

import categories
from build import Place, osm_only_worth
from osm import inside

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


if __name__ == "__main__":
    unittest.main()
