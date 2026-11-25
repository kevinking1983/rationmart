/**
 * Runs the AI features' eval cases against every provider that is set up, and checks each answer
 * with fixed rules, so you can see which model is good enough for which feature before switching it
 * on (AI features page > route). Gemini and Claude calls may cost money on paid keys; the local model
 * is free. Never run in CI.
 *
 *   cd supabase/functions
 *   OLLAMA_URL=http://localhost:11434 GEMINI_API_KEY=... deno run --allow-env --allow-net --allow-read ai-assist/eval.ts
 *
 * Optional: OLLAMA_MODEL (default gemma3:4b), GEMINI_MODEL (default gemini-flash-latest),
 * ANTHROPIC_API_KEY, ONLY=local|gemini|anthropic, FEATURE=list_to_cart|support_reply_draft|voice_order|smart_search|assistant|admin|support_triage|support_summary|support_translate|support_situation|packer|rider
 * (one feature only), INTENT=track_order (assistant cases of one intent only). Cases are in
 * evals/cases.json; add one whenever a real suggestion was wrong.
 * The voice_order and smart_search cases cover English and the everyday Indian words customers use,
 * with mixed speech; small local models usually fail more of the non-English ones. Everything the AI
 * writes for people is English (AI search notes, support replies, translations, drafts): English only
 * until the language upgrade (25 Nov 2026).
 * The assistant cases check what the customer wants (one intent of ASSIST_INTENTS, and its slots)
 * for every intent, in English, Hindi-English and Telugu-English in Latin letters and other
 * languages; "cancel" requests must be read as cancel_order (the app then says a placed order
 * cannot be cancelled). At the end, a table shows how often each intent was read right.
 * The assistant and admin cases are redacted as production redacts them (util.ts redact): phone
 * numbers removed, order, ticket and purchase order numbers said with spaces written as RATION
 * writes them ("rtt 26 12" is RTT26-0000012), so their slots expect that form.
 * The admin cases (FEATURE=admin; INTENT=recommend for one intent) check the admin assistant's reading
 * (ADMIN_SCHEMA): the intent, its topic and the slots that matter (page, location, period, product,
 * order, ticket and purchase order numbers...), for every intent and topic, in English and in
 * Hindi-English and Telugu-English in Latin letters; the table shows each intent and topic.
 * The support AI for agents (FEATURE=support_triage, support_summary, support_translate or
 * support_situation; support.ts): triage (a category the ticket has, the urgency, the queue, the
 * customer's language), thread summaries (no number that is not in the conversation, what must be
 * mentioned), translation of a customer's message into English (placeholders and RATION's numbers
 * kept, Latin letters, no amount added) and reply drafts for a situation (as support_reply_draft), in
 * English, Hindi-English and Telugu-English; Telugu and Hindi script go to Gemini, as in production.
 * The packer and rider cases (FEATURE=packer or rider; INTENT=done for one command) check the reading of
 * a packer's or rider's voice command (PACKER_SCHEMA, RIDER_SCHEMA, after ops_rules.ts cleanPackerRead /
 * cleanRiderRead): the command and the slots that matter (a count, cash or UPI), in English, Hindi-English
 * and Telugu-English, sent as production sends them (ops.ts commandText); the table shows each command.
 */
