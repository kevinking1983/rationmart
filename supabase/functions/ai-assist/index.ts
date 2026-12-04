/**
 * POST /ai-assist  Body: { feature, ... } or { action: "status" }
 *
 * The AI features, under the company rule (CLAUDE.md): AI recommends and serves; people decide.
 * Every AI answer here is a suggestion, stored in ai_recommendations and shown labelled as AI with
 * Accept / Edit / Reject. Nothing here changes an order, stock, a price, a payment or a person:
 * accepting goes through the normal action a person takes (the agent sends the reply, the customer
 * adds to their cart, the admin records the goods received).
 *
 * The function does not call the database with the service key. It calls it with the asking person's
 * token and the header "x-ration-service: ai", which runs the request as the database role
 * ai_service: it can read only the context functions it needs and write only ai_record_recommendation
 * (migration 0040), which also wants the AI functions' key (x-ration-ai-key, 0160).
 *
 *   { feature: "support_reply_draft", ticket_id }
 *   { feature: "list_to_cart", store_id, text?, image?: { media_type, data }, assistant?: true }
 *   { feature: "bill_reader", purchase_order_id, image: { media_type, data } }
 *   { feature: "ask_data", question }                               Ask your data (ask_data.ts)
 *   { feature: "voice_order", store_id, text, lang?, section? }     the shopping assistant: intent + slots (intents.ts, shopping.ts)
 *   { feature: "smart_search", store_id, query, lang? }
 *   { feature: "photo_search", store_id, image, lang? }
 *   { feature: "photo_reading", store_id, image, photo_request_id?, photo_path? }   a list photo read line by line on RATION's computer (vision.ts)
 *   { feature: "photo_reading", action: "fix", store_id, text, lines, photo_request_id? }   Fix with AI chat: the customer's words
 *     change the lines read; RATION's search finds the products; nothing reaches the cart until the customer says yes (photo_fix.ts)
 *   { feature: "lens_search", store_id, image }                     Lens: the closest-looking products at the location (vision.ts)
 *   { feature: "support_triage" | "support_summary" | "support_translate", ... }    support AI for agents (support.ts)
 *   { feature: "support_reply_draft", ticket_id, situation }        a reply draft for a situation the agent picks (support.ts)
 *   { feature: "admin_assistant", text?, image?, document?, purchase_order_id?, supplier? }   the Business Console's assistant (admin.ts):
 *     intent + topic + slots by the AI; answers, drafts and suggestions from RATION's read functions. Suggestions with their own
 *     owner and budget are recorded under admin_reorder, admin_pricing, admin_documents or bill_reader.
 *   { feature: "packer_assistant", action: "command" | "substitutes" | "stock_check", ... }   the packer's assistant (ops.ts)
 *   { feature: "rider_assistant", action: "command", text, lang? }                             the rider's assistant (ops.ts)
 *   { feature: "notify_suggest" }   Console > Notifications: ideas for topics and sentences, each checked and decided by an admin (notify_suggest.ts)
 *   { feature: "market_prices", store_id }   Inventory's Market prices: today's government rates for the store's price area,
 *     matched to its unbranded items per size, as price suggestions an admin decides (market_prices.ts; no AI model)
 *
 * Each feature has a mode in the AI feature register (off / admins only / on), a monthly budget, a
 * daily allowance per person, and a route: the providers it tries in order (providers.ts). Photos
 * themselves are not stored here: supplier bill photos are kept by the console with the purchase
 * order, and customers' list photos only if they send them to the store as a photo order.
 *
 * Secrets: GEMINI_API_KEY, OLLAMA_URL (and OLLAMA_IMAGES=on to let the local model read photos),
 * VISION_URL (RATION's vision service: reading photos, Lens), ANTHROPIC_API_KEY, DATA_GOV_IN_API_KEY (Agmarknet mandi prices); GEMINI_PRICES="in,out" (US$ per million tokens) on a paid Gemini key, or "free" on the free tier (without it the key is not used).
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { aiRecordKey } from "../_shared/serviceKey.ts";
import { requireUser } from "../_shared/supabase.ts";
import { adminAssistant } from "./admin.ts";
import { askData } from "./ask_data.ts";
import { packerAssistant, riderAssistant } from "./ops.ts";
import {
  ask,
  type Attempt,
  buildProviders,
  GeminiProvider,
  geminiPrices,
  LocalProvider,
  NoProviderAnswered,
  type Provider,
  route,
  type RouteConfig,
} from "./providers.ts";
import {
  BILL_SCHEMA,
  BILL_SYSTEM,
  LIST_SCHEMA,
  LIST_SYSTEM,
  SUPPORT_SCHEMA,
  SUPPORT_SYSTEM,
} from "./prompts.ts";
import { findCandidates, type ListLine, type MatchedLine } from "./lists.ts";
import { marketPrices } from "./market_prices.ts";
import { notifySuggest } from "./notify_suggest.ts";
import { photoFix } from "./photo_fix.ts";
import { listToOrder, type Outcome, photoSearch, readImage, smartSearch, voiceOrder } from "./shopping.ts";
import { type ModelInput, supportSituationReply, supportSummary, supportTranslate, supportTriage } from "./support.ts";
import { hasIndicScript, type Json, redact } from "./util.ts";
import { documentText, forProvider, HttpVision, lensSearch, photoReading, visionFromEnv, withDocumentText } from "./vision.ts";
import { timed } from "../_shared/timing.ts";

const SERVICE_VERSION = "ai-assist 6";
/** RATION's own vision service (services/vision), when VISION_URL is set: reading photos and Lens. */
const vision = visionFromEnv(Deno.env);

