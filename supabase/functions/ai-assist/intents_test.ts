import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.14";

import { cleanRead, cleanSlots, EMPTY_SLOTS, INTENTS, legacyIntent, PRODUCT_INTENTS, ruleRead, unitPrice } from "./intents.ts";
import type { StoreCandidate } from "./order.ts";
import { ASSIST_INTENTS, ASSIST_SCHEMA, ASSIST_SYSTEM } from "./prompts.ts";
import { type Input, type Provider, ProviderError, type ProviderName } from "./providers.ts";
import { type Call, voiceOrder } from "./shopping.ts";
import { type Json, schemaProblem } from "./util.ts";
import EVAL_CASES from "./evals/cases.json" with { type: "json" };

class FakeProvider implements Provider {
  readonly model = "fake";
  readonly contextChars = 10_000;
  readonly usage = { input: 0, output: 0 };
  readonly readsImages = true;
  readonly seen: Input[] = [];
  constructor(readonly name: ProviderName, private answer: unknown | Error) {}
  extract(input: Input): Promise<unknown> {
    this.seen.push(input);
    return this.answer instanceof Error ? Promise.reject(this.answer) : Promise.resolve(this.answer);
  }
  costUsd() {
    return 0;
  }
}

const c = (id: string, name: string, unit: string, amount: number, base: "g" | "ml" | "pc", price: number, extra: Partial<StoreCandidate> = {}): StoreCandidate => ({
  product_id: id, slug: id, name, brand: null, unit, price, mrp: price, available: true, image: null, is_veg: true, amount, base, usual: false, ...extra,
});
const CATALOGUE: Record<string, StoreCandidate[]> = {
  "toor dal": [c("dal1", "Toor Dal", "1 kg", 1000, "g", 18500), c("dal5", "Toor Dal", "500 g", 500, "g", 8900, { brand: "Tata" }), c("dal2", "Toor Dal", "2 kg", 2000, "g", 39000, { available: false })],
  ghee: [c("ghee1", "Cow Ghee", "1 L", 1000, "ml", 65000, { available: false }), c("ghee2", "Desi Ghee", "500 ml", 500, "ml", 30000)],
  milk: [c("milk", "Toned Milk", "500 ml", 500, "ml", 2800)],
  tomato: [c("tom", "Tomato", "1 kg", 1000, "g", 3900)],
  onion: [c("oni", "Onion", "1 kg", 1000, "g", 4000)],
};
const fakeDb = () => {
  const calls: { fn: string; args: Json }[] = [];
  const call: Call = <T>(fn: string, args: Json = {}) => {
    calls.push({ fn, args });
    if (fn !== "ai_store_candidates") return Promise.reject(new Error(`permission denied for function ${fn}`));
    return Promise.resolve((args.p_terms as string[]).map((term) => ({ term, candidates: CATALOGUE[term.toLowerCase()] ?? [] })) as T);
  };
  return { call, calls };
};
const STORE = "11111111-1111-1111-1111-111111111111";
const said = (intent: string, items: Json[] = [], slots: Json = {}, search: string | null = null) => ({ intent, items, search, slots: { ...EMPTY_SLOTS, ...slots }, unclear: [] });
const item = (as_said: string, terms: string[], quantity: number | null = null, unit: string | null = null) => ({ as_said, quantity, unit, search_terms: terms });

Deno.test("the schema: one intent enum, every slot required (nullable), the add_items items shape unchanged", () => {
  const props = ASSIST_SCHEMA.properties as Record<string, Json>;
  assertEquals((props.intent as Json).enum, Object.keys(ASSIST_INTENTS));
  assertEquals(INTENTS.length, 35);
  assertEquals(Object.keys(props), ["intent", "items", "search", "slots", "unclear"]);
  assertEquals(Object.keys(((props.items as Json).items as Json).properties as Json), ["as_said", "quantity", "unit", "search_terms"]);
  assertEquals(((props.slots as Json).required as string[]).sort(), Object.keys(EMPTY_SLOTS).sort());
  // A full answer fits; a missing slot does not (so a provider that drops slots is tried again or the next one used).
  assertEquals(schemaProblem(ASSIST_SCHEMA, said("track_order")), null);
  assert(schemaProblem(ASSIST_SCHEMA, { ...said("track_order"), slots: {} }) !== null);
  assert(schemaProblem(ASSIST_SCHEMA, said("cancel_everything")) !== null);
  // The prompt lists every intent, and says the AI never answers.
  const system = ASSIST_SYSTEM(false);
  for (const k of INTENTS) assertStringIncludes(system, `- ${k}: `);
  assertStringIncludes(system, "Never give prices, products, order details or answers");
  // English only until the language upgrade: it reads customers' everyday words, and names no language for them to be answered in.
  assertStringIncludes(system, "everyday Indian words");
  assert(!/Telugu|Hindi|Tamil|chose/.test(system), "no language named");
});

