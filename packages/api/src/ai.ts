import type { Client } from "./client";
import { OrderError } from "./orders";

/**
 * AI suggestions (company rule: AI recommends and serves; people decide). Every suggestion is
 * stored with its decision. Show it labelled as AI with Accept / Edit / Reject, and apply it only
 * through the normal action a person takes; then record the decision with decide().
 */
export type AiFeature = "support_reply_draft" | "list_to_cart" | "bill_reader" | "ask_data";
export type AiMode = "off" | "admins_only" | "on";
export type AiDecision = "accepted" | "edited" | "rejected";
/** Who answers: the small model on RATION's own computer, Google Gemini, or Anthropic Claude. */
export type AiProvider = "local" | "gemini" | "anthropic";
export const AI_PROVIDER_LABEL: Record<AiProvider | "rules", string> = {
  local: "RATION's computer (local model)",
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
  /** Anthropic model. */
  model: string;
  last_reviewed: string | null;
  notes: string | null;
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
  status: "pending" | AiDecision | "failed";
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
  /** ai: the AI read this line (labelled AI); otherwise fixed rules matched it. */
  lines: { as_written: string; quantity: number | null; unit: string | null; search_terms: string[]; packs: number; candidates: ListCandidate[]; ai?: boolean }[];
  unreadable: string[];
  /** Some lines were not matched and no AI could answer; the customer searches for those. */
  ai_unavailable?: boolean;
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

export interface AiProvidersStatus {
  local: { configured: boolean; reachable: boolean; models: string[]; reads_photos: boolean };
  gemini: { configured: boolean; paid_prices: boolean; models: string[] };
  anthropic: { configured: boolean };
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
  AI_REFUSED: "The AI could not help with this. Please do it by hand.",
  AI_INCOMPLETE: "The AI could not finish. Try again with a shorter request.",
  AI_UNAVAILABLE: "No AI could answer right now. Please do it by hand.",
  BAD_IMAGE: "Send a JPEG, PNG or WebP photo.",
  IMAGE_TOO_LARGE: "The photo is too large. Try a smaller one.",
};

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

  supportReplyDraft: (ticketId: string) => assist<SupportReplyDraft>(client, { feature: "support_reply_draft", ticket_id: ticketId }),
  listToCart: (storeId: string, input: { text?: string; image?: AiImage }) => assist<ListToCart>(client, { feature: "list_to_cart", store_id: storeId, ...input }),
  readBill: (purchaseOrderId: string, image: AiImage) => assist<BillReading>(client, { feature: "bill_reader", purchase_order_id: purchaseOrderId, image }),
  askData: (question: string) => assist<DataAnswer>(client, { feature: "ask_data", question }),

  /** The person's decision on a suggestion. Call after the human action (or on reject). */
  decide: async (id: string, status: AiDecision, note?: string): Promise<void> => {
    await ok(client.rpc("ai_decide", { p_id: id, p_status: status, p_note: note ?? undefined }));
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
    patch: Partial<Pick<AiFeatureRow, "mode" | "owner" | "monthly_budget_usd" | "success_measure" | "fallback" | "last_reviewed" | "notes" | "route" | "local_model" | "gemini_model" | "model">>,
  ) => {
    await ok(client.rpc("admin_update_ai_feature", { p_key: key, p_patch: patch }));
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