type Feature = "support_reply_draft" | "list_to_cart" | "bill_reader" | "ask_data" | "voice_order" | "smart_search" | "photo_search" | "admin_assistant"
  | "support_triage" | "support_summary" | "support_translate" | "packer_assistant" | "rider_assistant" | "photo_reading" | "lens_search" | "market_prices"
  | "notify_suggest";
type Begin = (feature: string) => Promise<{ providers: Provider[]; skipped: Attempt[] }>;
type Ctx = { db: SupabaseClient; providers: Provider[]; skipped: Attempt[]; body: Json; begin: Begin };

/**
 * Database client acting as the asking person, switched to the ai_service role. It carries the AI
 * functions' key (build pay, M2): without it the database refuses to record AI work, so a person who
 * sends the AI header themselves cannot write AI records or costs.
 */
const aiDatabase = (token: string, aiKey: string): SupabaseClient =>
  createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    global: { headers: { Authorization: `Bearer ${token}`, "x-ration-service": "ai", "x-ration-ai-key": aiKey } },
    auth: { persistSession: false },
  });

/** Whether the asking person is an admin (their own profile, read with their own login). */
const isAdminLogin = async (token: string, userId: string): Promise<boolean> => {
  const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data } = await db.from("profiles").select("role").eq("id", userId).maybeSingle();
  return (data as { role?: string } | null)?.role === "admin";
};

const rpc = async <T>(db: SupabaseClient, fn: string, args: Json = {}): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
};

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------------------------
// Support reply drafts: the local model for English tickets, Gemini (or Claude) for Telugu and Hindi
// ---------------------------------------------------------------------------------------------

const supportReplyDraft = async ({ db, providers, skipped, body }: Ctx): Promise<Outcome & { modelInput?: ModelInput }> => {
  // A situation the agent picked (missing item, late, damaged...): its own guidance (support.ts).
  if (body.situation !== undefined && body.situation !== null) return supportSituationReply({ call: (fn, args) => rpc(db, fn, args), providers, skipped, body });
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
    modelInput: { prompt: "SUPPORT_SYSTEM", params: [], user: input.text, answer: r.value },
  };
};

