/**
 * recall build (0195, next-level review point 221): a recall in one step, customers told. Console > Stock > Recall:
 * pick the product and the delivery (its Influx ID) or a range of delivery dates; see the stock at every store, on the
 * way and already sold; block it everywhere (each batch through the batch block, logged under the admin); tell every
 * customer who got it once (Account > Messages, a notification and the SMS); open one help request per order so
 * support refunds it on the usual path (its limits and approvals). No AI anywhere: these are the admin's own steps.
 *
 * Also point 216, small refunds in minutes (kept Off): Console > Settings > Small refunds in minutes, the order page's
 * "in minutes" line (bill.ts) and the instant refund fees in Reports > Margin.
 */
import type { Client } from "./client";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

/** One delivery of the product into a store (an intake or opening line with its Influx ID). */
export interface RecallDelivery {
  influx_id: string | null;
  store: string;
  store_code: string;
  received_at: string;
  reference: string | null;
  quantity: number;
}

export interface RecallDeliveryFound extends RecallDelivery {
  batch_id: string;
  store_id: string;
  supplier: string | null;
}

/** The stock of the recalled delivery at one store (the delivery's own batch, or units sent on by a transfer). */
export interface RecallBatch {
  batch_id: string;
  store_id: string;
  store: string;
  store_code: string;
  store_kind: string;
  influx_id: string | null;
  /** Units that came by a transfer from the store that took the delivery. */
  sent_on: boolean;
  received_at: string;
  quantity_received: number;
  /** Units still in the store (on sale while active; held while blocked). */
  quantity_left: number;
  held: number;
  status: "active" | "blocked" | "returned" | "destroyed" | (string & Record<never, never>);
  status_reason: string | null;
  status_at: string | null;
  status_by_name: string | null;
}

export interface RecallOnTheWay {
  transfer_id: string;
  transfer_number: string;
  from: string;
  to: string;
  units: number;
  sent_at: string | null;
}

/** Units that arrived by a transfer made before this build: mixed into the store's "no batch" stock. */
export interface RecallMixed {
  transfer_id: string;
  transfer_number: string;
  to_store_id: string;
  to: string;
  units: number;
  arrived_at: string | null;
}

/** An order that got the recalled stock (the phone is for the Console only: never sent anywhere else). */
export interface RecallOrder {
  order_id: string;
  order_number: string;
  status: string;
  channel: string;
  placed_at: string;
  delivered_at: string | null;
  units: number;
  item: string;
  store: string;
  store_code: string;
  customer: string | null;
  phone: string | null;
  told_at: string | null;
  message_status: string | null;
  sms: string | null;
  ticket_id: string | null;
  ticket_number: string | null;
  ticket_status: string | null;
  /** Refunded on its help request so far (paise). */
  refunded: number;
}

/**
 * rv-orders3 (0199): an order packed but not delivered yet at a store that has (or held) units of the recalled stock.
 * Its units leave the batch only at delivery, so the bag may still carry the recalled item. No phone here.
 */
export interface RecallNotDelivered {
  order_id: string;
  order_number: string;
  status: string;
  channel: string;
  placed_at: string;
  store: string;
  store_code: string;
  item: string;
  quantity: number;
}

export interface RecallView {
  product: { id: string; name: string; unit_label: string | null; item_code: string | null } | null;
  influx_id: string | null;
  from: string | null;
  to: string | null;
  deliveries: RecallDeliveryFound[];
  batches: RecallBatch[];
  on_the_way: RecallOnTheWay[];
  mixed: RecallMixed[];
  orders: RecallOrder[];
  /** rv-orders3 (0199): packed, not delivered yet (absent from an older server). */
  not_delivered?: RecallNotDelivered[];
  totals: { deliveries: number; stores: number; in_sale: number; held: number; orders: number; customers: number; not_delivered?: number };
}

export interface RecallListRow {
  id: string;
  recall_number: string;
  product: string;
  unit_label: string | null;
  influx_id: string | null;
  from: string | null;
  to: string | null;
  reason: string;
  units_blocked: number;
  created_at: string;
  created_by_name: string;
  told: number;
  tickets: number;
}

export interface RecallEvent {
  kind: "blocked" | "blocked_rest" | "sent" | "tickets" | (string & Record<never, never>);
  at: string;
  details: Record<string, number>;
  by: string;
}

export interface RecallDetail extends RecallView {
  recall: {
    id: string;
    recall_number: string;
    product_id: string;
    influx_id: string | null;
    delivered_from: string | null;
    delivered_to: string | null;
    reason: string;
    units_blocked: number;
    created_by: string | null;
    created_by_name: string;
    created_at: string;
  };
  /** The message as the first order's customer gets it (null: no orders). */
  message: { title: string; body: string; to_tell: number; sms_ready: boolean } | null;
  events: RecallEvent[];
}

/** What to look for: a delivery (its Influx ID) or a range of delivery dates (YYYY-MM-DD, India days). */
export type RecallPick = { productId: string; influxId: string } | { productId: string; from: string; to: string };

const pickArgs = (p: RecallPick) => ({
  p_product_id: p.productId,
  p_influx_id: "influxId" in p ? p.influxId : null,
  p_from: "from" in p ? p.from : null,
  p_to: "to" in p ? p.to : null,
});

