// Sizes under one product on the website and in the app (packages/api/src/catalog.ts): one card per
// product with sizes (the default size, else the first in stock; "from" the lowest price; few left),
// products without sizes untouched, and the product details block.
// Run: node --test scripts/sizes.test.mjs
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const C = await import("../packages/api/src/catalog.ts");

const group = { id: "g1", name: "Toor Dal", kind: "loose", default_product_id: "kg" };
const p = (id, unit_label, price, available, extra = {}) => ({
  id, slug: id, name: "Toor Dal", description: null, unit_label, mrp: price + 500, price, images: [], is_veg: true, category_id: "c",
  brand_name: null, available, orderable: true, group, ...extra,
});

test("one card per product with sizes, where its first size appears; others untouched", () => {
  const half = p("half", "500 g", 6000, 8);
  const kg = p("kg", "1 kg", 11000, 3);
  const two = p("two", "2 kg", 21000, 0);
  const milk = { ...p("milk", "500 ml", 3000, 10), name: "Milk", group: null };
  const sizes = new Map([["g1", [half, kg, two]]]);
  const out = C.groupSizes([half, milk, kg, two], sizes, 5);
  assert.deepEqual(out.map((x) => x.id), ["kg", "milk"]);
  const card = out[0];
  assert.equal(card.unit_label, "1 kg", "the card shows the default size");
  assert.equal(card.from_price, 6000, "from the lowest price of the sizes in stock");
  assert.deepEqual(card.sizes.map((s) => s.id), ["half", "kg", "two"]);
  assert.deepEqual(card.sizes.map((s) => s.few_left), [false, true, false], "3 left is few; out of stock is not 'few'");
  assert.equal(C.hasSizes(card), true);
  assert.equal(out[1], milk, "a product without sizes is left as it is");
  assert.equal(C.hasSizes(milk), false);
});

test("the default size out of stock: the card is the first size in stock", () => {
  const half = p("half", "500 g", 6000, 2);
  const kg = p("kg", "1 kg", 11000, 0);
  const [card] = C.groupSizes([kg], new Map([["g1", [half, kg]]]), 5);
  assert.equal(card.id, "half");
  assert.equal(card.available, 2);
  const [none] = C.groupSizes([kg], new Map([["g1", [{ ...half, available: 0 }, kg]]]), 5);
  assert.equal(none.id, "kg", "nothing in stock: the default size, shown out of stock");
  assert.equal(none.from_price, 6000);
});

test("a group with one size offered here is a plain product", () => {
  const kg = p("kg", "1 kg", 11000, 3);
  const [only] = C.groupSizes([kg], new Map([["g1", [kg]]]), 5);
  assert.equal(only, kg);
  assert.equal(C.hasSizes(only), false);
});

test("product details: the rows a pack shows, and the loose line", () => {
  const d = {
    kind: "packed", packed_by: "supplier", manufacturer: "Sri Ram Foods", manufacturer_address: "Plot 4, Medchal, Telangana",
    country_of_origin: "India", net_quantity: "500 g", best_before: null, customer_care: "1800 123 4567", basin_best_before: null, store_fssai: null,
  };
  assert.deepEqual(C.productDetailRows(d).map((r) => r[0]), ["Packer", "Address", "Country of origin", "Net quantity", "Customer care"]);
  assert.equal(C.looseDetailsLine({ store_fssai: "12345678901234" }), "Packed fresh for your order from our loose stock · Net quantity as ordered · FSSAI 12345678901234");
  assert.equal(C.looseDetailsLine({ store_fssai: null }), "Packed fresh for your order from our loose stock · Net quantity as ordered");
});