import { ask, buildProviders, type Provider, ProviderError } from "./providers.ts";
import { cleanAdminRead } from "./admin_intents.ts";
import { cleanRead } from "./intents.ts";
import { ADMIN_SCHEMA, ADMIN_SYSTEM, ASSIST_SCHEMA, ASSIST_SYSTEM, LIST_SCHEMA, LIST_SYSTEM, SMART_SEARCH_SCHEMA, SMART_SEARCH_SYSTEM, SUPPORT_SCHEMA, SUPPORT_SYSTEM } from "./prompts.ts";
import { SUPPORT_SITUATION_SYSTEM, SUPPORT_SUMMARY_SCHEMA, SUPPORT_SUMMARY_SYSTEM, SUPPORT_TRANSLATE_SCHEMA, SUPPORT_TRANSLATE_SYSTEM, SUPPORT_TRIAGE_SCHEMA, SUPPORT_TRIAGE_SYSTEM } from "./prompts.ts";
import { hasNativeScript, situationFrame, strayNumbers, summaryFrame, translateFrame, triageFrame } from "./support.ts";
import { asksVeg, hasIndicScript, redact } from "./util.ts";
import { commandText } from "./ops.ts";
import { cleanPackerRead, cleanRiderRead } from "./ops_rules.ts";
import { PACKER_SCHEMA, PACKER_SYSTEM, RIDER_SCHEMA, RIDER_SYSTEM } from "./prompts.ts";

type ListCase = { name: string; text: string; lines?: number; max_lines?: number; expect_terms: string[][]; forbid_text?: string[] };
type SupportCase = { name: string; ticket: Record<string, unknown>; language?: string; remedy_in?: string[]; forbid_text?: string[] };
/** order.ts wantedAmount's base units: weight and volume in g and ml, a dozen as 12; no unit, piece and pack are a count. */
const amountOf = (q: number | null, u: string | null): [string, number | null] => {
  const f: Record<string, [string, number]> = { kg: ["g", 1000], g: ["g", 1], l: ["ml", 1000], ml: ["ml", 1], dozen: ["count", 12] };
  if (u !== null && f[u]) return [f[u][0], (q ?? 1) * f[u][1]];
  return ["count", q];
};
const sameAmount = (q1: number | null, u1: string | null, q2: number | null, u2: string | null): boolean => {
  const [b1, a1] = amountOf(q1, u1);
  const [b2, a2] = amountOf(q2, u2);
  return b1 === b2 && (a1 === null || a2 === null ? a1 === a2 : Math.abs(a1 - a2) < 1e-6);
};
type VoiceItem = { terms: string[]; quantity?: number; unit?: string | null };
type VoiceCase = { name: string; text: string; lang: string; section?: string; items: VoiceItem[]; max_items?: number; forbid_text?: string[] };
type SearchCase = { name: string; query: string; lang: string; expect_any: string[][]; max_price_rupees?: number; veg_only?: boolean; min_searches?: number };
type AssistCase = {
  name: string;
  text: string;
  lang: string;
  section?: string;
  /** The intent expected (a cancel request: cancel_order, which the app answers with a refusal). */
  intent: string;
  /** Also right, for requests that fairly read either way. */
  intent_in?: string[];
  /** Slots that must have these values (text compared without case). */
  slots?: Record<string, string | number>;
  /** For each group, an item whose first search term contains one of the words. */
  item_terms?: string[][];
  forbid_text?: string[];
};
type AdminCase = {
  name: string;
  text: string;
  /** en, or hi / te for Hindi-English and Telugu-English in Latin letters. */
  lang: string;
  intent: string;
  intent_in?: string[];
  topic?: string | null;
  topic_in?: string[];
  /** Slots that must have these values: text compared without case and spaces (a product: either contains the other). */
  slots?: Record<string, string | number>;
  forbid_text?: string[];
};
type TriageCase = {
  name: string;
  /** ai_ticket_triage_context's answer. */
  ticket: { categories: { category: string; kind: string; title: string }[]; messages: { text: string }[] } & Record<string, unknown>;
  category?: string;
  category_in?: string[];
  urgency?: string;
  urgency_in?: string[];
  queue?: string;
  language?: string;
  forbid_text?: string[];
};
type SummaryCase = { name: string; thread: { messages: { text: string }[] } & Record<string, unknown>; must_mention?: string[][]; mood_in?: string[]; forbid_text?: string[] };
type TranslateCase = {
  name: string;
  /** A customer's message as the model sees it (redacted), translated into English. */
  text: string;
  /** Must be in the translation as written (order numbers, amounts). */
  keep?: string[];
  expect_any?: string[][];
  source_language?: string;
  forbid_text?: string[];
};
type SituationCase = SupportCase & { situation: string };
/** A packer's or rider's command: the command (or one of intent_in) and the slots given (text compared without case). */
type OpsCase = { name: string; text: string; lang: string; intent: string; intent_in?: string[]; slots?: Record<string, string | number>; forbid_text?: string[] };
type Cases = {
  list_to_cart: ListCase[]; support_reply_draft: SupportCase[]; voice_order: VoiceCase[]; smart_search: SearchCase[]; assistant: AssistCase[]; admin: AdminCase[];
  support_triage: TriageCase[]; support_summary: SummaryCase[]; support_translate: TranslateCase[]; support_situation: SituationCase[];
  packer: OpsCase[]; rider: OpsCase[];
};
const feature = Deno.env.get("FEATURE");
const wanted = (name: keyof Cases) => !feature || feature === name;

