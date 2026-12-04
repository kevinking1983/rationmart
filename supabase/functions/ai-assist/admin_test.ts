import { assert, assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.14";

import { type AdminOutput, adminAssistant, HELP } from "./admin.ts";
import { adminRuleRead, cleanAdminRead, EMPTY_ADMIN_SLOTS, findStore, periodRange, previousRange, TOPIC_INTENT, topicAllowed, type Who } from "./admin_intents.ts";
import {
  changeFacts, countThemes, duplicateMerges, expiryCuts, percentForPrice, planReorder, priceOffMrp, rankRiders, registerFacts, staffingPlan, ticketOrder,
} from "./admin_rules.ts";
import {
  ADMIN_DRAFT_SCHEMA, ADMIN_INTENTS, ASK_PLAN_SCHEMA, ASK_REPORTS, ADMIN_PAGES, ADMIN_SCHEMA, ADMIN_SUMMARY_SCHEMA, ADMIN_SYSTEM, ADMIN_THEMES_SCHEMA, ADMIN_TOPIC_KEYS, ADMIN_TOPICS, BILL_SCHEMA,
  PRICE_LIST_SCHEMA, SLIP_SCHEMA, SUPPORT_SCHEMA,
} from "./prompts.ts";
import { type Input, type Provider, ProviderError, type ProviderName } from "./providers.ts";
import type { Outcome } from "./shopping.ts";
import { type Json, schemaProblem } from "./util.ts";
import EVAL_CASES from "./evals/cases.json" with { type: "json" };

// ---------------------------------------------------------------------------------------------
// Fakes: a provider that answers per schema, and a database of canned read-function results
// ---------------------------------------------------------------------------------------------
type Answers = Map<Json, unknown | Error>;
class SchemaFake implements Provider {
  readonly model = "fake";
  readonly contextChars = 10_000;
  readonly usage = { input: 0, output: 0 };
  readonly seen: { input: Input; schema: Json }[] = [];
  constructor(readonly name: ProviderName, private answers: Answers, readonly readsImages = true) {}
  extract(input: Input, schema: Json): Promise<unknown> {
    this.seen.push({ input, schema });
    const a = this.answers.get(schema);
    if (a === undefined) return Promise.reject(new ProviderError("no fake answer for this schema"));
    return a instanceof Error ? Promise.reject(new ProviderError(a.message)) : Promise.resolve(typeof a === "function" ? (a as (i: Input) => unknown)(input) : a);
  }
  costUsd() {
    return 0;
  }
  prompts() {
    return this.seen.map((s) => `${s.input.system}\n${s.input.text}`).join("\n");
  }
}

const TODAY = "2026-11-01";
const RC = { id: "11111111-1111-1111-1111-111111111111", code: "RC01", name: "RATION Central", kind: "dark_store" };
const GD = { id: "22222222-2222-2222-2222-222222222222", code: "GD01", name: "RATION Godown Peenya", kind: "godown" };
const ADMIN: Who = { role: "admin", admin: true, support: true, stores: [RC, GD] };
const STAFF: Who = { role: "store_staff", admin: false, support: false, stores: [RC] };
const SUPPORT: Who = { role: "support", admin: false, support: true, stores: [] };

const read = (intent: string, topic: string | null = null, slots: Json = {}) => ({ intent, topic, slots: { ...EMPTY_ADMIN_SLOTS, ...slots }, unclear: [] });
const summary = (text: string, used: { label: string; value: string }[] = []) => ({ summary: text, figures_used: used });

/** The read functions, with what each returns; records the calls. Unknown functions are refused, as the AI role's grants do. */
const fakeDb = (who: Who, data: Record<string, unknown | ((args: Json) => unknown)>) => {
  const calls: { fn: string; args: Json }[] = [];
  const call = <T>(fn: string, args: Json = {}): Promise<T> => {
    calls.push({ fn, args });
    if (fn === "ai_admin_context") return Promise.resolve(who as T);
    if (!(fn in data)) return Promise.reject(new Error(`permission denied for function ${fn}`));
    const v = data[fn];
    return Promise.resolve((typeof v === "function" ? (v as (a: Json) => unknown)(args) : v) as T);
  };
  return { call, calls };
};

const run = async (opts: {
  who?: Who; text?: string; body?: Json; classify?: unknown; answers?: [Json, unknown][]; data?: Record<string, unknown>; off?: string[]; noAi?: boolean;
}) => {
  const answers: Answers = new Map([[ADMIN_SCHEMA, opts.classify ?? read("unknown")], ...(opts.answers ?? [])] as [Json, unknown][]);
  const ai = new SchemaFake("gemini", answers);
  const db = fakeDb(opts.who ?? ADMIN, opts.data ?? {});
  const begun: string[] = [];
  const out = await adminAssistant({
    call: db.call, providers: opts.noAi ? [] : [ai], skipped: opts.noAi ? [{ provider: "gemini", error: "not set up" }] : [], body: { text: opts.text ?? "x", ...(opts.body ?? {}) }, today: TODAY,
    begin: (feature) => {
      begun.push(feature);
      if (opts.off?.includes(feature)) return Promise.reject(new Error("AI_OFF"));
      return Promise.resolve({ providers: opts.noAi ? [] : [ai], skipped: [] });
    },
  });
  return { out, output: out.output as unknown as AdminOutput, ai, db, begun };
};

// ---------------------------------------------------------------------------------------------
// The schema, the prompt and cleaning
// ---------------------------------------------------------------------------------------------
Deno.test("the admin schema: one intent enum, every topic and page, every slot required (nullable)", () => {
  const props = ADMIN_SCHEMA.properties as Record<string, Json>;
  assertEquals(Object.keys(props), ["intent", "topic", "slots", "unclear"]);
  assertEquals((props.intent as Json).enum, Object.keys(ADMIN_INTENTS));
  assertEquals(Object.keys(ADMIN_INTENTS), ["navigate", "ask_data", "explain", "summarise", "draft", "recommend", "read_document", "help", "unknown"]);
  assertEquals(ADMIN_TOPIC_KEYS.length, new Set(ADMIN_TOPIC_KEYS).size, "topics are unique, so a topic names its intent");
  const slots = props.slots as Json;
  assertEquals((slots.required as string[]).sort(), Object.keys(EMPTY_ADMIN_SLOTS).sort());
  assertEquals(schemaProblem(ADMIN_SCHEMA, read("ask_data", "sales", { location: "RC01", period: "today" })), null);
  assert(schemaProblem(ADMIN_SCHEMA, { ...read("ask_data", "sales"), slots: {} }) !== null);
  assert(schemaProblem(ADMIN_SCHEMA, read("ask_data", "profit_and_loss")) !== null);
  assert(schemaProblem(ADMIN_SCHEMA, read("delete_everything")) !== null);
  const system = ADMIN_SYSTEM(TODAY);
  for (const k of Object.keys(ADMIN_INTENTS)) assertStringIncludes(system, `- ${k}: `);
  for (const k of ADMIN_TOPIC_KEYS) assertStringIncludes(system, `${k} (`);
  for (const k of Object.keys(ADMIN_PAGES)) assertStringIncludes(system, k);
  assertStringIncludes(system, "Today is 2026-11-01");
  assertStringIncludes(system, "Never answer the question, give figures or decide anything");
  // The other answers are checked against their schemas too.
  assertEquals(schemaProblem(ADMIN_SUMMARY_SCHEMA, summary("ok")), null);
  assertEquals(schemaProblem(ADMIN_THEMES_SCHEMA, { themes: [{ theme: "Late", items: [1] }], summary: "Late orders" }), null);
  assertEquals(schemaProblem(ADMIN_DRAFT_SCHEMA, { drafts: [{ label: "x", language: "ta", text: "y" }], check_before_using: [] }) !== null, true);
});

Deno.test("cleaning: a topic decides its intent, bad slots are dropped, codes in capitals", () => {
  assertEquals(cleanAdminRead(read("ask_data", "reorder") as never).intent, "recommend");
  assertEquals(cleanAdminRead(read("unknown", "daily_brief") as never).intent, "summarise");
  assertEquals(cleanAdminRead(read("navigate", "sales", { page: "margin" }) as never), read("navigate", null, { page: "margin" }));
  assertEquals(cleanAdminRead({ intent: "do_it_now", topic: "nonsense" }).intent, "unknown");
  assertEquals(cleanAdminRead(read("help", null, { page: "margin" }) as never).slots.page, null, "a page only for navigate");
  const s = cleanAdminRead(read("recommend", "rider_for_order", {
    order_number: " rt-100231 ", location: " hyd01 ", period: "fortnight", from: "2026-13-40", percent: 400, days: 3.4, language: "ta", budget_rupees: -5,
  }) as never).slots;
  assertEquals([s.order_number, s.location, s.period, s.from, s.percent, s.days, s.language, s.budget_rupees], ["RT-100231", "hyd01", null, null, null, 3, null, null]);
});

Deno.test("periods in India time, and the period before", () => {
  const p = (period: string | null, extra: Json = {}) => periodRange({ ...EMPTY_ADMIN_SLOTS, period: period as never, ...extra }, "last_7_days", TODAY);
  assertEquals(p("today"), { from: "2026-11-01", to: "2026-11-01", label: "today" });
  assertEquals(p("yesterday").from, "2026-10-31");
  assertEquals([p("this_week").from, p("last_week").from, p("last_week").to], ["2026-10-26", "2026-10-19", "2026-10-25"]); // 1 Nov 2026 is a Sunday
  assertEquals([p("last_month").from, p("last_month").to, p("this_month").from], ["2026-10-01", "2026-10-31", "2026-11-01"]);
  assertEquals(p(null), { from: "2026-10-26", to: "2026-11-01", label: "the last 7 days" });
  assertEquals(p(null, { from: "2026-10-20", to: "2026-10-10" }), { from: "2026-10-10", to: "2026-10-20", label: "2026-10-10 to 2026-10-20" });
  assertEquals(previousRange(p(null)), { from: "2026-10-19", to: "2026-10-25", label: "the 7 days before" });
});

Deno.test("locations: by code or name among the person's own; who may ask what", () => {
  assertEquals(findStore("rc 01", ADMIN.stores), RC);
  assertEquals(findStore("peenya", ADMIN.stores), GD);
  assertEquals(findStore("GD01", STAFF.stores), "not_found");
  assertEquals(findStore(null, STAFF.stores), null);
  assert(topicAllowed(STAFF, read("ask_data", "sales")));
  assert(topicAllowed(STAFF, read("recommend", "rider_for_order")));
  assert(!topicAllowed(STAFF, read("ask_data", "margin")));
  assert(!topicAllowed(STAFF, read("recommend", "reorder")));
  assert(!topicAllowed(STAFF, read("navigate", null, { page: "margin" })));
  assert(topicAllowed(STAFF, read("navigate", null, { page: "orders" })));
  assert(topicAllowed(SUPPORT, read("summarise", "ticket_themes")));
  assert(!topicAllowed(SUPPORT, read("ask_data", "sales")));
});

Deno.test("no AI: fixed phrases in English, Hindi-English and Telugu-English", () => {
  const r = (t: string) => {
    const x = adminRuleRead(t);
    return [x.intent, x.topic ?? x.slots.page];
  };
  assertEquals(r("show today's failed deliveries at HYD01"), ["navigate", "failed_deliveries"]);
  assertEquals(adminRuleRead("show today's failed deliveries at HYD01").slots.location, "HYD01");
  assertEquals(adminRuleRead("show today's failed deliveries at HYD01").slots.period, "today");
  assertEquals(r("what should we reorder"), ["recommend", "reorder"]);
  assertEquals(r("aaj ka brief do"), ["summarise", "daily_brief"]);
  assertEquals(r("kitne orders aaye kal"), ["ask_data", "orders"]);
  assertEquals(r("ivala sales entha"), ["ask_data", "sales"]);
  assertEquals(r("rider for RT26517300100231"), ["recommend", "rider_for_order"]);
  assertEquals(adminRuleRead("rider for RT26517300100231").slots.order_number, "RT26517300100231");
  // RATION's numbers, as redact writes them: each in its own slot; a location is not read out of one.
  const rider = adminRuleRead("rider for RT26482910100231 at GD01");
  assertEquals([rider.slots.order_number, rider.slots.location], ["RT26482910100231", "GD01"]);
  assertEquals(adminRuleRead("assign a rider to RT26482910100231").slots.location, null);
  assertEquals(adminRuleRead("reply to RTT260000012").slots.ticket_number, "RTT260000012");
  assertEquals(adminRuleRead("reply to RTT260000012").slots.order_number, null);
  assertEquals(adminRuleRead("reply to RTT260000012").slots.location, null);
  assertEquals(adminRuleRead("slip for PO261100012").slots.po_number, "PO261100012");
  assertEquals(adminRuleRead("slip for PO261100012").slots.location, null);
  assertEquals(adminRuleRead("why was INRC0126110001 short").slots.location, null);
  assertEquals(r("what can you do"), ["help", null]);
  assertEquals(r("play a song"), ["unknown", null]);
});

Deno.test("every admin intent and topic has eval cases in English and mixed Hindi/Telugu-English", () => {
  const cases = (EVAL_CASES as unknown as { admin: { intent: string; topic?: string | null; lang: string; text: string }[] }).admin;
  for (const intent of Object.keys(ADMIN_INTENTS)) {
    const mine = cases.filter((c) => c.intent === intent);
    assert(mine.some((c) => c.lang === "en"), `no English case for ${intent}`);
    assert(mine.some((c) => c.lang !== "en"), `no mixed-language case for ${intent}`);
  }
  for (const topic of ADMIN_TOPIC_KEYS) {
    const mine = cases.filter((c) => c.topic === topic);
    assert(mine.some((c) => c.lang === "en"), `no English case for ${topic}`);
    assert(mine.some((c) => c.lang !== "en"), `no mixed-language case for ${topic}`);
  }
  for (const c of cases) {
    assert(c.intent in ADMIN_INTENTS, c.text);
    if (c.topic) assertEquals(TOPIC_INTENT[c.topic], c.intent, c.text);
  }
});

// ---------------------------------------------------------------------------------------------
// navigate, help, unknown, roles
// ---------------------------------------------------------------------------------------------
Deno.test("navigate: opens a page with the location and dates; nothing else is read", async () => {
  const { out, output, db } = await run({ text: "show today's failed deliveries at RC01", classify: read("navigate", null, { page: "failed_deliveries", location: "RC01", period: "today" }) });
  assertEquals(output.kind, "navigate");
  assertEquals(output.navigate, { href: `/orders/failed?from=${TODAY}&to=${TODAY}&store=${RC.id}`, store_id: RC.id, label: "Failed deliveries at RC01, today" });
  assertEquals(db.calls.map((c) => c.fn), ["ai_admin_context"]);
  assertEquals(out.subjectType, "assistant");
  assertEquals(out.keep, false);
  // console build (R28): the request as the model saw it, for the owner's training-data switch.
  assertEquals([out.modelInput?.prompt, out.modelInput?.params, out.modelInput?.user], ["ADMIN_SYSTEM", [TODAY], "<request>\nshow today's failed deliveries at RC01\n</request>"]);
  // A location the person does not have, and a page their role does not open.
  assertEquals((await run({ who: STAFF, classify: read("navigate", null, { page: "orders", location: "GD01" }) })).output.kind, "refusal");
  const staff = await run({ who: STAFF, text: "open margin report", classify: read("navigate", null, { page: "margin" }) });
  assertEquals(staff.output.kind, "refusal");
  assertEquals((await run({ who: STAFF, classify: read("navigate", null, { page: "orders" }) })).output.navigate?.href, "/orders");
});

Deno.test("help per role, unknown, and only business accounts", async () => {
  const admin = await run({ text: "what can you do", classify: read("help") });
  assertEquals(admin.output.kind, "help");
  for (const line of HELP.admin) assertStringIncludes(admin.output.reply, line);
  const staff = await run({ who: STAFF, classify: read("help") });
  assertStringIncludes(staff.output.reply, "A rider for an order");
  assert(!staff.output.reply.includes("purchase orders"));
  assertEquals((await run({ classify: read("unknown") })).output.kind, "unknown");
  await assertRejects(() => run({ who: { role: "customer", admin: false, support: false, stores: [] }, classify: read("help") }), Error, "FORBIDDEN");
  await assertRejects(() => run({ text: "" }), Error, "BAD_REQUEST");
});

Deno.test("roles: staff only their location's sales and riders; support only tickets", async () => {
  const sales = { from: TODAY, to: TODAY, stores: [{ code: "RC01", name: "RATION Central", orders: 4, delivered: 3, cancelled: 1, sales: 123400, avg_order: 30850 }],
                  totals: { orders: 4, delivered: 3, cancelled: 1, sales: 123400, avg_order: 30850 } };
  const ok = await run({ who: STAFF, text: "aaj kitne orders aaye", classify: read("ask_data", "orders", { period: "today" }), data: { ai_admin_sales: sales },
                         answers: [[ADMIN_SUMMARY_SCHEMA, summary("4 orders today, sales Rs 1,234.", [{ label: "Orders", value: "4" }, { label: "Sales", value: "Rs 1,234" }])]] });
  assertEquals(ok.output.kind, "answer");
  assertEquals(ok.db.calls[1], { fn: "ai_admin_sales", args: { p_from: TODAY, p_to: TODAY, p_store_id: null } });
  for (const [who, r] of [[STAFF, read("ask_data", "margin")], [STAFF, read("recommend", "reorder")], [STAFF, read("summarise", "daily_brief")], [SUPPORT, read("ask_data", "sales")]] as const) {
    const x = await run({ who, classify: r });
    assertEquals(x.output.kind, "refusal", JSON.stringify(r));
    assertEquals(x.db.calls.length, 1, "nothing read for a refused request");
  }
});

// ---------------------------------------------------------------------------------------------
// ask_data: every topic gives RATION's figures; the AI's summary is checked
// ---------------------------------------------------------------------------------------------
const DATA: Record<string, unknown> = {
  ai_admin_sales: { stores: [{ code: "RC01", name: "RATION Central", orders: 12, delivered: 10, cancelled: 2, sales: 456000, avg_order: 38000 }], totals: { orders: 12, delivered: 10, cancelled: 2, sales: 456000, avg_order: 38000 } },
  admin_margin_report: { stores: [{ name: "RATION Central", code: "RC01", orders: 12, item_sales: 456000, cogs: 373920, gross_margin: 82080, margin_pct: 18, discounts: 5000, refunds: 0, write_offs: 1200 }], top_items: [], bottom_items: [] },
  admin_stock_health: { availability: [{ name: "RATION Central", in_stock: 140, listed: 150, pct: 93.3 }], hours_out: [{ name: "Toor Dal", store: "RATION Central", hours: 5, out_now: false }], waste_by_reason: [] },
  ai_admin_low_stock: [{ store_code: "RC01", name: "Toor Dal", unit_label: "1 kg", available: 2, sold_28d: 40 }, { store_code: "RC01", name: "Ghee", unit_label: "1 L", available: 0, sold_28d: 3 }],
  ai_admin_expiring: [{ store_id: RC.id, store_code: "RC01", product_id: "p-milk", name: "Toned Milk", unit_label: "500 ml", batch_code: "B1", expiry_date: "2026-11-03", days_left: 2, quantity_left: 40, unit_cost: 2300, mrp: 2800, price: 2700, sold_28d: 56 }],
  admin_unmet_demand: { searches: [{ query: "paneer", times: 9 }], items: [], checkouts: { started: 20, ordered: 15 } },
  admin_failed_deliveries: { totals: { orders: 2, order_value: 65000, refunds: 30000, lost: 1, back_in_stock: 1 }, reasons: [{ label: "Customer not responding", orders: 2, order_value: 65000 }], stores: [{ code: "RC01", orders: 2, order_value: 65000, lost: 1 }] },
  ai_admin_register_mismatches: [{ store_code: "RC01", name: "Toor Dal", register: 70, held: 72, difference: 2 }],
  ai_admin_rider_performance: { riders: [{ rider_id: "r1", name: "Ravi Kumar", delivered: 9, on_time: 8, avg_minutes: 14, failed: 1 }], totals: { riders: 1, delivered: 9, on_time: 8, failed: 1 } },
  ai_admin_tickets: { opened: 12, resolved: 5, open_now: 7, overdue_now: 2, avg_first_response_minutes: 11, by_category: [{ category: "missing_item", tickets: 6 }], by_status: [], by_priority: [], by_day: [{ day: TODAY, tickets: 12 }],
                      snippets: [{ n: 1, category: "missing_item", text: "Milk was missing. Call me on [number]" }, { n: 2, category: "late_delivery", text: "Order came very late" }, { n: 3, category: "missing_item", text: "Dal packet missing" }] },
  ai_admin_forecast: { as_of: "2026-10-31", items: [{ store_code: "RC01", product_id: "p-dal", name: "Toor Dal", unit_label: "1 kg", next_7: 140, next_14: 280, per_day: 20, wape: 0.12, bias: -0.05 },
                                                    { store_code: "RC01", product_id: "p-milk", name: "Toned Milk", unit_label: "500 ml", next_7: 63.5, next_14: 127, per_day: 9.1, wape: null, bias: null }] },
};

Deno.test("ask_data: every topic is answered with RATION's figures and a table, and a link", async () => {
  for (const topic of Object.keys(ADMIN_TOPICS.ask_data)) {
    const { output, ai } = await run({ text: `${topic}?`, classify: read("ask_data", topic), data: DATA, answers: [[ADMIN_SUMMARY_SCHEMA, new Error("no summary today")]] });
    assertEquals(output.kind, "answer", topic);
    assert(output.figures.length > 0, `${topic}: no figures`);
    assert(output.reply.length > 0, `${topic}: no reply`);
    assertEquals(output.summary_by_ai, false, `${topic}: fixed sentences when the summary fails`);
    assert(topic === "rider_performance" || output.links.length > 0, `${topic}: no link`);
    // The summary prompt carries RATION's figures only: no rider's name.
    assert(!ai.prompts().includes("Ravi Kumar"), `${topic}: a rider's name reached the AI`);
  }
});

Deno.test("ask_data forecast: RATION's stored forecast with its error; says when it is off", async () => {
  const { output, db } = await run({ text: "how much toor dal will we sell next week at RC01", classify: read("ask_data", "forecast", { location: "RC01", product: "toor dal" }), data: DATA,
                                     answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]] });
  assertEquals(db.calls[1], { fn: "ai_admin_forecast", args: { p_store_id: RC.id, p_product: "toor dal", p_limit: 30 } });
  assertEquals(output.figures.find((f) => f.label === "Units expected in the next 7 days")?.value, "203.5");
  assertStringIncludes(output.reply, "2 item(s) at RC01 for \"toor dal\" have a forecast (as of 2026-10-31): about 203.5 units in the next 7 days.");
  assertEquals(output.tables[0].rows[0], ["RC01", "Toor Dal 1 kg", 140, 280, 20, 12, -5]);
  assertEquals(output.links[0].href, `/reports/forecast?store=${RC.id}`);
  const off = await run({ classify: read("ask_data", "forecast"), data: { ai_admin_forecast: { off: true } } });
  assertEquals([off.output.figures.length, off.output.summary_by_ai], [0, false]);
  assertStringIncludes(off.output.reply, "switched off");
  assertEquals(off.ai.seen.filter((x) => x.schema === ADMIN_SUMMARY_SCHEMA).length, 0, "nothing to phrase when it is off");
  // Fixed phrases read it too; store staff do not get it.
  assertEquals(adminRuleRead("what is the forecast for atta at RC01").topic, "forecast");
  assertEquals((await run({ who: STAFF, classify: read("ask_data", "forecast") })).output.kind, "refusal");
});

