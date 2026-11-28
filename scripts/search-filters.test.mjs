// The search filter sheet (packages/api/src/searchFilters.ts, m-shop build): groups only from the
// results' own data, counts that keep the other groups' choices, removable chips, and the sorts.
// Run: node --test scripts/search-filters.test.mjs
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
const F = await import("../packages/api/src/searchFilters.ts");

const p = (id, unit_label, price, extra = {}) => ({
  id, slug: id, name: id, description: null, unit_label, mrp: price, price, images: [], is_veg: null, category_id: "c", brand_name: null,
  available: 10, orderable: true, rating_avg: null, rating_count: 0, ...extra,
});

const atta = [
  p("chakki-5", "5 kg", 25500, { brand_name: "Chakki", mrp: 34000, is_veg: true }),
  p("shudh-5", "5kg", 26500, { brand_name: "Shudh", mrp: 26500, is_veg: true }),
  p("multi-5", "5 Kg", 31500, { brand_name: "Right Grain", mrp: 44900, is_veg: true, rating_avg: 4.4, rating_count: 2378 }),
  p("multi-1", "1 kg", 7200, { brand_name: "Right Grain", mrp: 9500, is_veg: true }),
  p("bunch", "1 bunch", 2000, { brand_name: "Farm", available: 0 }),
];

test("sizes are one option however they are written; groups need two options with products", () => {
  const groups = F.filterGroups(atta);
  const size = groups.find((g) => g.key === "size");
  assert.deepEqual(size.options.map((o) => [o.key, o.count]), [["1 kg", 1], ["5 kg", 3], ["1 bunch", 1]]);
  // Everything marked is veg: a Diet group with one option would not help.
  assert.equal(groups.find((g) => g.key === "diet"), undefined);
  // Under ₹50 (the bunch), ₹50 to ₹100 (1 kg), ₹200 to ₹500 (the three 5 kg packs).
  assert.deepEqual(groups.find((g) => g.key === "price").options.map((o) => o.key), ["0-50", "50-100", "200-500"]);
  assert.ok(groups.find((g) => g.key === "stock"), "one product is out of stock, so In stock only narrows the list");
  assert.ok(groups.find((g) => g.key === "rating"), "one product's stars are shown");
});

test("options in one group widen, groups narrow; counts keep the other groups' choices", () => {
  const f = { size: ["5 kg"], offers: ["25"] };
  assert.deepEqual(F.applySearchFilters(atta, f).map((x) => x.id), ["chakki-5", "multi-5"]);
  const brand = F.filterGroups(atta, f).find((g) => g.key === "brand");
  assert.deepEqual(brand.options.map((o) => [o.key, o.count]), [["Right Grain", 1], ["Chakki", 1]]);
  assert.equal(F.filtersOn(f), 2);
  assert.deepEqual(F.applySearchFilters(atta, { size: ["5 kg", "1 kg"] }).map((x) => x.id), ["chakki-5", "shudh-5", "multi-5", "multi-1"]);
});

test("chips name each option on and toggling takes it off", () => {
  const f = { size: ["5 kg"], price: ["200-500"], diet: ["veg"], stock: ["in_stock"] };
  assert.deepEqual(F.filterChips(f).map((c) => c.label), ["5 kg", "₹200 to ₹500", "Veg", "In stock"]);
  const off = F.toggleFilter(f, "size", "5 kg");
  assert.equal(off.size, undefined);
  assert.equal(F.filtersOn(off), 3);
});

test("sorts keep in stock first; price per kg puts sizes without a measure last; discount and rating", () => {
  assert.equal(F.applySearchFilters(atta, {}, "price_asc").at(-1).id, "bunch", "out of stock last");
  assert.deepEqual(F.applySearchFilters(atta, {}, "unit_price").map((x) => x.id), ["chakki-5", "shudh-5", "multi-5", "multi-1", "bunch"]);
  assert.equal(F.applySearchFilters(atta, {}, "discount")[0].id, "multi-5");
  assert.equal(F.applySearchFilters(atta, {}, "rating")[0].id, "multi-5");
  assert.deepEqual(F.applySearchFilters(atta, {}, "relevance").map((x) => x.id), ["chakki-5", "shudh-5", "multi-5", "multi-1", "bunch"]);
});

test("an option already on stays in its group even when nothing matches it any more", () => {
  const groups = F.filterGroups(atta, { brand: ["Nobody"] });
  assert.ok(groups.find((g) => g.key === "brand").options.some((o) => o.key === "Nobody"));
});
