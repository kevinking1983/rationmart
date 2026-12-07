import type { Json } from "@ration/shared";
import type { AssistIntent } from "./assistantIntents";
import type { Client } from "./client";
import type { MarketPricesResult } from "./prices";
import { OrderError } from "./orders";
import type { SituationKey, SupportSummary, SupportTranslation, SupportTriage } from "./supportAi";

/**
 * AI suggestions (company rule: AI recommends and serves; people decide). Every suggestion is
 * stored with its decision. Show it labelled as AI with Accept / Edit / Reject, and apply it only
 * through the normal action a person takes; then record the decision with decide().
 */
export type AiFeature =
  | "support_reply_draft" | "list_to_cart" | "bill_reader" | "ask_data" | "voice_order" | "smart_search" | "photo_search"
  // The Business Console's assistant, and the suggestions with an owner and budget of their own.
  | "admin_assistant" | "admin_reorder" | "admin_pricing" | "admin_documents"
  // Support AI for agents (supportAi.ts): triage, thread summaries, translation.
  | "support_triage" | "support_summary" | "support_translate"
  // The packer's assistant (Console, packing) and the rider's (delivery app): commands, substitutes, stock checks.
  | "packer_assistant" | "rider_assistant"
  // Forecasting and analytics models in RATION's database (0059): they serve and feed suggestions.
  | "demand_forecast" | "delivery_time_estimate" | "analytics_alerts" | "price_sensitivity"
  // On RATION's computer (the vision service, 0076): list photos read line by line, and Lens product search.
  | "photo_reading" | "lens_search"
  // The weekly shelf guide per dark store (0079): worked out in the database, accepted by an admin.
  | "shelf_guide"
  // Prices (0078): the owner's price review file researched on the web, and the government market prices per store.
  | "price_review" | "market_prices"
  // Login codes (0087): a fixed reading of the hourly counts suggests a higher ceiling or warns of an attack.
  | "login_code_advice"
  // notify build (0143): ideas for the reminders' topics and sentences (Console > Notifications), each decided by an admin.
  | "notify_suggest"
  // search build (0191): customer words suggested for the searches that find nothing, worked out in the database each week.
  | "search_words";
export type AiMode = "off" | "admins_only" | "on";
export type AiDecision = "accepted" | "edited" | "rejected";
/** Who answers: the small model on RATION's own computer, Google Gemini, or Anthropic Claude. */
export type AiProvider = "local" | "gemini" | "anthropic";
export const AI_PROVIDER_LABEL: Record<AiProvider | "rules", string> = {
  local: "RationMart's computer (local model)",
  gemini: "Google Gemini",
  anthropic: "Anthropic Claude",
  rules: "Fixed rules (no AI)",
};

export interface AiFeatureRow {
  key: AiFeature;
  name: string;
  purpose: string;
  owner: string | null;
  monthly_budget_usd: number;
  success_measure: string;
  fallback: string;
  mode: AiMode;
  /** The providers tried in order. */
  route: AiProvider[];
  local_model: string;
  gemini_model: string;
  /** Anthropic model: typed by an admin; empty: that provider is skipped (console build, 0165: no default). */
  model: string | null;
  /** The owner's switch (DPDP): keep the request as the model saw it, for training (0057). */
  keep_for_training?: boolean;
  last_reviewed: string | null;
  notes: string | null;
  /** Uses per person per day; null: 30 (agents and admins at least 200). Also at most 12 a minute. */
  daily_allowance: number | null;
  updated_at: string;
}

export interface AiFeatureStats {
  feature: AiFeature;
  suggestions: number;
  accepted: number;
  edited: number;
  rejected: number;
  failed: number;
  pending: number;
  cost_usd: number;
  avg_latency_ms: number | null;
  by_provider: Partial<Record<AiProvider | "unknown", { suggestions: number; used: number; decided: number }>>;
}

export interface AiRecommendationRow {
  id: string;
  feature: AiFeature;
  subject_type: string | null;
  subject_id: string | null;
  requested_by: string;
  input_summary: Record<string, unknown> | null;
  output: Record<string, unknown> | null;
  model: string | null;
  provider: AiProvider | null;
  /** Providers tried before the one that answered, and why they did not. */
  attempts: { provider: AiProvider; error: string }[];
  /** Text of readings not accepted is deleted after 30 days. */
  text_deleted_at: string | null;
  service_version: string | null;
  status: "pending" | AiDecision | "failed" | "expired";
  error: string | null;
  latency_ms: number | null;
  cost_usd: number | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
}

