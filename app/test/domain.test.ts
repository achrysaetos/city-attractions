import { test } from "node:test";
import assert from "node:assert/strict";
import { fold, formatDistance, photo, indexPlaces, nearby, parseRoute, search, type Place } from "../src/domain.ts";

const place = (id: string, name: string, local: string | null, rank: number, lat = 35.7, lon = 139.79): Place => ({
  id, name, local, rank, lat, lon, cat: "religious", tier: "spot", why: null, wiki: null, web: null, img: null,
});

const places = [
  place("Q1", "Tokyo Tower", "東京タワー", 1, 35.6586, 139.7454),
  place("Q2", "Sensō-ji", "浅草寺", 2, 35.7148, 139.7967),
  place("Q3", "Asakusa Shrine", "浅草神社", 9, 35.7153, 139.7974),
  place("Q4", "Meiji Jingū", "明治神宮", 3, 35.6764, 139.6993),
  place("Q5", "Kaminarimon", "雷門", 40, 35.7111, 139.7963),
  place("Q6", "Hanayashiki", "花やしき", 5, 35.7155, 139.7948),
];
const index = indexPlaces(places);
const names = (q: string) => search(index, q).map((p) => p.name);

test("fold strips macrons, case and punctuation", () => {
  assert.equal(fold("Sensō-ji"), "sensoji");
  assert.equal(fold("Meiji Jingū"), "meijijingu");
  assert.equal(fold("東京タワー"), "東京タワー");
});

test("romanized queries match names with macrons and hyphens", () => {
  assert.deepEqual(names("senso"), ["Sensō-ji"]);
  assert.deepEqual(names("sensoji"), ["Sensō-ji"]);
  assert.deepEqual(names("Senso-ji"), ["Sensō-ji"]);
  assert.deepEqual(names("jingu"), ["Meiji Jingū"]);
});

test("local-script queries match local names, one character is enough", () => {
  assert.deepEqual(names("浅草"), ["Sensō-ji", "Asakusa Shrine"]);
  assert.deepEqual(names("雷"), ["Kaminarimon"]);
});

test("prefix matches outrank substring matches, then rank decides", () => {
  assert.deepEqual(names("to"), ["Tokyo Tower"]);
  assert.deepEqual(names("shrine"), ["Asakusa Shrine"]);
  assert.deepEqual(names("a"), []);
});

test("nearby picks the best-ranked places within walking range, nearest first, excluding itself", () => {
  const senso = places[1]!;
  assert.deepEqual(nearby(places, senso).map((n) => n.place.name), ["Asakusa Shrine", "Hanayashiki", "Kaminarimon"]);
});

test("routes round-trip city and place, unknown cities fall back", () => {
  assert.deepEqual(parseRoute("#shanghai/Q8686", "tokyo"), { city: "shanghai", place: "Q8686" });
  assert.deepEqual(parseRoute("#tokyo", "shanghai"), { city: "tokyo", place: null });
  assert.deepEqual(parseRoute("#paris/Q1", "tokyo"), { city: "tokyo", place: null });
  assert.deepEqual(parseRoute("", "tokyo"), { city: "tokyo", place: null });
});

test("distances round to friendly units", () => {
  assert.equal(formatDistance(0.012), "50 m");
  assert.equal(formatDistance(0.43), "450 m");
  assert.equal(formatDistance(2.345), "2.3 km");
  assert.equal(formatDistance(14.6), "15 km");
});

test("photos point straight at the Commons thumbnail and file page", () => {
  assert.deepEqual(photo("5/58/Tokyo_Tower_2023.jpg", 500), {
    src: "https://upload.wikimedia.org/wikipedia/commons/thumb/5/58/Tokyo_Tower_2023.jpg/500px-Tokyo_Tower_2023.jpg",
    page: "https://commons.wikimedia.org/wiki/File:Tokyo_Tower_2023.jpg",
  });
  assert.match(photo("a/ab/上海.jpg", 120).src, /thumb\/a\/ab\/%E4%B8%8A%E6%B5%B7\.jpg\/120px-%E4%B8%8A%E6%B5%B7\.jpg$/);
});