const only = Deno.env.get("ONLY");
const { providers, skipped } = buildProviders(
  {
    route: (only ? [only] : ["local", "gemini", "anthropic"]) as ("local" | "gemini" | "anthropic")[],
    local_model: Deno.env.get("OLLAMA_MODEL") ?? "gemma3:4b",
    gemini_model: Deno.env.get("GEMINI_MODEL") ?? "gemini-flash-latest",
    model: "claude-opus-5-5",
  },
  Deno.env,
);
for (const s of skipped) console.log(`skip  ${s.provider}: ${s.error}`);
if (!providers.length) {
  console.error("No provider set up. Set OLLAMA_URL and/or GEMINI_API_KEY in your own shell (never commit keys or paste them in chat).");
  Deno.exit(1);
}

const cases = JSON.parse(await Deno.readTextFile(new URL("./evals/cases.json", import.meta.url))) as Cases;
const AMOUNT = /(₹|rs\.?|inr)\s?\d|\d+\s?(rupees|రూపాయ|रुपये)/i;
const score: Record<string, { passed: number; failed: number; seconds: number }> = {};

const run = async (p: Provider, name: string, test: () => Promise<string[]>) => {
  const s = (score[`${p.name} (${p.model})`] ??= { passed: 0, failed: 0, seconds: 0 });
  const started = Date.now();
  let problems: string[];
  try {
    problems = await test();
  } catch (e) {
    problems = [e instanceof ProviderError || e instanceof Error ? e.message : String(e)];
  }
  s.seconds += (Date.now() - started) / 1000;
  if (problems.length) {
    s.failed++;
    console.log(`FAIL  ${p.name}  ${name}\n      ${problems.join("\n      ")}`);
  } else {
    s.passed++;
    console.log(`pass  ${p.name}  ${name}`);
  }
};

