/**
 * The production pieces the fine-tuning data must match, read from the edge function's own files:
 * the prompts and answer schemas (prompts.ts), the checks and helpers (util.ts, order.ts, intents.ts,
 * figures.ts, digests.ts), the admin assistant's own code (admin.ts, admin_intents.ts,
 * admin_rules.ts: run as it is, see below), the catalogue (supabase/seeds/catalog.sql), the customer
 * words (migration 0041) and the support playbooks (migrations 0017 and 0041).
 *
 * How each feature frames its request (shopping.ts, index.ts, ask_data.ts) and how eval.ts sends its cases is
 * checked line by line: if one of those lines changes, make_data.mjs stops and says which, so the
 * data cannot drift away from production unnoticed. Every feature module builds its prompts only
 * through the framing functions here.
 */
import { readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, "../../..");
export const AI_DIR = path.join(ROOT, "supabase/functions/ai-assist");
const FUNCTIONS_DIR = path.join(ROOT, "supabase/functions") + path.sep;

export const fail = (msg) => {
  console.error(`make_data: ${msg}`);
  process.exit(1);
};

// Node warns that the .ts files are reparsed as ES modules, and that its TypeScript and module hooks
// are experimental; both are expected here.
const emitWarning = process.emitWarning.bind(process);
process.emitWarning = (w, ...rest) => (/Reparsing as ES module|stripTypeScriptTypes|registerHooks|Type Stripping|TypeScript/.test(String(w?.message ?? w)) ? undefined : emitWarning(w, ...rest));

// The admin assistant's own code (admin.ts) runs here as it is, so the summaries, themes and drafts
// are made by production itself. It imports the providers (npm: packages, never called here: a
// stand-in provider answers) and uses TypeScript that Node's plain type stripping does not take
// (constructor parameter properties). So the edge function's .ts files are loaded with Node's own
// TypeScript transform, and npm: imports get an empty stand-in. Node 22.18 or newer.
if (typeof nodeModule.registerHooks !== "function" || typeof nodeModule.stripTypeScriptTypes !== "function") {
  fail(`Node ${process.version} is too old for the admin assistant's data: use Node 22.18 or newer (module.registerHooks and stripTypeScriptTypes).`);
}
nodeModule.registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("npm:")) return { url: "data:text/javascript,export default class {}; export class GoogleGenAI {}", shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith("file:") && url.endsWith(".ts") && fileURLToPath(url).startsWith(FUNCTIONS_DIR)) {
      return { format: "module", source: nodeModule.stripTypeScriptTypes(readFileSync(fileURLToPath(url), "utf8"), { mode: "transform" }), shortCircuit: true };
    }
    return next(url, context);
  },
});

const importTs = async (file) => {
  try {
    return await import(pathToFileURL(path.join(AI_DIR, file)).href);
  } catch (e) {
    fail(
      `could not import ${file} (${e.message}).\nNode 22.18 or newer reads TypeScript files directly; on an older Node 22 run:\n` +
        `  node --experimental-strip-types ai/finetune/make_data.mjs`,
    );
  }
};

export const prompts = await importTs("prompts.ts");
export const order = await importTs("order.ts");
export const util = await importTs("util.ts");
export const intents = await importTs("intents.ts");
export const figures = await importTs("figures.ts");
export const digests = await importTs("digests.ts");
/** The admin assistant: the handler and figures (admin.ts), its intents and periods, its fixed rules. */
export const admin = await importTs("admin.ts");
export const adminIntents = await importTs("admin_intents.ts");
export const adminRules = await importTs("admin_rules.ts");
/** Ask your data (ask_data.ts: fetchReport) and the labels people's names get before a model sees them (names.ts). */
export const askDataTs = await importTs("ask_data.ts");
export const names = await importTs("names.ts");
/** Support AI for agents (support.ts): how triage, summaries, translation and situation replies frame their requests. */
export const supportTs = await importTs("support.ts");
/** The packer's and the rider's assistants (ops.ts) and their fixed rules and answer cleaning (ops_rules.ts). */
export const ops = await importTs("ops.ts");
export const opsRules = await importTs("ops_rules.ts");

