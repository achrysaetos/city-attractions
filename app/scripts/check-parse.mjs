// Boundary parsing must never crash boot or a whole city: a malformed hash and an out-of-range
// numeric HTML entity each used to throw. Run: node --experimental-strip-types scripts/check-parse.mjs
import { parseRoute, initialRoute } from "../src/route.ts";
import { parseCityData } from "../src/places.ts";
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

process.exitCode = failed ? 1 : 0;
