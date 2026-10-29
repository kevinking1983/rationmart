/**
 * POST /ai-assist  Body: { feature, ... }
 *
 * The first AI features, under the company rule (CLAUDE.md): AI recommends and serves; people decide.
 * Every answer here is a suggestion, stored in ai_recommendations and shown labelled as AI with
 * Accept / Edit / Reject. Nothing here changes an order, stock, a price, a payment or a person:
 * accepting goes through the normal action a person takes (the agent sends the reply, the customer
 * adds to their cart, the admin records the goods received).
 *
 * The function holds no service key. It calls the database with the asking person's token and the
 * header "x-ration-service: ai", which runs the request as the database role ai_service: it can
 * read only the context functions it needs and write only ai_record_recommendation (migration 0040).
 *
 *   { feature: "support_reply_draft", ticket_id }
 *   { feature: "list_to_cart", store_id, text?, image?: { media_type, data } }
 *   { feature: "bill_reader", purchase_order_id, image: { media_type, data } }
 *   { feature: "ask_data", question }
 *
 * Each feature has a mode in the AI feature register (off / admins only / on), a monthly budget and
 * a daily allowance per person; all start off. Needs the function secret ANTHROPIC_API_KEY.
 */
import Anthropic from "npm:@anthropic-ai/sdk@0.133.0";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { requireUser } from "../_shared/supabase.ts";
import { Claude } from "./claude.ts";
import { ASK_SYSTEM, BILL_SCHEMA, BILL_SYSTEM, LIST_SCHEMA, LIST_SYSTEM, nullable, object, SUPPORT_SCHEMA, SUPPORT_SYSTEM } from "./prompts.ts";

const SERVICE_VERSION = "ai-assist 1";
const MAX_IMAGE_BASE64 = 6_000_000; // about 4.5 MB
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

type Feature = "support_reply_draft" | "list_to_cart" | "bill_reader" | "ask_data";
type Json = Record<string, unknown>;
type Outcome = { subjectType: string; subjectId: string | null; inputSummary: Json; output: Json };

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

/** Phone numbers, e-mail addresses and PIN codes never go to the model. */
const redact = (text: string): string =>
  text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\+?\d[\d\s-]{8,}\d/g, "[number]")
    .replace(/\b\d{6}\b/g, "[pin]");

const readImage = (value: unknown): { media_type: ImageType; data: string } | null => {
  if (!value) return null;
  const img = value as { media_type?: string; data?: string };
  if (!img.data || typeof img.data !== "string" || !IMAGE_TYPES.includes(img.media_type as ImageType)) {
    throw new HttpError(400, "BAD_IMAGE", "Send a JPEG, PNG, WebP or GIF photo.");
  }
  if (img.data.length > MAX_IMAGE_BASE64) throw new HttpError(413, "IMAGE_TOO_LARGE", "The photo is too large. Try a smaller one.");
  return { media_type: img.media_type as ImageType, data: img.data.replace(/^data:[^,]*,/, "") };
};

// ---------------------------------------------------------------------------------------------
// Support reply drafts
// ---------------------------------------------------------------------------------------------

const supportReplyDraft = async (db: SupabaseClient, claude: Claude, body: Json): Promise<Outcome> => {
  const ticketId = String(body.ticket_id ?? "");
  if (!ticketId) throw new HttpError(400, "BAD_REQUEST");
  const ctx = await rpc<Json & { ticket_number: string; messages: unknown[] }>(db, "ai_ticket_context", { p_ticket_id: ticketId });
  const output = await claude.extract<Json>(
    SUPPORT_SYSTEM,
    [{ type: "text", text: `<ticket>\n${JSON.stringify(ctx)}\n</ticket>\n\nDraft the agent's next reply to the customer.` }],
    SUPPORT_SCHEMA,
  );
  return {
    subjectType: "ticket",
    subjectId: ticketId,
    inputSummary: { ticket_number: ctx.ticket_number, messages: ctx.messages.length },
    output,
  };
};

// ---------------------------------------------------------------------------------------------
// Shopping list to cart
// ---------------------------------------------------------------------------------------------

type ListLine = { as_written: string; quantity: number | null; unit: string | null; search_terms: string[] };
type Candidates = { term: string; candidates: Json[] }[];