Deno.test("ask_data: the AI's summary is used only when every number is RATION's", async () => {
  const good = await run({ text: "sales today", classify: read("ask_data", "sales", { period: "today" }), data: DATA,
                           answers: [[ADMIN_SUMMARY_SCHEMA, summary("12 orders today with sales of Rs 4,560.", [{ label: "Sales", value: "Rs 4,560" }])]] });
  assertEquals([good.output.summary_by_ai, good.output.reply], [true, "12 orders today with sales of Rs 4,560."]);
  assertEquals(good.out.provider?.name, "gemini");
  const invented = await run({ text: "sales today", classify: read("ask_data", "sales"), data: DATA,
                               answers: [[ADMIN_SUMMARY_SCHEMA, summary("Sales grew 35% to Rs 9,999.", [{ label: "Sales", value: "Rs 9,999" }])]] });
  assertEquals(invented.output.summary_by_ai, false);
  assertStringIncludes(invented.output.reply, "12 orders today (10 delivered, 2 cancelled), sales Rs 4,560.");
  assertEquals(invented.output.figures.find((f) => f.label === "Sales")?.value, "Rs 4,560");
});

// ---------------------------------------------------------------------------------------------
// explain
// ---------------------------------------------------------------------------------------------
Deno.test("explain: the register mismatch from the stock lines; asks which item when several fit", async () => {
  const explainData = {
    product: { product_id: "p-dal", name: "Toor Dal", item_code: "GK02-0001", unit_label: "1 kg" }, store: { code: "RC01" }, from: "2026-10-03", to: TODAY,
    net: { opening: 0, inward: 134, outward: 62, closing: 72, held: 75, matches: false }, held_now: 75, lines_total: 72,
    first_break: { at: "2026-10-20T10:00:00Z", kind: "sale", quantity: -1, recorded_after: 52, lines_add_up_to: 49, reference: "RT26482910100006" },
    by_kind: [{ kind: "sale", lines: 10, quantity: -12 }], lines: [],
  };
  const { output, db } = await run({ text: "RC01 lo toor dal register enduku match avvatledu", classify: read("explain", "register_mismatch", { location: "RC01", product: "toor dal" }),
                                     data: { ai_admin_register_explain: explainData }, answers: [[ADMIN_SUMMARY_SCHEMA, new Error("down")]] });
  assertEquals(db.calls[1].args, { p_store_id: RC.id, p_product: "toor dal", p_from: "2026-10-03", p_to: TODAY });
  assertStringIncludes(output.reply, "All its stock lines add up to 72, but the stock held is 75");
  assertStringIncludes(output.reply, "The first line that does not follow is the sale line of 2026-10-20 10:00 (RT26482910100006): it records 52 after it, while the lines before it add up to 49.");
  const many = await run({ classify: read("explain", "register_mismatch", { location: "RC01", product: "dal" }),
                           data: { ai_admin_register_explain: { product: null, candidates: [{ name: "Toor Dal", item_code: "A", unit_label: "1 kg" }, { name: "Moong Dal", item_code: "B", unit_label: "1 kg" }] } } });
  assertEquals([many.output.kind, many.output.tables[0].rows.length], ["unknown", 2]);
  assertEquals((await run({ classify: read("explain", "register_mismatch", { product: "dal" }) })).output.title, "Which item and location?");
});

