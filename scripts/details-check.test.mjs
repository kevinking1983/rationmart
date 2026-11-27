// node --test scripts/details-check.test.mjs: the researched legal details of the images-v1 catalogue
// (scripts/catalog/details-check.mjs): the shape of brand-details.json and loose-details.json, that every
// key is a real brand or loose entry of the batch files, and that the committed files pass.
import assert from "node:assert/strict";
import { test } from "node:test";

import * as D from "./catalog/details-check.mjs";

const entries = [
  { slug: "fortune-besan", brand: "Fortune" },
  { slug: "fortune-sooji", brand: "Fortune" },
  { slug: "amul-butter", brand: "Amul" },
  { slug: "frozen-green-peas", brand: null },
  { label: "a repeat", same_as: "fortune-besan" },
];
const { brands, loose } = D.catalogueKeys(entries.filter((e) => e.slug));

const good = {
  manufacturer: "AWL Agri Business Limited",
  address: "Fortune House, Near Navrangpura Railway Crossing, Ahmedabad 380009, Gujarat",
  consumer_care: "1800 572 9999",
  country_of_origin: "India",
  kind: "marketer",
  source: "https://example.com/contact",
  confidence: "medium",
};

test("brands and loose entries come from the batch files' entries with a slug", () => {
  assert.deepEqual([...brands], [["Fortune", 2], ["Amul", 1]]);
  assert.deepEqual([...loose.keys()], ["frozen-green-peas"]);
});

test("brand records: a full record passes; values may be left out, but not all of them", () => {
  assert.deepEqual(D.checkBrandDetails({ Fortune: good }, brands), []);
  assert.deepEqual(D.checkBrandDetails({ Amul: { manufacturer: "GCMMF", source: "https://amul.com/m/organisation", confidence: "low" } }, brands), []);
  assert.match(D.checkBrandDetails({ Amul: { source: "https://amul.com/x", confidence: "low" } }, brands).join(), /no value at all/);
});

test("brand records: unknown brands, bad kinds, bad sources and stray fields are problems", () => {
  assert.match(D.checkBrandDetails({ Fortunee: good }, brands).join(), /no entry in the batch files/);
  assert.match(D.checkBrandDetails({ Fortune: { ...good, kind: "maker" } }, brands).join(), /kind must be/);
  assert.match(D.checkBrandDetails({ Fortune: { ...good, source: "the pack" } }, brands).join(), /one https:\/\/ link/);
  assert.match(D.checkBrandDetails({ Fortune: { ...good, source: undefined } }, brands).join(), /must be non-empty text/);
  assert.match(D.checkBrandDetails({ Fortune: { ...good, confidence: "sure" } }, brands).join(), /confidence/);
  assert.match(D.checkBrandDetails({ Fortune: { ...good, phone: "1" } }, brands).join(), /unknown field "phone"/);
  assert.match(D.checkBrandDetails({ Fortune: { ...good, consumer_care: "" } }, brands).join(), /non-empty text/);
  assert.match(D.checkBrandDetails({ Fortune: { ...good, country_of_origin: "india?" } }, brands).join(), /country's name/);
  const { manufacturer, ...noName } = good;
  assert.ok(manufacturer);
  assert.match(D.checkBrandDetails({ Fortune: noName }, brands).join(), /needs the company's name/);
  assert.match(D.checkBrandDetails([], brands).join(), /one object/);
});

test("loose records: GST rate, price per unit in paise and shelf life, each with a source", () => {
  const rec = { tax_rate: 5, price_per: { unit: "kg", paise: 24000 }, shelf_life_days: 365, source: "price: https://example.com/peas (26 Nov 2026)", confidence: "low" };
  assert.deepEqual(D.checkLooseDetails({ "frozen-green-peas": rec }, loose), []);
  assert.deepEqual(D.checkLooseDetails({ "frozen-green-peas": { tax_rate: 0, source: "https://cbic-gst.gov.in/x", confidence: "medium" } }, loose), []);
  assert.match(D.checkLooseDetails({ "fortune-besan": rec }, loose).join(), /not a loose/);
  assert.match(D.checkLooseDetails({ "frozen-green-peas": { ...rec, tax_rate: 12 } }, loose).join(), /tax_rate must be one of 0, 5, 18, 40/);
  assert.match(D.checkLooseDetails({ "frozen-green-peas": { ...rec, price_per: { unit: "g", paise: 10 } } }, loose).join(), /unit must be/);
  assert.match(D.checkLooseDetails({ "frozen-green-peas": { ...rec, price_per: { unit: "kg", paise: 240.5 } } }, loose).join(), /whole number of paise/);
  assert.match(D.checkLooseDetails({ "frozen-green-peas": { ...rec, shelf_life_days: 0 } }, loose).join(), /shelf_life_days/);
  assert.match(D.checkLooseDetails({ "frozen-green-peas": { ...rec, source: "memory" } }, loose).join(), /https:\/\/ link/);
  assert.match(D.checkLooseDetails({ "frozen-green-peas": { source: "https://a.b/c", confidence: "low" } }, loose).join(), /no value at all/);
});

test("the committed brand-details.json and loose-details.json pass", () => {
  const r = D.checkAll();
  assert.deepEqual(r.errors, []);
  assert.ok(Object.keys(r.brandData).length > 0, "brand-details.json has records");
});