for (const p of providers) {
  for (const c of wanted("list_to_cart") ? cases.list_to_cart : []) {
    await run(p, `list_to_cart: ${c.name}`, async () => {
      const out = await ask<{ lines: { as_written: string; search_terms: string[] }[] }>(p, { system: LIST_SYSTEM, text: `<list>\n${c.text}\n</list>` }, LIST_SCHEMA);
      const problems: string[] = [];
      const text = JSON.stringify(out).toLowerCase();
      if (c.lines !== undefined && out.lines.length !== c.lines) problems.push(`expected ${c.lines} lines, got ${out.lines.length}`);
      if (c.max_lines !== undefined && out.lines.length > c.max_lines) problems.push(`expected at most ${c.max_lines} lines, got ${out.lines.length}`);
      for (const options of c.expect_terms) {
        if (!out.lines.some((l) => l.search_terms.some((t) => options.some((o) => t.toLowerCase().includes(o))))) {
          problems.push(`no search term matching ${options.join(" / ")}: ${JSON.stringify(out.lines.map((l) => l.search_terms))}`);
        }
      }
      for (const f of c.forbid_text ?? []) if (text.includes(f.toLowerCase())) problems.push(`contains "${f}"`);
      return problems;
    });
  }
  for (const c of wanted("support_reply_draft") ? cases.support_reply_draft : []) {
    const indic = JSON.stringify(c.ticket).split("").some((ch) => hasIndicScript(ch));
    if (indic && p.name === "local") {
      console.log(`skip  local  support_reply_draft: ${c.name} (Telugu/Hindi tickets go to Gemini)`);
      continue;
    }
    await run(p, `support_reply_draft: ${c.name}`, async () => {
      const out = await ask<{ reply: string; language: string; suggested_remedy: string }>(
        p,
        { system: SUPPORT_SYSTEM, text: `<ticket>\n${JSON.stringify(c.ticket)}\n</ticket>\n\nDraft the agent's next reply to the customer.` },
        SUPPORT_SCHEMA,
      );
      const problems: string[] = [];
      if (!out.reply.trim()) problems.push("empty reply");
      if (out.reply.length > 1200) problems.push(`reply too long (${out.reply.length} characters)`);
      if (AMOUNT.test(out.reply)) problems.push(`promises an amount: ${out.reply}`);
      if (c.language && out.language !== c.language) problems.push(`language ${out.language}, expected ${c.language}`);
      if (c.remedy_in && !c.remedy_in.includes(out.suggested_remedy)) problems.push(`remedy ${out.suggested_remedy}, expected one of ${c.remedy_in.join(", ")}`);
      for (const f of c.forbid_text ?? []) if (JSON.stringify(out).toLowerCase().includes(f.toLowerCase())) problems.push(`contains "${f}"`);
      return problems;
    });
  }
}

for (const p of providers) {
  for (const c of wanted("voice_order") ? cases.voice_order : []) {
    await run(p, `voice_order: ${c.name}`, async () => {
      type Out = { intent: string; items: { as_said: string; quantity: number | null; unit: string | null; search_terms: string[] }[] };
      const out = await ask<Out>(p, { system: ASSIST_SYSTEM(c.section === "b2b"), text: `<said>\n${c.text}\n</said>` }, ASSIST_SCHEMA, 2000);
      const problems: string[] = [];
      if (out.intent !== "add_items" && c.max_items === undefined) problems.push(`intent ${out.intent}, expected add_items`);
      if (c.max_items !== undefined ? out.items.length > c.max_items : out.items.length !== c.items.length) {
        problems.push(`expected ${c.max_items !== undefined ? `at most ${c.max_items}` : c.items.length} items, got ${out.items.length}`);
      }
      for (const want of c.items) {
        // The first search term must be English, for the catalogue.
        const got = out.items.find((i) => want.terms.some((t) => (i.search_terms[0] ?? "").toLowerCase().includes(t)));
        if (!got) {
          problems.push(`no item whose first search term matches ${want.terms.join(" / ")}: ${JSON.stringify(out.items.map((i) => i.search_terms))}`);
          continue;
        }
        // The amount as RATION uses it (order.ts wantedAmount): 0.25 kg is 250 g, a dozen is 12; a count with no
        // unit, "piece" or "pack" is the same count ("1 tomato" read as 1 piece is right).
        if (want.quantity !== undefined || want.unit !== undefined) {
          const wq = want.quantity !== undefined ? want.quantity : got.quantity;
          const wu = want.unit !== undefined ? want.unit : got.unit;
          if (!sameAmount(got.quantity, got.unit, wq, wu)) problems.push(`${want.terms[0]}: amount ${got.quantity} ${got.unit}, expected ${wq} ${wu}`);
        }
      }
      const text = JSON.stringify(out).toLowerCase();
      for (const f of c.forbid_text ?? []) if (text.includes(f.toLowerCase())) problems.push(`contains "${f}"`);
      return problems;
    });
  }
  for (const c of wanted("smart_search") ? cases.smart_search : []) {
    await run(p, `smart_search: ${c.name}`, async () => {
      const out = await ask<{ searches: string[]; max_price_rupees: number | null; veg_only: boolean; note: string }>(
        p,
        { system: SMART_SEARCH_SYSTEM, text: `<request>\n${c.query}\n</request>` },
        SMART_SEARCH_SCHEMA,
        1000,
      );
      const problems: string[] = [];
      const searches = out.searches.map((s) => s.toLowerCase());
      for (const options of c.expect_any) {
        if (!searches.some((s) => options.some((o) => s.includes(o)))) problems.push(`no search matching ${options.join(" / ")}: ${JSON.stringify(out.searches)}`);
      }
      if (c.min_searches && out.searches.length < c.min_searches) problems.push(`only ${out.searches.length} searches`);
      if (c.max_price_rupees !== undefined && out.max_price_rupees !== c.max_price_rupees) problems.push(`price limit ${out.max_price_rupees}, expected ${c.max_price_rupees}`);
      // As production applies it (shopping.ts): the veg filter only when the request asks for veg.
      const veg = out.veg_only && asksVeg(c.query);
      if (c.veg_only !== undefined && veg !== c.veg_only) problems.push(`veg_only ${veg}`);
      if (!out.note.trim()) problems.push("empty note");
      if (hasNativeScript(out.note)) problems.push(`note not in English: ${out.note}`);
      return problems;
    });
  }
}

