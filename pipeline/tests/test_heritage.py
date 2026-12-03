import unittest
from types import SimpleNamespace

from details import heritage


def card(*labels):
    ctx = SimpleNamespace(heritage_labels={f"Q{i}": l for i, l in enumerate(labels)})
    return heritage(SimpleNamespace(entity={"heritage": list(ctx.heritage_labels)}), ctx)


class Heritage(unittest.TestCase):
    def test_shows_the_highest_designation_in_its_proper_name(self):
        self.assertEqual(card("historic site of japan", "national treasure"), "National Treasure")
        self.assertEqual(card("historic site of japan"), "Historic Site")
        self.assertEqual(card("jsce civil engineering heritage site"), "Civil Engineering Heritage")
        self.assertEqual(card("designated historic sites of tokyo"), "Tokyo heritage site")
        self.assertEqual(card("shanghai cultural relics protection unit"), "Shanghai heritage site")

    def test_an_unknown_designation_shows_nothing_rather_than_a_raw_label(self):
        self.assertIsNone(card("some new register of things"))