const need = (mod, names, file) => {
  for (const n of names) if (mod[n] === undefined) fail(`${file} no longer exports ${n}; update ai/finetune to the new code`);
};
need(prompts, ["ASSIST_SYSTEM", "ASSIST_SCHEMA", "ASSIST_INTENTS", "ORDER_UNITS", "ASSIST_LANGUAGE_CODES", "SMART_SEARCH_SYSTEM", "SMART_SEARCH_SCHEMA", "LIST_SYSTEM", "LIST_SCHEMA", "SUPPORT_SYSTEM", "SUPPORT_SCHEMA", "ASK_PLAN_SYSTEM", "ASK_PLAN_SCHEMA", "ASK_ANSWER_SYSTEM", "ASK_ANSWER_SCHEMA", "ASK_REPORTS"], "prompts.ts");
need(prompts, ["ADMIN_INTENTS", "ADMIN_TOPICS", "ADMIN_PAGES", "ADMIN_PERIODS", "ADMIN_LANGUAGES", "ADMIN_SYSTEM", "ADMIN_SCHEMA", "ADMIN_SUMMARY_SYSTEM", "ADMIN_SUMMARY_SCHEMA", "ADMIN_THEMES_SYSTEM", "ADMIN_THEMES_SCHEMA", "ADMIN_DRAFT_SYSTEM", "ADMIN_DRAFT_SCHEMA"], "prompts.ts");
need(prompts, ["SUPPORT_TRIAGE_SYSTEM", "SUPPORT_TRIAGE_SCHEMA", "SUPPORT_SUMMARY_SYSTEM", "SUPPORT_SUMMARY_SCHEMA", "SUPPORT_TRANSLATE_SYSTEM", "SUPPORT_TRANSLATE_SCHEMA", "SUPPORT_SITUATIONS", "SUPPORT_SITUATION_SYSTEM"], "prompts.ts");
need(supportTs, ["triageFrame", "summaryFrame", "translateFrame", "situationFrame", "strayNumbers", "hasNativeScript", "cleanTriage"], "support.ts");
need(admin, ["adminAssistant", "figuresFor", "phrase"], "admin.ts");
need(askDataTs, ["askData", "fetchReport"], "ask_data.ts");
need(names, ["NameLabels"], "names.ts");
need(prompts, ["PACKER_INTENTS", "PACKER_SYSTEM", "PACKER_SCHEMA", "RIDER_INTENTS", "RIDER_SYSTEM", "RIDER_SCHEMA"], "prompts.ts");
need(ops, ["commandText", "packerAssistant", "riderAssistant"], "ops.ts");
need(opsRules, ["cleanPackerRead", "cleanRiderRead", "packerRule", "riderRule", "PACKER_COMMANDS", "RIDER_COMMANDS"], "ops_rules.ts");
need(adminIntents, ["cleanAdminRead", "EMPTY_ADMIN_SLOTS", "TOPIC_INTENT", "periodRange"], "admin_intents.ts");
need(order, ["LANGUAGES", "UNITS", "cleanItems"], "order.ts");
need(util, ["redact", "documentNumber", "schemaProblem", "hasIndicScript", "parseJson"], "util.ts");
need(intents, ["cleanRead", "EMPTY_SLOTS", "INTENTS"], "intents.ts");
need(figures, ["uncheckedFigures", "numbersIn", "numbersInValue", "inReports"], "figures.ts");
need(digests, ["marginSummary", "stockSummary", "demandSummary"], "digests.ts");
if (JSON.stringify(prompts.ORDER_UNITS) !== JSON.stringify([...order.UNITS])) fail("ORDER_UNITS (prompts.ts) and UNITS (order.ts) differ");

export const { LANGUAGES } = order;
export const { redact, schemaProblem, hasIndicScript } = util;

// ---------------------------------------------------------------------------------------------
// How production frames each request (checked against the source, line by line)
// ---------------------------------------------------------------------------------------------

export const source = (file) => readFileSync(path.join(AI_DIR, file), "utf8");
const shoppingTs = source("shopping.ts");
const indexTs = source("index.ts");
const askDataTsSource = source("ask_data.ts");
const evalTs = source("eval.ts");
const providersTs = source("providers.ts");

const requireLines = (file, text, lines, what) => {
  for (const line of lines) {
    if (!text.includes(line)) fail(`${file} no longer contains:\n  ${line}\n${what} changed; update ai/finetune/lib/production.mjs (and the feature that uses it) to match, then run make_data.mjs again.`);
  }
};

