// node --test: the check for prices that look wrong (scripts/catalog/price-check.mjs): sizes read in base
// units, the same kind of product compared, a pack priced as one piece caught, nothing written but the sheet.
import assert from "node:assert/strict";
import { test } from "node:test";

import { checkPrices, kindOf, loadItems, parseSize, report, unitPrice } from "./catalog/price-check.mjs";

test("sizes in base units, and the price per 100 g, 100 ml or piece", () => {
  assert.deepEqual(parseSize("500 g"), { amount: 500, base: "g" });
  assert.deepEqual(parseSize("1.5 kg"), { amount: 1500, base: "g" });
  assert.deepEqual(parseSize("1 L"), { amount: 1000, base: "ml" });
  assert.deepEqual(parseSize("4 x 200 ml"), { amount: 800, base: "ml" });
  assert.deepEqual(parseSize("Pack of 10"), { amount: 10, base: "piece" });
  assert.deepEqual(parseSize("1 dozen"), { amount: 12, base: "piece" });
  assert.deepEqual(parseSize("1 sachet"), { amount: 1, base: "piece" });
  assert.deepEqual(parseSize("1 set"), { amount: 1, base: "piece" });
  assert.deepEqual(parseSize("30 m"), { amount: 30, base: "m" });
  assert.deepEqual(parseSize("200 sheets"), { amount: 200, base: "sheet" });
  assert.equal(parseSize("assorted"), null);
  assert.deepEqual(unitPrice({ unit_label: "250 g", mrp: 5000 }), { base: "g", value: 2000 });
  assert.deepEqual(unitPrice({ unit_label: "Pack of 10", mrp: 2400 }), { base: "piece", value: 240 });
  assert.equal(kindOf({ name: "Figaro Extra Virgin Olive Oil", brand: "Figaro" }), "olive oil");
  assert.equal(kindOf({ name: "Lay's Salted Potato Chips", brand: "Lay's" }), "potato chip");
  assert.equal(kindOf({ name: "Bottle Brushes (Unbranded)", brand: null }), "bottle brush");
});

const item = (over) => ({ where: "catalogue", brand: "Brand", subcategory: "drinks-juices-hydration-drinks", ...over });

test("a box of 10 priced as one sachet is caught, against its own other size and against similar products", () => {
  // The Electral case (26 Nov 2026): "Pack of 10" at the price of one sachet.
  const items = [
    item({ slug: "electral-1", name: "Electral ORS Powder", brand: "Electral", unit_label: "1 sachet", mrp: 2400 }),
    item({ slug: "electral-10", name: "Electral ORS Powder", brand: "Electral", unit_label: "Pack of 10", mrp: 2400 }),
    item({ slug: "a", name: "A ORS Powder", brand: "A", unit_label: "Pack of 10", mrp: 22000 }),
    item({ slug: "b", name: "B ORS Powder", brand: "B", unit_label: "Pack of 5", mrp: 11500 }),
    item({ slug: "c", name: "C ORS Powder", brand: "C", unit_label: "1 sachet", mrp: 2500 }),
    // Another kind on the same shelf is not compared.
    item({ slug: "d", name: "D Sports Drink", brand: "D", unit_label: "1 pc", mrp: 5000 }),
  ];
  const r = checkPrices(items);
  assert.deepEqual(r.sizes.map((s) => [s.item.slug, s.other.slug, Math.round(1 / s.ratio)]), [["electral-10", "electral-1", 10]]);
  assert.deepEqual(r.neighbours.map((x) => x.item.slug), ["electral-10"]);
  assert.equal(Math.round(1 / r.neighbours[0].ratio), 10);
  // Within 3 times of the others: nothing.
  assert.deepEqual(checkPrices(items.filter((i) => i.slug !== "electral-10")).neighbours, []);
  // Too few similar products: no comparison.
  assert.deepEqual(checkPrices(items.filter((i) => ["electral-10", "a", "b"].includes(i.slug))).neighbours, []);
  const md = report(r, { date: "26 Nov 2026" });
  assert.match(md, /^# Prices that look wrong/);
  assert.match(md, /\| Electral ORS Powder \| catalogue \| Pack of 10 \| Rs 24 \| Rs 2.40 a piece \| 1 sachet at Rs 24 \(Rs 24 a piece\) \| 10.0 times cheaper \|/);
  assert.match(md, /It changes nothing/);
});

test("the repository's catalogue and batch files: every size read, Electral's two sizes agree", () => {
  const items = loadItems();
  assert.ok(items.length > 7000);
  const r = checkPrices(items);
  assert.equal(r.unparsed.length, 0, `sizes not read: ${r.unparsed.map((i) => `${i.slug} ${i.unit_label}`).join(", ")}`);
  assert.ok(!r.sizes.some((s) => /electral/.test(s.item.slug)), "Electral's sachet and box agree");
});
