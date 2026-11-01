/**
 * POST /ai-assist  Body: { feature, ... } or { action: "status" }
 *
 * The AI features, under the company rule (CLAUDE.md): AI recommends and serves; people decide.
 * Every AI answer here is a suggestion, stored in ai_recommendations and shown labelled as AI with
 * Accept / Edit / Reject. Nothing here changes an order, stock, a price, a payment or a person:
 * accepting goes through the normal action a person takes (the agent sends the reply, the customer
 * adds to their cart, the admin records the goods received).
 *
 * The function holds no service key. It calls the database with the asking person's token and the
 * header "x-ration-service: ai", which runs the request as the database role ai_service: it can
 * read only the context functions it needs and write only ai_record_recommendation (migration 0040).
 *
 *   { feature: "support_reply_draft", ticket_id }
 *   { feature: "list_to_cart", store_id, text?, image?: { media_type, data }, assistant?: true }
 *   { feature: "bill_reader", purchase_order_id, image: { media_type, data } }
 *   { feature: "ask_data", question }
 *   { feature: "voice_order", store_id, text, lang?, section? }     the shopping assistant: intent + slots (intents.ts, shopping.ts)
 *   { feature: "smart_search", store_id, query, lang? }
 *   { feature: "photo_search", store_id, image, lang? }
 *   { feature: "admin_assistant", text?, image?, document?, purchase_order_id?, supplier? }   the Business Console's assistant (admin.ts):
 *     intent + topic + slots by the AI; answers, drafts and suggestions from RATION's read functions. Suggestions with their own
 *     owner and budget are recorded under admin_reorder, admin_pricing, admin_documents or bill_reader.
 *
 * Each feature has a mode in the AI feature register (off / admins only / on), a monthly budget, a
 * daily allowance per person, and a route: the providers it tries in order (providers.ts). Photos
 * themselves are not stored here: supplier bill photos are kept by the console with the purchase
 * order, and customers' list photos only if they send them to the store as a photo order.
 *
 * Secrets: GEMINI_API_KEY, OLLAMA_URL (and OLLAMA_IMAGES=on to let the local model read photos),
 * ANTHROPIC_API_KEY; GEMINI_PRICES="in,out" (US$ per million tokens) once on a paid Gemini key.
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { requireUser } from "../_shared/supabase.ts";
import { adminAssistant, figuresFor } from "./admin.ts";
import { EMPTY_ADMIN_SLOTS } from "./admin_intents.ts";
import { demandSummary, marginSummary, stockSummary } from "./digests.ts";
import { uncheckedFigures } from "./figures.ts";
import {
  ask,
  type Attempt,
  buildProviders,
  GeminiProvider,
  LocalProvider,
  NoProviderAnswered,
  type Provider,
  route,
  type RouteConfig,
} from "./providers.ts";
import {
  ASK_ANSWER_SCHEMA,
  ASK_ANSWER_SYSTEM,
  ASK_PLAN_SCHEMA,
  ASK_PLAN_SYSTEM,
  BILL_SCHEMA,
  BILL_SYSTEM,
  LIST_SCHEMA,
  LIST_SYSTEM,
  SUPPORT_SCHEMA,
  SUPPORT_SYSTEM,
} from "./prompts.ts";
import { listToOrder, type Outcome, photoSearch, readImage, smartSearch, voiceOrder } from "./shopping.ts";
import { hasIndicScript, type Json, redact } from "./util.ts";

const SERVICE_VERSION = "ai-assist 5";

type Feature = "support_reply_draft" | "list_to_cart" | "bill_reader" | "ask_data" | "voice_order" | "smart_search" | "photo_search" | "admin_assistant";
type Begin = (feature: string) => Promise<{ providers: Provider[]; skipped: Attempt[] }>;
type Ctx = { db: SupabaseClient; providers: Provider[]; skipped: Attempt[]; body: Json; begin: Begin };

/** Database client acting as the asking person, switched to the ai_service role. */
const aiDatabase = (token: string): SupabaseClient =>
  createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    global: { headers: { Authorization: `Bearer ${token}`, "x-ration-service": "ai" } },
    auth: { persistSession: false },
  });

const rpc = async <T>(db: SupabaseClient, fn: string, args: Json = {}): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
};

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------------------------
// Support reply drafts: the local model for English tickets, Gemini (or Claude) for Telugu and Hindi
// ---------------------------------------------------------------------------------------------