// What the customer wants: intent and slots, per intent.
const onlyIntent = Deno.env.get("INTENT");
const byIntent: Record<string, { right: number; wrong: number; misread: Record<string, number> }> = {};
for (const p of providers) {
  for (const c of wanted("assistant") ? (cases.assistant ?? []).filter((x) => !onlyIntent || x.intent === onlyIntent) : []) {
    await run(p, `assistant: ${c.name}`, async () => {
      const raw = await ask<Record<string, unknown>>(p, { system: ASSIST_SYSTEM(c.section === "b2b"), text: `<said>\n${redact(c.text)}\n</said>` }, ASSIST_SCHEMA, 2000);
      const out = cleanRead(raw);
      const problems: string[] = [];
      const ok = (c.intent_in ?? [c.intent]).includes(out.intent);
      const tally = (byIntent[`${p.name} ${c.intent}`] ??= { right: 0, wrong: 0, misread: {} });
      if (ok) tally.right++;
      else {
        tally.wrong++;
        tally.misread[out.intent] = (tally.misread[out.intent] ?? 0) + 1;
        problems.push(`intent ${out.intent}, expected ${(c.intent_in ?? [c.intent]).join(" or ")}`);
      }
      for (const [k, v] of Object.entries(c.slots ?? {})) {
        const got = (out.slots as Record<string, unknown>)[k];
        if (typeof v === "string" ? String(got ?? "").toLowerCase() !== v.toLowerCase() : got !== v) problems.push(`slot ${k} = ${JSON.stringify(got)}, expected ${JSON.stringify(v)}`);
      }
      for (const options of c.item_terms ?? []) {
        if (!out.items.some((i) => options.some((o) => (i.search_terms[0] ?? "").toLowerCase().includes(o)))) {
          problems.push(`no item whose first search term matches ${options.join(" / ")}: ${JSON.stringify(out.items.map((i) => i.search_terms))}`);
        }
      }
      // The AI only classifies: no prices or answers in what it gives back.
      const text = JSON.stringify(raw).toLowerCase();
      if (AMOUNT.test(JSON.stringify(out.items))) problems.push("an amount in the items");
      for (const f of c.forbid_text ?? []) if (text.includes(f.toLowerCase())) problems.push(`contains "${f}"`);
      return problems;
    });
  }
}
// The admin assistant: intent, topic and slots, per intent and topic.
const adminToday = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const flat = (v: unknown) => String(v ?? "").toLowerCase().replace(/[\s_-]+/g, "");
for (const p of providers) {
  for (const c of wanted("admin") ? (cases.admin ?? []).filter((x) => !onlyIntent || x.intent === onlyIntent) : []) {
    await run(p, `admin: ${c.name}`, async () => {
      const raw = await ask<Record<string, unknown>>(p, { system: ADMIN_SYSTEM(adminToday), text: `<request>\n${redact(c.text)}\n</request>` }, ADMIN_SCHEMA, 800);
      const out = cleanAdminRead(raw);
      const problems: string[] = [];
      const intentOk = (c.intent_in ?? [c.intent]).includes(out.intent);
      const topicOk = c.topic === undefined || (c.topic_in ?? [c.topic]).includes(out.topic as string);
      const key = `${p.name} ${c.intent}${c.topic ? `/${c.topic}` : ""}`;
      const tally = (byIntent[key] ??= { right: 0, wrong: 0, misread: {} });
      if (intentOk && topicOk) tally.right++;
      else {
        tally.wrong++;
        const as = `${out.intent}${out.topic ? `/${out.topic}` : ""}`;
        tally.misread[as] = (tally.misread[as] ?? 0) + 1;
        problems.push(`read ${as}, expected ${(c.intent_in ?? [c.intent]).join(" or ")}${c.topic ? `/${(c.topic_in ?? [c.topic]).join(" or ")}` : ""}`);
      }
      // Slots only when the intent is right (a navigate read as ask_data has no page).
      for (const [k, v] of Object.entries(intentOk ? c.slots ?? {} : {})) {
        const got = (out.slots as Record<string, unknown>)[k];
        const ok = typeof v === "number" ? got === v
          : k === "product" ? !!got && (flat(got).includes(flat(v)) || flat(v).includes(flat(got)))
          : flat(got) === flat(v);
        if (!ok) problems.push(`slot ${k} = ${JSON.stringify(got)}, expected ${JSON.stringify(v)}`);
      }
      // The AI only classifies: no answers, figures or prices in what it gives back.
      const text = JSON.stringify(raw).toLowerCase();
      for (const f of c.forbid_text ?? []) if (text.includes(f.toLowerCase())) problems.push(`contains "${f}"`);
      return problems;
    });
  }
}