Deno.test("explain: why the margin fell and what changed versus last week (the period before)", async () => {
  const report = (gross: number, cogs: number, discounts: number) => ({ stores: [{ code: "RC01", name: "RC", orders: 10, item_sales: gross + cogs, cogs, gross_margin: gross, margin_pct: 0, discounts, refunds: 0, write_offs: 0 }] });
  const margins = ({ p_from }: Json) => (p_from === "2026-10-26" ? report(5000, 95000, 9000) : report(15000, 85000, 1000));
  const items = ({ p_from }: Json) => (p_from === "2026-10-26"
    ? [{ product_id: "d", name: "Toor Dal", units: 10, sales: 165000, cost: 150000, margin: 15000, avg_price: 16500, avg_cost: 15000 }]
    : [{ product_id: "d", name: "Toor Dal", units: 10, sales: 165000, cost: 90000, margin: 75000, avg_price: 16500, avg_cost: 9000 }]);
  const { output } = await run({ text: "why did margin fall this week", classify: read("explain", "margin_drop"), data: { admin_margin_report: margins, ai_admin_item_margins: items },
                                 answers: [[ADMIN_SUMMARY_SCHEMA, summary("Margin fell from 15% to 5%, mostly Toor Dal whose cost rose.", [{ label: "Margin % the last 7 days", value: "5%" }])]] });
  assertEquals(output.summary_by_ai, true);
  assertEquals(output.figures.slice(0, 2), [{ label: "Margin % the last 7 days", value: "5%" }, { label: "Margin % the 7 days before", value: "15%" }]);
  assertEquals(output.tables[0].rows[0].slice(0, 3), ["Toor Dal", 45.5, 9.1]);
  const change = await run({ text: "pichle hafte se kya badla", classify: read("explain", "week_change"), answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]],
                             data: { ai_admin_period_figures: ({ p_from }: Json) => (p_from === "2026-10-26" ? { orders: 120, sales: 3000000, failed_deliveries: 4 } : { orders: 100, sales: 2500000, failed_deliveries: 1 }) } });
  assertStringIncludes(change.output.reply, "Failed deliveries: 4 the last 7 days against 1 the 7 days before (+300%).");
  assertEquals(change.output.tables[0].rows[0], ["Orders", "120", "100", "+20%"]);
});