export interface SupportReplyDraft {
  reply: string;
  language: "en" | "te" | "hi" | "other";
  suggested_remedy: "none" | "refund" | "credit" | "replacement" | "redelivery" | "escalate";
  remedy_reason: string;
  check_before_sending: string[];
}

export interface ListCandidate {
  product_id: string;
  name: string;
  brand: string | null;
  unit: string;
  price: number;
  available: boolean;
  image: string | null;
}

export interface ListToCart {
  /**
   * ai: the AI read this line (labelled AI); otherwise fixed rules matched it. corrected: the fixed rules
   * matched it through a corrected spelling, shown as "Showing results for ..." (0104).
   */
  lines: { as_written: string; quantity: number | null; unit: string | null; search_terms: string[]; packs: number; candidates: ListCandidate[]; ai?: boolean; corrected?: string | null }[];
  unreadable: string[];
  /** Some lines were not matched and no AI could answer; the customer searches for those. */
  ai_unavailable?: boolean;
}

/** Units the assistant understands. pack: packets, bottles, boxes, bags, cases. */
export type OrderUnit = "kg" | "g" | "l" | "ml" | "piece" | "dozen" | "pack";

/** A real product at the customer's location, found by RATION's search (never by the AI). */
export interface OrderCandidate {
  product_id: string;
  slug: string;
  name: string;
  brand: string | null;
  unit: string;
  /** Paise, at this location, when the order was read. */
  price: number;
  mrp: number;
  available: boolean;
  image: string | null;
  is_veg: boolean | null;
  /** Packs of this product for the quantity asked ("half kg" of a 500 g pack is 1). */
  packs: number;
  /** This pack size is what was asked for. */
  size_match: boolean;
  /** The customer bought it here before. */
  usual: boolean;
  /** Product questions: paise per 1 kg, 1 litre or 1 piece, when the pack size is known. */
  unit_price?: number | null;
}

/** One item the customer asked for, matched to the location's products. */
export interface OrderLine {
  as_said: string;
  quantity: number | null;
  unit: OrderUnit | null;
  /** English catalogue word first, then the customer's own word. */
  search_terms: string[];
  /** clear: one product fits; ask: several fit, the assistant asks which; missing: none here. */
  status: "clear" | "ask" | "missing";
  choice: string | null;
  why: "usual" | "only" | "size" | "brand" | null;
  candidates: OrderCandidate[];
  /** Read by AI (labelled AI); otherwise by fixed rules. */
  ai: boolean;
}

/** What the shopping assistant's AI may say the customer wants (the list: assistantIntents.ts ASSIST_INTENTS). */
export type { AssistIntent };

export type HelpTopic = "how_to_pay" | "cash_on_delivery" | "returns" | "delivery_time" | "contact" | "assistant";
export type ProblemKind = "missing" | "damaged" | "wrong_item" | "late" | "quality" | "other";

/** The words the AI pulled out of what was said; null when not said. */
export interface AssistSlots {
  cart_action: "set" | "remove" | null;
  order_ref: "last" | "number" | "monthly_list" | null;
  order_number: string | null;
  dish: string | null;
  servings: number | null;
  amount_rupees: number | null;
  period: "day" | "week" | "month" | null;
  people: number | null;
  problem: ProblemKind | null;
  rating: number | null;
  coupon_code: string | null;
  address_hint: string | null;
  payment_method: "online" | "cod" | "wallet" | null;
  substitution: "call_me" | "replace_similar" | "remove" | null;
  help_topic: HelpTopic | null;
  language: string | null;
}

/** What voice_order (or a list photo for the assistant) read. */
export interface VoiceOrder {
  /** The first assistant's reading, kept for older app builds: add, search or other. */
  intent: "add" | "search" | "other";
  /** What the customer wants (older servers: missing, read as add_items or search). */
  kind?: AssistIntent;
  slots?: AssistSlots | null;
  /** For intent "search": what to search for. */
  search: string | null;
  /** The items said, matched to the location's real products (products and prices from the database). */
  lines: OrderLine[];
  unclear: string[];
  /** No AI could answer; fixed rules read it. */
  ai_unavailable?: boolean;
}

