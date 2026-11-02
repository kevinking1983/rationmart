import { assert, assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.14";

import { HttpError } from "../_shared/http.ts";
import { SUPPORT_SITUATION_SYSTEM, SUPPORT_SITUATIONS, SUPPORT_SYSTEM, SUPPORT_TRANSLATE_SYSTEM, SUPPORT_TRIAGE_SCHEMA } from "./prompts.ts";
import { type Input, type Provider, ProviderError, type ProviderName } from "./providers.ts";
import {
  cleanTriage,
  maskPersonal,
  strayNumbers,
  supportSituationReply,
  supportSummary,
  supportTranslate,
  supportTriage,
  type TriageContext,
  translationProblem,
  triageRules,
} from "./support.ts";
import { type Json, schemaProblem } from "./util.ts";

class FakeProvider implements Provider {
  readonly model = "fake";
  readonly contextChars = 10_000;
  readonly usage = { input: 0, output: 0 };
  readonly readsImages = false;
  readonly seen: Input[] = [];
  constructor(readonly name: ProviderName, private answers: (unknown | Error)[]) {}
  extract(input: Input): Promise<unknown> {
    this.seen.push(input);
    const a = this.answers.length > 1 ? this.answers.shift() : this.answers[0];
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
  }
  costUsd() {
    return 0;
  }
}

const TICKET = "0b8f0d1e-0000-4000-8000-000000000001";
const MESSAGE = "0b8f0d1e-0000-4000-8000-000000000002";
const CATEGORIES = [
  { category: "missing_item", kind: "customer", title: "Missing item" },
  { category: "late_delivery", kind: "customer", title: "Late delivery" },
  { category: "payment", kind: "customer", title: "Payment problem" },
  { category: "other", kind: "customer", title: "Something else" },
  { category: "stock_wrong", kind: "store", title: "Stock shown is wrong" },
];
const triageCtx = (extra: Partial<TriageContext> = {}): TriageContext => ({
  ticket_number: "RTT26-0000012",
  kind: "customer",
  source: "phone",
  category: "other",
  priority: "normal",
  order: { status: "delivered", section: "dark_store", late_minutes: 5 },
  history: { tickets_30d: 0, refunded_30d: 0 },
  messages: [{ from: "customer", text: "Mera order mein doodh nahi aaya" }],
  categories: CATEGORIES,
  ...extra,
});
const calls = (answers: Record<string, unknown>) => {
  const asked: { fn: string; args: Json }[] = [];
  const call = <T>(fn: string, args: Json) => {
    asked.push({ fn, args });
    if (!(fn in answers)) throw new Error(`unexpected ${fn}`);
    return Promise.resolve(answers[fn] as T);
  };
  return { call, asked };
};

Deno.test("triage: the AI's category must be one of the ticket's; the queue is that category's", () => {
  const ctx = triageCtx();
  assertEquals(cleanTriage({ category: "missing_item", queue: "store", urgency: "high", language: "hi", reason: " Milk missing. " }, ctx), {
    category: "missing_item", queue: "customer", urgency: "high", language: "hi", reason: "Milk missing.", category_title: "Missing item", same_queue: true,
  });
  const odd = cleanTriage({ category: "refund_everything", urgency: "panic", language: "xx", reason: "" }, ctx);
  assertEquals([odd.category, odd.urgency, odd.language], ["other", "normal", "other"], "unknown values fall back to the ticket's and safe defaults");
  const store = cleanTriage({ category: "stock_wrong", urgency: "normal", language: "en", reason: "x" }, ctx);
  assertEquals([store.queue, store.same_queue], ["store", false], "a store category on a customer ticket: the other queue, shown, never moved");
});

Deno.test("triage: production's request, the recommendation, and fixed rules when no AI answers", async () => {
  const { call } = calls({ ai_ticket_triage_context: triageCtx() });
  const answer = { category: "missing_item", queue: "customer", urgency: "high", language: "hi", reason: "An item is missing from a recent order." };
  assertEquals(schemaProblem(SUPPORT_TRIAGE_SCHEMA, answer), null);
  const local = new FakeProvider("local", [answer]);
  const out = await supportTriage({ call, providers: [local], skipped: [], body: { ticket_id: TICKET } });
  assertEquals(out.provider?.name, "local");
  assertEquals((out.output as Json).category, "missing_item");
  assertEquals((out.output as Json).current, { category: "other", priority: "normal", kind: "customer" });
  assert(local.seen[0].text.startsWith("<ticket>\n{") && local.seen[0].text.endsWith("</ticket>\n\nTriage this ticket."));
  assertEquals(out.modelInput, { prompt: "SUPPORT_TRIAGE_SYSTEM", params: [], user: local.seen[0].text, answer });

  // Telugu or Hindi script: never the local model.
  const telugu = calls({ ai_ticket_triage_context: triageCtx({ messages: [{ from: "customer", text: "పాలు రాలేదు" }], order: { status: "delivered", section: "dark_store", late_minutes: 90 } }) });
  const out2 = await supportTriage({ call: telugu.call, providers: [new FakeProvider("local", [answer])], skipped: [], body: { ticket_id: TICKET } });
  assertEquals(out2.provider, null, "fixed rules: nothing recorded");
  assertEquals((out2.output as Json).urgency, "high", "90 minutes late");
  assertEquals((out2.output as Json).ai_unavailable, true);
  assertEquals(triageRules(triageCtx({ history: { tickets_30d: 3, refunded_30d: 1 } })).urgency, "high");
  assertEquals(triageRules(triageCtx()).urgency, "normal");
  await assertRejects(() => supportTriage({ call, providers: [], skipped: [], body: { ticket_id: "x" } }), HttpError);
});

Deno.test("summary: every number must be in the conversation, or the next provider is asked", async () => {
  assertEquals(strayNumbers("Refund of Rs 1,250 asked on RT100231; 2 eggs", JSON.stringify({ a: "Rs 1250", b: "RT100231", c: 2 })), []);
  assertEquals(strayNumbers("A credit of Rs 40 was given", "no amounts here 4"), ["40"]);
  const thread = { ticket_number: "RTT26-0000012", messages: [{ from: "customer", who: "Customer", internal: false, text: "2 eggs broken in RT100231" }] };
  const { call } = calls({ ai_ticket_thread: thread });
  const bad = { summary: "Customer got Rs 500 back for 2 eggs.", customer_wants: "A refund", done_so_far: [], open_points: ["Check the photo"], mood: "upset" };
  const good = { ...bad, summary: "Customer reports 2 broken eggs on RT100231." };
  const local = new FakeProvider("local", [bad]);
  const gemini = new FakeProvider("gemini", [good]);
  const out = await supportSummary({ call, providers: [local, gemini], skipped: [], body: { ticket_id: TICKET } });
  assertEquals(out.provider?.name, "gemini");
  assertEquals((out.output as Json).checked, true);
  assertEquals(out.attempts, [{ provider: "local", error: "numbers not in the conversation: 500" }]);
  assertStringIncludes(local.seen[0].text, "<conversation>\n");
});

Deno.test("translation: an agent's reply is masked before the model and put back after", async () => {
  const m = maskPersonal("Hi Ravi Kumar, your order RT26-0100001 is on its way. Call 98480 22338 or mail help@ration.in, PIN 500081.", ["Ravi Kumar"]);
  assertEquals(m.masked, "Hi [[4]], your order RT26-0100001 is on its way. Call [[2]] or mail [[1]], PIN [[3]].");
  assertEquals(m.restore("Namaste [[4]], aapka order RT26-0100001 aa raha hai. [[2]] / [[1]] / [[3]]"), "Namaste Ravi Kumar, aapka order RT26-0100001 aa raha hai. 98480 22338 / help@ration.in / 500081");
  assertEquals(translationProblem("call [[1]] about RT100231", "[[1]] ko call karo"), "number left out: RT100231");
  assertEquals(translationProblem("call [[1]]", "call karo"), "placeholders left out: [[1]]");

  const { call, asked } = calls({ ai_ticket_names: [{ name: "Ravi Kumar", label: "Customer" }] });
  const local = new FakeProvider("local", [{ translation: "Namaste [[1]], aapka refund RT26-0100001 par process ho gaya hai.", source_language: "en", notes: [] }]);
  const out = await supportTranslate({ call, providers: [local], skipped: [], body: { ticket_id: TICKET, text: "Hello Ravi, your refund on RT26-0100001 is processed.", to: "hi", latin: true } });
  assertEquals((out.output as Json).translation, "Namaste Ravi, aapka refund RT26-0100001 par process ho gaya hai.");
  assertEquals(local.seen[0].system, SUPPORT_TRANSLATE_SYSTEM("Hindi", true, true));
  assertEquals(local.seen[0].text, "<text>\nHello [[1]], your refund on RT26-0100001 is processed.\n</text>");
  assert(!JSON.stringify(out.modelInput).includes("Ravi"), "the name never reaches the model or the kept request");
  assertStringIncludes(JSON.stringify(out.modelInput?.answer), "Namaste [[1]]", "the model's own answer, placeholders kept");
  assertEquals(asked[0], { fn: "ai_ticket_names", args: { p_ticket_id: TICKET } });

  // Into Hindi script: not the local model.
  const out2 = await supportTranslate({ call, providers: [new FakeProvider("local", [{}]), new FakeProvider("gemini", [{ translation: "आपका रिफंड हो गया है।", source_language: "en", notes: [] }])], skipped: [], body: { ticket_id: TICKET, text: "Your refund is done.", to: "hi" } });
  assertEquals(out2.provider?.name, "gemini");
  assertEquals(out2.attempts[0], { provider: "local", error: "Indian-language script" });
  await assertRejects(() => supportTranslate({ call, providers: [local], skipped: [], body: { ticket_id: TICKET, text: "x", to: "fr" } }), HttpError);
});

Deno.test("translation: a customer's message into English, read through the AI role", async () => {
  const { call } = calls({ ai_ticket_message: { ticket_id: TICKET, ticket_number: "RTT26-0000012", from: "customer", text: "Naa order lo paalu raaledu" } });
  const local = new FakeProvider("local", [{ translation: "The milk did not come in my order.", source_language: "te", notes: [] }]);
  const out = await supportTranslate({ call, providers: [local], skipped: [], body: { message_id: MESSAGE } });
  assertEquals(out.subjectId, TICKET);
  assertEquals((out.output as Json).direction, "to_agent");
  assertEquals(local.seen[0].system, SUPPORT_TRANSLATE_SYSTEM("English", false, false));
  assertEquals(out.modelInput?.params, ["English", false, false]);
});

Deno.test("situation replies: the situation's guidance on top of the reply rules", async () => {
  for (const k of Object.keys(SUPPORT_SITUATIONS)) assert(SUPPORT_SITUATION_SYSTEM(k).startsWith(SUPPORT_SYSTEM));
  const ctx = { ticket_number: "RTT26-0000012", messages: [{ from: "customer", text: "The eggs were broken" }] };
  const { call } = calls({ ai_ticket_context: ctx });
  const draft = { reply: "Sorry about the eggs.", language: "en", suggested_remedy: "refund", remedy_reason: "Damaged item", check_before_sending: [] };
  const local = new FakeProvider("local", [draft]);
  const out = await supportSituationReply({ call, providers: [local], skipped: [], body: { ticket_id: TICKET, situation: "damaged_item" } });
  assertEquals(local.seen[0].system, SUPPORT_SITUATION_SYSTEM("damaged_item"));
  assertEquals((out.output as Json).situation, "damaged_item");
  assertEquals(out.inputSummary, { ticket_number: "RTT26-0000012", messages: 1, situation: "damaged_item" });
  await assertRejects(() => supportSituationReply({ call, providers: [local], skipped: [], body: { ticket_id: TICKET, situation: "refund_now" } }), HttpError);
  const failing = new FakeProvider("local", [new ProviderError("down")]);
  await assertRejects(() => supportSituationReply({ call, providers: [failing], skipped: [], body: { ticket_id: TICKET, situation: "late_delivery" } }));
});