// ---------------------------------------------------------------------------------------------
// summarise
// ---------------------------------------------------------------------------------------------
Deno.test("summarise: daily brief, suppliers and stock lost from RATION's figures", async () => {
  const brief = await run({ text: "daily brief", classify: read("summarise", "daily_brief"), answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]],
    data: { ai_admin_period_figures: { orders: 30, sales: 900000, failed_deliveries: 1, tickets_opened: 3 }, admin_control_room: { items: [{ title: "Late orders", count: 2 }] },
            ai_admin_expiring: [{}, {}], ai_admin_low_stock: [{}] } });
  assertStringIncludes(brief.output.reply, "Today so far: 30 orders, sales Rs 9,000, 1 failed deliveries, 3 tickets opened.");
  assertStringIncludes(brief.output.reply, "Needs a person now: Late orders (2).");
  const suppliers = await run({ text: "supplier performance", classify: read("summarise", "supplier_performance"), answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]],
    data: { admin_supplier_scorecard: { suppliers: [{ name: "A Dairy", orders: 4, deliveries: 4, on_time: 2, ordered_units: 100, received_units: 90, rejected_units: 3, price_changes: 1, claims_open: 0 },
                                                    { name: "B Mills", orders: 2, deliveries: 2, on_time: 2, ordered_units: 50, received_units: 50, rejected_units: 0, price_changes: 0, claims_open: 0 }], price_changes: [] } } });
  assertStringIncludes(suppliers.output.reply, "Least on time: A Dairy (50%); most on time: B Mills (100%).");
  const lost = await run({ text: "stock lost patterns per store", classify: read("summarise", "stock_lost"), answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]],
    data: { ai_admin_stock_lost: { totals: { units: 10, value: 5000 }, stores: [{ code: "RC01", kind: "damage", lines: 2, units: 10, value: 5000 }], by_weekday: [{ weekday: 6, units: 10, value: 5000 }], items: [{ name: "Eggs", store_code: "RC01", units: 10, value: 5000 }] } } });
  assertStringIncludes(lost.output.reply, "The worst day of the week: Saturday (10 units).");
});