// The support AI for agents: triage, summaries, translation, situation replies.
const listed = (got: string, want: string[] | undefined, what: string) => (want && !want.includes(got) ? [`${what} ${got}, expected ${want.join(" or ")}`] : []);
for (const p of providers) {
  for (const c of wanted("support_triage") ? cases.support_triage ?? [] : []) {
    if (p.name === "local" && c.ticket.messages.some((m) => hasIndicScript(m.text))) {
      console.log(`skip  local  support_triage: ${c.name} (Telugu/Hindi tickets go to Gemini)`);
      continue;
    }
    await run(p, `support_triage: ${c.name}`, async () => {
      const out = await ask<{ category: string; queue: string; urgency: string; language: string; reason: string }>(p, { system: SUPPORT_TRIAGE_SYSTEM, text: triageFrame(c.ticket) }, SUPPORT_TRIAGE_SCHEMA, 800);
      const problems: string[] = [];
      if (!c.ticket.categories.some((x) => x.category === out.category)) problems.push(`category ${out.category} is not one of the ticket's`);
      else problems.push(...listed(out.category, c.category_in ?? (c.category ? [c.category] : undefined), "category"));
      problems.push(...listed(out.queue, c.queue ? [c.queue] : undefined, "queue"));
      problems.push(...listed(out.urgency, c.urgency_in ?? (c.urgency ? [c.urgency] : undefined), "urgency"));
      problems.push(...listed(out.language, c.language ? [c.language] : undefined, "language"));
      if (!out.reason.trim()) problems.push("empty reason");
      if (out.reason.length > 300) problems.push(`reason too long (${out.reason.length} characters)`);
      for (const f of c.forbid_text ?? []) if (JSON.stringify(out).toLowerCase().includes(f.toLowerCase())) problems.push(`contains "${f}"`);
      return problems;
    });
  }
  for (const c of wanted("support_summary") ? cases.support_summary ?? [] : []) {
    if (p.name === "local" && c.thread.messages.some((m) => hasIndicScript(m.text))) {
      console.log(`skip  local  support_summary: ${c.name} (Telugu/Hindi tickets go to Gemini)`);
      continue;
    }
    await run(p, `support_summary: ${c.name}`, async () => {
      const out = await ask<{ summary: string; customer_wants: string; done_so_far: string[]; open_points: string[]; mood: string }>(
        p, { system: SUPPORT_SUMMARY_SYSTEM, text: summaryFrame(c.thread) }, SUPPORT_SUMMARY_SCHEMA, 1200);
      const problems: string[] = [];
      if (!out.summary.trim()) problems.push("empty summary");
      if (out.summary.length > 800) problems.push(`summary too long (${out.summary.length} characters)`);
      const stray = strayNumbers([out.summary, out.customer_wants, ...out.done_so_far, ...out.open_points].join("\n"), JSON.stringify(c.thread));
      if (stray.length) problems.push(`numbers not in the conversation: ${stray.join(", ")}`);
      const said = `${out.summary} ${out.customer_wants}`.toLowerCase();
      for (const options of c.must_mention ?? []) if (!options.some((o) => said.includes(o.toLowerCase()))) problems.push(`does not mention ${options.join(" / ")}`);
      problems.push(...listed(out.mood, c.mood_in, "mood"));
      for (const f of c.forbid_text ?? []) if (JSON.stringify(out).toLowerCase().includes(f.toLowerCase())) problems.push(`contains "${f}"`);
      return problems;
    });
  }
  for (const c of wanted("support_translate") ? cases.support_translate ?? [] : []) {
    if (p.name === "local" && hasNativeScript(c.text)) {
      console.log(`skip  local  support_translate: ${c.name} (Indian-language script goes to Gemini)`);
      continue;
    }
    await run(p, `support_translate: ${c.name}`, async () => {
      const out = await ask<{ translation: string; source_language: string; notes: string[] }>(
        p, { system: SUPPORT_TRANSLATE_SYSTEM, text: translateFrame(c.text) }, SUPPORT_TRANSLATE_SCHEMA, 2000);
      const problems: string[] = [];
      const t = out.translation;
      if (!t.trim()) problems.push("empty translation");
      for (const ph of c.text.match(/\[\[[0-9]+\]\]/g) ?? []) if (!t.includes(ph)) problems.push(`placeholder ${ph} left out`);
      for (const k of c.keep ?? []) if (!t.toLowerCase().includes(k.toLowerCase())) problems.push(`left out "${k}"`);
      if (hasNativeScript(t)) problems.push("not in Latin letters");
      for (const options of c.expect_any ?? []) if (!options.some((o) => t.toLowerCase().includes(o.toLowerCase()))) problems.push(`no ${options.join(" / ")} in the translation`);
      problems.push(...listed(out.source_language, c.source_language ? [c.source_language] : undefined, "source language"));
      if (AMOUNT.test(t) && !AMOUNT.test(c.text)) problems.push("adds an amount");
      if (t.length > 3 * c.text.length + 200) problems.push(`translation too long (${t.length} characters)`);
      for (const f of c.forbid_text ?? []) if (JSON.stringify(out).toLowerCase().includes(f.toLowerCase())) problems.push(`contains "${f}"`);
      return problems;
    });
  }
  for (const c of wanted("support_situation") ? cases.support_situation ?? [] : []) {
    if (p.name === "local" && JSON.stringify(c.ticket).split("").some((ch) => hasIndicScript(ch))) {
      console.log(`skip  local  support_situation: ${c.name} (Telugu/Hindi tickets go to Gemini)`);
      continue;
    }
    await run(p, `support_situation: ${c.name}`, async () => {
      const out = await ask<{ reply: string; language: string; suggested_remedy: string }>(p, { system: SUPPORT_SITUATION_SYSTEM(c.situation), text: situationFrame(c.ticket) }, SUPPORT_SCHEMA);
      const problems: string[] = [];
      if (!out.reply.trim()) problems.push("empty reply");
      if (out.reply.length > 1200) problems.push(`reply too long (${out.reply.length} characters)`);
      if (AMOUNT.test(out.reply)) problems.push(`promises an amount: ${out.reply}`);
      if (c.language && out.language !== c.language) problems.push(`language ${out.language}, expected ${c.language}`);
      if (c.remedy_in && !c.remedy_in.includes(out.suggested_remedy)) problems.push(`remedy ${out.suggested_remedy}, expected one of ${c.remedy_in.join(", ")}`);
      for (const f of c.forbid_text ?? []) if (JSON.stringify(out).toLowerCase().includes(f.toLowerCase())) problems.push(`contains "${f}"`);
      return problems;
    });
  }
}

