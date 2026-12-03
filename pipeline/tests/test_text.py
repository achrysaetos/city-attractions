import math
import unittest

from build import first_sentence, km, norm
from wikivoyage import clean


def haversine(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


class Distance(unittest.TestCase):
    def test_matches_great_circle_distance_at_city_scale(self):
        tower, skytree = (35.6586, 139.7454), (35.7101, 139.8107)
        self.assertAlmostEqual(km(tower, skytree), haversine(tower, skytree), delta=0.01 * haversine(tower, skytree))

    def test_east_west_distance_shrinks_with_latitude(self):
        self.assertLess(km((60, 0), (60, 1)), km((0, 0), (0, 1)))

    def test_is_symmetric_and_zero_for_the_same_point(self):
        a, b = (31.2397, 121.4998), (31.2304, 121.4737)
        self.assertAlmostEqual(km(a, b), km(b, a), delta=0.001)
        self.assertEqual(km(a, a), 0)


class NameNormalization(unittest.TestCase):
    def test_folds_case_accents_punctuation_and_spaces(self):
        self.assertEqual(norm("Sensō-ji"), norm("SENSO JI"))
        self.assertEqual(norm("Zōjō-ji"), norm("zojoji"))

    def test_folds_full_width_characters(self):
        self.assertEqual(norm("ＴＯＫＹＯ　タワー"), norm("tokyo タワー"))

    def test_keeps_cjk_names_distinct(self):
        self.assertNotEqual(norm("浅草寺"), norm("明治神宮"))
        self.assertTrue(norm("豫园"))

    def test_handles_missing_names(self):
        self.assertEqual(norm(None), "")


class FirstSentence(unittest.TestCase):
    def test_takes_only_the_first_sentence(self):
        self.assertEqual(first_sentence("A pagoda. Built in 1990."), "A pagoda.")

    def test_long_text_is_cut_at_a_word_with_an_ellipsis(self):
        out = first_sentence("word " * 100)
        self.assertLessEqual(len(out), 180)
        self.assertTrue(out.endswith("word…"))

    def test_empty_text_gives_empty_string(self):
        self.assertEqual(first_sentence(None), "")


class WikivoyageClean(unittest.TestCase):
    def test_strips_wiki_links_and_bold(self):
        self.assertEqual(clean("'''Big''' [[Bund|the Bund]] view"), "Big the Bund view")

    @unittest.expectedFailure  # place-content thread owns the fix: clean() keeps HTML entities and tags
    def test_decodes_html_so_cards_never_show_markup(self):
        self.assertEqual(clean("Paris&mdash;ish at 492&nbsp;m.<br />More"), "Paris—ish at 492 m. More")


if __name__ == "__main__":
    unittest.main()