Deno.test("summarise: themes are grouped by the AI and counted by RATION; no phone numbers sent", async () => {
  const { output, ai } = await run({ text: "ticket themes this week", classify: read("summarise", "ticket_themes"), data: DATA,
    answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")], [ADMIN_THEMES_SCHEMA, { themes: [{ theme: "Items missing", items: [1, 3, 3, 99] }, { theme: "Late", items: [2] }], summary: "Mostly missing items, some late orders." }]] });
  assertEquals(output.tables[0], { title: "Themes (grouped by AI, counted by RATION)", columns: ["Theme", "Texts"], rows: [["Items missing", 2], ["Late", 1]] });
  assertStringIncludes(output.reply, "Mostly missing items");
  // No phone number: RATION's own numbers (the prompt's examples, RT26482910365571) are the only long digit runs.
  assert(!/\d{10}/.test(ai.prompts().replace(/\b(?:RT[TIC]?|PO|IN[A-Z]+)\d+\b/g, "")));
  const ratings = await run({ text: "customer reviews ka summary", classify: read("summarise", "review_themes"),
    data: { ai_admin_ratings: { ratings: 3, average: 3.67, low: 1, by_rating: [], stores: [], notes: [{ n: 1, rating: 1, text: "Bread was stale" }] } },
    answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")], [ADMIN_THEMES_SCHEMA, { themes: [{ theme: "Freshness", items: [1] }], summary: "3 complaints about freshness." }]] });
  assertEquals(ratings.output.tables[0].rows, [["Freshness", 1]]);
  assert(!ratings.output.reply.includes("3 complaints"), "a themes summary with numbers is not used");
});

// ---------------------------------------------------------------------------------------------
// draft
// ---------------------------------------------------------------------------------------------
Deno.test("draft: a support reply from the ticket (no phone numbers), shown as a draft", async () => {
  const { output, out, db } = await run({ text: "draft reply for RTT260000012", classify: read("draft", "support_reply", { ticket_number: "RTT260000012" }),
    data: { ai_admin_ticket_id: "t-1", ai_ticket_context: { ticket_number: "RTT260000012", messages: [{ from: "customer", text: "Milk missing" }] } },
    answers: [[SUPPORT_SCHEMA, { reply: "Sorry about the milk. We will refund it.", language: "en", suggested_remedy: "refund", remedy_reason: "Billed, not packed", check_before_sending: ["Packer's photo"] }]] });
  assertEquals(db.calls.map((c) => c.fn), ["ai_admin_context", "ai_admin_ticket_id", "ai_ticket_context"]);
  assertEquals(output.kind, "drafts");
  assertEquals(output.drafts, [{ label: "Reply", language: "en", text: "Sorry about the milk. We will refund it." }]);
  assertEquals([out.subjectType, out.subjectId, out.keep], ["ticket", "t-1", false]);
});

Deno.test("ticket, purchase order and order numbers reach the AI and the read functions; phone numbers do not", async () => {
  // A ticket said with spaces.
  const ticket = await run({ text: "draft a reply to ticket rtt 26 12, call me on 98480 22338", classify: read("draft", "support_reply", { ticket_number: "RTT260000012" }),
    data: { ai_admin_ticket_id: "t-1", ai_ticket_context: { ticket_number: "RTT260000012", messages: [{ from: "customer", text: "Milk missing" }] } },
    answers: [[SUPPORT_SCHEMA, { reply: "Sorry about the milk.", language: "en", suggested_remedy: "none", remedy_reason: "", check_before_sending: [] }]] });
  assertEquals(ticket.ai.seen[0].input.text, "<request>\ndraft a reply to ticket RTT260000012, call me on [number]\n</request>");
  assertEquals(ticket.db.calls.find((c) => c.fn === "ai_admin_ticket_id")?.args, { p_ticket_number: "RTT260000012" });
  assertEquals([ticket.output.kind, ticket.output.slots.ticket_number, ticket.output.title], ["drafts", "RTT260000012", "Reply to RTT260000012"]);
  // A purchase order said with spaces, with a slip's photo.
  const slip = await run({ text: "slip for po 2611 12", body: { image: PHOTO, document: "delivery_slip" }, classify: read("read_document", "delivery_slip", { po_number: "PO261100012" }),
    data: { ai_admin_po_context: PO }, answers: [[SLIP_SCHEMA, { po_number: null, slip_number: null, slip_date: null, notes: null, lines: [] }]] });
  assertEquals(slip.ai.seen[0].input.text, "<request>\nslip for PO261100012\n</request>");
  assertEquals(slip.db.calls.find((c) => c.fn === "ai_admin_po_context")?.args, { p_po_number: "PO261100012" });
  assertEquals(recOf(slip.output).po_number, "PO261100012");
  // An order said with spaces, for a rider; the staff member's location said in small letters.
  const options = { order: { order_id: "o1", order_number: "RT26482910100231", store_code: "RC01", status: "ready", has_rider: false, auto_assign: false },
    riders: [{ rider_id: "r1", name: "Ravi Kumar", distance_m: 900, active_orders: 0, delivered_today: 4, failed_30d: 0, declined: false }] };
  const order = await run({ who: STAFF, text: "rt 26 4829 1010 0231 ki rider evaru, rc 01 lo", classify: read("recommend", "rider_for_order", { order_number: "rt26 4829 1010 0231", location: "RC01" }),
    data: { ai_admin_rider_options: options } });
  assertEquals(order.ai.seen[0].input.text, "<request>\nRT26482910100231 ki rider evaru, RC01 lo\n</request>");
  assertEquals(order.db.calls.find((c) => c.fn === "ai_admin_rider_options")?.args, { p_order_number: "RT26482910100231" });
  assertEquals(recOf(order.output).rider_name, "Ravi Kumar");
  assert(!order.ai.prompts().includes("Ravi"));
  // Only the person's own location codes are written as codes ("gd 01" is not staff's).
  const other = await run({ who: STAFF, text: "sales at gd 01", classify: read("ask_data", "sales", { location: "GD01" }), data: DATA });
  assertEquals(other.ai.seen[0].input.text, "<request>\nsales at gd 01\n</request>");
  assertEquals(other.output.kind, "refusal");
  assertEquals((await run({ text: "sales at gd 01", classify: read("ask_data", "sales", { location: "GD01" }), data: DATA, answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]] })).ai.seen[0].input.text, "<request>\nsales at GD01\n</request>");
});

Deno.test("draft: product description in English without prices; no names in other languages; offers without invented numbers", async () => {
  const product = [{ product_id: "p-dal", name: "Toor Dal", item_code: "GK02-0001", unit_label: "1 kg", category: "Dal", mrp: 18000, price: 16500, description: null, names: {} }];
  const desc = await run({ text: "write a description for toor dal", classify: read("draft", "product_description", { product: "toor dal" }), data: { ai_admin_product_facts: product },
    answers: [[ADMIN_DRAFT_SCHEMA, { drafts: [{ label: "Description", language: "en", text: "Split pigeon peas for everyday dal." }], check_before_using: [] }]] });
  assertEquals(desc.output.drafts?.[0].text, "Split pigeon peas for everyday dal.");
  assert(!desc.ai.prompts().includes("16500") && !desc.ai.prompts().includes("18000"), "no prices in a product text prompt");
  assertEquals([desc.out.subjectType, desc.out.subjectId], ["product", "p-dal"]);
  assertEquals(desc.output.subject, { kind: "product", id: "p-dal", name: "Toor Dal" });
  // English only until the language upgrade: names in other languages are not drafted (no AI asked), and every draft prompt says English.
  assertStringIncludes(desc.ai.seen.at(-1)!.input.system, 'one draft in plain English (language "en")');
  assert(!desc.ai.seen.at(-1)!.input.text.includes("languages"), "no languages asked for");
  const names = await run({ text: "toor dal ki telugu aur hindi naam", classify: read("draft", "regional_names", { product: "toor dal" }), data: { ai_admin_product_facts: product },
    answers: [[ADMIN_DRAFT_SCHEMA, { drafts: [{ label: "Telugu name", language: "te", text: "కందిపప్పు" }], check_before_using: [] }]] });
  assertEquals(names.output.kind, "refusal");
  assertStringIncludes(names.output.reply, "Drafts are written in English only for now.");
  assertEquals(names.ai.seen.filter((x) => x.schema === ADMIN_DRAFT_SCHEMA).length, 0);
  assert(!/Telugu|Hindi/.test(names.output.reply));
  const offer = await run({ text: "offer text: 10% off on dal this weekend", classify: read("draft", "offer_text", { details: "10% off on dal this weekend" }),
    answers: [[ADMIN_DRAFT_SCHEMA, { drafts: [{ label: "Offer", language: "en", text: "Get 25% off on dal this weekend!" }], check_before_using: [] }]] });
  assertEquals(offer.output.notes, ["Some numbers in the draft were not in your request: check them before using it."]);
  const ok = await run({ text: "offer text: 10% off on dal this weekend", classify: read("draft", "offer_text", { details: "10% off on dal this weekend" }),
    answers: [[ADMIN_DRAFT_SCHEMA, { drafts: [{ label: "Offer", language: "en", text: "10% off on dal this weekend." }], check_before_using: [] }]] });
  assertEquals(ok.output.notes, []);
  // Asked for another language: an English draft all the same, and the note says so.
  const news = await run({ text: "announcement: store closed on Diwali, telugu lo", classify: read("draft", "announcement", { details: "store closed on Diwali", language: "te" }),
    answers: [[ADMIN_DRAFT_SCHEMA, { drafts: [{ label: "Announcement", language: "en", text: "Closed on Diwali." }], check_before_using: [] }]] });
  assertEquals(news.output.drafts?.map((d) => d.language), ["en"]);
  assertEquals(news.output.notes, ["Drafts are written in English only for now."]);
  // A draft that is not English is a problem: the next provider is asked (none here), and the console shows only English drafts.
  const telugu = await run({ text: "announcement: store closed on Diwali", classify: read("draft", "announcement", { details: "store closed on Diwali" }),
    answers: [[ADMIN_DRAFT_SCHEMA, { drafts: [{ label: "Telugu", language: "te", text: "దీపావళి రోజు మూసివేయబడుతుంది." }], check_before_using: [] }]] });
  assertEquals(telugu.out.attempts.map((x) => x.error), ["a draft not in English"]);
});

Deno.test("draft: a supplier message from the supplier's record, without contact details", async () => {
  const { output, ai } = await run({ text: "message to Test Dairy about late deliveries", classify: read("draft", "supplier_message", { supplier: "Test Dairy", details: "late deliveries" }),
    data: { ai_admin_supplier_facts: [{ supplier_id: "s1", name: "Test Dairy", phone: "9848012345", contact_name: "Ramesh Babu", lead_time_days: 1, open_orders: [{ po_number: "PO261100001", status: "sent" }], late_90d: 3, claims_open: 0, claims_open_amount: 0, products: [] }] },
    answers: [[ADMIN_DRAFT_SCHEMA, { drafts: [{ label: "WhatsApp", language: "en", text: "Hello Test Dairy, 3 of your deliveries were late. Please confirm PO261100001." }], check_before_using: [] }]] });
  assertEquals(output.notes, []);
  assertStringIncludes(ai.prompts(), "late_deliveries_90d");
  assert(!ai.prompts().includes("9848012345") && !ai.prompts().includes("Ramesh"), "no contact details in the prompt");
});

// ---------------------------------------------------------------------------------------------
// recommend: stored under their own feature, kept for a person to decide
// ---------------------------------------------------------------------------------------------
const recOf = (output: AdminOutput) => output.recommendation as unknown as Record<string, unknown>;

Deno.test("recommend reorder: purchase orders per supplier and location, under admin_reorder", async () => {
  const suggestions = [
    { product_id: "p1", name: "Toor Dal", unit_label: "1 kg", supplier_id: "s1", supplier: "A Mills", suggested: 24, unit_price: 9000, cost: 216000, within_budget: true, reason: "Sells 2 a day" },
    { product_id: "p2", name: "Moong Dal", unit_label: "1 kg", supplier_id: "s1", supplier: "A Mills", suggested: 12, unit_price: 10000, cost: 120000, within_budget: true, reason: "Sells 1 a day" },
    { product_id: "p3", name: "Milk", unit_label: "500 ml", supplier_id: "s2", supplier: "B Dairy", suggested: 60, unit_price: 2300, cost: 138000, within_budget: false, reason: "over budget" },
    { product_id: "p4", name: "Salt", unit_label: "1 kg", supplier_id: null, supplier: null, suggested: 10, unit_price: null, cost: 0, within_budget: true, reason: "Sells" },
  ];
  const { out, output, begun, db } = await run({ text: "HYD01 ke liye kya mangana hai", classify: read("recommend", "reorder", { location: "RC01", budget_rupees: 4000 }),
    data: { admin_reorder_suggestions: suggestions }, answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]] });
  assertEquals(begun, ["admin_reorder"]);
  assertEquals(db.calls[1].args, { p_store_id: RC.id, p_budget: 400000 });
  assertEquals([out.feature, out.subjectType, out.subjectId, out.keep], ["admin_reorder", "reorder", RC.id, true]);
  const rec = recOf(output);
  assertEquals(rec.feature, "admin_reorder");
  const orders = rec.orders as { supplier: string; lines: { quantity: number }[]; total: number }[];
  assertEquals(orders.map((o) => [o.supplier, o.lines.map((l) => l.quantity), o.total]), [["A Mills", [24, 12], 336000]]);
  assertEquals((rec.without_supplier as unknown[]).length, 1);
  assertStringIncludes(output.reply, "1 purchase order(s) to place: A Mills for RC01 (2 items, Rs 3,360).");
  // The switch of its own: off means no suggestion.
  const off = await run({ classify: read("recommend", "reorder"), off: ["admin_reorder"] });
  assertEquals([off.output.kind, off.output.recommendation], ["refusal", null]);
  assertStringIncludes(off.output.reply, "switched off");
});

