import { assertEquals } from "jsr:@std/assert@1.0.14";

import { buildLine, cleanItems, interleave, isVariant, languageOf, packsFor, parseSpoken, type StoreCandidate, toUnit, wantedAmount } from "./order.ts";

const product = (name: string, unit: string, amount: number | null, base: "g" | "ml" | "pc" | null, extra: Partial<StoreCandidate> = {}): StoreCandidate => ({
  product_id: name.toLowerCase().replace(/\W+/g, "-") + "-" + unit.replace(/\W+/g, ""),
  slug: name.toLowerCase(),
  name,
  brand: null,
  unit,
  price: 3000,
  mrp: 3500,
  available: true,
  image: null,
  is_veg: true,
  amount,
  base,
  usual: false,
  ...extra,
});

Deno.test("quantities: half kg, a dozen, packets", () => {
  assertEquals(wantedAmount(0.5, "kg"), { amount: 500, base: "g" });
  assertEquals(wantedAmount(1, "dozen"), { amount: 12, base: "pc" });
  assertEquals(wantedAmount(2, "pack"), null);
  assertEquals(packsFor({ quantity: 0.5, unit: "kg" }, { amount: 500, base: "g" }), { packs: 1, size_match: true });
  assertEquals(packsFor({ quantity: 2, unit: "kg" }, { amount: 1000, base: "g" }), { packs: 2, size_match: true });
  assertEquals(packsFor({ quantity: 0.5, unit: "kg" }, { amount: 1000, base: "g" }), { packs: 1, size_match: false });
  assertEquals(packsFor({ quantity: 1, unit: "dozen" }, { amount: 6, base: "pc" }), { packs: 2, size_match: true });
  assertEquals(packsFor({ quantity: 2, unit: "pack" }, { amount: 500, base: "ml" }), { packs: 2, size_match: false });
  assertEquals(packsFor({ quantity: 3, unit: null }, { amount: null, base: null }), { packs: 3, size_match: false });
  assertEquals(packsFor({ quantity: 500, unit: null }, { amount: null, base: null }).packs, 50, "never more than 50 packs");
});

Deno.test("variants are the same item, not things made from it", () => {
  assertEquals(isVariant("potato", "Baby Potato"), true);
  assertEquals(isVariant("potatoes", "Potato"), true);
  assertEquals(isVariant("potato", "Pringles Potato Crisps"), false);
  assertEquals(isVariant("toor dal", "Tata Sampann Toor Dal"), true);
  assertEquals(isVariant("tomato", "Aloo Bhujia (Loose)"), false);
});

Deno.test("several variants: ask which, best fits first", () => {
  const line = buildLine({ as_said: "1 aloo", quantity: 1, unit: null, search_terms: ["potato", "aloo"] }, [
    product("Potato", "1 kg", 1000, "g"),
    product("Baby Potato", "500 g", 500, "g"),
    product("Pringles Potato Crisps", "107 g", 107, "g"),
  ], true);
  assertEquals(line.status, "ask");
  assertEquals(line.candidates.map((c) => c.name), ["Potato", "Baby Potato", "Pringles Potato Crisps"]);
  assertEquals(line.ai, true);
});

Deno.test("clear when one fits: the only variant, the size said, the usual, the brand said", () => {
  const only = buildLine({ as_said: "1 tomato", quantity: 1, unit: null, search_terms: ["tomato"] }, [product("Tomato", "1 kg", 1000, "g"), product("Kissan Tomato Ketchup", "950 g", 950, "g")], true);
  assertEquals([only.status, only.why, only.choice], ["clear", "only", "tomato-1kg"]);

  const size = buildLine({ as_said: "half kg tomato", quantity: 0.5, unit: "kg", search_terms: ["tomato"] }, [product("Tomato", "1 kg", 1000, "g"), product("Organic Tomato", "500 g", 500, "g")], true);
  assertEquals([size.status, size.why, size.choice], ["clear", "size", "organic-tomato-500g"]);

  const usual = buildLine({ as_said: "milk", quantity: null, unit: null, search_terms: ["milk"] }, [product("Toned Milk", "500 ml", 500, "ml"), product("Full Cream Milk", "500 ml", 500, "ml", { usual: true })], true);
  assertEquals([usual.status, usual.why], ["clear", "usual"]);

  const brand = buildLine({ as_said: "amul butter", quantity: null, unit: null, search_terms: ["butter"] }, [
    product("Butter", "100 g", 100, "g", { brand: "Amul" }),
    product("Butter", "100 g", 100, "g", { brand: "Mother Dairy", product_id: "md" }),
  ], true);
  assertEquals([brand.status, brand.why], ["clear", "brand"]);
});

