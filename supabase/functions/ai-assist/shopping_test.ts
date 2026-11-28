import { assert, assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.14";

import { HttpError } from "../_shared/http.ts";
import type { StoreCandidate } from "./order.ts";
import { type Input, NoProviderAnswered, type Provider, ProviderError, type ProviderName } from "./providers.ts";
import { type Call, listToOrder, photoSearch, smartSearch, stripWake, voiceOrder } from "./shopping.ts";
import type { Json } from "./util.ts";
import { EMPTY_SLOTS } from "./intents.ts";

/** A provider that answers with fixed JSON (or fails), and remembers what it was asked. */
class FakeProvider implements Provider {
  readonly model = "fake";
  readonly contextChars = 10_000;
  readonly usage = { input: 0, output: 0 };
  readonly seen: Input[] = [];
  constructor(readonly name: ProviderName, private answer: unknown | Error, readonly readsImages = true) {}
  extract(input: Input): Promise<unknown> {
    this.seen.push(input);
    if (this.answer instanceof Error) return Promise.reject(this.answer);
    return Promise.resolve(this.answer);
  }
  costUsd() {
    return 0;
  }
}

const product = (name: string, unit: string, amount: number, base: "g" | "ml" | "pc", price: number, extra: Partial<StoreCandidate> = {}): StoreCandidate => ({
  product_id: `${name}|${unit}`,
  slug: name.toLowerCase(),
  name,
  brand: null,
  unit,
  price,
  mrp: price,
  available: true,
  image: null,
  is_veg: true,
  amount,
  base,
  usual: false,
  ...extra,
});

const CATALOGUE: Record<string, StoreCandidate[]> = {
  tomato: [product("Tomato", "1 kg", 1000, "g", 3900), product("Kissan Tomato Ketchup", "950 g", 950, "g", 15000)],
  potato: [product("Potato", "1 kg", 1000, "g", 3000), product("Baby Potato", "500 g", 500, "g", 4500), product("Potato", "1 kg", 1000, "g", 5500, { brand: "Brand X", product_id: "x" })],
  onion: [product("Onion", "1 kg", 1000, "g", 4000)],
  bread: [product("White Bread", "400 g", 400, "g", 4500)],
  eggs: [product("Eggs", "6 pcs", 6, "pc", 4800)],
  "sunflower oil": [product("Sunflower Oil", "1 L", 1000, "ml", 16000, { brand: "Fortune" })],
};

/** The database as the AI role sees it: only ai_store_candidates, over a tiny catalogue. */
const fakeDb = () => {
  const calls: { fn: string; args: Json }[] = [];
  const call: Call = <T>(fn: string, args: Json = {}) => {
    calls.push({ fn, args });
    if (fn !== "ai_store_candidates") return Promise.reject(new Error(`permission denied for function ${fn}`));
    const max = args.p_max_price as number | null | undefined;
    const terms = args.p_terms as string[];
    return Promise.resolve(terms.map((term) => ({ term, candidates: (CATALOGUE[term.toLowerCase()] ?? []).filter((c) => !max || c.price <= max) })) as T);
  };
  return { call, calls };
};

const STORE = "11111111-1111-1111-1111-111111111111";

/** An answer in the assistant's schema (ASSIST_SCHEMA): an intent, items, search, every slot, unclear. */
const said = (intent: string, items: Json[] = [], extra: { search?: string | null; slots?: Json; unclear?: string[] } = {}) => ({
  intent,
  items,
  search: extra.search ?? null,
  slots: { ...EMPTY_SLOTS, ...(extra.slots ?? {}) },
  unclear: extra.unclear ?? [],
});

Deno.test("voice order: the AI reads items; products and prices come only from the catalogue; unclear items ask", async () => {
  const ai = new FakeProvider("gemini", said("add_items", [
    { as_said: "ek kilo tamatar", quantity: 1, unit: "kg", search_terms: ["tomato", "tamatar"] },
    { as_said: "do aloo", quantity: 2, unit: null, search_terms: ["potato", "aloo"] },
    // An invented product and price in the AI's words change nothing: only search terms are used.
    { as_said: "saffron ₹1", quantity: 1, unit: "pack", search_terms: ["saffron"] },
  ]));
  const db = fakeDb();
  const out = await voiceOrder({ call: db.call, providers: [ai], skipped: [], body: { store_id: STORE, text: "Hey RATION ek kilo tamatar aur do aloo, call 98480 22338", lang: "hi" } });
  const lines = out.output.lines as { status: string; choice: string | null; candidates: { name: string; price: number; packs: number }[] }[];
  assertEquals(lines.map((l) => l.status), ["clear", "ask", "missing"]);
  assertEquals(lines[0].choice, "Tomato|1 kg");
  assertEquals(lines[0].candidates[0].price, 3900);
  assertEquals(lines[1].candidates.map((c) => [c.name, c.price, c.packs]), [["Potato", 3000, 2], ["Baby Potato", 4500, 2], ["Potato", 5500, 2]]);
  assertEquals(out.provider?.name, "gemini");
  assertEquals(out.inputSummary, { characters: 42, lines: 3, language: "hi", intent: "add_items" });
  assertEquals([out.output.intent, out.output.kind], ["add", "add_items"]);
  // The prompt: the customer's words without the wake phrase or phone number; English only, so no language is named.
  assertStringIncludes(ai.seen[0].text, "ek kilo tamatar aur do aloo, call [number]");
  assert(!ai.seen[0].text.includes("98480"));
  assert(!/Hindi|chose/.test(ai.seen[0].system));
  // The AI role read only the catalogue.
  assertEquals([...new Set(db.calls.map((c) => c.fn))], ["ai_store_candidates"]);
});

Deno.test("voice order: an item with no match is searched again with its next term", async () => {
  const ai = new FakeProvider("local", said("add_items", [{ as_said: "andalu", quantity: 6, unit: "piece", search_terms: ["egg pack", "eggs"] }]));
  const db = fakeDb();
  const out = await voiceOrder({ call: db.call, providers: [ai], skipped: [], body: { store_id: STORE, text: "six andalu" } });
  const line = (out.output.lines as { status: string; search_terms: string[]; candidates: { packs: number }[] }[])[0];
  assertEquals([line.status, line.search_terms[0], line.candidates[0].packs], ["clear", "eggs", 1]);
  assertEquals(db.calls.length, 2);
});

Deno.test("voice order: Indian languages skip the local model when a stronger one is set up; alone, it is used", async () => {
  const answer = said("add_items");
  const local = new FakeProvider("local", answer);
  const gemini = new FakeProvider("gemini", answer);
  const out = await voiceOrder({ call: fakeDb().call, providers: [local, gemini], skipped: [], body: { store_id: STORE, text: "ఒక కిలో టమాటా", lang: "te" } });
  assertEquals([out.provider?.name, local.seen.length], ["gemini", 0]);
  assertEquals(out.attempts, [{ provider: "local", error: "weaker at Indian languages" }]);
  const alone = await voiceOrder({ call: fakeDb().call, providers: [local], skipped: [], body: { store_id: STORE, text: "ఒక కిలో టమాటా", lang: "te" } });
  assertEquals(alone.provider?.name, "local");
});

Deno.test("voice order: no AI answers, fixed rules still read the order (nothing recorded as AI)", async () => {
  const broken = new FakeProvider("gemini", new ProviderError("Gemini: 503"));
  const out = await voiceOrder({ call: fakeDb().call, providers: [broken], skipped: [], body: { store_id: STORE, text: "add 1 tomato and half kg onion" } });
  assertEquals(out.provider, null);
  assertEquals(out.output.ai_unavailable, true);
  const lines = out.output.lines as { status: string; ai: boolean; choice: string | null }[];
  assertEquals(lines.map((l) => [l.status, l.ai, l.choice]), [["clear", false, "Tomato|1 kg"], ["clear", false, "Onion|1 kg"]]);
});

Deno.test("voice order: a search request is passed on; bad requests are refused", async () => {
  const ai = new FakeProvider("gemini", said("search", [], { search: "cold drinks" }));
  const out = await voiceOrder({ call: fakeDb().call, providers: [ai], skipped: [], body: { store_id: STORE, text: "show me cold drinks" } });
  assertEquals([out.output.intent, out.output.kind, out.output.search], ["search", "search", "cold drinks"]);
  await assertRejects(() => voiceOrder({ call: fakeDb().call, providers: [ai], skipped: [], body: { store_id: STORE, text: "   " } }), HttpError);
});

Deno.test("AI search: searches and a price limit become filters on real products", async () => {
  const ai = new FakeProvider("gemini", { searches: ["Bread", "eggs", "bread", "caviar"], max_price_rupees: 46, veg_only: false, note: "Breakfast items under ₹46" });
  const db = fakeDb();
  const out = await smartSearch({ call: db.call, providers: [ai], skipped: [], body: { store_id: STORE, query: "breakfast things under 46", lang: "en" } });
  assertEquals(db.calls[0].args.p_max_price, 4600);
  assertEquals(out.output.searches, ["bread", "eggs", "caviar"]);
  assertEquals(out.output.product_ids, ["White Bread|400 g"], "eggs at ₹48 are over the limit; caviar is not stocked");
  assertEquals(out.output.note, "Breakfast items under ₹46");
  assertEquals(out.subjectType, "search");
});

Deno.test("AI search: the veg filter only when the request asks for veg (a fixed rule)", async () => {
  const plan = { searches: ["cake", "chips"], max_price_rupees: null, veg_only: true, note: "Party things" };
  for (const [query, veg] of [["things for a birthday party", false], ["veg snacks for a party", true], ["non-veg starters", false], ["eggless cake", true]] as const) {
    const db = fakeDb();
    const out = await smartSearch({ call: db.call, providers: [new FakeProvider("local", plan)], skipped: [], body: { store_id: STORE, query, lang: "en" } });
    assertEquals([db.calls[0].args.p_veg_only, out.output.veg_only], [veg, veg], query);
  }
});

Deno.test("AI search: when no AI answers, the caller falls back to the normal search", async () => {
  await assertRejects(
    () => smartSearch({ call: fakeDb().call, providers: [new FakeProvider("local", { nope: 1 })], skipped: [], body: { store_id: STORE, query: "something for dal tadka" } }),
    NoProviderAnswered,
  );
});

Deno.test("product photo: needs a provider that reads photos; most specific search first; the photo is not kept", async () => {
  const local = new FakeProvider("local", {}, false);
  const ai = new FakeProvider("gemini", { what: "A 1 litre pack of sunflower oil", product_name: "Sunflower Oil", brand: "Fortune", size: "1 L", search_terms: ["sunflower oil", "oil"] });
  const out = await photoSearch({ call: fakeDb().call, providers: [local, ai], skipped: [], body: { store_id: STORE, image: { media_type: "image/jpeg", data: "aGVsbG8=" }, lang: "en" } });
  assertEquals(out.output.search_terms, ["Fortune Sunflower Oil", "Sunflower Oil", "sunflower oil", "oil"]);
  assertEquals(out.output.product_ids, ["Sunflower Oil|1 L"]);
  assertEquals(out.attempts, [{ provider: "local", error: "does not read photos" }]);
  assertEquals(out.inputSummary.photo, true);
  assert(!JSON.stringify(out.output).includes("aGVsbG8="), "the photo is not in the record");
  await assertRejects(() => photoSearch({ call: fakeDb().call, providers: [ai], skipped: [], body: { store_id: STORE, image: { media_type: "image/bmp", data: "x" } } }), HttpError);
});

Deno.test("photo of a written list (any script) becomes the same order lines as speech", async () => {
  const out = await listToOrder(fakeDb().call, STORE, {
    lines: [{ as_written: "టమాటా 1 కేజీ", quantity: 1, unit: "కేజీ", search_terms: ["tomato", "టమాటా"] }, { as_written: "గుడ్లు 12", quantity: 12, unit: null, search_terms: ["eggs"] }],
    unreadable: ["???"],
  });
  const lines = out.lines as { status: string; unit: string | null; candidates: { packs: number }[] }[];
  assertEquals(lines.map((l) => [l.status, l.unit, l.candidates[0].packs]), [["clear", "kg", 1], ["clear", null, 2]]);
  assertEquals(out.unclear, ["???"]);
});

Deno.test("the wake phrase is taken off in any script", () => {
  assertEquals(stripWake("Hey RATION, add milk"), "add milk");
  // The brand RationMart (brandlegal build): one word, two words or with a hyphen.
  assertEquals(stripWake("Hey RationMart, add milk"), "add milk");
  assertEquals(stripWake("hey ration mart 2 kg sugar"), "2 kg sugar");
  assertEquals(stripWake("हे राशन एक किलो चीनी"), "एक किलो चीनी");
  assertEquals(stripWake("add ration card"), "add ration card");
  // The wake phrase Mira (28 Nov 2026), alone or after a greeting; a word that only starts like it stays.
  assertEquals(stripWake("Mira, add milk"), "add milk");
  assertEquals(stripWake("hey meera 2 kg sugar"), "2 kg sugar");
  assertEquals(stripWake("miracle cream"), "miracle cream");
  // Meera alone is a name and a brand ("Meera shampoo"): kept.
  assertEquals(stripWake("Meera shampoo"), "Meera shampoo");
});
