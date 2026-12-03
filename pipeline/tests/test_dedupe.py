import unittest

from build import Place, merge_duplicates


def place(name, lat, lon, qid=None, src="osm"):
    p = Place()
    p.qid = qid
    p.names = {"name": name}
    p.coords = {src: (lat, lon)}
    if src == "osm":
        p.osm_ids = [f"node/{abs(hash((name, lat, lon)))}"]
    if src == "voyage":
        p.voyage = {"kind": "see", "name": name, "content": "A sight."}
    return p


class MergeDuplicates(unittest.TestCase):
    def test_same_name_close_together_becomes_one_place_with_both_sources(self):
        osm = place("Yu Garden", 31.2272, 121.4921, src="osm")
        voyage = place("Yu Garden", 31.2275, 121.4925, src="voyage")
        kept = merge_duplicates([osm, voyage])
        self.assertEqual(len(kept), 1)
        self.assertTrue(kept[0].osm_ids)
        self.assertIsNotNone(kept[0].voyage)

    def test_name_match_ignores_case_accents_and_spacing(self):
        a = place("Sensō-ji", 35.7148, 139.7967)
        b = place("senso ji", 35.7149, 139.7968, src="voyage")
        self.assertEqual(len(merge_duplicates([a, b])), 1)

    def test_same_name_over_a_kilometre_apart_stays_separate(self):
        a = place("Hachiman Shrine", 35.700, 139.700)
        b = place("Hachiman Shrine", 35.712, 139.700)
        self.assertEqual(len(merge_duplicates([a, b])), 2)

    def test_different_names_close_together_stay_separate(self):
        a = place("Tokyo Tower", 35.6586, 139.7454)
        b = place("Zōjō-ji", 35.6575, 139.7484)
        self.assertEqual(len(merge_duplicates([a, b])), 2)

    def test_place_without_wikidata_merges_into_the_one_with_it(self):
        loose = place("Jade Buddha Temple", 31.2420, 121.4453)
        known = place("Jade Buddha Temple", 31.2421, 121.4455, qid="Q1061467", src="voyage")
        kept = merge_duplicates([loose, known])
        self.assertEqual([p.qid for p in kept], ["Q1061467"])
        self.assertTrue(kept[0].osm_ids)

    def test_no_place_is_lost_or_invented(self):
        places = [place(f"Spot {i}", 35.6 + i * 0.01, 139.7) for i in range(20)]
        self.assertEqual(len(merge_duplicates(places)), 20)


if __name__ == "__main__":
    unittest.main()