Deno.test("nothing in stock: missing; out-of-stock items are never chosen", () => {
  const line = buildLine({ as_said: "saffron", quantity: null, unit: null, search_terms: ["saffron"] }, [product("Saffron", "1 g", 1, "g", { available: false })], false);
  assertEquals([line.status, line.choice], ["missing", null]);
  assertEquals(buildLine({ as_said: "x", quantity: null, unit: null, search_terms: ["x"] }, [], false).status, "missing");
});

Deno.test("fallback rules read a spoken order without AI", () => {
  assertEquals(parseSpoken("Hey RATION add 1 tomato and half kg onions, 2 packets milk and a dozen eggs"), [
    { as_said: "add 1 tomato", quantity: 1, unit: null, search_terms: ["tomato"] },
    { as_said: "half kg onions", quantity: 0.5, unit: "kg", search_terms: ["onions"] },
    { as_said: "2 packets milk", quantity: 2, unit: "pack", search_terms: ["milk"] },
    { as_said: "a dozen eggs", quantity: 1, unit: "dozen", search_terms: ["eggs"] },
  ]);
  assertEquals(parseSpoken("ek kilo tamatar aur do aloo").map((i) => [i.quantity, i.unit, i.search_terms[0]]), [[1, "kg", "tamatar"], [2, null, "aloo"]]);
  assertEquals(parseSpoken("half a kg sugar").map((i) => [i.quantity, i.unit, i.search_terms[0]]), [[0.5, "kg", "sugar"]]);
  assertEquals(parseSpoken("2kg rice").map((i) => [i.quantity, i.unit, i.search_terms[0]]), [[2, "kg", "rice"]]);
});

Deno.test("the AI's items are cleaned; units from lists in any script are understood", () => {
  const cleaned = cleanItems([
    { as_said: "rice", quantity: -2, unit: "sack" as never, search_terms: [" rice ", "", "chawal", "x", "y"] },
    { as_said: "dal", quantity: 1, unit: "kg", search_terms: [] },
  ]);
  assertEquals(cleaned[0], { as_said: "rice", quantity: null, unit: null, search_terms: ["rice", "chawal", "x"] });
  assertEquals(cleaned[1].search_terms, ["dal"]);
  assertEquals([toUnit("kgs"), toUnit("కేజీ"), toUnit("किलो"), toUnit("லிட்டர்"), toUnit("packets"), toUnit("bunch"), toUnit(null)], ["kg", "kg", "kg", "l", "pack", "pack", null]);
  assertEquals([languageOf("te-IN"), languageOf("xx"), languageOf(undefined)], ["te", "en", "en"]);
});

Deno.test("AI search results take turns between searches, without repeats", () => {
  const g = (...ids: string[]) => ({ candidates: ids.map((product_id) => ({ product_id })) });
  assertEquals(interleave([g("a", "b", "c"), g("d", "a"), g("e")], 10), ["a", "d", "e", "b", "c"]);
  assertEquals(interleave([g("a", "b", "c"), g("d")], 2), ["a", "d"]);
});

Deno.test("a count of things sold in packs of several is a count of pieces", () => {
  assertEquals(packsFor({ quantity: 12, unit: null }, { amount: 6, base: "pc" }), { packs: 2, size_match: true });
  assertEquals(packsFor({ quantity: 2, unit: null }, { amount: 6, base: "pc" }), { packs: 2, size_match: false });
});

Deno.test("the fallback reader takes off the wake phrase by the assistant's rule: Meera alone is a brand (fixes build)", () => {
  assertEquals(parseSpoken("Meera shampoo 2").map((i) => [i.quantity, i.search_terms[0]]), [[2, "meera shampoo"]]);
  assertEquals(parseSpoken("Myra soap").map((i) => i.search_terms[0]), ["myra soap"]);
  assertEquals(parseSpoken("hey meera 2 kg sugar").map((i) => [i.quantity, i.unit, i.search_terms[0]]), [[2, "kg", "sugar"]]);
  assertEquals(parseSpoken("Mira, 1 kg rice").map((i) => [i.quantity, i.unit, i.search_terms[0]]), [[1, "kg", "rice"]]);
  assertEquals(parseSpoken("ok Myra add milk").map((i) => i.search_terms[0]), ["milk"]);
});