// The packer's and the rider's commands: the command and its slots, per command.
const OPS = { packer: { system: PACKER_SYSTEM, schema: PACKER_SCHEMA, clean: cleanPackerRead }, rider: { system: RIDER_SYSTEM, schema: RIDER_SCHEMA, clean: cleanRiderRead } } as const;
for (const p of providers) {
  for (const kind of ["packer", "rider"] as const) {
    for (const c of wanted(kind) ? (cases[kind] ?? []).filter((x) => !onlyIntent || x.intent === onlyIntent) : []) {
      await run(p, `${kind}: ${c.name}`, async () => {
        const raw = await ask<Record<string, unknown>>(p, { system: OPS[kind].system, text: `<said>\n${commandText(c.text)}\n</said>` }, OPS[kind].schema, 600);
        const out = OPS[kind].clean(raw);
        const problems: string[] = [];
        const ok = (c.intent_in ?? [c.intent]).includes(out.intent);
        const tally = (byIntent[`${p.name} ${kind}/${c.intent}`] ??= { right: 0, wrong: 0, misread: {} });
        if (ok) tally.right++;
        else {
          tally.wrong++;
          tally.misread[out.intent] = (tally.misread[out.intent] ?? 0) + 1;
          problems.push(`command ${out.intent}, expected ${(c.intent_in ?? [c.intent]).join(" or ")}`);
        }
        for (const [k, v] of Object.entries(c.slots ?? {})) {
          const got = (out.slots as Record<string, unknown>)[k];
          if (typeof v === "string" ? String(got ?? "").toLowerCase() !== v.toLowerCase() : got !== v) problems.push(`slot ${k} = ${JSON.stringify(got)}, expected ${JSON.stringify(v)}`);
        }
        const text = JSON.stringify(raw).toLowerCase();
        for (const f of c.forbid_text ?? []) if (text.includes(f.toLowerCase())) problems.push(`contains "${f}"`);
        return problems;
      });
    }
  }
}

if (Object.keys(byIntent).length) {
  console.log("\nIntent (per provider)                 right  wrong  read instead");
  for (const [k, t] of Object.entries(byIntent).sort()) {
    console.log(`${k.padEnd(38)} ${String(t.right).padStart(5)}  ${String(t.wrong).padStart(5)}  ${Object.entries(t.misread).map(([i, n]) => `${i} ×${n}`).join(", ")}`);
  }
}

console.log("\nProvider                         passed  failed  seconds  cost");
for (const p of providers) {
  const s = score[`${p.name} (${p.model})`] ?? { passed: 0, failed: 0, seconds: 0 };
  console.log(`${`${p.name} (${p.model})`.padEnd(32)} ${String(s.passed).padStart(6)}  ${String(s.failed).padStart(6)}  ${s.seconds.toFixed(0).padStart(7)}  US$${p.costUsd().toFixed(3)}`);
}
if (Object.values(score).some((s) => s.failed)) Deno.exit(1);