const supportReplyDraft = async ({ db, providers, skipped, body }: Ctx): Promise<Outcome> => {
  const ticketId = String(body.ticket_id ?? "");
  if (!ticketId) throw new HttpError(400, "BAD_REQUEST");
  const ctx = await rpc<Json & { ticket_number: string; messages: { text: string }[] }>(db, "ai_ticket_context", { p_ticket_id: ticketId });
  const indic = ctx.messages.some((m) => hasIndicScript(m.text ?? ""));
  const input = { system: SUPPORT_SYSTEM, text: `<ticket>\n${JSON.stringify(ctx)}\n</ticket>\n\nDraft the agent's next reply to the customer.` };
  const r = await route(providers, skipped, (p) => ask<Json>(p, input, SUPPORT_SCHEMA), {
    skip: (p) => (indic && p.name === "local" ? "Telugu or Hindi ticket" : null),
  });
  return {
    subjectType: "ticket",
    subjectId: ticketId,
    inputSummary: { ticket_number: ctx.ticket_number, messages: ctx.messages.length },
    output: r.value,
    provider: r.provider,
    attempts: r.attempts,
  };
};

// ---------------------------------------------------------------------------------------------
// Shopping list to cart: fixed rules first, AI only for lines they could not match; photos need a
// provider that reads images
// ---------------------------------------------------------------------------------------------

type ListLine = { as_written: string; quantity: number | null; unit: string | null; search_terms: string[] };
type MatchedLine = ListLine & { packs: number; candidates: Json[]; ai?: boolean };
type Candidates = { term: string; candidates: Json[] }[];

const packsFor = (l: ListLine) => (l.unit === null && l.quantity !== null && Number.isInteger(l.quantity) && l.quantity > 0 ? Math.min(l.quantity, 20) : 1);

/** Catalogue search (not AI) for lines the AI read: the first search term, then the second for lines with no match. */
const findCandidates = async (db: SupabaseClient, storeId: string, lines: ListLine[]): Promise<MatchedLine[]> => {
  if (!lines.length) return [];
  const first = await rpc<Candidates>(db, "ai_catalog_candidates", { p_store_id: storeId, p_terms: lines.map((l) => l.search_terms[0] ?? l.as_written) });
  const retry = lines.map((l, i) => (first[i]?.candidates.length === 0 && l.search_terms[1] ? i : -1)).filter((i) => i >= 0);
  if (retry.length) {
    const second = await rpc<Candidates>(db, "ai_catalog_candidates", { p_store_id: storeId, p_terms: retry.map((i) => lines[i].search_terms[1]) });
    retry.forEach((lineIndex, k) => (first[lineIndex] = second[k]));
  }
  return lines.map((l, i) => ({ ...l, packs: packsFor(l), candidates: first[i]?.candidates ?? [], ai: true }));
};

const listToCart = async ({ db, providers, skipped, body }: Ctx): Promise<Outcome> => {
  const storeId = String(body.store_id ?? "");
  const text = redact(String(body.text ?? "").slice(0, 3000)).trim();
  const image = readImage(body.image);
  if (!storeId || (!text && !image)) throw new HttpError(400, "BAD_REQUEST");

  if (image) {
    const input = { system: LIST_SYSTEM, text: "The shopping list is in the photo.", image };
    const r = await route(providers, skipped, (p) => ask<{ lines: ListLine[]; unreadable: string[] }>(p, input, LIST_SCHEMA), { needsImage: true });
    if (body.assistant === true) {
      // The shopping assistant: matched like a voice order (packs, which one, the customer's usual).
      const output = await listToOrder((fn, args) => rpc(db, fn, args), storeId, r.value);
      return { subjectType: "cart", subjectId: storeId, inputSummary: { photo: true, lines: (output.lines as unknown[]).length }, output, provider: r.provider, attempts: r.attempts };
    }
    const lines = await findCandidates(db, storeId, r.value.lines.slice(0, 60));
    return {
      subjectType: "cart",
      subjectId: storeId,
      inputSummary: { photo: true, lines: lines.length },
      output: { lines, unreadable: r.value.unreadable },
      provider: r.provider,
      attempts: r.attempts,
    };
  }

  // Typed: the fixed-rule matcher (search with Telugu/Hindi words) first.
  const rules = await rpc<{ lines: MatchedLine[]; unreadable: string[] }>(db, "match_shopping_list", { p_store_id: storeId, p_text: text });
  const unmatched = rules.lines.filter((l) => l.candidates.length === 0);
  if (!unmatched.length) {
    return { subjectType: "cart", subjectId: storeId, inputSummary: {}, output: rules, provider: null, attempts: [] };
  }
  const input = { system: LIST_SYSTEM, text: `<list>\n${unmatched.map((l) => l.as_written).join("\n")}\n</list>` };
  let r;
  try {
    r = await route(providers, skipped, (p) => ask<{ lines: ListLine[]; unreadable: string[] }>(p, input, LIST_SCHEMA));
  } catch (e) {
    if (!(e instanceof NoProviderAnswered)) throw e;
    // No AI: the customer still gets what the rules matched, and searches for the rest.
    return { subjectType: "cart", subjectId: storeId, inputSummary: {}, output: { ...rules, ai_unavailable: true }, provider: null, attempts: e.attempts };
  }
  const aiLines = await findCandidates(db, storeId, r.value.lines.slice(0, 60));
  const firstUnmatched = rules.lines.findIndex((l) => l.candidates.length === 0);
  const kept = rules.lines.filter((l) => l.candidates.length > 0);
  const lines = [...kept.slice(0, firstUnmatched), ...aiLines, ...kept.slice(firstUnmatched)];
  return {
    subjectType: "cart",
    subjectId: storeId,
    inputSummary: { characters: text.length, lines: lines.length, ai_lines: aiLines.length },
    output: { lines, unreadable: r.value.unreadable },
    provider: r.provider,
    attempts: r.attempts,
  };
};