requireLines("shopping.ts", shoppingTs, [
  'const text = stripWake(redact(String(body.text ?? "").slice(0, 600))).trim();',
  'const wholesale = body.section === "b2b";',
  "const input = { system: ASSIST_SYSTEM(LANGUAGES[lang], wholesale), text: `<said>\\n${text}\\n</said>` };",
  "ask<AssistRead>(p, input, ASSIST_SCHEMA, 2000)",
  'const query = redact(String(body.query ?? "").slice(0, 300)).trim();',
  "const input = { system: SMART_SEARCH_SYSTEM(LANGUAGES[lang]), text: `<request>\\n${query}\\n</request>` };",
  "ask<SearchPlan>(p, input, SMART_SEARCH_SCHEMA, 1000)",
], "The shopping assistant's or AI search's request");
requireLines("index.ts", indexTs, [
  "const input = { system: SUPPORT_SYSTEM, text: `<ticket>\\n${JSON.stringify(ctx)}\\n</ticket>\\n\\nDraft the agent's next reply to the customer.` };",
  "const r = await route(providers, skipped, (p) => ask<Json>(p, input, SUPPORT_SCHEMA), {",
  'skip: (p) => (indic && p.name === "local" ? "Telugu or Hindi ticket" : null),',
  'const text = redact(String(body.text ?? "").slice(0, 3000)).trim();',
  "const input = { system: LIST_SYSTEM, text: `<list>\\n${unmatched.map((l) => l.as_written).join(\"\\n\")}\\n</list>` };",
  "r = await route(providers, skipped, (p) => ask<{ lines: ListLine[]; unreadable: string[] }>(p, input, LIST_SCHEMA));",
  "ask_data: ({ db, providers, skipped, body }: Ctx) => askData({ call: (fn, args) => rpc(db, fn, args), providers, skipped, body, today }),",
  "admin_assistant: ({ db, providers, skipped, body, begin }: Ctx) => adminAssistant({ call: (fn, args) => rpc(db, fn, args), providers, skipped, body, begin, today: today() }),",
  "const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);",
], "A text feature's request in index.ts");
requireLines("ask_data.ts", askDataTsSource, [
  'const question = redact(String(body.question ?? "").slice(0, 1000)).trim();',
  "const people = new NameLabels();",
  "const plan = await ask<Plan>(p, { system: ASK_PLAN_SYSTEM(today()), text: question }, ASK_PLAN_SCHEMA, 1500);",
  "const wanted = plan.reports.slice(0, 3).length ? plan.reports.slice(0, 3) : [{ name: \"control_room\", from: null, to: null, days: null }];",
  "const share = Math.floor(p.contextChars / Math.max(1, Object.keys(reports).length));",
  "const text = Object.entries(reports).map(([name, data]) => `<report name=\"${name}\">\\n${JSON.stringify(data).slice(0, share)}\\n</report>`).join(\"\\n\")",
  "+ `\\n\\n<question>\\n${people.hide(question)}\\n</question>`;",
  "const answer = await ask<Answer>(p, { system: ASK_ANSWER_SYSTEM(today()), text }, ASK_ANSWER_SCHEMA, 3000);",
  "return { meaning: marginSummary(data, from, to), from, to, data };",
  "return { meaning: stockSummary(data, days), days, data };",
  "return { meaning: demandSummary(data, days), days, data };",
  "? `${data.items.length} kind(s) of problem need a person now: ${data.items.map((i) => `${i.title} (${i.count})`).join(\"; \")}.`",
  ': "All clear: nothing needs a person right now (no late orders, waiting approvals, stock-outs, expiring batches or other problems).",',
  "const clampDays = (v: unknown) => Math.max(1, Math.min(365, Math.round(Number(v) || 30)));",
  "const from = isDay(r.from) ? r.from! : new Date(Date.parse(to) - 29 * 86400_000).toISOString().slice(0, 10);",
  "const to = isDay(r.to) ? r.to! : today();",
  "const unchecked = uncheckedFigures(answer.figures, reports);",
  // Ask your data's reports from the admin assistant's figures (sales, failed deliveries, expiring batches...).
  "const slots = { ...EMPTY_ADMIN_SLOTS, from: isDay(r.from) ? r.from : null, to: isDay(r.to) ? r.to : null, days: r.days ? clampDays(r.days) : null,",
  'period: isDay(r.from) || isDay(r.to) ? null : ("last_7_days" as const) };',
  'const { facts } = await figuresFor(call, r.name, { intent: "ask_data", topic: r.name, slots, unclear: [] }, null, today());',
  "const tables = people.tables(facts.tables).map((t) => ({ ...t, rows: t.rows.slice(0, 30) }));",
  'return people.hide({ meaning: facts.sentences.join(" "), figures: facts.figures, tables });',
  "if (!fetched.has(key)) fetched.set(key, await fetchReport(call, w, people, today));",
], "Ask your data's requests (ask_data.ts)");
requireLines("providers.ts", providersTs, [
  "readonly contextChars = 12_000;",
  "async extract(input: Input, schema: Json, maxTokens = 3000): Promise<unknown> {",
  "options: { temperature: 0, num_ctx: 8192, num_predict: maxTokens },",
  'if (body.done_reason === "length") throw new ProviderError("the answer was cut off");',
], "The local model's request (providers.ts)");
requireLines("eval.ts", evalTs, [
  "ask<Out>(p, { system: ASSIST_SYSTEM(LANGUAGES[c.lang] ?? \"English\", c.section === \"b2b\"), text: `<said>\\n${c.text}\\n</said>` }, ASSIST_SCHEMA, 2000)",
  "ask<Record<string, unknown>>(p, { system: ASSIST_SYSTEM(LANGUAGES[c.lang] ?? \"English\", c.section === \"b2b\"), text: `<said>\\n${redact(c.text)}\\n</said>` }, ASSIST_SCHEMA, 2000)",
  "{ system: SMART_SEARCH_SYSTEM(LANGUAGES[c.lang] ?? \"English\"), text: `<request>\\n${c.query}\\n</request>` },",
  "ask<{ lines: { as_written: string; search_terms: string[] }[] }>(p, { system: LIST_SYSTEM, text: `<list>\\n${c.text}\\n</list>` }, LIST_SCHEMA)",
  "{ system: SUPPORT_SYSTEM, text: `<ticket>\\n${JSON.stringify(c.ticket)}\\n</ticket>\\n\\nDraft the agent's next reply to the customer.` },",
  'if (indic && p.name === "local") {',
], "How eval.ts sends its cases");
// Support AI for agents (support.ts): each request built with its frame function, which the kit uses
// itself; the lines that send them, and how eval.ts sends and skips its cases.
requireLines("support.ts", source("support.ts"), [
  "const input = { system: SUPPORT_TRIAGE_SYSTEM, text: triageFrame(ctx) };",
  "r = await route(providers, skipped, (p) => ask<Json>(p, input, SUPPORT_TRIAGE_SCHEMA, 800), { skip: indicSkip(indic) });",
  "const input = { system: SUPPORT_SUMMARY_SYSTEM, text: summaryFrame(thread) };",
  "const r = await route(providers, skipped, (p) => ask<Summary>(p, input, SUPPORT_SUMMARY_SCHEMA, 1200), {",
  "const input = { system: SUPPORT_TRANSLATE_SYSTEM(LANGUAGES[to], latin, forCustomer), text: translateFrame(text) };",
  "const r = await route(providers, skipped, (p) => ask<Translation>(p, input, SUPPORT_TRANSLATE_SCHEMA, 2000), {",
  'skip: (p) => (native && p.name === "local" ? "Indian-language script" : null),',
  "const input = { system: SUPPORT_SITUATION_SYSTEM(situation), text: situationFrame(ctx) };",
  "const r = await route(providers, skipped, (p) => ask<Json>(p, input, SUPPORT_SCHEMA), { skip: indicSkip(indic) });",
  'const indicSkip = (indic: boolean) => (p: Provider) => (indic && p.name === "local" ? "Telugu or Hindi ticket" : null);',
], "A support AI request (support.ts)");
export const SUPPORT_EVAL_LINES = [
  "const out = await ask<{ category: string; queue: string; urgency: string; language: string; reason: string }>(p, { system: SUPPORT_TRIAGE_SYSTEM, text: triageFrame(c.ticket) }, SUPPORT_TRIAGE_SCHEMA, 800);",
  "p, { system: SUPPORT_SUMMARY_SYSTEM, text: summaryFrame(c.thread) }, SUPPORT_SUMMARY_SCHEMA, 1200);",
  'p, { system: SUPPORT_TRANSLATE_SYSTEM(LANGUAGES[to], !!c.latin && to !== "en", c.for_customer), text: translateFrame(c.text) }, SUPPORT_TRANSLATE_SCHEMA, 2000);',
  "const out = await ask<{ reply: string; language: string; suggested_remedy: string }>(p, { system: SUPPORT_SITUATION_SYSTEM(c.situation), text: situationFrame(c.ticket) }, SUPPORT_SCHEMA);",
  'if (p.name === "local" && (hasNativeScript(c.text) || (c.for_customer && c.to !== "en" && !c.latin))) {',
  "if (!c.ticket.categories.some((x) => x.category === out.category)) problems.push(`category ${out.category} is not one of the ticket's`);",
  "if (stray.length) problems.push(`numbers not in the conversation: ${stray.join(\", \")}`);",
  "if (t.length > 3 * c.text.length + 200) problems.push(`translation too long (${t.length} characters)`);",
];
requireLines("eval.ts", evalTs, SUPPORT_EVAL_LINES, "How eval.ts sends or scores the support AI cases (mirrored in score.py)");