const listToCart = async (db: SupabaseClient, claude: Claude, body: Json): Promise<Outcome> => {
  const storeId = String(body.store_id ?? "");
  const text = redact(String(body.text ?? "").slice(0, 3000)).trim();
  const image = readImage(body.image);
  if (!storeId || (!text && !image)) throw new HttpError(400, "BAD_REQUEST");

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (image) content.push({ type: "image", source: { type: "base64", media_type: image.media_type, data: image.data } });
  content.push({ type: "text", text: text ? `<list>\n${text}\n</list>` : "The shopping list is in the photo." });
  const read = await claude.extract<{ lines: ListLine[]; unreadable: string[] }>(LIST_SYSTEM, content, LIST_SCHEMA);
  const lines = read.lines.slice(0, 60);

  // Catalogue search (not AI): the first search term, then the second for lines with no match.
  const first = await rpc<Candidates>(db, "ai_catalog_candidates", {
    p_store_id: storeId,
    p_terms: lines.map((l) => l.search_terms[0] ?? l.as_written),
  });
  const retry = lines.map((l, i) => (first[i]?.candidates.length === 0 && l.search_terms[1] ? i : -1)).filter((i) => i >= 0);
  if (retry.length) {
    const second = await rpc<Candidates>(db, "ai_catalog_candidates", { p_store_id: storeId, p_terms: retry.map((i) => lines[i].search_terms[1]) });
    retry.forEach((lineIndex, k) => (first[lineIndex] = second[k]));
  }
  return {
    subjectType: "cart",
    subjectId: storeId,
    inputSummary: { characters: text.length, photo: Boolean(image), lines: lines.length },
    output: {
      lines: lines.map((l, i) => ({
        ...l,
        packs: l.unit === null && l.quantity !== null && Number.isInteger(l.quantity) && l.quantity > 0 ? Math.min(l.quantity, 20) : 1,
        candidates: first[i]?.candidates ?? [],
      })),
      unreadable: read.unreadable,
    },
  };
};

// ---------------------------------------------------------------------------------------------
// Supplier bill reader
// ---------------------------------------------------------------------------------------------

type BillLine = { line_id: string | null; quantity: number | null; unit_price_paise: number | null; expiry: string | null } & Json;

const billReader = async (db: SupabaseClient, claude: Claude, body: Json): Promise<Outcome> => {
  const poId = String(body.purchase_order_id ?? "");
  const image = readImage(body.image);
  if (!poId || !image) throw new HttpError(400, "BAD_REQUEST");
  const po = await rpc<{ po_number: string; lines: { line_id: string }[] } | null>(db, "ai_po_context", { p_id: poId });
  if (!po) throw new HttpError(404, "NOT_FOUND");
  const read = await claude.extract<{ bill_number: string | null; bill_date: string | null; lines: BillLine[]; notes: string | null }>(
    BILL_SYSTEM,
    [
      { type: "image", source: { type: "base64", media_type: image.media_type, data: image.data } },
      { type: "text", text: `<purchase_order>\n${JSON.stringify(po)}\n</purchase_order>\n\nRead the bill in the photo.` },
    ],
    BILL_SCHEMA,
  );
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
  };
};

// ---------------------------------------------------------------------------------------------
// Ask your data
// ---------------------------------------------------------------------------------------------

const dateField = { type: "string", description: "YYYY-MM-DD" };
const daysField = { type: "integer", description: "How many days back, 1 to 365" };
const ASK_TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  {
    name: "margin_report",
    description: "Sales, cost of goods, gross margin and waste per location and the top items, for a date range. Simulated orders are excluded.",
    input_schema: object({ from: dateField, to: dateField }) as Anthropic.Beta.BetaTool.InputSchema,
    strict: true,
  },
  {
    name: "stock_health",
    description: "Availability per location (items listed, in stock, out of stock), stock-outs and lost sales, slow movers and expiring batches.",
    input_schema: object({ days: daysField }) as Anthropic.Beta.BetaTool.InputSchema,
    strict: true,
  },
  {
    name: "unmet_demand",
    description: "What customers searched for or wanted and could not buy: searches with no results, out-of-stock views and items missing from orders.",
    input_schema: object({ days: daysField }) as Anthropic.Beta.BetaTool.InputSchema,
    strict: true,
  },
  {
    name: "control_room",
    description: "What needs attention right now: late orders, unassigned orders, stock-outs, waiting approvals, open tickets and so on.",
    input_schema: object({}) as Anthropic.Beta.BetaTool.InputSchema,
    strict: true,
  },
  {
    name: "give_answer",
    description: "Give the final answer to the manager.",
    input_schema: object({
      answer: { type: "string" },
      figures: { type: "array", items: object({ label: { type: "string" }, value: { type: "string" }, report: { type: "string" } }) },
      reports_used: { type: "array", items: { type: "string" } },
      caveats: nullable({ type: "string" }),
    }) as Anthropic.Beta.BetaTool.InputSchema,
    strict: true,
  },
];

const clampDays = (v: unknown) => Math.max(1, Math.min(365, Math.round(Number(v) || 30)));