/** AI search: the searches and filters the AI chose, and the real products they found (ids, in order). */
export interface SmartSearchResult {
  /** One sentence in the customer's language. */
  note: string;
  searches: string[];
  /** Paise, or null. */
  max_price: number | null;
  veg_only: boolean;
  groups: { term: string; product_ids: string[] }[];
  product_ids: string[];
}

/** Product photo: what the AI saw, and the same or closest products at the location (ids). */
export interface PhotoSearchResult {
  what: string;
  product_name: string | null;
  brand: string | null;
  size: string | null;
  search_terms: string[];
  product_ids: string[];
}

/** A box on the photo: left, top, width, height, each a fraction of the photo (0-1). */
export type PhotoBox = [number, number, number, number];

/** One line of a list photo, as RATION's text reader read it and RATION matched it (photo_reading). */
export interface PhotoReadingLine {
  n: number;
  box: PhotoBox;
  /** The text as read (may be empty or wrong for an unread line). */
  text: string;
  /** How sure the reader is of the text (0-1). */
  reading_confidence: number;
  /** matched: products found; no_match: read but nothing here fits; unread: the customer types it. */
  status: "matched" | "no_match" | "unread";
  quantity: number | null;
  unit: string | null;
  search_terms: string[];
  packs: number;
  candidates: ListCandidate[];
  /** How sure RATION is of the first product, reading and matching together (0-1). */
  confidence: number;
  /** rules: RATION's search matched it; ai: the local model read the words first. */
  matched_by: "rules" | "ai" | null;
}

export interface PhotoReading {
  /** The size the photo was read at (the boxes are fractions of it). */
  width: number;
  height: number;
  lines: PhotoReadingLine[];
  unread: number;
  /** Some lines were not matched and the local model could not answer; the customer searches for those. */
  ai_unavailable?: boolean;
}

/** A line of the list as the customer sees it, for Fix with AI chat (photocall build, 0121). */
export interface PhotoFixLine {
  n: number;
  written: string;
  /** The product guessed (its name), or null. */
  product: string | null;
  quantity: number | null;
}

/** What Fix with AI chat changed: only the lines the customer asked about, with RATION's products. */
export interface PhotoFix {
  changes: {
    /** The line changed; null for a new line. */
    n: number | null;
    action: "replace" | "packs" | "remove" | "add";
    before: string | null;
    as_written: string;
    quantity: number | null;
    unit: string | null;
    packs: number;
    search_terms: string[];
    candidates: ListCandidate[];
  }[];
  /** The changes in one line, from what RATION found ("Agar.. → Ajwain 100 g; Atta 5 kg → Atta 10 kg"). */
  summary: string;
  unclear: string[];
}

/** Lens: the closest-looking products at the location (ids, best first), the exact pack first. */
export interface LensSearchResult {
  product_ids: string[];
  results: { product_id: string; similarity: number; text_match: number; exact: boolean; score: number }[];
  /** Words read on the pack (shown to the customer). */
  read_text: string[];
  /** No catalogue photo is indexed yet. */
  not_indexed: boolean;
}

export interface BillReading {
  bill_number: string | null;
  bill_date: string | null;
  lines: {
    line_id: string | null;
    as_printed: string;
    quantity: number | null;
    unit_price_paise: number | null;
    batch_code: string | null;
    expiry: string | null;
    notes: string | null;
  }[];
  notes: string | null;
}

export interface DataAnswer {
  answer: string;
  figures: { label: string; value: string; report: string }[];
  reports_used: string[];
  caveats: string | null;
  /** Every figure was found in the reports. */
  checked?: boolean;
  unchecked_figures?: string[];
}

export interface AiResult<T> {
  /** null when fixed rules answered on their own (nothing from AI to decide on). */
  recommendation_id: string | null;
  feature: AiFeature;
  provider: AiProvider | "rules";
  model: string | null;
  output: T;
}