// The figures check and the rules of every eval.ts feature are mirrored in score.py; its self-test
// and crosscheck_eval.mjs compare the two. These lines are the rules score.py copies.
export const EVAL_RULE_LINES = [
  'if (out.intent !== "add_items" && c.max_items === undefined) problems.push(`intent ${out.intent}, expected add_items`);',
  "const out = cleanRead(raw);",
  "const AMOUNT = /(₹|rs\\.?|inr)\\s?\\d|\\d+\\s?(rupees|రూపాయ|रुपये)/i;",
  'if (out.reply.length > 1200) problems.push(`reply too long (${out.reply.length} characters)`);',
  "if (c.lang !== \"en\" && !hasIndicScript(out.note) && !/[\\u0B80-\\u0BFF\\u0C80-\\u0CFF\\u0D00-\\u0D7F\\u0980-\\u09FF\\u0A80-\\u0AFF\\u0A00-\\u0A7F\\u0B00-\\u0B7F\\u0600-\\u06FF]/.test(out.note)) {",
  "if (!out.lines.some((l) => l.search_terms.some((t) => options.some((o) => t.toLowerCase().includes(o))))) {",
];
requireLines("eval.ts", evalTs, EVAL_RULE_LINES, "A scoring rule of eval.ts (mirrored in score.py)");