const runReport = async (db: SupabaseClient, name: string, input: Json): Promise<unknown> => {
  switch (name) {
    case "margin_report":
      return await rpc(db, "admin_margin_report", { p_from: String(input.from), p_to: String(input.to) });
    case "stock_health":
      return await rpc(db, "admin_stock_health", { p_days: clampDays(input.days) });
    case "unmet_demand":
      return await rpc(db, "admin_unmet_demand", { p_days: clampDays(input.days) });
    case "control_room":
      return await rpc(db, "admin_control_room");
    default:
      throw new Error(`Unknown report ${name}`);
  }
};

const askData = async (db: SupabaseClient, claude: Claude, body: Json): Promise<Outcome> => {
  const question = redact(String(body.question ?? "").slice(0, 1000)).trim();
  if (!question) throw new HttpError(400, "BAD_REQUEST");
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: question }];
  const used = new Set<string>();

  for (let turn = 0; turn < 6; turn++) {
    const response = await claude.create({ max_tokens: 12000, system: ASK_SYSTEM(today), tools: ASK_TOOLS, tool_choice: { type: "auto" }, messages });
    const calls = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    const answer = calls.find((c) => c.name === "give_answer");
    if (answer) {
      return { subjectType: "question", subjectId: null, inputSummary: { question, reports_fetched: [...used] }, output: answer.input as Json };
    }
    if (calls.length === 0) {
      // Answered in plain text without the tool: show it, with no figures claimed.
      const text = response.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("\n").trim();
      return {
        subjectType: "question",
        subjectId: null,
        inputSummary: { question, reports_fetched: [...used] },
        output: { answer: text || "No answer.", figures: [], reports_used: [...used], caveats: "Not checked against the reports." },
      };
    }
    messages.push({ role: "assistant", content: response.content });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const call of calls) {
      try {
        const data = await runReport(db, call.name, call.input as Json);
        used.add(call.name);
        results.push({ type: "tool_result", tool_use_id: call.id, content: JSON.stringify(data).slice(0, 40000) });
      } catch (e) {
        results.push({ type: "tool_result", tool_use_id: call.id, is_error: true, content: e instanceof Error ? e.message : String(e) });
      }
    }
    messages.push({ role: "user", content: results });
  }
  throw new HttpError(422, "AI_INCOMPLETE", "The AI took too many steps. Try a simpler question.");
};

const FEATURES: Record<Feature, (db: SupabaseClient, claude: Claude, body: Json) => Promise<Outcome>> = {
  support_reply_draft: supportReplyDraft,
  list_to_cart: listToCart,
  bill_reader: billReader,
  ask_data: askData,
};

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    await requireUser(req);
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const body = (await req.json()) as Json;
    const feature = String(body.feature ?? "") as Feature;
    if (!(feature in FEATURES)) throw new HttpError(400, "BAD_REQUEST");

    const db = aiDatabase(token);
    // Mode, budget, allowance, and that this request really runs as the AI role.
    const { model } = await rpc<{ model: string }>(db, "ai_begin", { p_feature: feature });
    const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!apiKey) throw new HttpError(503, "AI_NOT_CONFIGURED", "The AI service is not set up yet.");

    const claude = new Claude(apiKey, model);
    const started = Date.now();
    const record = (status: "pending" | "failed", outcome: Partial<Outcome>, error: string | null) =>
      rpc<string>(db, "ai_record_recommendation", {
        p_feature: feature,
        p_subject_type: outcome.subjectType ?? null,
        p_subject_id: outcome.subjectId ?? null,
        p_input_summary: outcome.inputSummary ?? null,
        p_output: outcome.output ?? null,
        p_model: claude.servedModel || model,
        p_service_version: SERVICE_VERSION,
        p_status: status,
        p_error: error,
        p_latency_ms: Date.now() - started,
        p_input_tokens: claude.usage.input,
        p_output_tokens: claude.usage.output,
        p_cost_usd: claude.costUsd(),
      });

    let outcome: Outcome;
    try {
      outcome = await FEATURES[feature](db, claude, body);
    } catch (e) {
      // Spend is recorded even when the answer is unusable, so budgets stay true.
      if (claude.usage.input > 0 || !(e instanceof HttpError)) {
        await record("failed", {}, e instanceof Error ? e.message : String(e)).catch(() => {});
      }
      if (e instanceof Anthropic.APIError) throw new HttpError(502, "AI_UNAVAILABLE", "The AI service is not answering. Please do it by hand.");
      throw e;
    }
    const id = await record("pending", outcome, null);
    return json({ recommendation_id: id, feature, model: claude.servedModel || model, output: outcome.output });
  } catch (e) {
    return errorResponse(e);
  }
});
