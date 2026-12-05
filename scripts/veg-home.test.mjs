// Vegetarian home on Home (veg build, 0180, point 136; packages/api/src/home.ts): the store's rows are
// shared by every customer, so the customer's package carries the choice and the app and website
// apply it the same way: non-veg (or no veg mark on a shelf with food) moved last, or left out.
// Run: node --test scripts/veg-home.test.mjs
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
const H = await import("../packages/api/src/home.ts");

const cats = [
  { id: "c-home", parent_id: null, slug: "household-essentials" },
  { id: "c-clean", parent_id: "c-home", slug: "cleaners" },
  { id: "c-food", parent_id: null, slug: "grocery" },
  { id: "c-atta", parent_id: "c-food", slug: "atta-rice-dal" },
];
const bottom = { mode: "bottom", no_food: ["household-essentials"], shelves: [] };
const hide = { ...bottom, mode: "hide" };
const card = (id, is_veg, category_id) => ({ id, is_veg, category_id });
const veg = card("veg", true, "c-atta");
const nonveg = card("egg", false, "c-atta");
const unmarkedFood = card("unmarked-food", null, "c-atta");
const unmarkedSoap = card("soap", null, "c-clean");
const unknownShelf = card("no-shelf", null, null);

test("what counts as non-veg: marked non-veg, or no veg mark on a shelf with food (unknown shelf too)", () => {
  assert.equal(H.vegNot(veg, cats, bottom), false);
  assert.equal(H.vegNot(nonveg, cats, bottom), true);
  assert.equal(H.vegNot(unmarkedFood, cats, bottom), true);
  // A shelf without food and every shelf under it.
  assert.equal(H.vegNot(unmarkedSoap, cats, bottom), false);
  assert.equal(H.vegNot(unknownShelf, cats, bottom), true);
  // Marked non-veg stays non-veg even on a shelf without food.
  assert.equal(H.vegNot(card("x", false, "c-clean"), cats, bottom), true);
});

test("the choice from the customer's package; none when off or on a Business package", () => {
  assert.equal(H.homeVeg(null), null);
  assert.equal(H.homeVeg({ veg: null }), null);
  assert.equal(H.homeVeg({ veg: { mode: "off", no_food: [], shelves: [] } }), null);
  assert.deepEqual(H.homeVeg({ veg: hide }), hide);
});

test("a store row: non-veg moved to the bottom, or hidden completely; off leaves it as it is", () => {
  const place = { kind: "popular", title: "Popular", items: [nonveg, veg, unmarkedFood, unmarkedSoap] };
  assert.equal(H.vegPlace(place, cats, null), place);
  assert.deepEqual(H.vegPlace(place, cats, bottom).items.map((i) => i.id), ["veg", "soap", "egg", "unmarked-food"]);
  assert.deepEqual(H.vegPlace(place, cats, hide).items.map((i) => i.id), ["veg", "soap"]);
});

test("brands keep their veg products; a combo with any non-veg item counts as non-veg", () => {
  const brands = { kind: "brands", title: "Brands", items: [
    { id: "b-meat", products: [nonveg] },
    { id: "b-mixed", products: [nonveg, veg] },
  ] };
  const h = H.vegPlace(brands, cats, hide).items;
  assert.deepEqual(h.map((b) => b.id), ["b-mixed"]);
  assert.deepEqual(h[0].products.map((p) => p.id), ["veg"]);
  const b = H.vegPlace(brands, cats, bottom).items;
  assert.deepEqual(b.map((x) => x.id), ["b-mixed", "b-meat"]);
  assert.deepEqual(b[0].products.map((p) => p.id), ["veg", "egg"]);
  const combos = { kind: "combos", title: "Combos", items: [{ id: "breakfast", items: [veg, nonveg] }, { id: "dal", items: [veg] }] };
  assert.deepEqual(H.vegPlace(combos, cats, hide).items.map((c) => c.id), ["dal"]);
  assert.deepEqual(H.vegPlace(combos, cats, bottom).items.map((c) => c.id), ["dal", "breakfast"]);
});

test("Home: the store's rows follow the choice; the customer's own rows come from the server already", () => {
  const store = {
    places: [{ kind: "popular", title: "Popular", items: [nonveg, veg, unmarkedSoap, unmarkedFood, card("v2", true, "c-atta"), card("v3", true, "c-atta")] }],
    categories: cats,
    row_min_items: 3,
  };
  const pkg = (v, places = []) => ({ places, order: {}, place_order: ["popular"], veg: v });
  const row = (p) => H.arrangeHome(store, p).find((x) => x.type === "place" && x.place.kind === "popular")?.place.items.map((i) => i.id);
  assert.deepEqual(row(pkg(null)), ["egg", "veg", "soap", "unmarked-food", "v2", "v3"]);
  assert.deepEqual(row(pkg(bottom)), ["veg", "soap", "v2", "v3", "egg", "unmarked-food"]);
  assert.deepEqual(row(pkg(hide)), ["veg", "soap", "v2", "v3"]);
  // The customer's own row of the same kind is shown as the server made it.
  assert.deepEqual(row(pkg(hide, [{ kind: "popular", title: "mine", items: [veg] }])), ["veg"]);
});

test("the categories grid: shelves with only non-veg here move last, or are left out", () => {
  const deps = [
    { slug: "meat-fish", children: [{ slug: "chicken" }, { slug: "fish" }] },
    { slug: "grocery", children: [{ slug: "eggs" }, { slug: "atta-rice-dal" }, { slug: "oil" }] },
  ];
  const personal = (mode) => ({ category_order: [], tile_order: {}, veg: { mode, no_food: [], shelves: ["meat-fish", "chicken", "fish", "eggs"] } });
  const b = H.arrangeCategories(deps, personal("bottom"));
  assert.deepEqual(b.map((d) => d.slug), ["grocery", "meat-fish"]);
  assert.deepEqual(b[0].children.map((c) => c.slug), ["atta-rice-dal", "oil", "eggs"]);
  const h = H.arrangeCategories(deps, personal("hide"));
  assert.deepEqual(h.map((d) => d.slug), ["grocery"]);
  assert.deepEqual(h[0].children.map((c) => c.slug), ["atta-rice-dal", "oil"]);
  // Off: the plain order.
  assert.deepEqual(H.arrangeCategories(deps, { category_order: [], tile_order: {} }).map((d) => d.slug), ["meat-fish", "grocery"]);
});