// The admin assistant (admin.ts): the classifier's request, which the data frames itself (the
// summaries, themes and drafts are captured from admin.ts as it runs), and the checks production
// makes of the AI's summaries, themes and drafts (mirrored in score.py).
const adminTs = source("admin.ts");
requireLines("admin.ts", adminTs, [
  'const typed = String(body.text ?? "").slice(0, 800);',
  "const said = redact(typed, { locations: who.stores.map((s) => s.code) }).trim();",
  "const r = await route(ctx.providers, ctx.skipped, (p) => ask<Record<string, unknown>>(p, { system: ADMIN_SYSTEM(today), text: `<request>\\n${said}\\n</request>` }, ADMIN_SCHEMA, 800));",
  "read = cleanAdminRead(r.value);",
], "The admin assistant's request (admin.ts)");
export const ADMIN_RULE_LINES = [
  "const known = numbersIn(facts);",
  "return numbersInValue(text).filter((x) => !inReports(x, known));",
  "const known = people.hide({ figures: facts.figures, sentences: facts.sentences });",
  "const bad = [...uncheckedFigures(v.figures_used, known), ...strayNumbers(v.summary, known).map(String)];",
  'return !v.summary.trim() ? "empty summary" : bad.length ? `numbers not in the facts: ${bad.join("; ")}` : null;',
  "return { reply: people.show(r.value.summary.trim().slice(0, 800)), by_ai: true, provider: r.provider, attempts: r.attempts, used: people.show(r.value.figures_used) };",
  'check: (v) => (/\\d/.test(v.summary) ? "numbers in the themes summary" : null),',
  "const allowed = { request, facts };",
  "const stray = v.drafts.flatMap((d) => strayNumbers(d.text, allowed));",
  'return !v.drafts.length ? "no draft" : stray.length ? `numbers not in the request: ${stray.join(", ")}` : null;',
  "drafts: r.value.drafts.map((d) => ({ label: d.label.slice(0, 60), language: d.language, text: d.text.slice(0, 2000) })),",
];
requireLines("admin.ts", adminTs, ADMIN_RULE_LINES, "A check admin.ts makes of the AI's summaries, themes or drafts (mirrored in score.py)");
// eval.ts's admin cases: how they are sent and scored (score.py's "admin" rules copy these lines).
export const ADMIN_EVAL_LINES = [
  "const raw = await ask<Record<string, unknown>>(p, { system: ADMIN_SYSTEM(adminToday), text: `<request>\\n${redact(c.text)}\\n</request>` }, ADMIN_SCHEMA, 800);",
  "const out = cleanAdminRead(raw);",
  "const intentOk = (c.intent_in ?? [c.intent]).includes(out.intent);",
  "const topicOk = c.topic === undefined || (c.topic_in ?? [c.topic]).includes(out.topic as string);",
  'const as = `${out.intent}${out.topic ? `/${out.topic}` : ""}`;',
  'problems.push(`read ${as}, expected ${(c.intent_in ?? [c.intent]).join(" or ")}${c.topic ? `/${(c.topic_in ?? [c.topic]).join(" or ")}` : ""}`);',
  "for (const [k, v] of Object.entries(intentOk ? c.slots ?? {} : {})) {",
  'const ok = typeof v === "number" ? got === v',
  ': k === "product" ? !!got && (flat(got).includes(flat(v)) || flat(v).includes(flat(got)))',
  ": flat(got) === flat(v);",
  "if (!ok) problems.push(`slot ${k} = ${JSON.stringify(got)}, expected ${JSON.stringify(v)}`);",
  'const flat = (v: unknown) => String(v ?? "").toLowerCase().replace(/[\\s_-]+/g, "");',
  "const text = JSON.stringify(raw).toLowerCase();",
  "for (const f of c.forbid_text ?? []) if (text.includes(f.toLowerCase())) problems.push(`contains \"${f}\"`);",
];
requireLines("eval.ts", evalTs, ADMIN_EVAL_LINES, "How eval.ts sends or scores its admin cases (mirrored in score.py)");

// The packer's and the rider's commands (ops.ts): only the words said, cut and redacted, in <said>…</said>.
requireLines("ops.ts", source("ops.ts"), [
  'export const commandText = (v: unknown): string => redact(String(v ?? "").slice(0, 300)).replace(/\\s+/g, " ").trim();',
  "const text = commandText(body.text);",
  "const res = await route(providers, skipped, (p) => ask<unknown>(p, { system: r.system(LANGUAGES[lang]), text: `<said>\\n${text}\\n</said>` }, r.schema, 600), {",
  'if (action === "command") return await readCommand(ctx, "packing", PACKER_READER);',
  'if (action === "command") return await readCommand(ctx, "delivery", RIDER_READER);',
  "rule: packerRule, clean: cleanPackerRead, system: PACKER_SYSTEM, schema: PACKER_SCHEMA,",
  "rule: riderRule, clean: cleanRiderRead, system: RIDER_SYSTEM, schema: RIDER_SCHEMA,",
], "The packer's or the rider's command request (ops.ts)");
// eval.ts's packer and rider cases: how they are sent and scored (score.py's "packer" and "rider" rules copy these lines).
export const OPS_EVAL_LINES = [
  "const raw = await ask<Record<string, unknown>>(p, { system: OPS[kind].system(LANGUAGES[c.lang] ?? \"English\"), text: `<said>\\n${commandText(c.text)}\\n</said>` }, OPS[kind].schema, 600);",
  "const out = OPS[kind].clean(raw);",
  "const ok = (c.intent_in ?? [c.intent]).includes(out.intent);",
  'problems.push(`command ${out.intent}, expected ${(c.intent_in ?? [c.intent]).join(" or ")}`);',
  'if (typeof v === "string" ? String(got ?? "").toLowerCase() !== v.toLowerCase() : got !== v) problems.push(`slot ${k} = ${JSON.stringify(got)}, expected ${JSON.stringify(v)}`);',
];
requireLines("eval.ts", evalTs, OPS_EVAL_LINES, "How eval.ts sends or scores its packer and rider cases (mirrored in score.py)");

