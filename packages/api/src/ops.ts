import type { AiResult } from "./ai";
import type { AssistantLang } from "./assistantLanguages";
import type { Client } from "./client";
import { describeDoorError } from "./door";
import { cleanPackerRead, cleanRiderRead, type PackerRead, packerRule, type RiderRead, riderRule } from "./opsRules";

export * from "./opsRules";

/**
 * The packer's assistant (the Console's order page while packing) and the rider's (the delivery
 * app), migration 0058. Company rule (CLAUDE.md): AI recommends and serves; people decide.
 *
 * Everything shown or read aloud comes from the database (the picking list with racks and the
 * batch to take first, the next stop, today's cash) in fixed sentences (opsPhrases.ts). The AI only
 * reads a spoken or typed command; the app then shows a card, the person confirms, and the normal
 * function runs as them. Substitutes and stock checks are suggestions labelled AI with Accept / Edit
 * / Reject; Accept runs staff_packing_out_of_stock (after the call, 0176) or create_store_ticket as the packer, then decide().
 */

export interface PickBatch {
  batch_id: string;
  batch_code: string | null;
  expiry_date: string | null;
  quantity_left: number;
  /** Taking it would break the freshness promise: it is listed last. */
  breaks_freshness: boolean;
}

export interface PickLine {
  order_item_id: string;
  product_id: string;
  name: string;
  unit_label: string;
  quantity: number;
  item_code: string | null;
  barcode: string | null;
  bin: string | null;
  in_stock: number;
  reserved: number;
  /** A replacement for another line (a substitution). */
  substitute_for: string | null;
  /** Active batches with units left, the one to take first first (as the stock register takes them). */
  batches: PickBatch[];
  /** A loose size: "Weigh 1 kg from the basin" (its rack and batches are the basin's). */
  weigh?: string | null;
}

export interface PickList {
  order_id: string;
  order_number: string;
  status: string;
  store_id: string;
  store_kind: string;
  substitution_pref: { mode?: "call_me" | "replace_similar" | "remove"; max_price_increase_pct?: number; same_brand_only?: boolean };
  /** In rack order (no rack last). */
  lines: PickLine[];
}

export interface SubstituteSuggestion {
  product_id: string;
  item_code: string | null;
  name: string;
  unit_label: string;
  unit_price: number;
  available: number;
  kind: "equivalent" | "pack_size" | "similar" | string;
  /** Outside the customer's choice (or not linked): only after a call where the customer agrees. */
  needs_call: boolean;
  why: string | null;
}

export interface StockCheckSuggestion {
  order_item_id: string;
  store_id: string;
  product_id: string;
  name: string;
  unit_label: string;
  bin: string | null;
  counted: number;
  /** What RATION expects on the shelf: in stock less what is packed for other orders. */
  expected: number;
  in_stock: number;
  packed_elsewhere: number;
  change: number;
  /** The store ticket Accept opens (create_store_ticket as the packer): "Stock shown is wrong". */
  ticket: { category: "stock_wrong"; body: string };
}

export type StockCheckResult = { matches: true; expected: number } | { matches: false; expected: number; suggestion: StockCheckSuggestion | null };

export interface NextStop {
  order_id: string;
  order_number: string;
  status: string;
  /** The address's locality (second line), else the city: read in fixed sentences, never sent to an AI. */
  area: string | null;
  city: string | null;
  items: number;
  units: number;
  payment_method: string;
  /** Paise. */
  cash_to_collect: number;
  note: string | null;
  promised_at: string | null;
  pickup: { name: string; kind: string } | null;
  others: number;
}

export interface CashToday {
  day: string;
  collected_cash: number;
  cash_orders: number;
  collected_upi: number;
  upi_orders: number;
  to_collect: number;
  to_collect_orders: number;
  handed_over: number;
  /** Cash still with the rider at the end of yesterday, counted in cash_in_hand (riders build, 0163, R11). */
  carried: number;
  cash_in_hand: number;
}

/** A command read: by RATION's fixed rules (no AI, nothing to record) or by the AI (recorded; decide() after the card). */
export type CommandResult<T> = AiResult<T & { by: "rules" | "ai"; ai_unavailable?: boolean }>;

// The 0058 functions are not in the generated database types yet: called through a narrow untyped rpc.
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const rpcOf = (client: Client): Rpc => (fn, args) => (client as unknown as { rpc: Rpc }).rpc(fn, args);

const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await rpcOf(client)(fn, args);
  if (error) throw error;
  return data as T;
};

const assist = async <T>(client: Client, body: Record<string, unknown>): Promise<AiResult<T>> => {
  const { data, error } = await client.functions.invoke<AiResult<T>>("ai-assist", { body });
  if (error) throw error;
  if (!data) throw new Error("AI_UNAVAILABLE");
  return data;
};

/** The command by RATION's fixed rules only (the feature is Off, or no AI could answer). */
export const commandByRules = <T extends PackerRead | RiderRead>(read: T | null, unknown: T): CommandResult<T> => ({
  recommendation_id: null,
  feature: "packer_assistant",
  provider: "rules",
  model: null,
  output: { ...(read ?? unknown), by: "rules" },
});