export const createRecallApi = (client: Client) => ({
  /** The product's deliveries of the last 120 days, newest first, to pick one. */
  deliveries: (productId: string) => call<RecallDelivery[]>(client, "admin_recall_deliveries", { p_product_id: productId }),
  /** What the pick finds, before anything is blocked. */
  find: (p: RecallPick) => call<RecallView>(client, "admin_recall_find", pickArgs(p)),
  /** Block it everywhere (each batch through the batch block, under the admin); returns the recall's id. */
  block: (p: RecallPick, reason: string) => call<string>(client, "admin_recall_block", { ...pickArgs(p), p_reason: reason }),
  /** Block what arrived since (units on the way when the recall was made). */
  blockRest: (recallId: string) => call<RecallDetail>(client, "admin_recall_block_rest", { p_recall_id: recallId }),
  list: (limit = 50) => call<RecallListRow[]>(client, "admin_recalls", { p_limit: limit }),
  get: (recallId: string) => call<RecallDetail>(client, "admin_recall", { p_recall_id: recallId }),
  /** Tell every order not told yet (Account > Messages, a notification and the SMS). */
  send: (recallId: string) => call<{ sent: number }>(client, "admin_recall_send", { p_recall_id: recallId }),
  /** One quality help request per order (or its open one), for support to refund on the usual path. */
  tickets: (recallId: string) => call<{ opened: number; existing: number }>(client, "admin_recall_tickets", { p_recall_id: recallId }),
});

/** Units in a recall's stock, by what can still happen to them. */
export const recallStock = (v: Pick<RecallView, "batches" | "on_the_way" | "mixed">) => ({
  inSale: v.batches.filter((b) => b.status === "active").reduce((s, b) => s + Number(b.quantity_left), 0),
  held: v.batches.filter((b) => b.status === "blocked").reduce((s, b) => s + Number(b.held), 0),
  onTheWay: v.on_the_way.reduce((s, t) => s + Number(t.units), 0),
  mixed: v.mixed.reduce((s, t) => s + Number(t.units), 0),
});

/** The events' words for the recall's history. */
export const recallEventWords = (e: RecallEvent): string => {
  const d = e.details ?? {};
  switch (e.kind) {
    case "blocked": return `Blocked everywhere: ${d.units ?? 0} unit(s) in ${d.batches ?? 0} batch(es) at ${d.stores ?? 0} store(s)`;
    case "blocked_rest": return `Blocked what arrived since: ${d.units ?? 0} unit(s) in ${d.batches ?? 0} batch(es)`;
    case "sent": return `Customers told: ${d.orders ?? 0} order(s)`;
    case "tickets": return `Help requests: ${d.opened ?? 0} opened, ${d.existing ?? 0} already open`;
    default: return e.kind;
  }
};

export const describeRecallError = (e: unknown): string => {
  const msg = String((e as { message?: string })?.message ?? e);
  if (/REASON_REQUIRED/.test(msg)) return "Write why (3 to 300 characters): it goes on every batch and in the log.";
  if (/BAD_PICK/.test(msg)) return "Pick one delivery (its Influx ID), or a date range of at most 92 days.";
  if (/NOTHING_FOUND/.test(msg)) return "No stock of this product from that delivery or those dates.";
  if (/NOTHING_TO_BLOCK/.test(msg)) return "Nothing more to block: every batch of this recall is blocked.";
  if (/NOTHING_TO_SEND/.test(msg)) return "Every order has been told already.";
  if (/NOTHING_TO_OPEN/.test(msg)) return "Every order has its help request already.";
  if (/NOT_FOUND/.test(msg)) return "That product or recall was not found.";
  if (/FORBIDDEN/.test(msg)) return "Only admins can do this.";
  if (/admin_recall|PGRST202|does not exist|Could not find the function/i.test(msg)) return "This database does not have Recall yet (migration 0195).";
  return "Something went wrong. Try again.";
};

// ---------------------------------------------------------------------------------------------
// Point 216: small refunds in minutes (kept Off)
// ---------------------------------------------------------------------------------------------

export interface InstantRefundSettings {
  is_on: boolean;
  /** Refunds up to this (paise) go at the instant speed. */
  max_paise: number;
  /** The gateway's fee for one instant refund (paise), a cost in Reports > Margin. */
  fee_paise: number;
  updated_at: string;
  updated_by_name: string | null;
  /** The SMS "Refund done in minutes" has its DLT template ID (until then the usual "Refund done" goes). */
  sms_ready: boolean;
  last_30_days: { instant: number; standard: number; fees: number };
}

export const createInstantRefundsApi = (client: Client) => ({
  get: () => call<InstantRefundSettings>(client, "admin_instant_refunds"),
  set: (s: Partial<Pick<InstantRefundSettings, "is_on" | "max_paise" | "fee_paise">>) =>
    call<InstantRefundSettings>(client, "admin_set_instant_refunds", { p_settings: s }),
});

export const describeInstantRefundsError = (e: unknown): string => {
  const msg = String((e as { message?: string })?.message ?? e);
  if (/BAD_SETTINGS/.test(msg)) return "Choose up to ₹1 to ₹5,000 for the amount, and ₹0 to ₹100 for the fee.";
  if (/FORBIDDEN/.test(msg)) return "Only admins can change this.";
  if (/admin_instant_refunds|PGRST202|does not exist|Could not find the function/i.test(msg)) return "This database does not have Small refunds in minutes yet (migration 0195).";
  return "Something went wrong. Try again.";
};