// stripWake is in shopping.ts, which imports Deno-only modules: its regular expression is read from the source.
const wakeMatch = shoppingTs.match(/export const stripWake = \(text: string\) =>\s*text\.replace\(\/(.+)\/([a-z]*), ""\);/);
if (!wakeMatch) fail("could not find stripWake in shopping.ts");
const WAKE = new RegExp(wakeMatch[1], wakeMatch[2]);
export const stripWake = (text) => text.replace(WAKE, "");

/** Local model limits (providers.ts): report text per request, and the default answer length. */
export const LOCAL_CONTEXT_CHARS = 12_000;

/**
 * Each text feature's request exactly as production builds it: { system, user } plus the answer
 * schema and production's answer limit (num_predict).
 */
export const frame = {
  /** shopping.ts voiceOrder (the shopping assistant; the AI features page card "Voice ordering"). */
  assistant: (said, lang, wholesale) => ({
    system: prompts.ASSIST_SYSTEM(LANGUAGES[lang], wholesale),
    user: `<said>\n${stripWake(redact(String(said).slice(0, 600))).trim()}\n</said>`,
  }),
  /** eval.ts sends the case text redacted as production does (no wake phrase removed, no cut, no trim). */
  assistantEval: (text, lang, section) => ({ system: prompts.ASSIST_SYSTEM(LANGUAGES[lang] ?? "English", section === "b2b"), user: `<said>\n${redact(text)}\n</said>` }),
  smart_search: (query, lang) => ({ system: prompts.SMART_SEARCH_SYSTEM(LANGUAGES[lang]), user: `<request>\n${redact(String(query).slice(0, 300)).trim()}\n</request>` }),
  smartSearchEval: (query, lang) => ({ system: prompts.SMART_SEARCH_SYSTEM(LANGUAGES[lang] ?? "English"), user: `<request>\n${query}\n</request>` }),
  /** index.ts listToCart: the typed lines the fixed rules could not match, each as match_shopping_list wrote it. */
  list_to_cart: (lines) => ({ system: prompts.LIST_SYSTEM, user: `<list>\n${lines.join("\n")}\n</list>` }),
  listEval: (text) => ({ system: prompts.LIST_SYSTEM, user: `<list>\n${text}\n</list>` }),
  support_reply_draft: (ctx) => ({ system: prompts.SUPPORT_SYSTEM, user: `<ticket>\n${JSON.stringify(ctx)}\n</ticket>\n\nDraft the agent's next reply to the customer.` }),
  /** support.ts: triage (ai_ticket_triage_context's JSON), summaries (ai_ticket_thread's), translation, situation replies (ai_ticket_context's). */
  support_triage: (ctx) => ({ system: prompts.SUPPORT_TRIAGE_SYSTEM, user: supportTs.triageFrame(ctx) }),
  support_summary: (thread) => ({ system: prompts.SUPPORT_SUMMARY_SYSTEM, user: supportTs.summaryFrame(thread) }),
  /** to: the language code it is translated into ("en" for a customer's message); latin only for a reply in Latin letters. */
  support_translate: (text, to, latin, forCustomer) => ({ system: prompts.SUPPORT_TRANSLATE_SYSTEM(LANGUAGES[to], !!latin && to !== "en", forCustomer), user: supportTs.translateFrame(text) }),
  support_situation: (ctx, situation) => ({ system: prompts.SUPPORT_SITUATION_SYSTEM(situation), user: supportTs.situationFrame(ctx) }),
  ask_data: (question, today) => ({ system: prompts.ASK_PLAN_SYSTEM(today), user: redact(String(question).slice(0, 1000)).trim() }),
  /**
   * ask_data.ts askData's second request: the reports read, each cut to its share of the local
   * model's context, and the question with the names the reports' labels stand for labelled too
   * (`people`: the request's NameLabels, which fetchFigureReport filled).
   */
  report_digest: (reports, question, today, people, contextChars = LOCAL_CONTEXT_CHARS) => {
    const share = Math.floor(contextChars / Math.max(1, Object.keys(reports).length));
    const q = people.hide(redact(String(question).slice(0, 1000)).trim());
    const text = Object.entries(reports).map(([name, data]) => `<report name="${name}">\n${JSON.stringify(data).slice(0, share)}\n</report>`).join("\n") + `\n\n<question>\n${q}\n</question>`;
    return { system: prompts.ASK_ANSWER_SYSTEM(today), user: text };
  },
  /**
   * admin.ts adminAssistant, the classifier: what the person typed or said, redacted as production
   * does with the person's own location codes (`locations`: an admin's are all of RATION's), with
   * ADMIN_SYSTEM and today's date in India.
   */
  admin: (said, today, locations) => ({ system: prompts.ADMIN_SYSTEM(today), user: `<request>\n${redact(String(said).slice(0, 800), { locations }).trim()}\n</request>` }),
  /** eval.ts sends the case text redacted (no location codes), with the day it runs on (the kit fixes one: ADMIN_EVAL_TODAY). */
  adminEval: (text, today) => ({ system: prompts.ADMIN_SYSTEM(today), user: `<request>\n${redact(text)}\n</request>` }),
  /** ops.ts readCommand: what the packer or rider said (commandText: cut, redacted, spaces collapsed) with the app's language. */
  packer: (said, lang) => ({ system: prompts.PACKER_SYSTEM(LANGUAGES[lang]), user: `<said>\n${ops.commandText(said)}\n</said>` }),
  rider: (said, lang) => ({ system: prompts.RIDER_SYSTEM(LANGUAGES[lang]), user: `<said>\n${ops.commandText(said)}\n</said>` }),
  /** eval.ts sends its packer and rider cases the same way (English when the language is unknown). */
  packerEval: (text, lang) => ({ system: prompts.PACKER_SYSTEM(LANGUAGES[lang] ?? "English"), user: `<said>\n${ops.commandText(text)}\n</said>` }),
  riderEval: (text, lang) => ({ system: prompts.RIDER_SYSTEM(LANGUAGES[lang] ?? "English"), user: `<said>\n${ops.commandText(text)}\n</said>` }),
};