const PRICE_CONTEXT = {
  store: { id: RC.id, code: "RC01", kind: "dark_store", price_area: "hyderabad" }, today: TODAY,
  guard: { max_step_pct: 10, min_days_between: 7, profit_floor_pct: 8, clearing_days: 7, staples_never_surged: true },
  items: [{ product_id: "p-dal", name: "Toor Dal", unit_label: "1 kg", mrp: 18000, price: 16500, unit_cost: 9000, sold_7d: 2, sold_28d: 8, available: 66 }],
};

Deno.test("recommend price cuts near expiry and price changes, under admin_pricing, as Inventory's percent off MRP", async () => {
  const cut = await run({ text: "expiry wale items ka price kam karo", classify: read("recommend", "expiry_price_cut", { location: "RC01" }), data: DATA, answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]] });
  assertEquals(cut.begun, ["admin_pricing"]);
  const item = (recOf(cut.output).items as Record<string, unknown>[])[0];
  // 40 left, 2 days, sells 2 a day: 4 sell in time, 10 times too many: 30% more off (now 4% off MRP).
  assertEquals([item.percent_off_mrp, item.new_price, item.price_now, item.below_cost], [34, 1800, 2700, true]);
  assertEquals(priceOffMrp(2800, 34), 1800);
  const change = await run({ text: "RC01 lo toor dal price 5% penchu", classify: read("recommend", "price_change", { location: "RC01", product: "toor dal", percent: 5 }),
    data: { ai_admin_price_context: PRICE_CONTEXT }, answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]] });
  const c = (recOf(change.output).items as Record<string, unknown>[])[0];
  assertEquals([c.price_now, c.new_price, priceOffMrp(18000, c.percent_off_mrp as number)], [16500, 17300, 17300]);
  assertEquals(change.out.feature, "admin_pricing");
  // The line is stored as a price suggestion (the database clamps it again and an admin decides it).
  assertEquals((recOf(change.output).price_lines as Record<string, unknown>[]).map((l) => [l.store_id, l.product_id, l.price, l.source]),
               [[RC.id, "p-dal", 17300, "RATION (demand, stock, cost and market)"]]);
  assertStringIncludes(change.output.reply, "Within your limits: at most 10% a step");
  // Past price changes (price_sensitivity) are shown beside it as information; the suggestion is the same.
  const sensitivity = [{ name: "Toor Dal", changed_on: "2026-10-10", price_before: 15000, price_after: 16500, units_before: 3, units_after: 2.4, units_change_pct: -20, confidence: "medium" }];
  const informed = await run({ text: "RC01 lo toor dal price 5% penchu", classify: read("recommend", "price_change", { location: "RC01", product: "toor dal", percent: 5 }),
    data: { ai_admin_price_context: PRICE_CONTEXT, ai_admin_price_sensitivity: sensitivity },
    answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]] });
  assertEquals(recOf(informed.output), recOf(change.output));
  assertEquals(informed.output.tables.at(-1)?.rows, [["Toor Dal", "2026-10-10", "Rs 150", "Rs 165", 3, 2.4, -20, "medium"]]);
  assert(informed.output.notes.some((n) => n.includes("information only")));
  assertEquals(change.output.tables.map((t) => t.title), ["Suggested prices and why"], "no sensitivity table when the read is refused or empty");
  assertEquals((await run({ classify: read("recommend", "price_change") })).output.kind, "refusal", "a location is needed");
});

