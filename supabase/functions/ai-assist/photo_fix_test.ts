// "Fix with AI chat" (photocall build, 0121): the prompt carries no phone or address, the answer is
// parsed into changed lines with real products from RATION's search, and nothing is written (only
// read functions are called; the cart is the customer's to change).
import { assert, assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.14";

import { HttpError } from "../_shared/http.ts";
import { cleanFix, type FixChange, fixLines, fixPrompt, fixSummary, photoFix, type PhotoFix } from "./photo_fix.ts";
import { PHOTO_FIX_SCHEMA } from "./prompts.ts";
import type { Input, Provider, ProviderName } from "./providers.ts";
import type { Call } from "./shopping.ts";
import type { Json } from "./util.ts";

class Fake implements Provider {
  readonly model = "fake-local";
  readonly contextChars = 10_000;
  readonly readsImages = false;
  readonly usage = { input: 0, output: 0 };
  readonly seen: Input[] = [];
  constructor(readonly name: ProviderName, private answer: unknown) {}
  extract(input: Input, schema: Json): Promise<unknown> {
    this.seen.push(input);
    return schema === PHOTO_FIX_SCHEMA ? Promise.resolve(this.answer) : Promise.reject(new Error("no answer"));
  }
  costUsd() {
    return 0;
  }
}

const STORE = "11111111-1111-1111-1111-111111111111";
const REQUEST = "33333333-3333-3333-3333-333333333333";
const cand = (id: string, name: string, unit: string, available = true) => ({ product_id: id, name, brand: null, unit, price: 9000, available, image: null });

/** The database as the AI role sees it; every call is remembered. */
const fakeDb = () => {
  const calls: { fn: string; args: Json }[] = [];
  const call: Call = <T>(fn: string, args: Json = {}): Promise<T> => {
    calls.push({ fn, args });
    if (fn === "ai_photo_request_scope") {
      return args.p_request_id === REQUEST ? Promise.resolve({ store_id: STORE, image_paths: ["u/a.jpg"] } as T) : Promise.reject(new Error("NOT_FOUND"));
    }
    if (fn === "ai_catalog_candidates") {
      const found: Record<string, Json[]> = {
        ajwain: [cand("ajwain", "Ajwain", "100 g")],
        "atta 10 kg": [cand("atta5", "Aashirvaad Atta", "5 kg", false), cand("atta10", "Aashirvaad Atta", "10 kg")],
        curd: [cand("curd", "Curd", "400 g")],
      };
      return Promise.resolve((args.p_terms as string[]).map((t) => ({ term: t, candidates: found[t] ?? [] })) as T);
    }
    return Promise.reject(new Error(`permission denied for function ${fn}`));
  };
  return { call, calls };
};

const LINES = [
  { n: 1, written: "Rice 5 kg", product: "Sona Masoori Rice 5 kg", quantity: 1, phone: "9876543210", address: "Flat 302, Sai Residency" },
  { n: 2, written: "Atta 5 kg", product: "Aashirvaad Atta 5 kg", quantity: 1 },
  { n: 3, written: "oil 2", product: "Sunflower Oil 1 L", quantity: 2 },
  { n: 4, written: "Agar..", product: "Agarbatti", quantity: 1 },
  { n: 5, written: "soap", product: "Bath Soap", quantity: 1 },
];
const SAID = "The last one but one is ajwain, not agarbatti; make the atta 10 kg, 3 oil, no soap, add curd. Call me on 98765 43210, Flat 302 Sai Residency 500081";

const ANSWER = {
  changes: [
    { n: 4, action: "replace", as_written: "ajwain", quantity: null, unit: null, search_terms: ["ajwain"] },
    { n: 2, action: "replace", as_written: "atta 10 kg", quantity: 10, unit: "kg", search_terms: ["atta 10 kg"] },
    { n: 3, action: "packs", as_written: "oil", quantity: 3, unit: null, search_terms: [] },
    { n: 5, action: "remove", as_written: "soap", quantity: null, unit: null, search_terms: [] },
    { n: null, action: "add", as_written: "curd", quantity: null, unit: null, search_terms: ["curd"] },
    // Not allowed: a line that does not exist, the same line twice, a change of a line with no number.
    { n: 42, action: "remove", as_written: "x", quantity: null, unit: null, search_terms: [] },
    { n: 4, action: "remove", as_written: "again", quantity: null, unit: null, search_terms: [] },
    { n: null, action: "replace", as_written: "x", quantity: null, unit: null, search_terms: ["x"] },
  ],
  unclear: ["which dal"],
};

Deno.test("fix: the prompt has the list and the customer's words, never a phone number or an address", async () => {
  const db = fakeDb();
  const ai = new Fake("local", ANSWER);
  await photoFix({ call: db.call, providers: [ai], skipped: [], body: { store_id: STORE, text: SAID, lines: LINES, photo_request_id: REQUEST,
    // Fields the app must not send are ignored even if it does.
    address: "Flat 302, Sai Residency", phone: "919876543210" } });
  const prompt = ai.seen[0].text;
  assertStringIncludes(prompt, '4. written "Agar.."; we guessed: Agarbatti');
  assertStringIncludes(prompt, "make the atta 10 kg");
  for (const secret of ["9876543210", "98765 43210", "500081", "919876543210"]) assert(!prompt.includes(secret), `the prompt carries ${secret}`);
  // The only address in the prompt is what the customer typed themselves (their words), and it is not from the request.
  assert(!prompt.includes("Flat 302, Sai Residency"), "the request's address reached the prompt");
  assertEquals(ai.seen[0].image ?? null, null);
});

Deno.test("fix: the answer becomes changed lines with RATION's products; nothing is written", async () => {
  const db = fakeDb();
  const out = await photoFix({ call: db.call, providers: [new Fake("local", ANSWER)], skipped: [], body: { store_id: STORE, text: SAID, lines: LINES, photo_request_id: REQUEST } });
  const o = out.output as unknown as PhotoFix;
  assertEquals(o.changes.map((c) => [c.n, c.action]), [[4, "replace"], [2, "replace"], [3, "packs"], [5, "remove"], [null, "add"]]);
  assertEquals(o.changes[0].candidates.map((c) => c.product_id), ["ajwain"]);
  assertEquals(o.changes[1].candidates.map((c) => c.product_id), ["atta5", "atta10"]);
  assertEquals([o.changes[1].packs, o.changes[2].packs], [1, 3]);
  assertEquals(o.summary, "Agarbatti → Ajwain 100 g; Aashirvaad Atta 5 kg → Aashirvaad Atta 10 kg; Sunflower Oil 1 L × 3; Bath Soap: taken out; Added Curd 400 g");
  assertEquals(o.unclear, ["which dal"]);
  // Recorded against the request as a fix (kept apart from the readings), by the AI that answered.
  assertEquals([out.subjectType, out.subjectId, out.inputSummary.fix, out.provider?.name], ["photo_request", REQUEST, true, "local"]);
  // Only read functions: whose request it is, and the catalogue search. No cart, no order.
  assertEquals([...new Set(db.calls.map((c) => c.fn))].sort(), ["ai_catalog_candidates", "ai_photo_request_scope"]);
  assert(!("cart" in (out.output as Json)));
});

Deno.test("fix: someone else's request, another store, nothing to fix, or no AI", async () => {
  const db = fakeDb();
  const ai = new Fake("local", ANSWER);
  await assertRejects(() => photoFix({ call: db.call, providers: [ai], skipped: [], body: { store_id: STORE, text: SAID, lines: LINES, photo_request_id: "44444444-4444-4444-4444-444444444444" } }), Error, "NOT_FOUND");
  const wrong = await assertRejects(() => photoFix({ call: db.call, providers: [ai], skipped: [], body: { store_id: "22222222-2222-2222-2222-222222222222", text: SAID, lines: LINES, photo_request_id: REQUEST } }), HttpError);
  assertEquals(wrong.code, "BAD_REQUEST");
  for (const body of [{ store_id: STORE, text: "  ", lines: LINES }, { store_id: STORE, text: SAID, lines: [] }, { store_id: STORE, text: SAID, lines: "x" }]) {
    assertEquals((await assertRejects(() => photoFix({ call: db.call, providers: [ai], skipped: [], body }), HttpError)).code, "BAD_REQUEST");
  }
  assertEquals(ai.seen.length, 0);
  // Without a request: recorded against the cart at the store.
  const out = await photoFix({ call: db.call, providers: [ai], skipped: [], body: { store_id: STORE, text: SAID, lines: LINES } });
  assertEquals([out.subjectType, out.subjectId], ["cart", STORE]);
  // No AI answers: the route's error goes up (the server says "do it by hand").
  await assertRejects(() => photoFix({ call: db.call, providers: [], skipped: [{ provider: "local", error: "not set up" }], body: { store_id: STORE, text: SAID, lines: LINES } }));
});

Deno.test("fix: lines from the app are trimmed to numbers, words and products", () => {
  const lines = fixLines([{ n: 1, written: "<b>dal</b>\nnext", product: null, quantity: "x" }, { n: 1, written: "dup" }, { n: 0 }, { n: 2.5 }, { n: 3, written: "milk", product: "Milk", quantity: 200 }]);
  assertEquals(lines, [{ n: 1, written: "b dal /b next", product: null, quantity: null }, { n: 3, written: "milk", product: "Milk", quantity: 99 }]);
  assertEquals(fixPrompt(lines, "x").split("\n")[1], '1. written "b dal /b next"; we guessed: nothing');
  // A packs change needs a number; an empty replace is dropped.
  const changes = cleanFix({ changes: [{ n: 1, action: "packs", as_written: "", quantity: null, unit: null, search_terms: [] }, { n: 3, action: "replace", as_written: "", quantity: null, unit: null, search_terms: [] }], unclear: [] }, lines);
  assertEquals(changes.length, 1);
  assertEquals(changes[0].search_terms, ["milk"]);
  const none: FixChange[] = [{ ...changes[0], candidates: [] }];
  assertEquals(fixSummary(none), "Milk → milk (not found here)");
});