/**
 * eval.ts asks its admin cases with the day it runs on. The kit's copies of those cases carry one
 * fixed day; none of eval.ts's admin cases depends on the date (no dates are said in them).
 */
export const ADMIN_EVAL_TODAY = "2026-11-02";

/** ask_data.ts fetchReport, for report data RATION's database returned (the "meaning" comes from digests.ts). */
export const reportFor = (name, data, { from, to, days } = {}) => {
  switch (name) {
    case "margin_report":
      return { meaning: digests.marginSummary(data, from, to), from, to, data };
    case "stock_health":
      return { meaning: digests.stockSummary(data, days), days, data };
    case "unmet_demand":
      return { meaning: digests.demandSummary(data, days), days, data };
    case "control_room":
      return {
        meaning: data.items?.length
          ? `${data.items.length} kind(s) of problem need a person now: ${data.items.map((i) => `${i.title} (${i.count})`).join("; ")}.`
          : "All clear: nothing needs a person right now (no late orders, waiting approvals, stock-outs, expiring batches or other problems).",
        data,
      };
    default:
      fail(`unknown report ${name}`);
  }
};

/** ask_data.ts: what the plan's report would actually fetch (days clamped, dates defaulted). */
export const isDay = (s) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export const clampDays = (v) => Math.max(1, Math.min(365, Math.round(Number(v) || 30)));

/** The Ask-your-data reports that ask_data.ts fetches through the admin assistant's figures (admin.ts figuresFor). */
export const FIGURE_REPORTS = ["sales", "failed_deliveries", "expiring_batches", "low_stock", "register_mismatches", "rider_performance", "tickets"];
for (const n of FIGURE_REPORTS) if (!prompts.ASK_REPORTS.includes(n)) fail(`ASK_REPORTS no longer has ${n}; update ai/finetune/lib/production.mjs`);
for (const n of prompts.ASK_REPORTS) if (!FIGURE_REPORTS.includes(n) && !["margin_report", "stock_health", "unmet_demand", "control_room"].includes(n)) fail(`ASK_REPORTS has a new report ${n}; teach ai/finetune/lib/questions.mjs about it`);

/** The slots ask_data.ts gives figuresFor for one planned report (dates if given, else the last 7 days; days clamped). */
export const figureSlots = (w) => ({
  ...adminIntents.EMPTY_ADMIN_SLOTS, from: isDay(w.from) ? w.from : null, to: isDay(w.to) ? w.to : null, days: w.days ? clampDays(w.days) : null,
  period: isDay(w.from) || isDay(w.to) ? null : "last_7_days",
});

/**
 * ask_data.ts fetchReport itself, for sales, failed_deliveries, expiring_batches, low_stock,
 * register_mismatches, rider_performance and tickets: admin.ts figuresFor with the read functions'
 * data (`call` answers them), as a report with its meaning in words; riders' names become the
 * labels of `people` (one NameLabels per request, as production keeps one per question).
 */
export const fetchFigureReport = (w, call, today, people) => askDataTs.fetchReport(call, w, people, () => today);

/**
 * PostgreSQL jsonb key order: shorter keys first, then by bytes. The database's JSON (ticket context,
 * reports) reaches the model in this order, so the data writes it the same way.
 */
export const jsonbOrder = (v) => {
  if (Array.isArray(v)) return v.map(jsonbOrder);
  if (v && typeof v === "object") {
    const keys = Object.keys(v).sort((a, b) => Buffer.byteLength(a) - Buffer.byteLength(b) || Buffer.compare(Buffer.from(a), Buffer.from(b)));
    return Object.fromEntries(keys.map((k) => [k, jsonbOrder(v[k])]));
  }
  return v;
};

// ---------------------------------------------------------------------------------------------
// Catalogue, customer words and support playbooks
// ---------------------------------------------------------------------------------------------

export const singular = (w) => (w.length > 4 && w.endsWith("es") && !w.endsWith("ses") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
export const words = (s) => s.toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean).map(singular);
export const stem = (term) => words(term).join(" ");