// ---------------------------------------------------------------------------------------------
// Supplier bill reader (photos)
// ---------------------------------------------------------------------------------------------

type BillLine = { line_id: string | null; quantity: number | null; unit_price_paise: number | null; expiry: string | null } & Json;
type Bill = { bill_number: string | null; bill_date: string | null; lines: BillLine[]; notes: string | null };

const billReader = async ({ db, providers, skipped, body }: Ctx): Promise<Outcome> => {
  const poId = String(body.purchase_order_id ?? "");
  const image = readImage(body.image);
  if (!poId || !image) throw new HttpError(400, "BAD_REQUEST");
  const po = await rpc<{ po_number: string; lines: { line_id: string }[] } | null>(db, "ai_po_context", { p_id: poId });
  if (!po) throw new HttpError(404, "NOT_FOUND");
  const input = { system: BILL_SYSTEM, text: `<purchase_order>\n${JSON.stringify(po)}\n</purchase_order>\n\nRead the bill in the photo.`, image };
  const r = await route(providers, skipped, (p) => ask<Bill>(p, input, BILL_SCHEMA), { needsImage: true });
  const read = r.value;
  const known = new Set(po.lines.map((l) => l.line_id));
  const isDate = (s: string | null) => s !== null && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
  return {
    subjectType: "purchase_order",
    subjectId: poId,
    inputSummary: { po_number: po.po_number, photo_bytes: Math.round((image.data.length * 3) / 4) },
    output: {
      ...read,
      lines: read.lines.map((l) => ({
        ...l,
        line_id: l.line_id && known.has(l.line_id) ? l.line_id : null,
        quantity: l.quantity !== null && l.quantity >= 0 ? l.quantity : null,
        unit_price_paise: l.unit_price_paise !== null && l.unit_price_paise > 0 ? l.unit_price_paise : null,
        expiry: isDate(l.expiry) ? l.expiry : null,
      })),
    },
    provider: r.provider,
    attempts: r.attempts,
  };
};

// ---------------------------------------------------------------------------------------------
// Ask your data: choose reports, fetch them (read-only), answer; every figure is checked
// ---------------------------------------------------------------------------------------------

type Plan = { reports: { name: string; from: string | null; to: string | null; days: number | null }[] };
type Answer = { answer: string; figures: { label: string; value: string; report: string }[]; reports_used: string[]; caveats: string | null };

const clampDays = (v: unknown) => Math.max(1, Math.min(365, Math.round(Number(v) || 30)));
const isDay = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

