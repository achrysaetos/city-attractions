import unittest

import official


class RegisterNames(unittest.TestCase):
    def test_a_register_name_matches_the_map_or_wiki_name_without_city_prefix_or_script(self):
        by_key = official.index([{"name": "七宝教寺", "kind": "religious", "tier": 2},
                                 {"name": "上海鲁迅公园", "kind": "park", "tier": 1},
                                 {"name": "上海辰山植物园景区", "kind": "scenic", "tier": 2}])
        self.assertEqual(official.match(["七寶教寺"], by_key)["tier"], 2)
        self.assertEqual(official.match(["Lu Xun Park", "鲁迅公园"], by_key)["kind"], "park")
        self.assertEqual(official.match(["辰山植物园"], by_key)["kind"], "scenic")
        self.assertIsNone(official.match(["七宝天主堂"], by_key))

    def test_the_better_tier_wins_when_two_registers_list_a_place(self):
        by_key = official.index([{"name": "上海动物园", "kind": "park", "tier": 1},
                                 {"name": "上海动物园", "kind": "scenic", "tier": 2}])
        self.assertEqual(official.match(["上海动物园"], by_key)["tier"], 1)


if __name__ == "__main__":
    unittest.main()