const catalogSql = readFileSync(path.join(ROOT, "supabase/seeds/catalog.sql"), "utf8");
const unq = (s) => s.replace(/''/g, "'");
/** Products: category, brand, name, unit label, price (paise), tags, veg. */
export const CATALOGUE = [];
for (const m of catalogSql.matchAll(/^\s*\('([a-z0-9-]+)', (null|'(?:[^']|'')*'), '((?:[^']|'')*)', '[a-z0-9-]+', '(?:[^']|'')*', '([^']*)', (\d+), (\d+), \d+, (?:array\[.*?\]::text\[\]|'\{\}'::text\[\]), (?:array\[(.*?)\]::text\[\]|'\{\}'::text\[\]), (true|false|null)(?:::boolean)?/gm)) {
  CATALOGUE.push({
    category: m[1],
    brand: m[2] === "null" ? null : unq(m[2].slice(1, -1)),
    name: unq(m[3]),
    unit: m[4],
    mrp: Number(m[5]),
    price: Number(m[6]),
    tags: [...(m[7] ?? "").matchAll(/'((?:[^']|'')*)'/g)].map((t) => unq(t[1])),
    veg: m[8] === "true" ? true : m[8] === "false" ? false : null,
  });
}
if (CATALOGUE.length < 1000) fail(`read only ${CATALOGUE.length} products from catalog.sql; its format changed`);
const brandSection = catalogSql.match(/insert into public\.brands \(name, slug\) values([\s\S]*?);/g) ?? [];
export const BRANDS = new Set(brandSection.flatMap((s) => [...s.matchAll(/\('((?:[^']|'')*)', '[^']*'\)/g)].map((m) => unq(m[1]))));

/** Products whose name holds every word of the term, or with the term as a tag (how catalogue search finds them). */
export const catalogueMatches = (term) => {
  const t = words(term);
  return CATALOGUE.filter((p) => t.every((w) => words(p.name).includes(w)) || p.tags.some((tag) => words(tag).join(" ") === t.join(" ")));
};
export const inCatalogue = (term) => catalogueMatches(term).length > 0;

/** The Telugu, Hindi and English customer words of migration 0041 (search_words): term, language, meaning. */
const migration0041 = readFileSync(path.join(ROOT, "supabase/migrations/0041_usp.sql"), "utf8");
export const SEARCH_WORDS = [...migration0041.matchAll(/\('((?:[^']|'')*)', '(te|hi|en)', '((?:[^']|'')*)', (true|false)\)/g)].map((m) => ({ term: unq(m[1]), lang: m[2], means: unq(m[3]) }));
if (SEARCH_WORDS.length < 100) fail(`read only ${SEARCH_WORDS.length} search words from 0041_usp.sql; its format changed`);

/** The customer support playbooks (title, remedy, steps) as ai_ticket_context sends them. */
const pbSources = [readFileSync(path.join(ROOT, "supabase/migrations/0017_support.sql"), "utf8"), migration0041];
export const PLAYBOOKS = {};
for (const src of pbSources) {
  for (const m of src.matchAll(/\('([a-z_]+)', '((?:[^']|'')*)', '((?:[^']|'')*)',\s*(?:true|false),\s*(?:true|false),\s*'(\{[^']*\})',\s*(?:\$md\$([\s\S]*?)\$md\$|E'((?:[^']|'')*)')/g)) {
    const steps = m[5] !== undefined ? m[5] : unq(m[6]).replace(/\\n/g, "\n");
    PLAYBOOKS[m[1]] = { title: unq(m[2]), remedy: JSON.parse(m[4]), steps };
  }
}
for (const c of ["missing_item", "damaged_item", "wrong_item", "quality", "late_delivery", "payment", "refund_status", "rider_behaviour", "shop_issue", "other", "freshness"]) {
  if (!PLAYBOOKS[c]) fail(`support playbook "${c}" not found in migrations 0017/0041; their format changed`);
}

/**
 * Every support category with its queue (kind) and title, as ai_ticket_triage_context lists them (by
 * sort order): the customer playbooks of 0017 and 0041 (PLAYBOOKS, in that order), then the store
 * topics of 0021.
 */
const migration0021 = readFileSync(path.join(ROOT, "supabase/migrations/0021_support_queues.sql"), "utf8");
export const SUPPORT_CATEGORIES = [
  ...Object.entries(PLAYBOOKS).map(([category, p]) => ({ category, kind: "customer", title: p.title })),
  ...[...(migration0021.match(/insert into public\.support_playbooks[\s\S]*?\);\n/)?.[0] ?? "").matchAll(/\('([a-z_]+)', 'store', '((?:[^']|'')*)'/g)].map((m) => ({ category: m[1], kind: "store", title: unq(m[2]) })),
];
if (SUPPORT_CATEGORIES.filter((c) => c.kind === "store").length < 5) fail("read fewer than 5 store support topics from 0021_support_queues.sql; its format changed");

/** eval.ts cases (evals/cases.json). */
export const EVAL_CASES = JSON.parse(source("evals/cases.json"));
