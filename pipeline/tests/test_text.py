import math
import unittest

from build import km, norm
from text import clip, plain, predicate, why_line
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


class WhyLine(unittest.TestCase):
    def test_prefers_a_descriptive_sentence_over_directions(self):
        text = "Take the Ginza line to Asakusa station, exit 1. Tokyo's oldest temple, founded in 645."
        self.assertEqual(why_line(text), "Tokyo's oldest temple, founded in 645.")

    def test_does_not_split_at_abbreviations(self):
        self.assertEqual(why_line("Built by St. Francis Xavier's order in 1890 as a mission church."),
                         "Built by St. Francis Xavier's order in 1890 as a mission church.")

    def test_logistics_only_text_gives_nothing(self):
        self.assertIsNone(why_line("Take the subway to exit 3, admission ¥500, closed on Mondays."))

    def test_long_text_is_cut_at_a_word_with_an_ellipsis(self):
        out = clip("word " * 100, 180)
        self.assertLessEqual(len(out), 180)
        self.assertTrue(out.endswith("word…"))


class Plain(unittest.TestCase):
    def test_drops_interwiki_prefixes_and_keeps_the_label(self):
        self.assertEqual(plain("See [[w:Tokyo Tower|Tokyo Tower]] and [[:ja:浅草寺]]."), "See Tokyo Tower and 浅草寺.")

    def test_renders_unit_templates_and_drops_unknown_ones(self):
        self.assertEqual(plain("Rises {{m|333}} high{{citation needed}}."), "Rises 333 m high.")


class Predicate(unittest.TestCase):
    def test_drops_the_subject_and_aliases(self):
        s = "Sensō-ji (浅草寺), also known as Asakusa Kannon, is Tokyo's largest Buddhist temple."
        self.assertEqual(predicate(s, ["Sensō-ji"]), "Tokyo's largest Buddhist temple.")

    def test_never_splits_inside_a_word_ending_in_is_or_are(self):
        self.assertEqual(predicate("People's Square is a large public square.", ["People's Square"]),
                         "A large public square.")
        self.assertEqual(predicate("Oasis Hotel is a skyscraper.", ["Oasis Hotel"]), "A skyscraper.")

    def test_keeps_sentences_about_something_else(self):
        s = "This is the oldest temple in the district."
        self.assertEqual(predicate(s, ["South Bund"]), s)


class WikivoyageClean(unittest.TestCase):
    def test_strips_wiki_links_and_bold(self):
        self.assertEqual(clean("'''Big''' [[Bund|the Bund]] view"), "Big the Bund view")

    def test_decodes_html_so_cards_never_show_markup(self):
        self.assertEqual(clean("Paris&mdash;ish at 492&nbsp;m.<br />More"), "Paris—ish at 492 m. More")


if __name__ == "__main__":
    unittest.main()
