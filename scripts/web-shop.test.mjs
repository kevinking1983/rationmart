// The website's shop pages (w-shop build): the wake phrase "Mira", the search filters and sort, and
// the handwritten list as the customer fixes it with AI chat. Pure functions in apps/web.
// Run: node --test scripts/web-shop.test.mjs
// Node strips the TypeScript types; the hook finds extensionless imports and gives "@ration/api" the
// two package files these use (the whole package needs a bundler).
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const api = pathToFileURL(new URL("../packages/api/src/", import.meta.url).pathname).href;
const shim = "data:text/javascript," + encodeURIComponent(`export * from "${api}browse.ts"; export * from "${api}catalog.ts";`);
register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { if (s === "@ration/api") return { url: ${JSON.stringify(shim)}, shortCircuit: true }; try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
// The wake phrase: the shared detector the app uses too (packages/api, Assistant.wakePhrase).
const W = await import("../packages/api/src/assistant.ts");
const F = await import("../apps/web/src/components/product/filters.ts");
const P = await import("../apps/web/src/components/smart/photoLines.ts");

test("Mira wakes the assistant: at the start, after a greeting, in the ways speech services write it", () => {
  assert.deepEqual(W.wakePhrase("Mira, add 2 kg onions"), { heard: true, rest: "add 2 kg onions" });
  assert.deepEqual(W.wakePhrase("hey Meera add milk"), { heard: true, rest: "add milk" });
  assert.deepEqual(W.wakePhrase("OK Myra"), { heard: true, rest: "" });
  assert.deepEqual(W.wakePhrase("Mirah. what's in my cart?"), { heard: true, rest: "what's in my cart?" });
  assert.equal(W.wakePhrase("मीरा एक किलो चीनी").heard, true);
  assert.equal(W.wakePhrase("హే మీరా").heard, true);
  // Not in the middle of other talk, and not a longer word.
  assert.equal(W.wakePhrase("my friend Meera said hello").heard, false);
  assert.equal(W.wakePhrase("Miranda is here").heard, false);
  assert.equal(W.wakePhrase("that was a mirage").heard, false);
  // The old phrase no longer wakes it on the website.
  assert.equal(W.wakePhrase("Hey RationMart, add milk").heard, false);
});

const prod = (id, o = {}) => ({ id, slug: id, name: id, description: null, unit_label: "1 kg", mrp: 10000, price: 10000, images: [], is_veg: true, category_id: "c", brand_name: null, available: 5, orderable: true, ...o });

test("search filters: only groups that narrow the list, with counts", () => {
  const list = [
    prod("a", { unit_label: "5 kg", price: 25500, mrp: 34000, brand_name: "Aashirvaad" }),
    prod("b", { unit_label: "5 kg", price: 31500, mrp: 44900, brand_name: "Pillsbury" }),
    prod("c", { unit_label: "1 kg", price: 7200, mrp: 7200, brand_name: "Aashirvaad", available: 0 }),
  ];
  const groups = F.searchGroups(list);
  const keys = groups.map((g) => g.key);
  assert.deepEqual(keys, ["sort", "size", "price", "brand", "diet", "offers"]);
  assert.deepEqual(groups.find((g) => g.key === "size").options.map((o) => [o.label, o.count]), [["5 kg", 2], ["1 kg", 1]]);
  assert.deepEqual(groups.find((g) => g.key === "brand").options.map((o) => [o.value, o.count]), [["Aashirvaad", 2], ["Pillsbury", 1]]);
  // All veg: one diet choice is still shown (it says what the list is); one brand alone would not be.
  assert.equal(F.searchGroups([prod("x", { brand_name: "One" })]).some((g) => g.key === "brand"), false);
});

test("search filters and sort: in stock first, then the chosen order", () => {
  const list = [
    prod("dear", { unit_label: "1 kg", price: 8100, mrp: 8500 }),
    prod("cheap", { unit_label: "5 kg", price: 25500, mrp: 34000 }),
    prod("out", { unit_label: "500 g", price: 2000, mrp: 4000, available: 0 }),
  ];
  assert.deepEqual(F.applySearchFilters(list, { sort: ["per_kg"] }).map((p) => p.id), ["cheap", "dear", "out"]);
  assert.deepEqual(F.applySearchFilters(list, { sort: ["price_asc"] }).map((p) => p.id), ["dear", "cheap", "out"]);
  assert.deepEqual(F.applySearchFilters(list, { sort: ["discount"] }).map((p) => p.id), ["cheap", "dear", "out"]);
  assert.deepEqual(F.applySearchFilters(list, { size: ["5 kg"] }).map((p) => p.id), ["cheap"]);
  assert.deepEqual(F.applySearchFilters(list, { price: ["under100"] }).map((p) => p.id), ["dear", "out"]);
  assert.deepEqual(F.applySearchFilters(list, { offers: ["on_offer", "in_stock"] }).map((p) => p.id), ["dear", "cheap"]);
});

test("a category's filters are the database's: sort, one brand, veg", () => {
  const groups = F.categoryGroups([{ name: "A", count: 3 }, { name: "B", count: 1 }], true);
  assert.deepEqual(groups.map((g) => [g.key, g.type]), [["sort", "radio"], ["brand", "radio"], ["diet", "radio"]]);
  assert.deepEqual(F.toBrowseOptions({ sort: ["price_asc"], brand: ["A"], diet: ["nonveg"] }), { sort: "price_asc", brand: "A", veg: false });
  assert.deepEqual(F.toBrowseOptions({}), { sort: "shelf", brand: null, veg: null });
});

const cand = (id, name, available = true, price = 5000) => ({ product_id: id, name, brand: null, unit: "1 kg", price, available, image: null });
const reading = {
  lines: [
    { n: 1, text: "Kandi pappu", candidates: [cand("toor", "Toor Dal")], packs: 1 },
    { n: 2, text: "Atta 5 kg", candidates: [cand("atta5", "Chakki Atta 5 kg")], packs: 1 },
    { n: 3, text: "Agar…", candidates: [cand("agar", "Agarbatti")], packs: 1 },
    { n: 4, text: "", candidates: [], packs: 1 },
  ],
};

test("the handwritten list: soft guesses, then the customer's AI chat changes", () => {
  const lines = P.linesFromReading(reading);
  assert.equal(P.guessText(lines[0]), "Toor Dal?");
  assert.equal(P.guessText(lines[3]), "Not sure yet");
  // Only the list goes to the AI: as written, the guess and the packs.
  assert.deepEqual(P.fixInput(lines)[0], { n: 1, written: "Kandi pappu", product: "Toor Dal", quantity: 1 });
  const fixed = P.applyFix(lines, {
    changes: [
      { n: 3, action: "replace", before: "Agarbatti", as_written: "ajwain", quantity: 100, unit: "g", packs: 1, search_terms: ["ajwain"], candidates: [cand("ajw", "Ajwain 100 g", false), cand("ajw2", "Ajwain 50 g")] },
      { n: 2, action: "packs", before: "Atta 5 kg", as_written: "atta", quantity: null, unit: null, packs: 2, search_terms: [], candidates: [] },
      { n: 4, action: "remove", before: null, as_written: "", quantity: null, unit: null, packs: 1, search_terms: [], candidates: [] },
      { n: null, action: "add", before: null, as_written: "sugar 1 kg", quantity: 1, unit: "kg", packs: 1, search_terms: ["sugar"], candidates: [cand("sug", "Sugar 1 kg")] },
    ],
  });
  assert.equal(fixed[2].product.product_id, "ajw2", "the first one in stock");
  assert.equal(fixed[1].packs, 2);
  assert.equal(fixed[1].product.product_id, "atta5", "packs alone keep the product");
  assert.equal(fixed[3].removed, true);
  assert.deepEqual(fixed[4], { n: 5, written: "sugar 1 kg", product: cand("sug", "Sugar 1 kg"), packs: 1, removed: false });
  assert.deepEqual(P.cartLines(fixed), [
    { product_id: "toor", quantity: 1 },
    { product_id: "atta5", quantity: 2 },
    { product_id: "ajw2", quantity: 1 },
    { product_id: "sug", quantity: 1 },
  ]);
  // The reading itself is unchanged (the customer can still send the photo as it is).
  assert.equal(lines[2].product.product_id, "agar");
});