const UNKNOWN_PACKER: PackerRead = { intent: "unknown", slots: { count: null, item: null }, unclear: [] };
const UNKNOWN_RIDER: RiderRead = { intent: "unknown", slots: { collected_via: null, order_number: null }, unclear: [] };

export const createOpsApi = (client: Client) => ({
  packer: {
    /** The picking list (store staff of the order's location). */
    pickList: (orderId: string): Promise<PickList> => call<PickList>(client, "packer_pick_list", { p_order_id: orderId }),

    /**
     * What the packer said or typed. aiOn: the feature is open to them (otherwise, or when the
     * service fails, RATION's fixed rules read it on this device).
     */
    command: async (text: string, lang: AssistantLang, orderId: string, aiOn: boolean): Promise<CommandResult<PackerRead>> => {
      if (aiOn) {
        try {
          const r = await assist<PackerRead & { by: "rules" | "ai" }>(client, { feature: "packer_assistant", action: "command", text, lang, order_id: orderId });
          return { ...r, output: { ...cleanPackerRead(r.output), by: r.output.by ?? "ai", ai_unavailable: (r.output as { ai_unavailable?: boolean }).ai_unavailable } };
        } catch {
          // The AI service is down or the allowance is used up: the fixed rules still work.
        }
      }
      return { ...commandByRules(packerRule(text, { anyLength: true }), UNKNOWN_PACKER), feature: "packer_assistant" };
    },

    /** Substitutes for an item that is out (a suggestion, recorded): the customer's choice first, then similar items in stock. */
    substitutes: (orderItemId: string) =>
      assist<{ order_item_id: string; suggestions: SubstituteSuggestion[] }>(client, { feature: "packer_assistant", action: "substitutes", order_item_id: orderItemId }),

    /** The packer's count against what RATION expects on the shelf (a store-ticket suggestion when they differ). */
    stockCheck: (orderItemId: string, counted: number) => assist<StockCheckResult>(client, { feature: "packer_assistant", action: "stock_check", order_item_id: orderItemId, counted }),
  },

  rider: {
    /** What the rider said or typed (see packer.command). */
    command: async (text: string, lang: AssistantLang, orderId: string | null, aiOn: boolean): Promise<CommandResult<RiderRead>> => {
      if (aiOn) {
        try {
          const r = await assist<RiderRead & { by: "rules" | "ai" }>(client, { feature: "rider_assistant", action: "command", text, lang, order_id: orderId ?? undefined });
          return { ...r, output: { ...cleanRiderRead(r.output), by: r.output.by ?? "ai", ai_unavailable: (r.output as { ai_unavailable?: boolean }).ai_unavailable } };
        } catch {
          // As for the packer: the fixed rules.
        }
      }
      return { ...commandByRules(riderRule(text, { anyLength: true }), UNKNOWN_RIDER), feature: "rider_assistant" };
    },

    /** The next stop: this order, or the one furthest along (the rider's own orders only). */
    nextStop: (orderId?: string | null): Promise<NextStop | null> => call<NextStop | null>(client, "rider_next_stop", { p_order_id: orderId ?? undefined }),

    /** Today's cash (India's day): collected by cash and UPI, still to collect, handed over, in hand. */
    cashToday: (): Promise<CashToday> => call<CashToday>(client, "rider_cash_today"),

    /** The customer does not answer: a ticket for support, who may file a failed delivery (an admin approves). */
    askFailedDelivery: (orderId: string, calls: number | null, note?: string): Promise<{ ticket_id: string; ticket_number: string; existing: boolean }> =>
      call(client, "rider_ask_failed_delivery", { p_order_id: orderId, p_calls: calls ?? undefined, p_note: note || undefined }),
  },
});

export const describeOpsError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  const map: Record<string, string> = {
    FORBIDDEN: "Only the staff of this location can do that.",
    ORDER_NOT_FOUND: "This order is no longer assigned to you.",
    NOT_OUT_FOR_DELIVERY: "Only for an order you have picked up.",
    NOT_AN_OPTION: "That item is no longer in stock here.",
    INVALID_TRANSITION: "That step is not available now.",
    AI_OFF: "The assistant is switched off.",
    AI_LIMIT_REACHED: "The assistant's daily allowance is used up. Use the buttons.",
    AI_TOO_FAST: "Too many requests at once. Wait a moment.",
  };
  const key = Object.keys(map).find((k) => m.startsWith(k));
  // checkout build (0176): no swap without a call; the call is recorded with "The customer said".
  if (m.startsWith("CUSTOMER_CHOICE:")) return "Call the customer first, then record what they said.";
  if (m.startsWith("OUT_OF_STOCK:")) return `Not enough of ${m.slice(13)} in stock.`;
  // At the door (0073): arrival, the wait and the calls before "customer not answering".
  return key ? map[key] : describeDoorError(m);
};