// ---------------------------------------------------------------------------------------------
// Shopping list to cart: fixed rules first, AI only for lines they could not match; photos need a
// provider that reads images
// ---------------------------------------------------------------------------------------------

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
    const lines = await findCandidates((fn, args) => rpc(db, fn, args), storeId, r.value.lines.slice(0, 60));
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
  const aiLines = await findCandidates((fn, args) => rpc(db, fn, args), storeId, r.value.lines.slice(0, 60));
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
  // With the vision service on, the text read from the photo goes too, so the local model can structure it.
  const printed = await documentText(vision, image);
  const input = withDocumentText({ system: BILL_SYSTEM, text: `<purchase_order>\n${JSON.stringify(po)}\n</purchase_order>\n\nRead the bill in the photo.`, image }, printed);
  const r = await route(providers, skipped, (p) => ask<Bill>(p, forProvider(p, input), BILL_SCHEMA), { needsImage: !printed });
  const read = r.value;
  const known = new Set(po.lines.map((l) => l.line_id));
  const isDate = (s: string | null) => s !== null && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
  return {
    subjectType: "purchase_order",
    subjectId: poId,
    inputSummary: { po_number: po.po_number, photo_bytes: Math.round((image.data.length * 3) / 4), ...(printed ? { text_reader: true } : {}) },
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

/** The shopping assistant's features read the database through the AI role's functions only. */
/** Support AI for agents (support.ts), through the AI role's read functions. */
const support = (f: typeof supportTriage) => ({ db, providers, skipped, body }: Ctx) => f({ call: (fn, args) => rpc(db, fn, args), providers, skipped, body });

const shop = (f: typeof voiceOrder) => ({ db, providers, skipped, body }: Ctx) => f({ call: (fn, args) => rpc(db, fn, args), providers, skipped, body });

const FEATURES: Record<Feature, (ctx: Ctx) => Promise<Outcome & { modelInput?: ModelInput }>> = {
  support_reply_draft: supportReplyDraft,
  list_to_cart: listToCart,
  bill_reader: billReader,
  ask_data: ({ db, providers, skipped, body }: Ctx) => askData({ call: (fn, args) => rpc(db, fn, args), providers, skipped, body, today }),
  voice_order: shop(voiceOrder),
  smart_search: shop(smartSearch),
  photo_search: shop(photoSearch),
  admin_assistant: ({ db, providers, skipped, body, begin }: Ctx) => adminAssistant({ call: (fn, args) => rpc(db, fn, args), providers, skipped, body, begin, today: today() }),
  support_triage: support(supportTriage),
  support_summary: support(supportSummary),
  support_translate: support(supportTranslate),
  packer_assistant: shop(packerAssistant),
  rider_assistant: shop(riderAssistant),
  // On RATION's computer (vision.ts): list photos read line by line, and Lens product search.
  // action "fix": Fix with AI chat on the list read (photocall build, 0121), behind the same switch.
  photo_reading: ({ db, providers, skipped, body }: Ctx) =>
    body.action === "fix"
      ? photoFix({ call: (fn, args) => rpc(db, fn, args), providers, skipped, body })
      : photoReading({ call: (fn, args) => rpc(db, fn, args), providers, skipped, body }, vision),
  lens_search: ({ db, providers, skipped, body }: Ctx) => lensSearch({ call: (fn, args) => rpc(db, fn, args), providers, skipped, body }, vision),
  // Government rates fetched here, server-side (market_prices.ts): admins only, through the AI role's read function.
  market_prices: ({ db, body }: Ctx) => marketPrices({ call: (fn, args) => rpc(db, fn, args), body, fetcher: fetch, apiKey: Deno.env.get("DATA_GOV_IN_API_KEY") ?? null }),
  // notify build (0143): ideas for the reminders, admins only (ai_notify_context checks), each decided by an admin.
  notify_suggest: ({ db, providers, skipped, body }: Ctx) => notifySuggest({ call: (fn, args) => rpc(db, fn, args), providers, skipped, body }),
};

/** Which providers are set up here (for the AI features page). */
const status = async () => {
  const ollama = Deno.env.get("OLLAMA_URL");
  const gemini = Deno.env.get("GEMINI_API_KEY");
  return {
    local: { configured: !!ollama, reads_photos: Deno.env.get("OLLAMA_IMAGES") === "on", ...(ollama ? await LocalProvider.status(ollama) : { reachable: false, models: [] }) },
    // build pay (R10): paid_prices only with real prices; prices_missing: a key not used for want of them.
    gemini: {
      configured: !!gemini,
      paid_prices: (geminiPrices(Deno.env.get("GEMINI_PRICES"))?.some((n) => n > 0)) ?? false,
      prices_missing: !!gemini && !geminiPrices(Deno.env.get("GEMINI_PRICES")),
      models: gemini ? await GeminiProvider.models(gemini) : [],
    },
    anthropic: { configured: !!Deno.env.get("ANTHROPIC_API_KEY") },
    vision: Deno.env.get("VISION_URL") ? { configured: true, ...(await HttpVision.status(Deno.env.get("VISION_URL") ?? "")) } : { configured: false, reachable: false, reader: null, embedder: null },
  };
};

Deno.serve(timed("ai-assist", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const user = await requireUser(req);
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const body = (await req.json()) as Json;
    // The AI features page only (build pay): each status makes outside calls and lists the setup.
    if (body.action === "status") {
      if (!(await isAdminLogin(token, user.id))) throw new HttpError(403, "FORBIDDEN");
      return json(await status());
    }
    const feature = String(body.feature ?? "") as Feature;
    if (!(feature in FEATURES)) throw new HttpError(400, "BAD_REQUEST");

    const db = aiDatabase(token, await aiRecordKey(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")));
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
    const record = (status: "pending" | "failed", outcome: Partial<Outcome & { modelInput?: ModelInput }>, error: string | null, attempts: Attempt[]) => {
      const u = used();
      return rpc<string>(db, "ai_record_recommendation", {
        p_feature: outcome.feature ?? feature,
        p_subject_type: outcome.subjectType ?? null,
        p_subject_id: outcome.subjectId ?? null,
        // The request as the model saw it goes with it; the database keeps it only where the owner allows (0057).
        p_input_summary: outcome.modelInput ? { ...(outcome.inputSummary ?? {}), model_input: outcome.modelInput } : outcome.inputSummary ?? null,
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

    let outcome: Outcome & { modelInput?: ModelInput };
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
}));