Deno.test("recommend which tickets first, duplicates and staffing, under admin_assistant", async () => {
  const tickets = await run({ text: "which tickets first", classify: read("recommend", "ticket_priority"), answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]],
    data: { ai_admin_ticket_queue: [
      { ticket_id: "a", ticket_number: "T-A", category: "late_delivery", status: "open", priority: "normal", due_in_minutes: 60, customer_messages_waiting: 0, assigned: true, order_total: 20000 },
      { ticket_id: "b", ticket_number: "T-B", category: "missing_item", status: "new", priority: "normal", due_in_minutes: -40, customer_messages_waiting: 2, assigned: false, order_total: 150000 },
    ] } });
  const picks = recOf(tickets.output).tickets as { ticket_number: string; priority: string }[];
  assertEquals(picks.map((t) => [t.ticket_number, t.priority]), [["T-B", "urgent"], ["T-A", "normal"]]);
  assertEquals([tickets.out.feature, tickets.out.keep], ["admin_assistant", true]);
  const dups = await run({ text: "duplicate products", classify: read("recommend", "merge_duplicates"), answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]],
    data: { ai_admin_duplicate_products: [{ reason: "name_and_size", products: [{ product_id: "old", name: "Toor Dal", sold_90d: 1, stock: 0, created_at: "2026-01-01" }, { product_id: "new", name: "Toor dal", sold_90d: 30, stock: 5, created_at: "2026-05-01" }] }] } });
  const g = (recOf(dups.output).groups as { keep: { product_id: string }; hide: { product_id: string }[] }[])[0];
  assertEquals([g.keep.product_id, g.hide.map((h) => h.product_id)], ["new", ["old"]]);
  const staff = await run({ text: "staffing for busy hours at RC01", classify: read("recommend", "staffing", { location: "RC01" }), answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]],
    data: { ai_admin_busy_hours: { days: 28, store: { id: RC.id, code: "RC01" }, hours: [{ hour: 18, orders_per_day: 9.5, busiest_day: 26 }, { hour: 9, orders_per_day: 2, busiest_day: 4 }], staff: 1, riders: 5 } } });
  const plan = recOf(staff.output);
  assertEquals((plan.hours as { hour: number; packers: number; riders: number }[]).map((h) => [h.hour, h.packers, h.riders]), [[18, 3, 7], [9, 1, 1]]);
  assertStringIncludes(staff.output.reply, "RATION keeps no rota");
  assertStringIncludes(staff.output.reply, "Fixed rates", "no learned rates readable: the fixed 12 and 4");
  const learned = await run({ text: "staffing for busy hours at RC01", classify: read("recommend", "staffing", { location: "RC01" }), answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]],
    data: { ai_admin_busy_hours: { days: 28, store: { id: RC.id, code: "RC01" }, hours: [{ hour: 18, orders_per_day: 9.5, busiest_day: 26 }], staff: 1, riders: 5 },
            ai_admin_staffing_rates: { learned: true, orders_measured: 64, needed: 50, weeks: 4, packer: 20, rider: 2, pick_minutes: 3, delivery_minutes: 15 } } });
  assertEquals((recOf(learned.output).hours as { packers: number; riders: number }[]).map((h) => [h.packers, h.riders]), [[2, 13]]);
  assert(learned.output.figures.some((f) => f.label === "Rates in use" && f.value.includes("(learned)")));
});

Deno.test("recommend a rider: a suggestion for staff at their own location; riders' names never reach the AI", async () => {
  const options = { order: { order_id: "o1", order_number: "RT26517300100231", store_code: "RC01", status: "ready", has_rider: false, auto_assign: true },
    riders: [{ rider_id: "r1", name: "Ravi Kumar", distance_m: 900, active_orders: 1, delivered_today: 4, failed_30d: 0, declined: false },
             { rider_id: "r2", name: "Sita Devi", distance_m: 300, active_orders: 0, delivered_today: 6, failed_30d: 1, declined: false },
             { rider_id: "r3", name: "Declined Rider", distance_m: 10, active_orders: 0, delivered_today: 0, failed_30d: 0, declined: true }] };
  const { out, output, ai } = await run({ who: STAFF, text: "RT26517300100231 ki rider evaru", classify: read("recommend", "rider_for_order", { order_number: "RT26517300100231" }), data: { ai_admin_rider_options: options } });
  const rec = recOf(output);
  assertEquals([rec.rider_id, rec.rider_name, rec.auto_assign], ["r2", "Sita Devi", true]);
  assertEquals([out.subjectType, out.subjectId, out.keep, out.feature], ["rider_for_order", "o1", true, "admin_assistant"]);
  assertEquals(ai.seen.length, 1, "only the classification went to the AI");
  assert(!ai.prompts().includes("Sita"));
  assertStringIncludes(output.reply, "Auto-assign is on at this location and stays as configured.");
  assertEquals((await run({ classify: read("recommend", "rider_for_order") })).output.title, "Which order?");
});

Deno.test("no AI: fixed phrases still give a suggestion, kept for a person to decide", async () => {
  const { out, output } = await run({ noAi: true, text: "which tickets first", data: { ai_admin_ticket_queue: [] } });
  assertEquals([output.intent, output.topic, output.kind], ["recommend", "ticket_priority", "recommendation"]);
  assertEquals([out.provider, out.keep], [null, true]);
  assertEquals(out.inputSummary.read_by, "rules");
});

// ---------------------------------------------------------------------------------------------
// read_document
// ---------------------------------------------------------------------------------------------
const PHOTO = { media_type: "image/jpeg", data: "aGVsbG8=" };
const PO = { po_number: "PO261100012", status: "sent", purchase_order_id: "po-1",
             lines: [{ line_id: "l1", name: "Toor Dal", unit: "1 kg", ordered: 24, received_so_far: 0, expected_unit_price_paise: 9000 }] };