const fetchReport = async (db: SupabaseClient, r: Plan["reports"][number]): Promise<unknown> => {
  switch (r.name) {
    case "margin_report": {
      const to = isDay(r.to) ? r.to! : today();
      const from = isDay(r.from) ? r.from! : new Date(Date.parse(to) - 29 * 86400_000).toISOString().slice(0, 10);
      const data = await rpc<Json>(db, "admin_margin_report", { p_from: from, p_to: to });
      return { meaning: marginSummary(data, from, to), from, to, data };
    }
    case "stock_health": {
      const days = clampDays(r.days);
      const data = await rpc<Json>(db, "admin_stock_health", { p_days: days });
      return { meaning: stockSummary(data, days), days, data };
    }
    case "unmet_demand": {
      const days = clampDays(r.days);
      const data = await rpc<Json>(db, "admin_unmet_demand", { p_days: days });
      return { meaning: demandSummary(data, days), days, data };
    }
    case "control_room": {
      // Said in words, so small models do not read an empty list as "no information".
      const data = await rpc<{ items?: { title: string; count: number }[] }>(db, "admin_control_room");
      return {
        meaning: data.items?.length
          ? `${data.items.length} kind(s) of problem need a person now: ${data.items.map((i) => `${i.title} (${i.count})`).join("; ")}.`
          : "All clear: nothing needs a person right now (no late orders, waiting approvals, stock-outs, expiring batches or other problems).",
        data,
      };
    }
    case "sales":
    case "failed_deliveries":
    case "expiring_batches":
    case "low_stock":
    case "register_mismatches":
    case "rider_performance":
    case "tickets": {
      // The admin assistant's figures (admin.ts), as a report with its meaning in words.
      const slots = { ...EMPTY_ADMIN_SLOTS, from: isDay(r.from) ? r.from : null, to: isDay(r.to) ? r.to : null, days: r.days ? clampDays(r.days) : null,
                      period: isDay(r.from) || isDay(r.to) ? null : ("last_7_days" as const) };
      const { facts } = await figuresFor((fn, args) => rpc(db, fn, args), r.name, { intent: "ask_data", topic: r.name, slots, unclear: [] }, null, today());
      return { meaning: facts.sentences.join(" "), figures: facts.figures, tables: facts.tables.map((t) => ({ ...t, rows: t.rows.slice(0, 30) })) };
    }
    default:
      return null;
  }
};

const askData = async ({ db, providers, skipped, body }: Ctx): Promise<Outcome> => {
  const question = redact(String(body.question ?? "").slice(0, 1000)).trim();
  if (!question) throw new HttpError(400, "BAD_REQUEST");
  const fetched = new Map<string, unknown>();

  const r = await route(
    providers,
    skipped,
    async (p) => {
      const plan = await ask<Plan>(p, { system: ASK_PLAN_SYSTEM(today()), text: question }, ASK_PLAN_SCHEMA, 1500);
      const wanted = plan.reports.slice(0, 3).length ? plan.reports.slice(0, 3) : [{ name: "control_room", from: null, to: null, days: null }];
      const reports: Record<string, unknown> = {};
      for (const w of wanted) {
        const key = JSON.stringify(w);
        if (!fetched.has(key)) fetched.set(key, await fetchReport(db, w));
        reports[w.name] = fetched.get(key);
      }
      // Small models get a shorter extract of each report.
      const share = Math.floor(p.contextChars / Math.max(1, Object.keys(reports).length));
      const text = Object.entries(reports).map(([name, data]) => `<report name="${name}">\n${JSON.stringify(data).slice(0, share)}\n</report>`).join("\n")
        + `\n\n<question>\n${question}\n</question>`;
      const answer = await ask<Answer>(p, { system: ASK_ANSWER_SYSTEM(today()), text }, ASK_ANSWER_SCHEMA, 3000);
      return { answer, reports };
    },
    {
      check: ({ answer, reports }) => {
        const unchecked = uncheckedFigures(answer.figures, reports);
        return unchecked.length ? `figures not found in the reports: ${unchecked.join("; ")}` : null;
      },
    },
  );
  const unchecked = r.problem ? uncheckedFigures(r.value.answer.figures, r.value.reports) : [];
  const output: Json = {
    ...r.value.answer,
    // Only real numbers in the figures table; the reports actually read, for the "Open report" links.
    figures: r.value.answer.figures.filter((f) => /\d/.test(f.value)),
    reports_used: Object.keys(r.value.reports),
    checked: unchecked.length === 0,
    unchecked_figures: unchecked,
    caveats: unchecked.length
      ? [r.value.answer.caveats, "Some figures could not be matched to the reports. Check them in the report before using them."].filter(Boolean).join(" ")
      : r.value.answer.caveats,
  };
  return {
    subjectType: "question",
    subjectId: null,
    inputSummary: { question, reports_fetched: Object.keys(r.value.reports) },
    output,
    provider: r.provider,
    attempts: r.attempts,
  };
};

/** The shopping assistant's features read the database through the AI role's functions only. */
const shop = (f: typeof voiceOrder) => ({ db, providers, skipped, body }: Ctx) => f({ call: (fn, args) => rpc(db, fn, args), providers, skipped, body });