// ---------------------------------------------------------------------------------------------
// The admin assistant (Business Console). The AI reads what was asked (ADMIN_SCHEMA in
// supabase/functions/ai-assist/prompts.ts: intent, topic, slots); RATION answers from its own
// figures. Suggestions are decided by a person: Accept calls the same function a person would call
// (apps/admin src/lib/assistant-apply.ts), then decide(id, status, note, applied).
// ---------------------------------------------------------------------------------------------
export type AdminIntent = "navigate" | "ask_data" | "explain" | "summarise" | "draft" | "recommend" | "read_document" | "help" | "unknown";
export type AdminDocument = "supplier_bill" | "delivery_slip" | "price_list";

export interface AdminSlots {
  page: string | null;
  location: string | null;
  period: string | null;
  from: string | null;
  to: string | null;
  product: string | null;
  supplier: string | null;
  order_number: string | null;
  ticket_number: string | null;
  po_number: string | null;
  days: number | null;
  percent: number | null;
  budget_rupees: number | null;
  language: "en" | "te" | "hi" | null;
  details: string | null;
}

export interface AdminFigure { label: string; value: string }
export interface AdminTable { title: string; columns: string[]; rows: (string | number | null)[][] }

/** A price at a location, set through Inventory's own bulk action (percent off MRP). Money in paise. */
export interface AdminPriceItem {
  store_id: string; store_code: string; product_id: string; name: string; unit_label: string; mrp: number; price_now: number; new_price: number;
  percent_off_mrp: number; unit_cost: number | null; below_cost: boolean; why: string;
  batch_code?: string | null; expiry_date?: string; days_left?: number; quantity_left?: number;
}

export type AdminRecommendation = { feature: AiFeature } & (
  | { type: "reorder"; orders: { supplier_id: string; supplier: string; store_id: string; store_code: string; total: number;
      lines: { product_id: string; name: string; unit_label: string; quantity: number; unit_price: number | null; cost: number; why: string }[] }[];
      without_supplier: { store_code: string; product_id: string; name: string; quantity: number; why: string }[] }
  | { type: "expiry_price_cut"; items: AdminPriceItem[]; expired: unknown[] }
  | { type: "price_change"; items: AdminPriceItem[] }
  | { type: "ticket_priority"; tickets: { ticket_id: string; ticket_number: string; category: string; status: string; priority_now: string; priority: "normal" | "high" | "urgent"; score: number; why: string }[] }
  | { type: "merge_duplicates"; groups: { reason: string; why: string; keep: { product_id: string; name: string; item_code?: string | null; unit_label?: string };
      hide: { product_id: string; name: string; item_code?: string | null; unit_label?: string; sold_90d?: number; stock?: number }[] }[] }
  | { type: "rider_for_order"; order_id: string; order_number: string; store_code: string; status: string; has_rider: boolean; auto_assign: boolean;
      rider_id: string | null; rider_name: string | null; why: string;
      options: { rider_id: string; name: string; distance_m: number; active_orders: number; delivered_today: number; failed_30d: number; why: string }[] }
  | { type: "staffing"; store_id: string; store_code: string; days: number; staff_now: number; riders_now: number; busy_hours: number[]; why: string;
      hours: { hour: number; orders_per_day: number; busiest_day: number; packers: number; riders: number }[] }
  | { type: "receive_goods"; document: AdminDocument; purchase_order_id: string; po_number: string; status: string; bill_reference: string | null;
      lines: { line_id: string; name: string; unit: string; ordered: number; received_so_far: number; received: number; rejected: number; unit_price: number | null;
               expected_unit_price: number | null; batch_code: string | null; expiry: string | null; as_printed: string }[];
      unmatched: { as_printed: string; quantity?: number | null; unit_price?: number | null; notes: string }[] }
  | { type: "supplier_costs"; supplier_id: string; supplier: string; valid_from: string | null;
      lines: { product_id: string; name: string; unit_label: string; supplier_code: string | null; case_size: number; min_order_qty: number; is_preferred: boolean;
               old_price: number | null; new_price: number; change_pct: number | null; as_printed: string }[];
      unmatched: { as_printed: string; unit_price?: number | null; notes: string }[] }
);

