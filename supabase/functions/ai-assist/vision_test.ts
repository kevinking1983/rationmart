import { assert, assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.14";

import { HttpError } from "../_shared/http.ts";
import { adminAssistant } from "./admin.ts";
import { EMPTY_ADMIN_SLOTS } from "./admin_intents.ts";
import { ADMIN_SCHEMA, LIST_SCHEMA, SLIP_SCHEMA } from "./prompts.ts";
import type { Input, Provider, ProviderName } from "./providers.ts";
import type { Call } from "./shopping.ts";
import type { Json } from "./util.ts";
import {
  cleanLine, documentText, type EmbedResult, forProvider, HttpVision, isUnread, type LensCandidate, lensSearch, photoReading, type PhotoReading, rankLens,
  type ReadLine, type ReadResult, sizesIn, textMatch, type Vision, VisionError, withDocumentText,
} from "./vision.ts";

/** A provider answering by schema, remembering what it was asked. */
class Fake implements Provider {
  readonly model = "fake-local";
  readonly contextChars = 10_000;
  readonly usage = { input: 0, output: 0 };
  readonly seen: Input[] = [];
  constructor(readonly name: ProviderName, private answers: Map<Json, unknown>, readonly readsImages = false) {}
  extract(input: Input, schema: Json): Promise<unknown> {
    this.seen.push(input);
    const a = this.answers.get(schema);
    return a === undefined ? Promise.reject(new Error("no answer")) : Promise.resolve(typeof a === "function" ? a(input) : a);
  }
  costUsd() {
    return 0;
  }
}

/** The fake vision service: fixed lines and a fixed fingerprint; counts what it was asked. */
class FakeVision implements Vision {
  asked: string[] = [];
  constructor(private lines: ReadLine[], private fail: "read" | "embed" | null = null) {}
  read(): Promise<ReadResult> {
    this.asked.push("read");
    if (this.fail === "read") return Promise.reject(new VisionError("down"));
    return Promise.resolve({ width: 360, height: 480, lines: this.lines, engine: "RapidOCR (PP-OCRv4)" });
  }
  embed(): Promise<EmbedResult> {
    this.asked.push("embed");
    if (this.fail === "embed") return Promise.reject(new VisionError("down"));
    return Promise.resolve({ vector: Array.from({ length: 512 }, (_, i) => (i === 0 ? 1 : 0)), dims: 512, model: "Qdrant/clip-ViT-B-32-vision" });
  }
}

const line = (text: string, confidence: number, y = 0.1): ReadLine => ({ box: [0.1, y, 0.6, 0.05], text, confidence });
const cand = (id: string, name: string, extra: Json = {}) => ({ product_id: id, name, brand: null, unit: "1 kg", price: 9000, available: true, image: null, ...extra });
const PHOTO = { media_type: "image/png", data: "aGVsbG8=" };
const STORE = "11111111-1111-1111-1111-111111111111";
const REQUEST = "33333333-3333-3333-3333-333333333333";

/** The database as the AI role sees it: the rules' matcher, the catalogue search and Lens. */
const fakeDb = (lens: LensCandidate[] = []) => {
  const calls: { fn: string; args: Json }[] = [];
  const RULES: Record<string, Json[]> = { "toor dal": [cand("toor", "Toor Dal")], atta: [cand("atta5", "Aashirvaad Atta", { brand: "Aashirvaad", unit: "5 kg" })] };
  const call: Call = <T>(fn: string, args: Json = {}): Promise<T> => {
    calls.push({ fn, args });
    if (fn === "match_shopping_list") {
      const text = String(args.p_text);
      const m = /^(.*?)\s*(\d+)\s*(kg)?$/i.exec(text);
      const item = (m ? m[1] : text).trim().toLowerCase();
      return Promise.resolve({ lines: [{ as_written: text, quantity: m ? Number(m[2]) : null, unit: m?.[3] ?? null, search_terms: [item], packs: 1, candidates: RULES[item] ?? [] }], unreadable: [] } as T);
    }
    if (fn === "ai_catalog_candidates") {
      return Promise.resolve((args.p_terms as string[]).map((t) => ({ term: t, candidates: t === "toor dal" ? [cand("toor", "Toor Dal")] : t === "sugar" ? [cand("sugar", "Sugar")] : [] })) as T);
    }
    if (fn === "ai_lens_candidates") return Promise.resolve(lens as T);
    // photocall build (0121): whose request it is.
    if (fn === "ai_photo_request_scope") {
      return args.p_request_id === REQUEST ? Promise.resolve({ store_id: STORE, image_paths: ["u/list-1.jpg", "u/list-2.jpg"] } as T) : Promise.reject(new Error("NOT_FOUND"));
    }
    return Promise.reject(new Error(`permission denied for function ${fn}`));
  };
  return { call, calls };
};

// ---------------------------------------------------------------------------------------------
// The service client
// ---------------------------------------------------------------------------------------------
Deno.test("the vision service client: /read and /embed with the photo, plain errors when it is down", async () => {
  const seen: { url: string; body: Json }[] = [];
  const fetchFn = ((url: string, init: RequestInit) => {
    seen.push({ url, body: JSON.parse(String(init.body)) });
    if (url.endsWith("/read")) return Promise.resolve(new Response(JSON.stringify({ width: 10, height: 10, lines: [line("Milk 2", 0.9)] })));
    if (url.endsWith("/embed")) return Promise.resolve(new Response(JSON.stringify({ vector: [1, 2], dims: 2, model: "m" })));
    return Promise.resolve(new Response("no", { status: 500 }));
  }) as typeof fetch;
  const v = new HttpVision("http://host.docker.internal:8090/", fetchFn);
  assertEquals((await v.read(PHOTO)).lines[0].text, "Milk 2");
  assertEquals(seen[0], { url: "http://host.docker.internal:8090/read", body: { image: PHOTO.data } });
  await assertRejects(() => v.embed(PHOTO), VisionError, "expected shape");
  const down = new HttpVision("http://x", (() => Promise.reject(new Error("refused"))) as typeof fetch);
  await assertRejects(() => down.read(PHOTO), VisionError, "not reachable");
  assertEquals(await HttpVision.status("http://x", (() => Promise.reject(new Error("refused"))) as typeof fetch), { reachable: false, reader: null, embedder: null });
});

// ---------------------------------------------------------------------------------------------
// Reading list photos
// ---------------------------------------------------------------------------------------------
Deno.test("unread lines: too unsure, or no word in them; bullets and commas cleaned", () => {
  assert(isUnread(line("ae 10", 0.17)));
  assert(isUnread(line("10", 0.97)));
  assert(isUnread(line("", 0)));
  assert(!isUnread(line("Toor dal 1 kg", 0.95)));
  assertEquals(cleanLine("1) Toor dal, 1 kg;"), "Toor dal 1 kg");
  assertEquals(cleanLine("- sugar"), "sugar");
});

Deno.test("photo reading: rules first, the local model for the rest, unread lines for the customer, each line on the photo", async () => {
  const lines = [line("Toor dal 1 kg", 0.95, 0.1), line("Atta 5 kg", 0.99, 0.2), line("chini 98480 12345", 0.9, 0.3), line("ae 10", 0.17, 0.4), line("zzqx", 0.8, 0.5)];
  const ai = new Fake("local", new Map([[LIST_SCHEMA, (input: Input) => {
    // Only the lines the rules could not match, with the phone number removed.
    assert(!input.text.includes("Toor"), "rules' lines are not sent");
    assert(!input.text.includes("98480"), "phone numbers are removed");
    return { lines: [{ as_written: "chini", quantity: null, unit: null, search_terms: ["sugar", "chini"] }, { as_written: "zzqx", quantity: null, unit: null, search_terms: ["zzqx"] }], unreadable: [] };
  }]]));
  const db = fakeDb();
  const vision = new FakeVision(lines);
  const out = await photoReading({ call: db.call, providers: [ai], skipped: [], body: { store_id: STORE, image: PHOTO } }, vision);
  const o = out.output as unknown as PhotoReading;
  assertEquals([o.width, o.height, o.unread], [360, 480, 1]);
  assertEquals(o.lines.map((l) => [l.n, l.status, l.matched_by]), [[1, "matched", "rules"], [2, "matched", "rules"], [3, "matched", "ai"], [4, "unread", null], [5, "no_match", null]]);
  assertEquals(o.lines[0].box, [0.1, 0.1, 0.6, 0.05]);
  assertEquals((o.lines[0].candidates[0] as Json).product_id, "toor");
  assertEquals([o.lines[0].quantity, o.lines[0].unit], [1, "kg"]);
  assertEquals((o.lines[2].candidates[0] as Json).product_id, "sugar");
  // How sure: a clear reading and an exact name is surest; the model's matches less; unread none.
  assertEquals(o.lines[0].confidence, 0.95);
  assert(o.lines[2].confidence > 0 && o.lines[2].confidence < o.lines[0].confidence);
  assertEquals(o.lines[3].confidence, 0);
  // The rules ran one line at a time (each answer stays with its line), never the unread one.
  assertEquals(db.calls.filter((c) => c.fn === "match_shopping_list").map((c) => c.args.p_text), ["Toor dal 1 kg", "Atta 5 kg", "chini 98480 12345", "zzqx"]);
  assertEquals([out.subjectType, out.subjectId, out.keep, out.provider?.name], ["cart", STORE, true, "local"]);
  assertEquals(out.inputSummary.unread, 1);
  assertEquals(vision.asked, ["read"]);
});

Deno.test("photo reading: without the local model the rules' matches stay; the executive's photo order is recorded against it", async () => {
  const db = fakeDb();
  const id = "33333333-3333-3333-3333-333333333333";
  const out = await photoReading({ call: db.call, providers: [], skipped: [{ provider: "local", error: "not set up (OLLAMA_URL)" }], body: { store_id: STORE, image: PHOTO, photo_request_id: id } },
    new FakeVision([line("Toor dal 1 kg", 0.95), line("sugar", 0.9, 0.3)]));
  const o = out.output as unknown as PhotoReading;
  assertEquals(o.lines.map((l) => l.status), ["matched", "no_match"]);
  assertEquals(o.ai_unavailable, true);
  assertEquals([out.subjectType, out.subjectId], ["photo_request", id]);
  // No photo named: the request's first photo (photocall build, 0121).
  assertEquals(out.inputSummary.photo_path, "u/list-1.jpg");
  // The text reader answered: recorded as RATION's computer, with its name as the model.
  assertEquals([out.provider?.name, out.provider?.model], ["local", "RapidOCR (PP-OCRv4)"]);
});

Deno.test("photo reading: off or down, the app falls back (VISION_OFF, VISION_UNAVAILABLE); bad requests refused", async () => {
  const ctx = { call: fakeDb().call, providers: [], skipped: [], body: { store_id: STORE, image: PHOTO } };
  const off = await assertRejects(() => photoReading(ctx, null), HttpError);
  assertEquals([off.status, off.code], [503, "VISION_OFF"]);
  const down = await assertRejects(() => photoReading(ctx, new FakeVision([], "read")), HttpError);
  assertEquals(down.code, "VISION_UNAVAILABLE");
  assertEquals((await assertRejects(() => photoReading({ ...ctx, body: { store_id: STORE } }, new FakeVision([])), HttpError)).code, "BAD_REQUEST");
});

// ---------------------------------------------------------------------------------------------
// Lens
// ---------------------------------------------------------------------------------------------
const LENS: LensCandidate[] = [
  { product_id: "lookalike", name: "Gold Drop Sunflower Oil", brand: "Gold Drop", unit: "1 L", price: 15000, available: true, image: null, similarity: 0.93 },
  { product_id: "fortune5", name: "Fortune Sunflower Oil", brand: "Fortune", unit: "5 L", price: 70000, available: true, image: null, similarity: 0.91 },
  { product_id: "fortune1", name: "Fortune Sunflower Oil", brand: "Fortune", unit: "1 L", price: 16000, available: true, image: null, similarity: 0.88 },
  { product_id: "ghee", name: "Amul Ghee", brand: "Amul", unit: "1 L", price: 60000, available: false, image: null, similarity: 0.6 },
];

Deno.test("pack sizes and text on the pack", () => {
  assertEquals(sizesIn("Net 1 L"), ["1000ml"]);
  assertEquals(sizesIn("500g pack, 0.5 kg"), ["500g"]);
  assertEquals(sizesIn("1000 ML"), ["1000ml"]);
  assertEquals(sizesIn("6 pcs"), ["6pc"]);
  assertEquals(textMatch(LENS[2], "FORTUNE Sunflower Oil Net Vol. 1 L"), { score: 1, exact: true });
  assertEquals(textMatch(LENS[1], "FORTUNE Sunflower Oil Net Vol. 1 L").exact, false);
  assertEquals(textMatch(LENS[0], ""), { score: 0, exact: false });
});

Deno.test("Lens ranking: by look alone without text; the text on the pack puts the exact one first", () => {
  assertEquals(rankLens(LENS, "").map((r) => r.product_id), ["lookalike", "fortune5", "fortune1", "ghee"]);
  const ranked = rankLens(LENS, "Fortune refined sunflower oil 1 L");
  assertEquals(ranked.map((r) => r.product_id), ["fortune1", "fortune5", "lookalike", "ghee"]);
  assertEquals([ranked[0].exact, ranked[1].exact], [true, false]);
  assert(ranked[1].score > ranked[2].score, "the brand without the size still beats a look-alike");
  assertEquals(rankLens(LENS, "", 2).length, 2);
});

Deno.test("Lens search: fingerprint and pack text from the service, nearest products at the location, product ids", async () => {
  const db = fakeDb(LENS);
  const vision = new FakeVision([line("FORTUNE", 0.97, 0.1), line("Sunflower Oil", 0.95, 0.2), line("1 L", 0.9, 0.3), line("blurry", 0.2, 0.4)]);
  const out = await lensSearch({ call: db.call, providers: [], skipped: [], body: { store_id: STORE, image: PHOTO } }, vision);
  const o = out.output as unknown as { product_ids: string[]; read_text: string[]; not_indexed: boolean };
  assertEquals(o.product_ids, ["fortune1", "fortune5", "lookalike", "ghee"]);
  assertEquals(o.read_text, ["fortune", "sunflower", "oil"]);
  assertEquals(o.not_indexed, false);
  const lens = db.calls.find((c) => c.fn === "ai_lens_candidates")!;
  assertEquals([lens.args.p_store_id, lens.args.p_model, (lens.args.p_vector as number[]).length], [STORE, "Qdrant/clip-ViT-B-32-vision", 512]);
  assertEquals([out.subjectType, out.keep, out.provider?.name], ["search", true, "local"]);
  assertEquals(vision.asked.sort(), ["embed", "read"]);
  // Nothing indexed yet: the app says so; the reading failing only loses the text boost.
  const empty = await lensSearch({ call: fakeDb([]).call, providers: [], skipped: [], body: { store_id: STORE, image: PHOTO } }, new FakeVision([], "read"));
  assertEquals((empty.output as Json).not_indexed, true);
  assertEquals((await assertRejects(() => lensSearch({ call: db.call, providers: [], skipped: [], body: { store_id: STORE, image: PHOTO } }, new FakeVision([], "embed")), HttpError)).code, "VISION_UNAVAILABLE");
  assertEquals((await assertRejects(() => lensSearch({ call: db.call, providers: [], skipped: [], body: { store_id: STORE, image: PHOTO } }, null), HttpError)).code, "VISION_OFF");
});

// ---------------------------------------------------------------------------------------------
// Printed documents
// ---------------------------------------------------------------------------------------------
Deno.test("document text: the reader's lines go to the model; a provider that does not read photos gets the text only", async () => {
  const vision = new FakeVision([line("TAX INVOICE  INV-9", 0.98), line("Toor dal 1kg  x 24   92.00", 0.93), line("smudge", 0.1)]);
  const text = await documentText(vision, PHOTO);
  assertEquals(text, "TAX INVOICE  INV-9\nToor dal 1kg  x 24   92.00");
  assertEquals(await documentText(null, PHOTO), null);
  assertEquals(await documentText(new FakeVision([], "read"), PHOTO), null);
  const input = withDocumentText({ system: "s", text: "Read the bill in the photo.", image: PHOTO }, text);
  assertStringIncludes(input.text, "<text_read_from_photo>\nTAX INVOICE");
  assertEquals(withDocumentText({ system: "s", text: "t" }, null).text, "t");
  assertEquals(forProvider(new Fake("local", new Map(), false), input).image, null);
  assertEquals(forProvider(new Fake("gemini", new Map(), true), input).image, PHOTO);
});

Deno.test("a delivery slip with the vision service on: the local model (no photos) structures the text read", async () => {
  const PO = { po_number: "PO261100012", status: "sent", purchase_order_id: "po-1", lines: [{ line_id: "l1", name: "Toor Dal", unit: "1 kg", ordered: 24, received_so_far: 0, expected_unit_price_paise: 9000 }] };
  const local = new Fake("local", new Map<Json, unknown>([
    [ADMIN_SCHEMA, { intent: "read_document", topic: "delivery_slip", slots: { ...EMPTY_ADMIN_SLOTS }, unclear: [] }],
    [SLIP_SCHEMA, { po_number: "PO261100012", slip_number: "DC-77", slip_date: null, notes: null, lines: [{ line_id: "l1", as_printed: "Toor dal 1kg x 24", quantity: 24, batch_code: null, expiry: null, notes: null }] }],
  ]), false);
  const calls: string[] = [];
  const call = <T>(fn: string): Promise<T> => {
    calls.push(fn);
    if (fn === "ai_admin_context") return Promise.resolve({ role: "admin", admin: true, support: true, stores: [] } as T);
    if (fn === "ai_admin_po_context") return Promise.resolve(PO as T);
    return Promise.reject(new Error(`permission denied for function ${fn}`));
  };
  const out = await adminAssistant({ call, providers: [local], skipped: [], body: { text: "", image: PHOTO, document: "delivery_slip" }, today: "2026-11-15",
    begin: () => Promise.resolve({ providers: [local], skipped: [] }), vision: new FakeVision([line("DELIVERY CHALLAN DC-77 PO261100012", 0.97), line("Toor dal 1kg x 24", 0.95)]) });
  const slip = local.seen.find((s) => s.text.includes("delivery slip"))!;
  assertStringIncludes(slip.text, "<text_read_from_photo>\nDELIVERY CHALLAN DC-77");
  assertEquals(slip.image, null, "the local model does not get the photo");
  const rec = (out.output as Json).recommendation as Json;
  assertEquals([rec.type, rec.bill_reference, (rec.lines as Json[]).length], ["receive_goods", "DC-77", 1]);
  // Without the service it needs a provider that reads photos, as before.
  const before = new Fake("local", new Map(), false);
  const none = await adminAssistant({ call, providers: [before], skipped: [], body: { text: "", image: PHOTO, document: "delivery_slip" }, today: "2026-11-15",
    begin: () => Promise.resolve({ providers: [before], skipped: [] }) }).catch((e) => e);
  assert(none instanceof Error && before.seen.length === 0, "a provider that does not read photos is not asked without the text");
});

// photocall build (0121): a reading recorded against a request is the store's suggested cart.
Deno.test("photo reading for a request: its photo recorded; someone else's request or another store refused before reading", async () => {
  const db = fakeDb();
  const vision = new FakeVision([line("Toor dal 1 kg", 0.95)]);
  const out = await photoReading({ call: db.call, providers: [], skipped: [], body: { store_id: STORE, image: PHOTO, photo_request_id: REQUEST, photo_path: "u/list-2.jpg" } }, vision);
  assertEquals(out.inputSummary.photo_path, "u/list-2.jpg");
  // A path that is not one of the request's photos is not recorded as one.
  const other = await photoReading({ call: db.call, providers: [], skipped: [], body: { store_id: STORE, image: PHOTO, photo_request_id: REQUEST, photo_path: "x/elsewhere.jpg" } }, vision);
  assertEquals(other.inputSummary.photo_path, "u/list-1.jpg");
  const before = vision.asked.length;
  await assertRejects(() => photoReading({ call: db.call, providers: [], skipped: [], body: { store_id: STORE, image: PHOTO, photo_request_id: "44444444-4444-4444-4444-444444444444" } }, vision), Error, "NOT_FOUND");
  const wrongStore = await assertRejects(() => photoReading({ call: db.call, providers: [], skipped: [], body: { store_id: "22222222-2222-2222-2222-222222222222", image: PHOTO, photo_request_id: REQUEST } }, vision), HttpError);
  assertEquals(wrongStore.code, "BAD_REQUEST");
  assertEquals(vision.asked.length, before);
});