const FEATURES: Record<Feature, (ctx: Ctx) => Promise<Outcome>> = {
  support_reply_draft: supportReplyDraft,
  list_to_cart: listToCart,
  bill_reader: billReader,
  ask_data: askData,
  voice_order: shop(voiceOrder),
  smart_search: shop(smartSearch),
  photo_search: shop(photoSearch),
  admin_assistant: ({ db, providers, skipped, body, begin }: Ctx) => adminAssistant({ call: (fn, args) => rpc(db, fn, args), providers, skipped, body, begin, today: today() }),
};

/** Which providers are set up here (for the AI features page). */
const status = async () => {
  const ollama = Deno.env.get("OLLAMA_URL");
  const gemini = Deno.env.get("GEMINI_API_KEY");
  return {
    local: { configured: !!ollama, reads_photos: Deno.env.get("OLLAMA_IMAGES") === "on", ...(ollama ? await LocalProvider.status(ollama) : { reachable: false, models: [] }) },
    gemini: { configured: !!gemini, paid_prices: !!Deno.env.get("GEMINI_PRICES"), models: gemini ? await GeminiProvider.models(gemini) : [] },
    anthropic: { configured: !!Deno.env.get("ANTHROPIC_API_KEY") },
  };
};

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    await requireUser(req);
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const body = (await req.json()) as Json;
    if (body.action === "status") return json(await status());
    const feature = String(body.feature ?? "") as Feature;
    if (!(feature in FEATURES)) throw new HttpError(400, "BAD_REQUEST");

    const db = aiDatabase(token);
    // Mode, budget, allowance and route, and that this request really runs as the AI role.
    const cfg = await rpc<RouteConfig>(db, "ai_begin", { p_feature: feature });
    const { providers, skipped } = buildProviders(cfg, Deno.env);
    // Another feature a request needs (a suggestion with its own switch, budget and route).
    const all = [...providers];
    const begin: Begin = async (other) => {
      const built = buildProviders(await rpc<RouteConfig>(db, "ai_begin", { p_feature: other }), Deno.env);
      all.push(...built.providers);
      return built;
    };
    const started = Date.now();
    const used = () => ({
      input: all.reduce((n, p) => n + p.usage.input, 0),
      output: all.reduce((n, p) => n + p.usage.output, 0),
      cost: Math.round(all.reduce((n, p) => n + p.costUsd(), 0) * 1_000_000) / 1_000_000,
    });
    const record = (status: "pending" | "failed", outcome: Partial<Outcome>, error: string | null, attempts: Attempt[]) => {
      const u = used();
      return rpc<string>(db, "ai_record_recommendation", {
        p_feature: outcome.feature ?? feature,
        p_subject_type: outcome.subjectType ?? null,
        p_subject_id: outcome.subjectId ?? null,
        p_input_summary: outcome.inputSummary ?? null,
        p_output: outcome.output ?? null,
        p_model: outcome.provider?.model ?? null,
        p_service_version: SERVICE_VERSION,
        p_status: status,
        p_error: error,
        p_latency_ms: Date.now() - started,
        p_input_tokens: u.input,
        p_output_tokens: u.output,
        p_cost_usd: u.cost,
        p_provider: outcome.provider?.name ?? (outcome.keep ? "rules" : null),
        p_attempts: attempts,
      });
    };

    let outcome: Outcome;
    try {
      outcome = await FEATURES[feature]({ db, providers, skipped, body, begin });
    } catch (e) {
      if (e instanceof NoProviderAnswered) {
        // Spend is recorded even when nothing usable came back, so budgets stay true.
        await record("failed", {}, e.message, e.attempts).catch(() => {});
        throw new HttpError(503, "AI_UNAVAILABLE", "No AI could answer right now. Please do it by hand.");
      }
      if (!(e instanceof HttpError)) await record("failed", {}, e instanceof Error ? e.message : String(e), []).catch(() => {});
      throw e;
    }
    // Fixed rules answered on their own: nothing from AI to record (unless it is a suggestion a person must decide on).
    if (!outcome.provider && !outcome.keep) return json({ recommendation_id: null, feature, provider: "rules", model: null, output: outcome.output });
    const id = await record("pending", outcome, null, outcome.attempts);
    return json({ recommendation_id: id, feature: outcome.feature ?? feature, provider: outcome.provider?.name ?? "rules", model: outcome.provider?.model ?? null, output: outcome.output });
  } catch (e) {
    return errorResponse(e);
  }
});