Deno.test("slots are cleaned: known values, sensible numbers, short texts; anything else is null", () => {
  const s = cleanSlots({
    cart_action: "explode", order_ref: null, order_number: " rt-26-4829-1036-5571 ", dish: "  dal tadka ", servings: 400, amount_rupees: 1999.6, period: "year",
    people: 4, problem: "wrong_item", rating: 9, coupon_code: "welcome 50", address_hint: "office", payment_method: "upi", substitution: "remove",
    help_topic: "returns", language: "ta",
  });
  assertEquals(s, {
    ...EMPTY_SLOTS, order_ref: "number", order_number: "RT26482910365571", dish: "dal tadka", amount_rupees: 2000, people: 4, problem: "wrong_item",
    coupon_code: "WELCOME50", address_hint: "office", substitution: "remove", help_topic: "returns", language: "ta",
  });
  assertEquals(cleanSlots(null), EMPTY_SLOTS);
  // An intent the schema does not know: items read means an order, otherwise unknown.
  assertEquals(cleanRead({ intent: "add", items: [item("2 milk", ["milk"], 2)] } as never).intent, "add_items");
  assertEquals(cleanRead({ intent: "refund_everyone", items: [] } as never).intent, "unknown");
  assertEquals(cleanRead(said("recipe", Array.from({ length: 30 }, (_, i) => item(`x${i}`, [`x${i}`]))) as never).items.length, 15);
});

Deno.test("legacy reading for older app builds, and which intents match products", () => {
  assertEquals(legacyIntent("add_items", 2), "add");
  assertEquals(legacyIntent("recipe", 3), "add");
  assertEquals(legacyIntent("search", 0), "search");
  assertEquals(legacyIntent("price", 1), "other");
  assertEquals(legacyIntent("track_order", 0), "other");
  for (const k of ["track_order", "cancel_order", "wallet_balance", "report_problem", "help", "unknown"]) assert(!PRODUCT_INTENTS.has(k), k);
  assertEquals(unitPrice(8900, 500, "g"), 17800);
  assertEquals(unitPrice(30000, 500, "ml"), 60000);
  assertEquals(unitPrice(4800, 6, "pc"), 800);
  assertEquals(unitPrice(100, null, null), null);
});

Deno.test("no AI: fixed phrases choose common intents (English and Latin-letter Hindi/Telugu), else items to add", () => {
  assertEquals(ruleRead("where is my order").intent, "track_order");
  assertEquals(ruleRead("order kab aayega").intent, "track_order");
  assertEquals(ruleRead("cancel my order please").intent, "cancel_order");
  assertEquals(ruleRead("what is my wallet balance").intent, "wallet_balance");
  assertEquals(ruleRead("any offers today").intent, "offers");
  assertEquals(ruleRead("same as last time").slots.order_ref, "last");
  assertEquals(ruleRead("the milk was missing").slots.problem, "missing");
  assertEquals(ruleRead("is cash on delivery available").slots.help_topic, "cash_on_delivery");
  assertEquals(ruleRead("place my order").intent, "checkout");
  const add = ruleRead("1 kg tomato and half kg onion");
  assertEquals([add.intent, add.items.length], ["add_items", 2]);
});

Deno.test("voice order: an order question is classified only; nothing about the customer is read or sent", async () => {
  const ai = new FakeProvider("gemini", said("track_order", [], { order_number: "RT26517300100231" }));
  const db = fakeDb();
  const out = await voiceOrder({ call: db.call, providers: [ai], skipped: [], body: { store_id: STORE, text: "where is order RT26517300100231? call me on 98480 22338", lang: "en" } });
  assertEquals(out.output, { intent: "other", kind: "track_order", slots: { ...EMPTY_SLOTS, order_ref: "number", order_number: "RT26517300100231" }, search: null, lines: [], unclear: [] });
  assertEquals(db.calls.length, 0, "the server reads no orders: the app does, with the customer's session");
  assertEquals(out.inputSummary, { characters: 52, lines: 0, language: "en", intent: "track_order" });
  // The prompt: the system text and the customer's words (phone removed), nothing else.
  assertEquals(Object.keys(ai.seen[0]).sort(), ["system", "text"]);
  assertEquals(ai.seen[0].text, "<said>\nwhere is order RT26517300100231? call me on [number]\n</said>");
});