/** What the admin assistant answered. Figures and lists are RATION's; reply is the AI's summary only when every number in it is RATION's (summary_by_ai). */
export interface AdminAnswer {
  kind: "navigate" | "answer" | "drafts" | "recommendation" | "help" | "refusal" | "unknown";
  intent: AdminIntent;
  topic: string | null;
  slots: AdminSlots;
  title: string;
  reply: string;
  summary_by_ai: boolean;
  figures: AdminFigure[];
  tables: AdminTable[];
  links: { label: string; href: string }[];
  navigate: { href: string; store_id: string | null; label: string } | null;
  drafts: { label: string; language: "en" | "te" | "hi"; text: string }[] | null;
  check_before_using: string[];
  recommendation: AdminRecommendation | null;
  /** What a draft is about, for Save (a product's description or names) or Open (a ticket). */
  subject: { kind: "product" | "ticket"; id: string; name: string } | null;
  notes: string[];
  unclear: string[];
}

export interface AiProvidersStatus {
  local: { configured: boolean; reachable: boolean; models: string[]; reads_photos: boolean };
  /** prices_missing (build pay): a key without GEMINI_PRICES, so it is not used. */
  gemini: { configured: boolean; paid_prices: boolean; prices_missing?: boolean; models: string[] };
  anthropic: { configured: boolean };
  /** RATION's vision service (reading photos, Lens); missing on older servers. */
  vision?: { configured: boolean; reachable: boolean; reader: string | null; embedder: string | null };
}

export interface AiImage {
  media_type: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  /** Base64, without the data: prefix. */
  data: string;
}

const AI_MESSAGES: Record<string, string> = {
  AI_OFF: "This AI feature is switched off.",
  AI_NOT_CONFIGURED: "The AI service is not set up yet.",
  AI_ROLE_MISSING: "The AI service is not set up correctly (database role). Ask the admin to check the runbook.",
  AI_BUDGET_REACHED: "This AI feature has used its budget for the month.",
  AI_LIMIT_REACHED: "You have used this AI feature a lot today. Try again tomorrow.",
  AI_TOO_FAST: "Too many requests in a minute. Wait a moment and try again.",
  AI_REFUSED: "The AI could not help with this. Please do it by hand.",
  AI_INCOMPLETE: "The AI could not finish. Try again with a shorter request.",
  AI_UNAVAILABLE: "No AI could answer right now. Please do it by hand.",
  BAD_IMAGE: "Send a JPEG, PNG or WebP photo.",
  IMAGE_TOO_LARGE: "The photo is too large. Try a smaller one.",
  VISION_OFF: "Reading photos is not switched on.",
  VISION_UNAVAILABLE: "The photo reader is not answering right now. Try again in a minute.",
  MARKET_UNREACHABLE: "Couldn't reach the government price site, try later.",
  NO_PRICE_AREA: "This store has no price area. Set one in Inventory > Prices.",
};

/** How sure a photo line's match is, in words (with the percentage beside it on screen). */
export const confidenceLabel = (c: number): "Sure" | "Fairly sure" | "Not sure" => (c >= 0.85 ? "Sure" : c >= 0.6 ? "Fairly sure" : "Not sure");

/** The photo reader is off or down: the app goes back to what it does without it. */
export const isVisionUnavailable = (e: unknown): boolean => e instanceof OrderError && (e.code === "VISION_OFF" || e.code === "VISION_UNAVAILABLE");

/** A readable message for an AI error code. */
export const describeAiError = (e: unknown): string => {
  if (e instanceof OrderError) return AI_MESSAGES[e.code] ?? e.message;
  const msg = e instanceof Error ? e.message : String(e);
  return AI_MESSAGES[msg.split(":")[0]] ?? msg;
};

const ok = async <T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

