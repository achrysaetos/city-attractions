// Boundary parsing must never crash boot or a whole city: a malformed hash and an out-of-range
// numeric HTML entity each used to throw. Run: node --experimental-strip-types scripts/check-parse.mjs
import { parseRoute, initialRoute } from "../src/route.ts";
import { applyDetails, parseCityData } from "../src/places.ts";
import { splitCity } from "../src/cityFiles.ts";
import { publisherName, recommendedBy } from "../src/details.ts";
import { cityList } from "../src/domain.ts";

const cities = cityList();
let failed = false;
const check = (name, fn) => {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}: ${e.message}`);
  }
};
const eq = (a, b, what) => { if (a !== b) throw new Error(`${what}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };

check("malformed percent-encoding in the hash does not throw", () => {
  const bad = parseRoute("#/tokyo/%E0%A4%A", cities);
  eq(bad?.city, "tokyo", "parseRoute keeps the well-formed city");
  eq(bad?.placeId, null, "parseRoute drops the malformed place");
  eq(parseRoute("#/%E0%A4%A", cities), null, "parseRoute malformed city");
  const r = initialRoute("#/tokyo/%E0%A4%A", cities);
  eq(r.city, "tokyo", "initialRoute falls back to the city");
  eq(r.placeId, null, "initialRoute drops the malformed place");
});

check("ids from every source round-trip through the hash", () => {
  for (const id of ["Q183536", "wv:asannoniwa", "food:jialing-market-breakfast-stalls", "w123456", "wv:豫园"]) {
    const r = parseRoute(`#/tokyo/${encodeURIComponent(id)}`, cities);
    eq(r?.placeId, id, `placeId ${id}`);
  }
});

check("a well-formed hash still parses", () => {
  const r = parseRoute("#/tokyo/Q183536", cities);
  eq(r.city, "tokyo", "city");
  eq(r.placeId, "Q183536", "placeId");
});

const row = (over) => ({
  id: "QX", name: "Test Place", lat: 35.68, lon: 139.75, cat: "sight", tier: "spot", rank: 1,
  why: "A perfectly good reason to visit this place that is long enough to keep.",
  ...over,
});

check("a numeric entity above U+10FFFF does not throw and does not lose the place", () => {
  const { places } = parseCityData("tokyo", { places: [row({ name: "Bad &#1114112; Name", why: "Reason &#x110000; with an out of range entity in it, long enough." }), row({ id: "QY", name: "Good Place" })] });
  eq(places.length, 2, "both places parse");
  if (places[0].why.includes("�") === false && places[0].name.includes("�") === false) throw new Error("out-of-range entity was not replaced");
});

check("ordinary entities still decode", () => {
  const { places } = parseCityData("tokyo", { places: [row({ name: "Tom &amp; Jerry &#8212; Live" })] });
  eq(places[0].name, "Tom & Jerry — Live", "decoded name");
});

check("the pins file carries aka, so search is complete at first paint", () => {
  const { pins } = splitCity({ places: [row({ aka: ["Kannon Hall"], tip: "card only" })] });
  eq(JSON.stringify(pins.places[0].aka), JSON.stringify(["Kannon Hall"]), "aka in pins");
  eq("tip" in pins.places[0], false, "card-only fields stay out of pins");
});

check("a place's why reaches its card through the pins and details split", () => {
  const why = "Colonial-era banks line the west bank opposite the Pudong towers.";
  const { pins, details } = splitCity({ places: [row({ why })] });
  const merged = applyDetails(parseCityData("tokyo", pins), details);
  eq(merged.places[0].why, why, "why after the details merge");
});

check("details merge parses the base rows once: untouched places keep identity", () => {
  const base = parseCityData("tokyo", { places: [row({}), row({ id: "QY", name: "Other Place" })] });
  const merged = applyDetails(base, { QX: { tip: "Arrive before the crowds." } });
  eq(merged.places[0].tip, "Arrive before the crowds.", "detail field applied");
  eq(merged.places[1] === base.places[1], true, "place without details is the same object");
  eq(merged.places[0].name, base.places[0].name, "base fields are not re-parsed");
  eq(merged.byId.get("QX") === merged.places[0], true, "byId follows the merge");
});

check("sources parse at the boundary: only http(s) URLs, deduplicated", () => {
  const { places } = parseCityData("tokyo", { places: [row({ sources: ["https://www.japan-guide.com/a", "notaurl", 42, "https://www.japan-guide.com/a", "http://timeout.com/b"] })] });
  eq(JSON.stringify(places[0].sources), JSON.stringify(["https://www.japan-guide.com/a", "http://timeout.com/b"]), "sources");
});

check("publisher names map known domains and fall back to the bare domain", () => {
  const cases = [
    ["https://www.japan-guide.com/e/e3000.html", "Japan Guide"],
    ["https://www.timeout.com/tokyo", "Time Out"],
    ["https://en.wikivoyage.org/wiki/Tokyo", "Wikivoyage"],
    ["https://www.lonelyplanet.com/japan/tokyo", "Lonely Planet"],
    ["https://www.gotokyo.org/en/spot/1", "GO TOKYO"],
    ["https://www.smartshanghai.com/venue/1", "SmartShanghai"],
    ["https://en.wikipedia.org/wiki/Tokyo_Tower", "Wikipedia"],
    ["https://www.example.com/x", "example.com"],
    ["https://sub.example.co.uk/x", "sub.example.co.uk"],
  ];
  for (const [url, want] of cases) eq(publisherName(url), want, url);
  eq(publisherName("notaurl"), null, "unparseable");
});

check("recommendedBy deduplicates by publisher, first URL wins", () => {
  const got = recommendedBy({ sources: ["https://www.japan-guide.com/a", "https://japan-guide.com/b", "https://en.wikipedia.org/wiki/X", "https://example.com/1"] });
  eq(JSON.stringify(got), JSON.stringify([
    { name: "Japan Guide", url: "https://www.japan-guide.com/a" },
    { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/X" },
    { name: "example.com", url: "https://example.com/1" },
  ]), "recommendedBy");
  eq(JSON.stringify(recommendedBy({})), "[]", "no sources");
});

process.exitCode = failed ? 1 : 0;