Deno.test("voice order: order numbers reach the AI as RATION writes them; phone numbers do not", async () => {
  for (const [text, sent, intent, slots] of [
    ["where is my order rt 26 4829 1010 0045", "where is my order RT26482910100045", "track_order", { order_number: "RT26482910100045" }],
    ["rate order RT 2651 7300 1002 31 four stars, my number is 98480 22338", "rate order RT26517300100231 four stars, my number is [number]", "rate_order", { order_number: "RT26517300100231", rating: 4 }],
    ["RT 26 4829 1010 0052 lo paalu raaledu", "RT26482910100052 lo paalu raaledu", "report_problem", { order_number: "RT26482910100052", problem: "missing" }],
    ["order rt26 4829 1010 0031 kab aayega", "order RT26482910100031 kab aayega", "track_order", { order_number: "RT26482910100031" }],
  ] as const) {
    const ai = new FakeProvider("gemini", said(intent, [], slots));
    const out = await voiceOrder({ call: fakeDb().call, providers: [ai], skipped: [], body: { store_id: STORE, text, lang: "en" } });
    assertEquals(ai.seen[0].text, `<said>\n${sent}\n</said>`, text);
    assertEquals((out.output.slots as Json).order_number, slots.order_number, text);
    assertEquals((out.output.slots as Json).order_ref, "number", text);
  }
  // However the AI writes the number, the app gets RATION's form (it finds the order among the customer's own).
  const ai = new FakeProvider("gemini", said("track_order", [], { order_number: "rt 26 4829 1010 0031" }));
  const loose = await voiceOrder({ call: fakeDb().call, providers: [ai], skipped: [], body: { store_id: STORE, text: "where is RT26482910100031", lang: "en" } });
  assertEquals((loose.output.slots as Json).order_number, "RT26482910100031");
  const odd = await voiceOrder({ call: fakeDb().call, providers: [new FakeProvider("gemini", said("track_order", [], { order_number: "12345" }))], skipped: [], body: { store_id: STORE, text: "order 12345", lang: "en" } });
  assertEquals((odd.output.slots as Json).order_number, "12345", "a number RATION does not write is passed on as cleaned");
});

Deno.test("no AI: an order number said is read by the fixed rules too", () => {
  const r = (text: string) => ruleRead(text);
  assertEquals([r("where is RT26482910100045").intent, r("where is RT26482910100045").slots.order_number, r("where is RT26482910100045").slots.order_ref], ["track_order", "RT26482910100045", "number"]);
  assertEquals([r("RT26517300100231 kab aayega").intent, r("RT26517300100231 kab aayega").slots.order_number], ["track_order", "RT26517300100231"]);
  assertEquals([r("RT26482910100052 milk missing").intent, r("RT26482910100052 milk missing").slots.order_number, r("RT26482910100052 milk missing").slots.problem], ["report_problem", "RT26482910100052", "missing"]);
  assertEquals([r("repeat my last order RT26517300100100").intent, r("repeat my last order RT26517300100100").slots.order_ref], ["reorder", "number"]);
  assertEquals([r("cancel RT26482910100045").intent, r("cancel RT26482910100045").slots.order_number], ["cancel_order", "RT26482910100045"]);
  // A ticket or purchase order number is not an order number; no number, no slot.
  assertEquals(r("where is my order").slots.order_number, null);
  assertEquals(r("track RTT260000012").slots.order_number, null);
});

Deno.test("voice order: product questions read more options, with the price per kg or litre; cheaper puts the best price first", async () => {
  const price = await voiceOrder({ call: fakeDb().call, providers: [new FakeProvider("gemini", said("price", [item("toor dal", ["toor dal"])]))], skipped: [], body: { store_id: STORE, text: "toor dal ka rate kya hai", lang: "hi" } });
  const lines = price.output.lines as { candidates: { product_id: string; unit_price: number | null }[] }[];
  assertEquals(lines[0].candidates.map((x) => [x.product_id, x.unit_price]), [["dal1", 18500], ["dal5", 17800], ["dal2", 19500]]);
  const db = fakeDb();
  const cheaper = await voiceOrder({ call: db.call, providers: [new FakeProvider("gemini", said("cheaper_option", [item("toor dal", ["toor dal"])]))], skipped: [], body: { store_id: STORE, text: "sasta toor dal", lang: "hi" } });
  assertEquals((cheaper.output.lines as { candidates: { product_id: string }[] }[])[0].candidates.map((x) => x.product_id), ["dal5", "dal1", "dal2"]);
  assertEquals(db.calls[0].args.p_per_term, 10);
  assertEquals([cheaper.output.kind, cheaper.output.intent], ["cheaper_option", "other"]);
});

