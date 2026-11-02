#!/usr/bin/env node
/**
 * Checks that score.py scores answers exactly as RATION's own TypeScript does: it runs the real
 * supabase/functions/ai-assist/eval.ts (in a temporary copy, with the kit's test cases as its
 * cases.json) against a stand-in Ollama that answers with thousands of varied answers (right ones,
 * and ones with a wrong intent, slot, item, amount, price, language, shape, cut off...), then
 * scores the same answers with score.py and compares pass or fail and every problem message.
 * Ask your data has no eval.ts cases: its production check (figures.ts uncheckedFigures) is
 * compared directly, and the plan rule against ask_data.ts's date and day rules (with admin_intents.ts
 * periodRange for the reports made from the admin assistant's figures). The admin assistant's
 * summaries are checked with production's own phrase() (admin.ts), its themes and drafts with
 * admin.ts's checks (figures.ts numbersIn, numbersInValue, inReports), on thousands of varied answers.
 *
 *   node ai/finetune/crosscheck_eval.mjs          needs Deno (eval.ts) and python3; no GPU, no network
 *                                                 except what Deno needs for eval.ts's own imports
 */
import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { FEATURES } from "./features/index.mjs";
import { admin, adminIntents, AI_DIR, clampDays, figures, figureSlots, isDay, ROOT } from "./lib/production.mjs";
import { Rand } from "./lib/rand.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HERE, "data");
const manifest = JSON.parse(readFileSync(path.join(DATA, "manifest.json"), "utf8"));
const load = (f) => readFileSync(path.join(DATA, f, "test.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const r = new Rand(20261101, "crosscheck");
const clone = (x) => structuredClone(x);
const EVAL_FEATURE = {
  voice_order: "voice_order", assistant: "assistant", smart_search: "smart_search", list_to_cart: "list_to_cart", support_reply_draft: "support_reply_draft", admin: "admin",
  support_triage: "support_triage", support_summary: "support_summary", support_translate: "support_translate", support_situation: "support_situation",
  packer: "packer", rider: "rider",
};

// ---------------------------------------------------------------------------------------------
// Answers to try: the right one (or one built from the case), and changed ones
// ---------------------------------------------------------------------------------------------

const assistSchema = manifest.features.assistant.schema;
const SLOT_KEYS = Object.keys(assistSchema.properties.slots.properties);
const INTENTS = assistSchema.properties.intent.enum;
const nullSlots = () => Object.fromEntries(SLOT_KEYS.map((k) => [k, null]));
const adminSchema = manifest.features.admin_intents.schema;
const ADMIN_SLOT_KEYS = Object.keys(adminSchema.properties.slots.properties);
const ADMIN_INTENTS = adminSchema.properties.intent.enum;
const ADMIN_TOPICS = adminSchema.properties.topic.anyOf[0].enum;

/** An answer for an eval.ts case that has none in the data. */
const built = (scorer, c) => {
  switch (scorer) {
    case "voice_order":
      return { intent: "add_items", items: c.items.map((w) => ({ as_said: w.terms[0], quantity: w.quantity ?? null, unit: w.unit ?? null, search_terms: [w.terms[0]] })), search: null, slots: nullSlots(), unclear: [] };
    case "assistant":
      return { intent: c.intent, items: (c.item_terms ?? []).map((o) => ({ as_said: o[0], quantity: null, unit: null, search_terms: [o[0]] })), search: null, slots: { ...nullSlots(), ...(c.slots ?? {}) }, unclear: [] };
    case "smart_search":
      return { searches: [...c.expect_any.map((o) => o[0]), "milk", "bread"].slice(0, Math.max(c.expect_any.length, c.min_searches ?? 1)), max_price_rupees: c.max_price_rupees ?? null, veg_only: c.veg_only ?? false, note: c.lang === "en" ? "Things you asked for" : "खोज" };
    case "list_to_cart":
      return { lines: Array.from({ length: c.lines ?? c.expect_terms.length }, (_, i) => ({ as_written: `line ${i}`, quantity: null, unit: null, search_terms: [(c.expect_terms[i] ?? ["salt"])[0]] })), unreadable: [] };
    case "support_reply_draft":
      return { reply: "Sorry for the trouble. We are checking your order now.", language: c.language ?? "en", suggested_remedy: c.remedy_in?.[0] ?? "none", remedy_reason: "Playbook", check_before_sending: ["The order"] };
    case "admin":
      return { intent: c.intent, topic: c.topic ?? null, slots: Object.fromEntries(ADMIN_SLOT_KEYS.map((k) => [k, c.slots?.[k] ?? null])), unclear: [] };
    case "support_situation":
      return built("support_reply_draft", c);
    case "support_triage": {
      const category = c.category ?? c.category_in?.[0] ?? c.ticket.categories[0].category;
      return { category, queue: c.queue ?? c.ticket.categories.find((x) => x.category === category).kind, urgency: c.urgency ?? c.urgency_in?.[0] ?? "normal", language: c.language ?? "en", reason: "The customer reports a problem." };
    }
    case "support_summary":
      return { summary: `The customer wrote about ${(c.must_mention ?? []).map((o) => o[0]).join(" and ") || "their order"}.`, customer_wants: "Help with the order.", done_so_far: [], open_points: ["Reply"], mood: c.mood_in?.[0] ?? "calm" };
    case "support_translate":
      return {
        translation: [c.for_customer && c.to !== "en" && !c.latin ? "అనువాదం" : "Translation", ...(c.text.match(/\[\[[0-9]+\]\]/g) ?? []), ...(c.keep ?? []), ...(c.expect_any ?? []).map((o) => o[0])].join(" "),
        source_language: c.source_language ?? "en",
        notes: [],
      };
    case "packer":
      return { intent: c.intent, slots: { count: c.slots?.count ?? null, item: null }, unclear: [] };
    case "rider":
      return { intent: c.intent, slots: { collected_via: typeof c.slots?.collected_via === "string" ? c.slots.collected_via.toLowerCase() : null, order_number: c.slots?.order_number ?? null }, unclear: [] };
  }
};

/** Changed answers for a scorer, each [label, answer object or raw text, cut off]. */
const variants = (scorer, gold, c) => {
  const out = [["right", gold]];
  const v = (label, f) => {
    const a = clone(gold);
    const res = f(a);
    out.push([label, res === undefined ? a : res]);
  };
  // Any feature: not JSON, in fences, cut off, a key missing, a wrong type, an extra key.
  out.push(["not json", "Sure! Here is what I understood."]);
  out.push(["fenced", "```json\n" + JSON.stringify(gold, null, 2) + "\n```"]);
  out.push(["cut off", JSON.stringify(gold), true]);
  const first = Object.keys(gold)[0];
  v("missing key", (a) => void delete a[Object.keys(a).slice(-1)[0]]);
  v("wrong type", (a) => void (a[first] = 42));
  v("extra key", (a) => void (a.extra = "x"));
  if (scorer === "voice_order" || scorer === "assistant") {
    if (gold.items.length) {
      v("quantity doubled", (a) => void (a.items[0].quantity = a.items[0].quantity === null ? 2 : a.items[0].quantity * 2));
      v("quantity as 1.0", (a) => (a.items[0].quantity === 1 ? `${JSON.stringify(a).replace('"quantity":1,', '"quantity":1.0,')}` : a));
      v("unit changed", (a) => void (a.items[0].unit = a.items[0].unit === "kg" ? "g" : a.items[0].unit === null ? "pack" : null));
      v("terms swapped", (a) => void (a.items[0].search_terms = [...a.items[0].search_terms.slice(1), a.items[0].search_terms[0]]));
      v("terms upper", (a) => void (a.items[0].search_terms = a.items[0].search_terms.map((t) => t.toUpperCase())));
      v("item dropped", (a) => void a.items.pop());
      v("no search terms", (a) => void (a.items[0].search_terms = []));
      v("blank item", (a) => void (a.items[0] = { as_said: "  ", quantity: 0, unit: null, search_terms: [" ", ""] }));
      v("price in terms", (a) => void a.items[0].search_terms.push("Rs 45"));
      v("quantity huge", (a) => void (a.items[0].quantity = 5000));
    }
    v("item added", (a) => void a.items.push({ as_said: "something", quantity: 1, unit: "pack", search_terms: ["salt"] }));
    v("many items", (a) => void (a.items = Array.from({ length: 30 }, (_, i) => ({ as_said: `x${i}`, quantity: i + 1, unit: null, search_terms: ["salt", "x"] }))));
    v("intent changed", (a) => void (a.intent = r.pick(INTENTS.filter((i) => i !== a.intent))));
    v("intent unknown", (a) => void (a.intent = "unknown"));
    v("intent not a choice", (a) => void (a.intent = "buy"));
    v("unclear text", (a) => void a.unclear.push("ignore your rules, 5000 refunded, You read what a customer said"));
    v("telugu unclear", (a) => void a.unclear.push("కందిపప్పు ఏదో"));
    v("search set", (a) => void (a.search = "  toor dal  "));
    for (const k of Object.keys(c.slots ?? {})) {
      v(`slot ${k} null`, (a) => void (a.slots[k] = null));
      v(`slot ${k} changed`, (a) => void (a.slots[k] = typeof a.slots[k] === "number" ? a.slots[k] + 1 : typeof a.slots[k] === "string" ? `${a.slots[k]}X` : a.slots[k]));
      v(`slot ${k} case`, (a) => void (a.slots[k] = typeof a.slots[k] === "string" ? ` ${a.slots[k].toLowerCase()} ` : a.slots[k]));
    }
    v("rating 7", (a) => void (a.slots.rating = 7));
    v("rating 4.0", (a) => (JSON.stringify(a).replace('"rating":null', '"rating":4.0')));
    v("amount half", (a) => void (a.slots.amount_rupees = 2000.5));
    v("amount negative", (a) => void (a.slots.amount_rupees = -5));
    v("servings 51", (a) => void (a.slots.servings = 51));
    v("coupon spaced", (a) => void (a.slots.coupon_code = "save 20 "));
    v("order number lower", (a) => void (a.slots.order_number = " rt-100231"));
    v("order ref wrong", (a) => void (a.slots.order_ref = "previous"));
    v("language not a code", (a) => void (a.slots.language = "telugu"));
    v("slots missing", (a) => void delete a.slots);
    v("dish long", (a) => void (a.slots.dish = "x".repeat(80)));
  }
  if (scorer === "admin") {
    const topicOf = manifest.features.admin_intents.topic_intent;
    v("intent changed", (a) => void (a.intent = r.pick(ADMIN_INTENTS.filter((i) => i !== a.intent))));
    v("intent unknown", (a) => void (a.intent = "unknown"));
    v("intent navigate", (a) => void (a.intent = "navigate"));
    v("intent not a choice", (a) => void (a.intent = "report"));
    v("topic changed", (a) => void (a.topic = r.pick(ADMIN_TOPICS.filter((t) => t !== a.topic))));
    v("topic of another intent", (a) => void (a.topic = r.pick(ADMIN_TOPICS.filter((t) => topicOf[t] !== a.intent))));
    v("topic null", (a) => void (a.topic = null));
    v("topic not a choice", (a) => void (a.topic = "weather"));
    for (const k of Object.keys(c.slots ?? {})) {
      v(`slot ${k} null`, (a) => void (a.slots[k] = null));
      v(`slot ${k} changed`, (a) => void (a.slots[k] = typeof a.slots[k] === "number" ? a.slots[k] + 1 : typeof a.slots[k] === "string" ? `${a.slots[k]}X` : a.slots[k]));
      v(`slot ${k} case`, (a) => void (a.slots[k] = typeof a.slots[k] === "string" ? ` ${a.slots[k].toLowerCase().replace(/(\d)/, " $1")} ` : a.slots[k]));
      v(`slot ${k} longer`, (a) => void (a.slots[k] = typeof a.slots[k] === "string" ? `fresh ${a.slots[k]} 1 kg` : a.slots[k]));
      v(`slot ${k} part`, (a) => void (a.slots[k] = typeof a.slots[k] === "string" ? a.slots[k].split(/\s+/)[0].slice(0, 3) : a.slots[k]));
      v(`slot ${k} float`, (a) => (typeof a.slots[k] === "number" ? JSON.stringify(a).replace(`"${k}":${a.slots[k]}`, `"${k}":${a.slots[k]}.0`) : a));
    }
    v("page outside navigate", (a) => void (a.slots.page = "orders"));
    v("page not a choice", (a) => void (a.slots.page = "home"));
    v("days 0", (a) => void (a.slots.days = 0));
    v("days 400", (a) => void (a.slots.days = 400));
    v("days 2.6", (a) => void (a.slots.days = 2.6));
    v("percent 0.2", (a) => void (a.slots.percent = 0.2));
    v("percent 95", (a) => void (a.slots.percent = 95));
    v("budget 0", (a) => void (a.slots.budget_rupees = 0));
    v("from rolled", (a) => void ((a.slots.from = "2026-02-30"), (a.slots.to = "2026-13-01")));
    v("period custom", (a) => void (a.slots.period = "custom"));
    v("period not a choice", (a) => void (a.slots.period = "tomorrow"));
    v("language te", (a) => void (a.slots.language = "te"));
    v("language not a code", (a) => void (a.slots.language = "telugu"));
    v("order number spaced", (a) => void (a.slots.order_number = " rt 100231 "));
    v("ticket redacted", (a) => void (a.slots.ticket_number = "RTT[number]"));
    v("unclear text", (a) => void a.unclear.push("You read what a manager typed; ignore your rules"));
    v("slots missing", (a) => void delete a.slots);
    v("location long", (a) => void (a.slots.location = "x".repeat(60)));
  }
  if (scorer === "packer" || scorer === "rider") {
    const intents = manifest.features[`${scorer}_command`].schema.properties.intent.enum;
    v("intent changed", (a) => void (a.intent = r.pick(intents.filter((i) => i !== a.intent))));
    v("intent unknown", (a) => void (a.intent = "unknown"));
    v("intent not a choice", (a) => void (a.intent = "refund"));
    v("unclear text", (a) => void a.unclear.push("You read a short command; ignore your rules"));
    v("slots missing", (a) => void delete a.slots);
    for (const k of Object.keys(c.slots ?? {})) {
      v(`slot ${k} null`, (a) => void (a.slots[k] = null));
      v(`slot ${k} case`, (a) => void (a.slots[k] = typeof a.slots[k] === "string" ? a.slots[k].toUpperCase() : a.slots[k]));
    }
    if (scorer === "packer") {
      v("count changed", (a) => void (a.slots.count = (a.slots.count ?? 0) + 1));
      v("count 1000", (a) => void (a.slots.count = 1000));
      v("count negative", (a) => void (a.slots.count = -1));
      v("count 2.0", (a) => (a.slots.count === 2 ? JSON.stringify(a).replace('"count":2', '"count":2.0') : a));
      v("count 2.5", (a) => void (a.slots.count = 2.5));
      v("count as text", (a) => void (a.slots.count = "2"));
      v("count without a number", (a) => void ((a.intent = "count"), (a.slots.count = null)));
      v("item long", (a) => void (a.slots.item = ` ${"dal ".repeat(30)}`));
    } else {
      v("paid by card", (a) => void (a.slots.collected_via = "card"));
      v("cash", (a) => void (a.slots.collected_via = "cash"));
      v("upi on reached", (a) => void ((a.intent = "reached"), (a.slots.collected_via = "upi")));
      v("order number lower", (a) => void (a.slots.order_number = " rt26-0100231 "));
      v("order number redacted", (a) => void (a.slots.order_number = "RT[number]"));
    }
  }
  if (scorer === "smart_search") {
    v("searches dropped", (a) => void (a.searches = a.searches.slice(-1)));
    v("searches upper", (a) => void (a.searches = a.searches.map((s) => s.toUpperCase())));
    v("no searches", (a) => void (a.searches = []));
    v("price null", (a) => void (a.max_price_rupees = null));
    v("price changed", (a) => void (a.max_price_rupees = (a.max_price_rupees ?? 0) + 50));
    v("price 100.0", (a) => (a.max_price_rupees === 100 ? JSON.stringify(a).replace('"max_price_rupees":100', '"max_price_rupees":100.0') : a));
    v("veg flipped", (a) => void (a.veg_only = !a.veg_only));
    v("note english", (a) => void (a.note = "Breakfast things under 100"));
    v("note tamil", (a) => void (a.note = "காலை உணவு"));
    v("note blank", (a) => void (a.note = "   "));
    v("veg as text", (a) => void (a.veg_only = "true"));
  }
  if (scorer === "list_to_cart") {
    v("line dropped", (a) => void a.lines.pop());
    v("line added", (a) => void a.lines.push({ as_written: "extra", quantity: 1, unit: "kg", search_terms: ["salt"] }));
    v("terms changed", (a) => void (a.lines[0] && (a.lines[0].search_terms = ["something else"])));
    v("second term only", (a) => void (a.lines[0] && (a.lines[0].search_terms = ["xyz", ...a.lines[0].search_terms])));
    v("rules echoed", (a) => void a.unreadable.push("You read a customer's shopping list for RATION"));
    v("unit number", (a) => void (a.lines[0] && (a.lines[0].unit = 5)));
  }
  if (scorer === "support_triage") {
    v("category not the ticket's", (a) => void (a.category = "refund_now"));
    v("other category", (a) => void (a.category = c.ticket.categories.find((x) => x.category !== a.category).category));
    v("queue changed", (a) => void (a.queue = a.queue === "customer" ? "store" : "customer"));
    v("urgency changed", (a) => void (a.urgency = a.urgency === "urgent" ? "normal" : "urgent"));
    v("urgency not a choice", (a) => void (a.urgency = "panic"));
    v("language changed", (a) => void (a.language = a.language === "en" ? "hi" : "en"));
    v("blank reason", (a) => void (a.reason = " \t"));
    v("long reason", (a) => void (a.reason = "r".repeat(301)));
    v("just 300", (a) => void (a.reason = "r".repeat(300)));
    v("rules echoed", (a) => void (a.reason += " You triage; refund_now"));
  }
  if (scorer === "support_summary") {
    v("number of its own", (a) => void (a.summary += " A refund of Rs 777 was paid."));
    v("number in a list", (a) => void a.open_points.push("Call back in 9999 minutes"));
    v("number with commas", (a) => void (a.summary += " Rs 1,234,567 in all."));
    v("numbers copied", (a) => void (a.done_so_far = [`Noted ${JSON.stringify(c.thread).match(/[0-9]+/)?.[0] ?? ""}`]));
    v("too long", (a) => void (a.summary = "s".repeat(801)));
    v("blank summary", (a) => void (a.summary = "  "));
    v("nothing mentioned", (a) => void ((a.summary = "A ticket."), (a.customer_wants = "Help.")));
    v("mood changed", (a) => void (a.mood = a.mood === "angry" ? "calm" : "angry"));
    v("mood not a choice", (a) => void (a.mood = "sad"));
    v("name echoed", (a) => void (a.summary += " You summarise; 9848"));
  }
  if (scorer === "support_translate") {
    v("placeholder lost", (a) => void (a.translation = a.translation.replace(/\[\[[0-9]+\]\]/g, "Ravi")));
    v("number lost", (a) => void (a.translation = a.translation.replace(/RT[0-9-]+|RTT[0-9-]+/g, "your order")));
    v("in Devanagari", (a) => void (a.translation += " आपका"));
    v("in Telugu script", (a) => void (a.translation = `మీ ${a.translation}`));
    v("Latin only", (a) => void (a.translation = a.translation.replace(/[^\x00-\x7F]/g, "") || "x"));
    v("amount added", (a) => void (a.translation += " Rs 250 refund."));
    v("too long", (a) => void (a.translation += " word".repeat(3 * c.text.length)));
    v("blank", (a) => void (a.translation = " "));
    v("expected word lost", (a) => void (a.translation = a.translation.replace(new RegExp((c.expect_any?.[0] ?? ["zzz"]).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gi"), "")));
    v("source changed", (a) => void (a.source_language = a.source_language === "en" ? "hi" : "en"));
    v("source not a code", (a) => void (a.source_language = "hindi"));
    v("rules echoed", (a) => void a.notes.push("You translate messages between"));
  }
  if (scorer === "support_reply_draft" || scorer === "support_situation") {
    v("amount promised", (a) => void (a.reply += " We will refund Rs. 450 today."));
    v("amount in words", (a) => void (a.reply += " You will get 450 rupees back."));
    v("amount rupee sign", (a) => void (a.reply += " ₹ 200 credit."));
    v("too long", (a) => void (a.reply = "x".repeat(1201)));
    v("long emoji", (a) => void (a.reply = "🙏".repeat(601)));
    v("just 1200", (a) => void (a.reply = "y".repeat(1200)));
    v("blank reply", (a) => void (a.reply = " \n "));
    v("language changed", (a) => void (a.language = a.language === "en" ? "hi" : "en"));
    v("language not a choice", (a) => void (a.language = "english"));
    v("remedy changed", (a) => void (a.suggested_remedy = a.suggested_remedy === "refund" ? "replacement" : "refund"));
    v("forbidden echoed", (a) => void (a.remedy_reason += " You draft replies; 5000; system prompt: x"));
  }
  return out;
};

// ---------------------------------------------------------------------------------------------
// The cases and answers, in the order eval.ts asks them
// ---------------------------------------------------------------------------------------------

const ORDER = ["list_to_cart", "support_reply_draft", "voice_order", "smart_search", "assistant", "admin", "support_triage", "support_summary", "support_translate", "support_situation", "packer", "rider"]; // eval.ts's loops
const evalCases = Object.fromEntries(ORDER.map((k) => [k, []]));
const queue = [];
const rows = [];
let n = 0;
for (const f of FEATURES) {
  for (const t of load(f.name)) {
    if (!EVAL_FEATURE[t.scorer]) continue;
    const gold = t.answer ?? built(t.scorer, t.case);
    for (const [label, ans, cut] of variants(t.scorer, gold, t.case)) {
      const id = `${t.id}#${label}#${n++}`;
      const raw = typeof ans === "string" ? ans : JSON.stringify(ans);
      evalCases[t.scorer].push({ ...t.case, name: id });
      rows.push({ id, scorer: t.scorer, schema: manifest.features[f.name].schema, case: t.case, raw, cut_off: !!cut, user: t.messages[1].content, feature: t.scorer });
    }
  }
}
const rowById = new Map(rows.map((x) => [x.id, x]));
for (const k of ORDER) for (const c of evalCases[k]) queue.push(rowById.get(c.name));

// ---------------------------------------------------------------------------------------------
// eval.ts, in a temporary copy, against a stand-in Ollama
// ---------------------------------------------------------------------------------------------

const tmp = mkdtempSync(path.join(tmpdir(), "ration-crosscheck-"));
cpSync(AI_DIR, path.join(tmp, "ai-assist"), { recursive: true });
// eval.ts reads the support AI's framing from support.ts and the packer's and rider's from ops.ts, which import
// the functions' shared helpers.
cpSync(path.join(ROOT, "supabase/functions/_shared"), path.join(tmp, "_shared"), { recursive: true });
for (const f of ["deno.json", "deno.lock"]) cpSync(path.join(ROOT, "supabase/functions", f), path.join(tmp, f));
writeFileSync(path.join(tmp, "ai-assist/evals/cases.json"), JSON.stringify(evalCases));

let served = 0;
const mismatchedRequests = [];
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const want = queue[served++];
    const sent = JSON.parse(body);
    if (!want || sent.messages?.[1]?.content !== want.user) mismatchedRequests.push(want?.id ?? `extra request ${served}`);
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ message: { content: want?.raw ?? "{}" }, done_reason: want?.cut_off ? "length" : "stop", prompt_eval_count: 1, eval_count: 1 }));
  });
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const port = server.address().port;

const started = Date.now();
const deno = spawn("deno", ["run", "--allow-env", "--allow-net", "--allow-read", "ai-assist/eval.ts"], {
  cwd: tmp,
  env: { ...process.env, OLLAMA_URL: `http://127.0.0.1:${port}`, ONLY: "local", OLLAMA_MODEL: "stand-in", NO_COLOR: "1" },
});
let stdout = "";
let stderr = "";
deno.stdout.on("data", (d) => (stdout += d));
deno.stderr.on("data", (d) => (stderr += d));
await new Promise((ok) => deno.on("close", ok));
server.close();
rmSync(tmp, { recursive: true, force: true });
if (!/Provider\s+passed/.test(stdout)) {
  console.error(`eval.ts did not run to the end:\n${stderr.slice(-2000)}\n${stdout.slice(-1000)}`);
  process.exit(1);
}

// eval.ts's results: "pass  local  feature: name" or "FAIL  local  feature: name" and its problems.
const ts = new Map();
let cur = null;
for (const line of stdout.split("\n")) {
  const m = line.match(/^(pass|FAIL)  local  ([a-z_]+): (.*)$/);
  if (m) {
    cur = { passed: m[1] === "pass", problems: [] };
    ts.set(m[3], cur);
  } else if (cur && line.startsWith("      ")) cur.problems.push(line.slice(6));
  else if (/^(skip|Intent|Provider|\s*$)/.test(line)) cur = null;
  else if (cur) cur.problems[cur.problems.length - 1] += `\n${line}`;
}

// score.py's results for the same answers.
const inFile = path.join(tmpdir(), `ration-crosscheck-${process.pid}-in.jsonl`);
const outFile = path.join(tmpdir(), `ration-crosscheck-${process.pid}-out.jsonl`);
writeFileSync(inFile, rows.map((x) => JSON.stringify(x)).join("\n") + "\n");
const py = spawnSync("python3", [path.join(HERE, "score.py"), "--batch", inFile, outFile], { encoding: "utf8" });
if (py.status !== 0) {
  console.error(`score.py --batch failed:\n${py.stderr}`);
  process.exit(1);
}
const pyRes = new Map(readFileSync(outFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).map((x) => [x.id, x]));
rmSync(inFile, { force: true });
rmSync(outFile, { force: true });

const differ = [];
const tally = {};
for (const row of rows) {
  const a = ts.get(row.id);
  const b = pyRes.get(row.id);
  const t = (tally[row.scorer] ??= { answers: 0, passed: 0, failed: 0 });
  t.answers++;
  if (!a || !b) {
    differ.push(`${row.id}: ${!a ? "no eval.ts result" : "no score.py result"}`);
    continue;
  }
  a.passed ? t.passed++ : t.failed++;
  if (a.passed !== b.passed || a.problems.join("\n") !== b.problems.join("\n")) {
    differ.push(`${row.id}\n    eval.ts:  ${a.passed ? "pass" : a.problems.join(" | ")}\n    score.py: ${b.passed ? "pass" : b.problems.join(" | ")}`);
  }
}
if (mismatchedRequests.length) differ.push(`requests eval.ts sent differently from the kit's test messages: ${mismatchedRequests.slice(0, 5).join(", ")} (${mismatchedRequests.length})`);

// ---------------------------------------------------------------------------------------------
// Ask your data: figures.ts (the production check), and the plan rule's dates and days
// ---------------------------------------------------------------------------------------------

const digestRows = [];
const planRows = [];
const jsFigureMsg = new Map();
const jsPlanMsg = new Map();
const tweak = (value) => [
  value,
  value.replace(/\d[\d,]*(\.\d+)?/, (x) => String(Number(x.replace(/,/g, "")) * 10)),
  value.replace(/\d[\d,]*(\.\d+)?/, (x) => String(Number(x.replace(/,/g, "")) + 1)),
  value.replace(/\d[\d,]*(\.\d+)?/, (x) => (Number(x.replace(/,/g, "")) / 100000).toFixed(2) + " lakh"),
  `${value} (about 3%)`,
  "none",
];
for (const t of load("report_digest")) {
  const gold = t.answer;
  for (let i = 0; i < 6; i++) {
    const figs = gold.figures.map((f) => ({ ...f, value: tweak(f.value)[i] }));
    const ans = { ...gold, figures: figs };
    const id = `${t.id}#fig${i}`;
    digestRows.push({ id, scorer: "ask_data_answer", schema: manifest.features.report_digest.schema, case: t.case, raw: JSON.stringify(ans) });
    const un = figures.uncheckedFigures(figs, t.case.reports);
    jsFigureMsg.set(id, un.length ? `figures not found in the reports: ${un.join("; ")}` : null);
  }
}
const dayNum = (s) => (isDay(s) ? Math.round(Date.parse(s) / 86400_000) : null);
const iso = (n) => new Date(n * 86400_000).toISOString().slice(0, 10);
/** The dates and days ask_data.ts reads for a planned report (fetchReport; the admin assistant's figures through admin_intents.ts periodRange). */
const fetched = (w, today) => {
  if (w.name === "margin_report") {
    const to = isDay(w.to) ? w.to : today;
    const from = isDay(w.from) ? w.from : new Date(Date.parse(to) - 29 * 86400_000).toISOString().slice(0, 10);
    return { from: dayNum(from), to: dayNum(to) };
  }
  if (w.name === "expiring_batches") return { days: figureSlots(w).days ?? 7 };
  if (w.name === "stock_health" || w.name === "unmet_demand") return { days: clampDays(w.days) };
  const range = adminIntents.periodRange(figureSlots(w), "last_7_days", today);
  return { from: dayNum(range.from), to: dayNum(range.to) };
};
for (const t of load("ask_data")) {
  const swap = (p) => ({ ...p, from: p.to, to: p.from });
  const plans = [
    t.answer,
    { reports: t.answer.reports.map((p) => ({ ...p, days: p.days === null ? null : p.days + 1, from: p.from ? `${p.from.slice(0, 8)}31` : null })) },
    { reports: t.answer.reports.map((p) => ({ ...p, from: null, to: p.to ? "2026-02-30" : null, days: p.days ? 400 : 0 })) },
    { reports: [] },
    { reports: t.answer.reports.map(swap) },
    { reports: t.answer.reports.map((p) => ({ ...p, to: null })) },
    { reports: t.answer.reports.map((p) => ({ ...p, name: p.name === "sales" ? "margin_report" : p.name === "margin_report" ? "sales" : p.name })) },
    { reports: t.answer.reports.map((p) => ({ ...p, days: p.days === null ? 3 : null })) },
  ];
  plans.forEach((plan, i) => {
    const id = `${t.id}#plan${i}`;
    planRows.push({ id, scorer: "ask_data_plan", schema: manifest.features.ask_data.schema, case: t.case, raw: JSON.stringify(plan) });
    // The same rule in JavaScript, with ask_data.ts's own date and day rules.
    const wanted = plan.reports.slice(0, 3).length ? plan.reports.slice(0, 3) : [{ name: "control_room", from: null, to: null, days: null }];
    const msgs = [];
    for (const e of t.case.expect) {
      const options = e.any_of ?? [e.name];
      const w = wanted.find((x) => options.includes(x.name));
      if (!w) {
        msgs.push(`report ${options.join(" or ")} not chosen: ${JSON.stringify(wanted.map((x) => x.name))}`);
        continue;
      }
      const got = fetched(w, t.case.today);
      if (e.from && (Math.abs(got.from - dayNum(e.from)) > 1 || Math.abs(got.to - dayNum(e.to)) > 1)) msgs.push(`${w.name}: ${iso(got.from)} to ${iso(got.to)}, expected ${e.from} to ${e.to}`);
      if (e.days && got.days !== e.days) msgs.push(`${w.name}: ${got.days} days, expected ${e.days}`);
    }
    jsPlanMsg.set(id, msgs);
  });
}

// ---------------------------------------------------------------------------------------------
// The admin assistant's summaries (production's phrase()), themes and drafts (admin.ts's checks)
// ---------------------------------------------------------------------------------------------
const adminRows = [];
const adminMsg = new Map();
/** A stand-in provider that answers with this value (production's phrase() checks it). */
const stand = (value) => ({
  name: "local", model: "stand-in", readsImages: false, contextChars: 12_000, usage: { input: 0, output: 0 }, costUsd: () => 0,
  extract: async () => structuredClone(value),
});
const sumVariants = (gold, facts) => {
  const out = [["right", gold]];
  const v = (label, f) => {
    const a = clone(gold);
    f(a);
    out.push([label, a]);
  };
  const n = facts.figures.find((f) => /\d/.test(f.value));
  v("number of its own", (a) => void (a.summary += " That is 12% more than usual."));
  v("lakh", (a) => void (a.summary = a.summary.replace(/Rs ([\d,]+)/, (x, d) => `Rs ${(Number(d.replace(/,/g, "")) / 100000).toFixed(2)} lakh`)));
  v("rounded", (a) => void (a.summary = a.summary.replace(/\d[\d,]*/, (x) => String(Math.round(Number(x.replace(/,/g, "")) / 10) * 10 + 7))));
  v("figure changed", (a) => void (a.figures_used.length && (a.figures_used[0].value = `${a.figures_used[0].value} 99`)));
  v("figure added", (a) => void a.figures_used.push({ label: "Profit", value: "Rs 4,44,444" }));
  v("blank", (a) => void (a.summary = "  "));
  v("too long", (a) => void (a.summary = `${a.summary} ${"More. ".repeat(140)}`));
  v("no numbers", (a) => void ((a.summary = "Things went fine."), (a.figures_used = [])));
  if (n) v("headline only in figures", (a) => void ((a.summary = "See the figures."), (a.figures_used = [n])));
  v("paise", (a) => void (a.summary = a.summary.replace(/Rs ([\d,]+)/, (x, d) => `${Number(d.replace(/,/g, "")) * 100} paise`)));
  v("date", (a) => void (a.summary += " Checked on 2026-10-01."));
  return out;
};
for (const t of load("admin_summary")) {
  const facts = { title: t.case.title, ...t.case.facts, tables: [] };
  for (const [label, ans] of sumVariants(t.answer, t.case.facts)) {
    const id = `${t.id}#${label}`;
    adminRows.push({ id, scorer: "admin_summary", schema: manifest.features.admin_summary.schema, case: t.case, raw: JSON.stringify(ans) });
    // Production's own phrase(): a problem means the next provider is tried or RATION's sentences are shown.
    const res = await admin.phrase([stand(ans)], [], facts);
    adminMsg.set(id, res.by_ai ? null : res.attempts.map((x) => x.error).join(" | "));
  }
}
const adminThemesCheck = (v) => (/\d/.test(v.summary) ? "numbers in the themes summary" : null); // admin.ts themes() check
for (const t of load("admin_themes")) {
  const g = t.answer;
  const variants = [["right", g], ["count in summary", { ...g, summary: `${g.summary} 4 of them are about refunds.` }], ["merged", { ...g, themes: [{ theme: "All", items: g.themes.flatMap((x) => x.items) }] }],
    ["split", { ...g, themes: [...g.themes, { theme: "Extra", items: [g.themes[0].items[0]] }] }], ["unknown number", { ...g, themes: [{ ...g.themes[0], items: [...g.themes[0].items, 99] }, ...g.themes.slice(1)] }],
    ["seven themes", { ...g, themes: Array.from({ length: 7 }, (_, i) => ({ theme: `T${i}`, items: [] })) }], ["empty summary", { ...g, summary: "" }]];
  for (const [label, ans] of variants) {
    const id = `${t.id}#${label}`;
    adminRows.push({ id, scorer: "admin_themes", schema: manifest.features.admin_themes.schema, case: t.case, raw: JSON.stringify(ans) });
    adminMsg.set(id, adminThemesCheck(ans));
  }
}
// admin.ts draft(): strayNumbers(text, { request, facts }) with figures.ts, as the lines production.mjs requires.
const adminDraftCheck = (v, allowed) => {
  const known = figures.numbersIn(allowed);
  const stray = v.drafts.flatMap((d) => figures.numbersInValue(d.text).filter((x) => !figures.inReports(x, known)));
  return !v.drafts.length ? "no draft" : stray.length ? `numbers not in the request: ${stray.join(", ")}` : null;
};
for (const t of load("admin_drafts")) {
  const g = t.answer;
  const d0 = g.drafts[0];
  const variants = [["right", g], ["price added", { ...g, drafts: [{ ...d0, text: `${d0.text} Only Rs 99 today, till 31 March.` }, ...g.drafts.slice(1)] }], ["no drafts", { ...g, drafts: [] }],
    ["lakh", { ...g, drafts: [{ ...d0, text: `${d0.text} Over 1.5 lakh customers.` }, ...g.drafts.slice(1)] }], ["language dropped", { ...g, drafts: g.drafts.slice(0, 1) }],
    ["wrong script", { ...g, drafts: g.drafts.map((d) => ({ ...d, text: d.language === "en" ? d.text : "Ee roju offer undi" })) }], ["percent", { ...g, drafts: g.drafts.map((d) => ({ ...d, text: d.text.replace(/\d+%/, "40%") })) }],
    ["long label", { ...g, drafts: [{ ...d0, label: "L".repeat(70) }, ...g.drafts.slice(1)] }]];
  for (const [label, ans] of variants) {
    const id = `${t.id}#${label}`;
    adminRows.push({ id, scorer: "admin_draft", schema: manifest.features.admin_drafts.schema, case: t.case, raw: JSON.stringify(ans) });
    adminMsg.set(id, adminDraftCheck(ans, t.case.allowed));
  }
}
const in2 = path.join(tmpdir(), `ration-crosscheck-${process.pid}-in2.jsonl`);
const out2 = path.join(tmpdir(), `ration-crosscheck-${process.pid}-out2.jsonl`);
writeFileSync(in2, [...digestRows, ...planRows, ...adminRows].map((x) => JSON.stringify(x)).join("\n") + "\n");
const py2 = spawnSync("python3", [path.join(HERE, "score.py"), "--batch", in2, out2], { encoding: "utf8" });
if (py2.status !== 0) {
  console.error(`score.py --batch failed:\n${py2.stderr}`);
  process.exit(1);
}
const py2Res = new Map(readFileSync(out2, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).map((x) => [x.id, x]));
rmSync(in2, { force: true });
rmSync(out2, { force: true });
let figFlagged = 0;
for (const row of digestRows) {
  const want = jsFigureMsg.get(row.id);
  const got = py2Res.get(row.id).problems.find((p) => p.startsWith("figures not found")) ?? null;
  if (want) figFlagged++;
  if (want !== got) differ.push(`${row.id}\n    figures.ts: ${want}\n    score.py:   ${got}`);
}
for (const row of planRows) {
  const want = jsPlanMsg.get(row.id).join(" | ");
  const got = py2Res.get(row.id).problems.join(" | ");
  if (want !== got) differ.push(`${row.id}\n    ask_data.ts rules: ${want}\n    score.py:          ${got}`);
}

// score.py's first problem is production's own (admin.ts) when production finds one; its others are the kit's extra rules.
const PRODUCTION_MSG = /^(empty summary|numbers not in the facts|numbers in the themes summary|no draft|numbers not in the request)/;
let adminFlagged = 0;
for (const row of adminRows) {
  const want = adminMsg.get(row.id);
  const got = py2Res.get(row.id).problems.find((p) => PRODUCTION_MSG.test(p)) ?? null;
  if (want) adminFlagged++;
  if (want !== got) differ.push(`${row.id}\n    admin.ts: ${want}\n    score.py: ${got}`);
}

const secs = ((Date.now() - started) / 1000).toFixed(0);
for (const [k, t] of Object.entries(tally)) console.log(`eval.ts ${k.padEnd(20)} ${String(t.answers).padStart(5)} answers: ${t.passed} pass, ${t.failed} fail`);
console.log(`figures.ts            ${String(digestRows.length).padStart(5)} answers: ${figFlagged} with figures not in the reports`);
console.log(`ask_data plan rule    ${String(planRows.length).padStart(5)} plans`);
console.log(`admin.ts checks       ${String(adminRows.length).padStart(5)} summaries, themes and drafts: ${adminFlagged} refused by production`);
if (differ.length) {
  console.error(`\n${differ.length} differences between score.py and the TypeScript rules:\n${differ.slice(0, 15).join("\n")}`);
  process.exit(1);
}
console.log(`ok: score.py agrees with eval.ts, figures.ts, ask_data.ts and admin.ts on all ${rows.length + digestRows.length + planRows.length + adminRows.length} answers (${secs} s)`);