Deno.test("read a delivery slip: the purchase order from the slip, lines to receive, under admin_documents", async () => {
  const { out, output, begun, db } = await run({ text: "", body: { image: PHOTO, document: "delivery_slip" }, data: { ai_admin_po_context: PO },
    answers: [[SLIP_SCHEMA, { po_number: "PO261100012", slip_number: "DC-77", slip_date: "2026-10-31", notes: null,
      lines: [{ line_id: "l1", as_printed: "Toor dal 1kg x 24", quantity: 24, batch_code: "B7", expiry: "2027-04-30", notes: null },
              { line_id: "zzz", as_printed: "Free sample", quantity: 1, batch_code: null, expiry: "soon", notes: null }] }]] });
  assertEquals(begun, ["admin_documents"]);
  assertEquals(db.calls.map((c) => c.fn), ["ai_admin_context", "ai_admin_po_context"]);
  const rec = recOf(output);
  assertEquals([rec.type, rec.purchase_order_id, rec.bill_reference], ["receive_goods", "po-1", "DC-77"]);
  assertEquals((rec.lines as Record<string, unknown>[]).map((l) => [l.line_id, l.received, l.expiry]), [["l1", 24, "2027-04-30"]]);
  assertEquals((rec.unmatched as unknown[]).length, 1);
  assertEquals([out.feature, out.subjectType, out.subjectId, out.keep], ["admin_documents", "receive_goods", "po-1", true]);
  assertEquals(out.inputSummary.photo, true);
});

Deno.test("read a supplier bill for a chosen purchase order, under bill_reader", async () => {
  const { out, output } = await run({ text: "read this bill", body: { image: PHOTO, document: "supplier_bill", purchase_order_id: "po-1" }, classify: read("read_document", "supplier_bill"),
    data: { ai_po_context: PO }, answers: [[BILL_SCHEMA, { bill_number: "INV-9", bill_date: null, notes: null,
      lines: [{ line_id: "l1", as_printed: "Toor dal", quantity: 20, unit_price_paise: 9200, batch_code: null, expiry: null, notes: null }] }]] });
  const rec = recOf(output);
  assertEquals((rec.lines as Record<string, unknown>[])[0], { line_id: "l1", name: "Toor Dal", unit: "1 kg", ordered: 24, received_so_far: 0, received: 20, rejected: 0, unit_price: 9200,
                                                               expected_unit_price: 9000, batch_code: null, expiry: null, as_printed: "Toor dal" });
  assertEquals(out.feature, "bill_reader");
});

Deno.test("read a supplier price list: matched by product or supplier code; new costs to accept", async () => {
  const supplier = [{ supplier_id: "s1", name: "A Mills", products: [
    { product_id: "p1", supplier_code: "TD1", name: "Toor Dal", unit_label: "1 kg", case_size: 10, min_order_qty: 1, last_price: 9000, is_preferred: true },
    { product_id: "p2", supplier_code: null, name: "Moong Dal", unit_label: "1 kg", case_size: 10, min_order_qty: 1, last_price: 10000, is_preferred: true }] }];
  const { out, output, db } = await run({ text: "price list from A Mills", body: { image: PHOTO }, classify: read("read_document", "price_list", { supplier: "A Mills" }),
    data: { ai_admin_supplier_facts: supplier }, answers: [[PRICE_LIST_SCHEMA, { supplier_name: "A Mills", valid_from: "2026-11-01", notes: null, lines: [
      { product_id: null, as_printed: "TD1 Toor dal", supplier_code: "TD1", unit_price_paise: 9900, case_size: null, notes: null },
      { product_id: "p2", as_printed: "Moong", supplier_code: null, unit_price_paise: 10100, case_size: null, notes: null },
      { product_id: "nope", as_printed: "Urad", supplier_code: null, unit_price_paise: 12000, case_size: null, notes: null }] }]] });
  assertEquals(db.calls[1], { fn: "ai_admin_supplier_facts", args: { p_query: "A Mills" } });
  const rec = recOf(output);
  assertEquals((rec.lines as Record<string, unknown>[]).map((l) => [l.product_id, l.old_price, l.new_price, l.change_pct]), [["p1", 9000, 9900, 10], ["p2", 10000, 10100, 1]]);
  assertEquals((rec.unmatched as unknown[]).length, 1);
  assertEquals([out.feature, out.subjectType], ["admin_documents", "supplier_costs"]);
  assertStringIncludes(output.reply, "1 changed by more than 5%");
  // Without a photo: asks for it, nothing read.
  assertEquals((await run({ classify: read("read_document", "price_list") })).output.kind, "help");
});

// ---------------------------------------------------------------------------------------------
// The fixed rules themselves
// ---------------------------------------------------------------------------------------------
Deno.test("rules: prices as percent off MRP round-trip to the rupee", () => {
  for (const [mrp, price] of [[18000, 17300], [2800, 1800], [9900, 9900], [5000, 100]]) assertEquals(priceOffMrp(mrp, percentForPrice(mrp, price)), price);
  assertEquals(percentForPrice(18000, 20000), 0, "never above MRP");
});

Deno.test("rules: expiry cuts only for what will not sell in time; expired batches are listed apart", () => {
  const b = (x: Record<string, unknown>) => ({ store_id: "s", store_code: "RC01", product_id: "p", name: "Bread", mrp: 5000, price: 5000, unit_cost: 3000, days_left: 3, quantity_left: 10, sold_28d: 280, expiry_date: "2026-11-04", ...x });
  assertEquals(expiryCuts([b({})]).items, [], "sells 10 a day: no cut");
  const slow = expiryCuts([b({ sold_28d: 28, quantity_left: 5 })]).items[0];
  assertEquals([slow.percent_off_mrp, slow.new_price, slow.below_cost], [20, 4000, false]);
  assertEquals(expiryCuts([b({ days_left: -1 })]).expired.length, 1);
  // Two batches of one item at a location are one price.
  assertEquals(expiryCuts([b({ sold_28d: 0 }), b({ sold_28d: 0, expiry_date: "2026-11-02", days_left: 1 })]).items.map((i) => [i.quantity_left, i.expiry_date]), [[20, "2026-11-02"]]);
});

Deno.test("rules: tickets, duplicates, riders, staffing, register, themes, change", () => {
  assertEquals(ticketOrder([{ ticket_id: "x", ticket_number: "T", status: "waiting_customer", category: "other", due_in_minutes: null, assigned: true }]).tickets[0].priority, "normal");
  assertEquals(duplicateMerges([{ reason: "barcode", products: [{ product_id: "a" }] }]).groups, [], "a group needs two");
  assertEquals(rankRiders({ order: { order_number: "RT1" }, riders: [] }).rider_id, null);
  assertEquals(staffingPlan({ hours: [], store: {}, days: 28 }).hours, []);
  assertEquals(planReorder([]).orders, []);
  assertEquals(registerFacts({ product: { name: "Dal" }, store: { code: "RC01" }, net: { opening: 1, inward: 0, outward: 0, closing: 1, held: 1, matches: true }, held_now: 1, lines_total: 1 }).sentences.at(-1),
               "The register adds up to the stock held: there is no mismatch for this item now.");
  assertEquals(countThemes([{ theme: "A", items: [1, 2] }, { theme: "B", items: [2, 3] }, { theme: "C", items: [7] }], [1, 2, 3]), [{ theme: "A", count: 2 }, { theme: "B", count: 1 }]);
  assertEquals(changeFacts({}, {}, ["now", "before"]).sentences, ["Nothing changed between now and before."]);
});

Deno.test("the outcome is recorded with the request (redacted), never a phone number", async () => {
  const { out } = await run({ text: "sales today, call me on 98480 22338", classify: read("ask_data", "sales"), data: DATA, answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]] });
  assertEquals((out as Outcome).inputSummary.request, "sales today, call me on [number]");
});

Deno.test("ask your data reads the assistant's figures too (the same read functions)", async () => {
  const plan = ((ASK_PLAN_SCHEMA.properties as Record<string, Json>).reports as Json).items as Json;
  assertEquals(((plan.properties as Record<string, Json>).name as Json).enum, [...ASK_REPORTS]);
  for (const name of ASK_REPORTS.filter((r) => !["margin_report", "stock_health", "unmet_demand", "control_room"].includes(r))) {
    assert(name in ADMIN_TOPICS.ask_data, name);
    const { output } = await run({ classify: read("ask_data", name), data: DATA, answers: [[ADMIN_SUMMARY_SCHEMA, new Error("x")]] });
    assert(output.figures.length > 0, name);
  }
});