Deno.test("voice order: substitute and notify-me keep the out-of-stock item with the in-stock options", async () => {
  const out = await voiceOrder({ call: fakeDb().call, providers: [new FakeProvider("gemini", said("substitute", [item("ghee", ["ghee"])]))], skipped: [], body: { store_id: STORE, text: "ghee is out of stock, what else", lang: "en" } });
  const line = (out.output.lines as { status: string; candidates: { product_id: string; available: boolean }[] }[])[0];
  assertEquals(line.candidates.map((x) => [x.product_id, x.available]), [["ghee2", true], ["ghee1", false]]);
  assertEquals(line.status, "clear");
});

Deno.test("voice order: a recipe's ingredients are matched like an order (legacy intent add)", async () => {
  const ai = new FakeProvider("gemini", said("recipe", [item("toor dal 250 g", ["toor dal"], 250, "g"), item("2 tomatoes", ["tomato"], 2, null), item("1 onion", ["onion"], 1, null)], { dish: "dal tadka", servings: 4 }));
  const out = await voiceOrder({ call: fakeDb().call, providers: [ai], skipped: [], body: { store_id: STORE, text: "dal tadka ke liye saman, 4 log", lang: "hi" } });
  assertEquals([out.output.intent, out.output.kind, (out.output.slots as Json).dish], ["add", "recipe", "dal tadka"]);
  assertEquals((out.output.lines as unknown[]).length, 3);
});

Deno.test("voice order: Telugu-English and Hindi-English requests keep the intent and slots the AI gave", async () => {
  const cases: [string, Json][] = [
    ["naa order ekkada undi", said("track_order")],
    ["coupon WELCOME50 apply cheyyi", said("apply_coupon", [], { coupon_code: "welcome50" })],
    ["office address ki pampu", said("choose_address", [], { address_hint: "office" })],
    ["milk nahi aaya, refund chahiye", said("report_problem", [item("milk", ["milk", "doodh"])], { problem: "missing" })],
    ["telugu lo matladu", said("change_language", [], { language: "te" })],
  ];
  for (const [text, answer] of cases) {
    const out = await voiceOrder({ call: fakeDb().call, providers: [new FakeProvider("gemini", answer)], skipped: [], body: { store_id: STORE, text, lang: "te" } });
    assertEquals(out.output.kind, answer.intent, text);
  }
});

Deno.test("voice order: when no AI answers, fixed phrases still choose the intent", async () => {
  const out = await voiceOrder({ call: fakeDb().call, providers: [new FakeProvider("gemini", new ProviderError("Gemini: 503"))], skipped: [], body: { store_id: STORE, text: "where is my order", lang: "en" } });
  assertEquals([out.provider, out.output.kind, out.output.ai_unavailable], [null, "track_order", true]);
});

Deno.test("eval cases: every intent, in English, Hindi-English and Telugu-English, with valid expected intents and slots", () => {
  const cases = EVAL_CASES.assistant as {
    name: string; lang: string; intent: string; intent_in?: string[]; slots?: Record<string, unknown>; text: string;
  }[];
  const slotSchema = ((ASSIST_SCHEMA.properties as Json).slots as Json).properties as Record<string, Json>;
  for (const c of cases) {
    for (const i of [c.intent, ...(c.intent_in ?? [])]) assert(INTENTS.includes(i as never), `${c.name}: unknown intent ${i}`);
    for (const [k, v] of Object.entries(c.slots ?? {})) {
      assert(k in slotSchema, `${c.name}: unknown slot ${k}`);
      assertEquals(schemaProblem(slotSchema[k], v), null, `${c.name}: slot ${k}`);
    }
  }
  for (const intent of INTENTS) {
    const langs = new Set(cases.filter((c) => c.intent === intent).map((c) => c.lang));
    assert(langs.has("en"), `${intent} has no English case`);
    if (!["search", "shop_catalogue", "veg_check", "freshness", "pairing", "unknown"].includes(intent)) {
      assert(langs.has("hi") && langs.has("te"), `${intent} needs Hindi-English and Telugu-English cases`);
    }
  }
  // Cancel requests are read as cancel_order; the app answers that a placed order cannot be cancelled.
  assert(cases.filter((c) => c.intent === "cancel_order").length >= 5);
  assert(new Set(cases.map((c) => c.lang)).size >= 10, "other languages too");
});