const assist = async <T>(client: Client, body: Record<string, unknown>): Promise<AiResult<T>> => {
  const { data, error } = await client.functions.invoke<AiResult<T>>("ai-assist", { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const reply = ctx && typeof ctx.json === "function" ? ((await ctx.json().catch(() => null)) as { error?: string; message?: string } | null) : null;
    throw new OrderError(reply?.error ?? "AI_UNAVAILABLE", reply?.message ?? error.message);
  }
  return data as AiResult<T>;
};

export const createAiApi = (client: Client) => ({
  /** Each feature's mode; off features are hidden in the apps. */
  modes: async (): Promise<Partial<Record<AiFeature, AiMode>>> => (await ok(client.rpc("ai_feature_modes"))) as Partial<Record<AiFeature, AiMode>>,
  /**
   * Each feature's mode as the signed-in person can use it (0100): what the server's own check
   * (ai_begin_checks) would let through, so "admins only" reads off for an admin who has not done
   * the two-step login, and everything reads off for a visitor. The apps show a card only when it is not off.
   */
  modesForMe: async (): Promise<Partial<Record<AiFeature, AiMode>>> =>
    (await ok((client as unknown as { rpc: (fn: string) => PromiseLike<{ data: unknown; error: unknown }> }).rpc("ai_feature_modes_for_me"))) as Partial<Record<AiFeature, AiMode>>,

  supportReplyDraft: (ticketId: string) => assist<SupportReplyDraft>(client, { feature: "support_reply_draft", ticket_id: ticketId }),
  listToCart: (storeId: string, input: { text?: string; image?: AiImage }) => assist<ListToCart>(client, { feature: "list_to_cart", store_id: storeId, ...input }),
  readBill: (purchaseOrderId: string, image: AiImage) => assist<BillReading>(client, { feature: "bill_reader", purchase_order_id: purchaseOrderId, image }),
  askData: (question: string) => assist<DataAnswer>(client, { feature: "ask_data", question }),
  /** The Business Console's assistant: typed or spoken words, optionally a photo of a bill, delivery slip or price list. */
  adminAssist: (input: { text?: string; image?: AiImage; document?: AdminDocument; purchase_order_id?: string; supplier?: string }) =>
    assist<AdminAnswer>(client, { feature: "admin_assistant", ...input }),

  // Support AI for agents (supportAi.ts). Triage is a recommendation: Accept sets the fields through
  // desk.update as the agent, then decideFinal(). Summaries and translations are served.
  supportTriage: (ticketId: string) => assist<SupportTriage>(client, { feature: "support_triage", ticket_id: ticketId }),
  supportSummary: (ticketId: string) => assist<SupportSummary>(client, { feature: "support_summary", ticket_id: ticketId }),
  /** A customer's message into English for the agent. */
  translateMessage: (messageId: string) => assist<SupportTranslation>(client, { feature: "support_translate", message_id: messageId }),
  /** The agent's reply into the customer's language (latin: in Latin letters); the agent sends it themselves. */
  translateReply: (ticketId: string, text: string, to: string, latin = false) => assist<SupportTranslation>(client, { feature: "support_translate", ticket_id: ticketId, text, to, latin }),
  /** A reply draft for a situation the agent picked (support_reply_draft). */
  supportSituationReply: (ticketId: string, situation: SituationKey) => assist<SupportReplyDraft & { situation: SituationKey }>(client, { feature: "support_reply_draft", ticket_id: ticketId, situation }),
  /**
   * A decision with the person's final version (the reply as sent, the triage as set). The version is
   * kept for training only where the owner allows it (migration 0057).
   */
  decideFinal: async (id: string, status: AiDecision, final: Record<string, unknown> | null, note?: string, applied?: Record<string, unknown>): Promise<void> => {
    await ok(client.rpc("ai_decide_final", { p_id: id, p_status: status, p_final: final as Json | null, p_note: note ?? undefined, p_applied: (applied ?? null) as Json | null }));
  },

  // The shopping assistant. lang: the assistant's language (en, hi, te, ...). Nothing here changes
  // the cart: the customer confirms, the app adds through the normal path, then decide().
  voiceOrder: (storeId: string, text: string, opts: { lang: string; section?: string }) =>
    assist<VoiceOrder>(client, { feature: "voice_order", store_id: storeId, text, lang: opts.lang, section: opts.section }),
  /** A photo of a written list (any language), read by list_to_cart and matched like a voice order. */
  listPhotoToOrder: (storeId: string, image: AiImage) => assist<VoiceOrder>(client, { feature: "list_to_cart", store_id: storeId, image, assistant: true }),
  smartSearch: (storeId: string, query: string, lang: string) => assist<SmartSearchResult>(client, { feature: "smart_search", store_id: storeId, query, lang }),
  photoSearch: (storeId: string, image: AiImage, lang: string) => assist<PhotoSearchResult>(client, { feature: "photo_search", store_id: storeId, image, lang }),
  /**
   * A list photo read line by line on RATION's computer: each line's box, text and matched products.
   * Unread lines are typed by the customer (match them with the fixed-rule list matcher). With
   * photoRequestId, an executive reading a customer's photo order. Falls back (isVisionUnavailable)
   * when the reader is off.
   */
  photoReading: (storeId: string, image: AiImage, photoRequestId?: string, photoPath?: string) =>
    assist<PhotoReading>(client, { feature: "photo_reading", store_id: storeId, image, ...(photoRequestId ? { photo_request_id: photoRequestId } : {}), ...(photoPath ? { photo_path: photoPath } : {}) }),
  /**
   * Fix with AI chat (photocall build, 0121): the customer's words change the lines read from their
   * list; RATION's search finds the products. Show the summary marked AI with Report; add to the cart
   * only when the customer taps "Yes, add to cart", then decide(). No phone or address in `lines`.
   */
  photoFix: (storeId: string, text: string, lines: PhotoFixLine[], photoRequestId?: string) =>
    assist<PhotoFix>(client, { feature: "photo_reading", action: "fix", store_id: storeId, text, lines, ...(photoRequestId ? { photo_request_id: photoRequestId } : {}) }),
  /** Lens: the closest-looking products at the location for a product photo. The photo is not kept. */
  lensSearch: (storeId: string, image: AiImage) => assist<LensSearchResult>(client, { feature: "lens_search", store_id: storeId, image }),
  /** Inventory > Market prices: today's government rates for the store's price area, as price suggestions an admin decides. */
  marketPrices: (storeId: string) => assist<MarketPricesResult>(client, { feature: "market_prices", store_id: storeId }),
  /** notify build (0143): ideas for the reminders; the database splits them into suggestions an admin decides. */
  notifySuggest: () => assist<{ suggestions: unknown[] }>(client, { feature: "notify_suggest" }),

  /**
   * The person's decision on a suggestion. Call after the human action (or on reject), with what that
   * action did (applied, e.g. { purchase_order_id }), so the record shows who did what.
   */
  decide: async (id: string, status: AiDecision, note?: string, applied?: Record<string, unknown>): Promise<void> => {
    await ok(client.rpc("ai_decide", { p_id: id, p_status: status, p_note: note ?? undefined, p_applied: (applied ?? undefined) as Json | undefined }));
  },

  // Admins: the AI feature register
  features: async (): Promise<AiFeatureRow[]> => (await ok(client.from("ai_features").select("*").order("name"))) as unknown as AiFeatureRow[],
  /** Which providers are set up on the server, and the models they offer. */
  status: async (): Promise<AiProvidersStatus> => {
    const { data, error } = await client.functions.invoke<AiProvidersStatus>("ai-assist", { body: { action: "status" } });
    if (error) throw new OrderError("AI_UNAVAILABLE", error.message);
    return data as AiProvidersStatus;
  },
  updateFeature: async (
    key: AiFeature,
    patch: Partial<Pick<AiFeatureRow, "mode" | "owner" | "monthly_budget_usd" | "success_measure" | "fallback" | "last_reviewed" | "notes" | "route" | "local_model" | "gemini_model" | "model" | "daily_allowance">>,
  ) => {
    await ok(client.rpc("admin_update_ai_feature", { p_key: key, p_patch: patch }));
  },
  /** console build (r4): the owner's training-data switch, on the AI features page (owner only, in the settings log). */
  setTraining: async (key: AiFeature, on: boolean): Promise<void> => {
    const { error } = await (client as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: unknown }> }).rpc("owner_set_ai_training", { p_key: key, p_on: on });
    if (error) throw error;
  },
  stats: async (days = 30): Promise<AiFeatureStats[]> => (await ok(client.rpc("admin_ai_feature_stats", { p_days: days }))) as unknown as AiFeatureStats[],
  recent: async (feature?: AiFeature, limit = 50): Promise<AiRecommendationRow[]> => {
    let q = client.from("ai_recommendations").select("*").order("created_at", { ascending: false }).limit(limit);
    if (feature) q = q.eq("feature", feature);
    return (await ok(q)) as unknown as AiRecommendationRow[];
  },
});

/** Turns a picked file into the image the AI service accepts. Browser and React Native (with a data URL). */
export const dataUrlToAiImage = (dataUrl: string): AiImage | null => {
  const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(dataUrl);
  return m ? { media_type: m[1] as AiImage["media_type"], data: m[2] } : null;
};
