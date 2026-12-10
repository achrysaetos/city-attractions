"""The rules in food/FOOD.md, checked on every food list, and how the build places a listed food spot."""
import json
import re
import unittest
from pathlib import Path

import build
import cities
import food

FOOD = Path(__file__).resolve().parent.parent / "food"
FIELDS = {"name", "local", "kind", "qid", "osm", "lat", "lon", "level", "eat", "dishes", "best", "visit", "tip",
          "hours", "since", "sources"}
LIMITS = {"eat": 200, "best": 80, "tip": 120, "hours": 80}
MARKETING = re.compile(r"\b(stunning|must-see|must see|must-try|must try|breathtaking|hidden gem|world-class|unmissable|"
                       r"amazing|mouth-?watering|iconic|delicious)\b", re.I)
VISIT = re.compile(r"^(?:\d+(?:\.\d)?(?:–\d+(?:\.\d)?)? (?:min|hours?)|\d+ min–\d+ hours?|Half a day)$")


def lists():
    for path in sorted(FOOD.glob("*.json")):
        if not path.stem.startswith("research-"):
            yield path.stem, json.loads(path.read_text())


class FoodList(unittest.TestCase):
    def test_entries_are_well_formed(self):
        config = cities.load()
        for city, entries in lists():
            s, w, n, e = config[city]["bbox"]
            for key, x in entries.items():
                with self.subTest(city=city, key=key):
                    self.assertRegex(key, r"^(Q\d+|osm:(node|way|relation)/\d+|food:[a-z0-9-]+)$")
                    self.assertLessEqual(set(x), FIELDS)
                    self.assertIn(x["kind"], food.KINDS)
                    self.assertIn(x["level"], food.LEVELS)
                    self.assertTrue(x["name"] and x["eat"] and x["sources"])
                    self.assertTrue(s <= x["lat"] <= n and w <= x["lon"] <= e)
                    if key.startswith("Q"):
                        self.assertEqual(x.get("qid"), key)
                    for url in x["sources"]:
                        self.assertRegex(url, r"^https?://")
                    if x.get("visit"):
                        self.assertRegex(x["visit"], VISIT)

    def test_text_fits_the_card_in_plain_english(self):
        for city, entries in lists():
            for key, x in entries.items():
                for field, limit in LIMITS.items():
                    with self.subTest(city=city, key=key, field=field):
                        text = x.get(field, "")
                        self.assertLessEqual(len(text), limit)
                        self.assertNotRegex(text, MARKETING)
                        self.assertNotIn("!", text)
                with self.subTest(city=city, key=key):
                    self.assertFalse(x["eat"].lower().startswith(x["name"].lower()))
                    self.assertTrue(all(d == d.lower() for d in x.get("dishes", [])))

    def test_one_entry_per_place(self):
        for city, entries in lists():
            seen = {}
            for key, x in entries.items():
                for ref in filter(None, (x.get("qid"), x.get("osm"))):
                    with self.subTest(city=city, key=key):
                        self.assertNotIn(ref, seen, f"{key} and {seen.get(ref)} are the same place")
                    seen[ref] = key


class Attach(unittest.TestCase):
    def place(self, name, lat, lon, qid=None, osm=None):
        p = build.Place()
        p.qid, p.names["name"], p.coords["osm"] = qid, name, (lat, lon)
        if osm:
            p.osm_ids.append(osm)
        return p

    def test_a_listing_becomes_the_place_with_its_id_or_name_and_otherwise_a_new_one(self):
        market = self.place("Tsukiji Outer Market", 35.6654, 139.7705, qid="Q859471")
        alley = self.place("思い出横丁", 35.6929, 139.6993, osm="w123")
        street = self.place("Ameya-Yokochō", 35.7106, 139.7745)
        entries = {
            "Q859471": {"name": "Tsukiji Outer Market", "qid": "Q859471", "lat": 35.6650, "lon": 139.7700, "level": "destination"},
            "osm:way/123": {"name": "Omoide Yokocho", "osm": "way/123", "lat": 35.693, "lon": 139.6994, "level": "destination"},
            "food:ameyoko": {"name": "Ameyoko", "local": "Ameya-Yokochō", "lat": 35.7105, "lon": 139.7746, "level": "stop"},
            "food:huanghe-road": {"name": "Huanghe Road Food Street", "lat": 35.0, "lon": 139.0, "level": "destination"},
        }
        new = build.attach_food([market, alley, street], entries, {"local_lang": "ja"})
        self.assertEqual(market.food["level"], "destination")
        self.assertEqual(alley.food["name"], "Omoide Yokocho")
        self.assertEqual(street.food["level"], "stop")
        self.assertEqual([p.food["name"] for p in new], ["Huanghe Road Food Street"])
        self.assertEqual(new[0].coord(), (35.0, 139.0))
        self.assertEqual(build.category(alley), "food")
        self.assertEqual(build.display_name(alley, "ja"), "Omoide Yokocho")

    def test_a_listed_food_place_ranks_at_least_at_its_level_but_never_above_its_own_score(self):
        def row(name, score, cat="architecture"):
            p = self.place(name, 0, 0)
            return {"name": name, "score": score, "cat": cat}, p
        rows = [row(f"other {i}", 1 - i / 1000) for i in range(400)]
        street, famous, stall = row("street", 0.1, "food"), row("famous", 0.99, "food"), row("stall", 0.1, "food")
        street[1].food, famous[1].food, stall[1].food = {"level": "destination"}, {"level": "destination"}, {"level": "stop"}
        rows += [street, famous, stall]
        build.lift_food([x for x, _ in rows], [(p, x["name"]) for x, p in rows])
        self.assertAlmostEqual(street[0]["score"], 1 - 99 / 1000 + 0.0001)
        self.assertEqual(famous[0]["score"], 0.99)
        self.assertAlmostEqual(stall[0]["score"], 1 - 249 / 1000 + 0.0001)
        self.assertTrue(build.worth_visiting(street[1], "food"))

if __name__ == "__main__":
    unittest.main()
