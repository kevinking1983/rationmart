// At the door (0073, owner's point 29) and rider help (point 77). Fixed rules the team sets in
// Console 1 (Delivery rules > At the door); nothing here is AI. Amounts in paise.
//
// * Arrived only within the radius of the customer's pin (the server checks the rider's latest
//   location). "Customer not answering" unlocks after the wait and the calls since arrival; every
//   call is logged before the app dials. The record is the proof before a customer is penalised.
// * Failed or refused: support files it and an admin approves; the penalty (delivery fee +
//   handling fee + the rider's trip + packing + the gateway fee on online payments) is kept from a
//   prepaid refund or owed as dues. Open dues turn cash on delivery off until paid or waived.
// * A 4-digit delivery code on the customer's order page; the rider enters it for cash orders over
//   ₹1,000, orders over ₹2,000, B2B orders and any delivery away from the pin.
// * Rider help: the store, support, and an emergency long press that alerts admins.
import type { Client } from "./client";
import { errorMessage } from "./errors";
import { formatInr } from "@ration/shared";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export interface DoorRules {
  radius_m: number;
  location_fresh_min: number;
  wait_min: number;
  wait_calls: number;
  b2b_wait_min: number;
  b2b_wait_calls: number;
  code_cash_above: number;
  code_any_above: number;
  code_b2b: boolean;
  code_tries: number;
  packing_cost: number;
  gateway_fee_pct: number;
  cod_off_years: number;
  /** E.164 without "+"; null: the brand's support number (brand_support_phone). */
  support_phone: string | null;
  emergency_phone: string;
  brand_support_phone?: string | null;
  updated_at?: string;
  updated_by_name?: string | null;
}

/** What the rider app (and the Console) knows about an order at the door. */
export interface DoorState {
  order_id: string;
  status: string;
  channel: string;
  radius_m: number;
  arrived_at: string | null;
  arrived_m: number | null;
  /** Calls since arriving. */
  calls: number;
  calls_total: number;
  last_call_at: string | null;
  wait_min: number;
  calls_needed: number;
  /** When the wait is over (arrival + wait). */
  unlock_at: string | null;
  can_give_up: boolean;
  gave_up_at: string | null;
  gave_up_kind: "not_answering" | "refused" | null;
  code_required: boolean;
  code_override: boolean;
  code_tries_left: number;
  code_locked: boolean;
  delivered_m: number | null;
  away_reason: string | null;
  flagged_at: string | null;
  flag_cleared_at: string | null;
}

export type DoorEventKind = "arrived" | "call" | "not_answering" | "refused" | "delivered" | "delivered_away" | "wrong_code" | "code_override" | "flag_cleared";
export const DOOR_EVENT_LABEL: Record<DoorEventKind, string> = {
  arrived: "Arrived at the door",
  call: "Called the customer",
  not_answering: "Gave up: customer not answering",
  refused: "Customer refused at the door",
  delivered: "Delivered at the door",
  delivered_away: "Delivered away from the pin",
  wrong_code: "Wrong delivery code",
  code_override: "Admin let it go without the code",
  flag_cleared: "Flag cleared",
};

export interface OrderDoor extends DoorState {
  proof: string | null;
  record: {
    rider_name: string | null;
    gave_up_m: number | null;
    calls_made: number | null;
    code_override_at: string | null;
    code_override_note: string | null;
    override_by_name: string | null;
    flag_note: string | null;
    cleared_by_name: string | null;
  } | null;
  events: { kind: DoorEventKind; at: string; distance_m: number | null; note: string | null; lat: number | null; lng: number | null; by: string | null }[];
  dues: Dues | null;
  cod_blocked: boolean;
}

export interface PenaltyBreakdown {
  delivery_fee: number;
  handling_fee: number;
  rider_pay: number;
  packing: number;
  gateway_fee: number;
  gateway_fee_pct?: number;
  proof?: string;
}

/** The penalty as a support request shows it (support_approvals.details.penalty). */
export interface PenaltyPreview extends Partial<PenaltyBreakdown> {
  applies: boolean;
  why?: "reason" | "no_arrival" | "no_wait";
  total: number;
  prepaid: number;
  from_refund: number;
  owed: number;
}

export type DuesStatus = "open" | "paid" | "waived";
export interface Dues {
  id: string;
  order_id: string;
  order_number: string;
  reason: "customer_not_responding" | "refused";
  amount: number;
  breakdown: PenaltyBreakdown;
  from_refund: number;
  owed: number;
  status: DuesStatus;
  paid_via: "refund" | "online" | "wallet" | "cash" | null;
  settled_at: string | null;
  created_at: string;
}
export interface AdminDues extends Dues {
  customer: string | null;
  customer_phone: string | null;
  settled_by_name: string | null;
  settle_note: string | null;
}
export interface MyDues {
  cod_blocked: boolean;
  open_total: number;
  dues: Dues[];
}

export const DUES_REASON_LABEL: Record<Dues["reason"], string> = { customer_not_responding: "Not reachable at the door", refused: "Refused at the door" };
export const DUES_STATUS_LABEL: Record<DuesStatus, string> = { open: "Due", paid: "Paid", waived: "Waived" };
export const DUES_PAID_VIA_LABEL: Record<NonNullable<Dues["paid_via"]>, string> = { refund: "kept from the refund", online: "paid online", wallet: "paid from the wallet", cash: "paid in cash" };

/** "Delivery fee ₹25 + handling ₹5 + …" for the customer and the Console. */
export const penaltyLines = (b: Partial<PenaltyBreakdown>): { label: string; amount: number }[] =>
  [
    { label: "Delivery fee", amount: b.delivery_fee ?? 0 },
    // pricing build (0141): handling_fee is carry bags and the small cart fee now (an old order's handling fee).
    { label: "Carry bags and small cart fee", amount: b.handling_fee ?? 0 },
    { label: "Delivery partner's trip", amount: b.rider_pay ?? 0 },
    { label: "Packing material", amount: b.packing ?? 0 },
    { label: "Payment gateway fee", amount: b.gateway_fee ?? 0 },
  ].filter((l) => l.amount > 0);

/** Why cash on delivery is off, in one line for checkout. */
export const codBlockedText = (d: Pick<MyDues, "open_total">): string =>
  `Cash on delivery is off until your dues of ${formatInr(d.open_total)} are paid. Pay them in Account > Dues.`;

export interface DeliverResult {
  delivered: boolean;
  away?: boolean;
  distance_m?: number | null;
  error?: "WRONG_CODE" | "CODE_LOCKED";
  tries_left?: number;
}

export interface RiderHelp {
  order_id: string | null;
  store_name: string | null;
  store_phone: string | null;
  support_phone: string | null;
  emergency_phone: string;
}

export interface DoorFlag {
  order_id: string;
  order_number: string;
  total: number;
  payment_method: string;
  channel: string;
  store: string;
  flagged_at: string;
  delivered_m: number | null;
  away_reason: string | null;
  rider_id: string | null;
  rider: string | null;
  flag_cleared_at: string | null;
  cleared_by: string | null;
  flag_note: string | null;
  code_override: boolean;
}

export interface SosAlert {
  id: string;
  status: "open" | "handled";
  created_at: string;
  rider_id: string;
  rider: string | null;
  rider_phone: string | null;
  order_id: string | null;
  order_number: string | null;
  order_status: string | null;
  store: string | null;
  lat: number | null;
  lng: number | null;
  location_at: string | null;
  live_lat: number | null;
  live_lng: number | null;
  live_at: string | null;
  handled_at: string | null;
  handled_by: string | null;
  handled_note: string | null;
}

/** A Google Maps link to a point. */
export const mapLink = (lat: number, lng: number): string => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

/** The checkout for dues (pay-dues), in the same shape as an order's Cashfree checkout. */
export interface DuesCheckout {
  dues_id: string;
  amount: number;
  status: DuesStatus;
  checkout: {
    provider: "cashfree";
    cf_order_id: string;
    payment_session_id: string;
    mode: "sandbox" | "production";
    hosted_url: string | null;
    amount: number;
    order_number: string;
  } | null;
}

const invoke = async <T>(client: Client, body: Record<string, unknown>): Promise<T> => {
  const { data, error } = await client.functions.invoke<T>("pay-dues", { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      const payload = (await ctx.json().catch(() => null)) as { error?: string } | null;
      if (payload?.error) throw new Error(payload.error);
    }
    throw new Error(error.message);
  }
  return data as T;
};

export const createDoorApi = (client: Client) => ({
  rider: {
    state: (orderId: string): Promise<DoorState> => call(client, "rider_door_state", { p_order_id: orderId }),
    /** Within the radius of the pin only (send the location first). */
    arrived: (orderId: string): Promise<DoorState> => call(client, "rider_arrived", { p_order_id: orderId }),
    /** Logged before the app dials. */
    logCall: (orderId: string): Promise<DoorState> => call(client, "rider_log_call", { p_order_id: orderId }),
    /** After the wait and the calls: a ticket for support (the order does not change). */
    notAnswering: (orderId: string, note?: string): Promise<{ ticket_id: string; ticket_number: string; existing: boolean; state: DoorState }> =>
      call(client, "rider_ask_failed_delivery", { p_order_id: orderId, p_note: note || undefined }),
    refused: (orderId: string, note?: string): Promise<{ ticket_id: string; ticket_number: string; existing: boolean; state: DoorState }> =>
      call(client, "rider_customer_refused", { p_order_id: orderId, p_note: note || undefined }),
    /** Delivered; a wrong code answers delivered: false (the attempt is kept), and is thrown here. */
    deliver: async (orderId: string, opts: { collectedVia?: "cash" | "upi"; note?: string; code?: string; awayReason?: string } = {}): Promise<DeliverResult> => {
      const r = await call<DeliverResult>(client, "rider_deliver", {
        p_order_id: orderId,
        p_collected_via: opts.collectedVia,
        p_note: opts.note || undefined,
        p_code: opts.code || undefined,
        p_away_reason: opts.awayReason || undefined,
      });
      if (!r.delivered) throw new Error(r.error === "WRONG_CODE" ? `WRONG_CODE:${r.tries_left ?? 0}` : (r.error ?? "INVALID_TRANSITION"));
      return r;
    },
    help: (orderId?: string | null): Promise<RiderHelp> => call(client, "rider_help", { p_order_id: orderId ?? undefined }),
    sos: (orderId: string | null, position: { lat: number; lng: number } | null): Promise<{ id: string; emergency_phone: string }> =>
      call(client, "rider_sos", { p_order_id: orderId ?? undefined, p_lat: position?.lat, p_lng: position?.lng }),
  },
  customer: {
    /** The code for an open order (null once delivered or cancelled), and whether the rider is at the door. */
    code: (orderId: string): Promise<{ code: string; required: boolean; arrived_at: string | null } | null> => call(client, "order_delivery_code", { p_order_id: orderId }),
    dues: (): Promise<MyDues> => call(client, "my_dues"),
    payFromWallet: (duesId: string): Promise<MyDues> => call(client, "pay_dues_from_wallet", { p_dues_id: duesId }),
    /** Opens (or reopens) the Cashfree checkout for dues. */
    payOnline: (duesId: string): Promise<DuesCheckout> => invoke(client, { dues_id: duesId, action: "start" }),
    /** After the checkout closes: asks Cashfree and records what went through. */
    checkOnline: (duesId: string): Promise<{ dues_id: string; status: DuesStatus; payment: "paid" | "pending" | "failed" | "none" }> =>
      invoke(client, { dues_id: duesId, action: "check" }),
  },
  admin: {
    rules: (): Promise<DoorRules> => call(client, "admin_door_rules"),
    setRules: (patch: Partial<DoorRules>): Promise<DoorRules> => call(client, "admin_set_door_rules", { p_rules: patch }),
    order: (orderId: string): Promise<OrderDoor> => call(client, "admin_order_door", { p_order_id: orderId }),
    codeOverride: (orderId: string, note: string): Promise<OrderDoor> => call(client, "admin_door_code_override", { p_order_id: orderId, p_note: note }),
    flags: (openOnly = true): Promise<DoorFlag[]> => call<DoorFlag[] | null>(client, "admin_door_flags", { p_open_only: openOnly }).then((r) => r ?? []),
    clearFlag: (orderId: string, note: string): Promise<void> => call(client, "admin_clear_door_flag", { p_order_id: orderId, p_note: note }),
    dues: (status: DuesStatus | null = "open"): Promise<AdminDues[]> => call<AdminDues[] | null>(client, "admin_dues", { p_status: status }).then((r) => r ?? []),
    settleDues: (duesId: string, action: "waive" | "cash", note: string): Promise<void> => call(client, "admin_settle_dues", { p_dues_id: duesId, p_action: action, p_note: note }),
    sos: (openOnly = true): Promise<SosAlert[]> => call<SosAlert[] | null>(client, "admin_sos_alerts", { p_open_only: openOnly }).then((r) => r ?? []),
    handleSos: (id: string, note?: string): Promise<void> => call(client, "admin_handle_sos", { p_id: id, p_note: note || undefined }),
  },
});

/** Messages for the door's errors, for every app. */
export const describeDoorError = (e: unknown, radius = 200): string => {
  const m = errorMessage(e);
  const [code, detail] = [m.split(":")[0], m.split(":")[1]];
  const metres = detail && detail !== "?" ? `${detail} m` : null;
  switch (code) {
    case "LOCATION_REQUIRED":
      return "Your location is not coming through. Turn on location and wait a few seconds, then try again.";
    case "TOO_FAR":
      return `You are ${metres ?? "too far"} from the customer's pin. This works within ${radius} m of it.`;
    case "NOT_ARRIVED":
      return "Tap Arrived first, at the customer's address.";
    case "WAIT_NOT_OVER":
      return "Not yet: keep waiting and calling. The button opens once the wait and the calls are done.";
    case "NOT_OUT_FOR_DELIVERY":
      return "Only for an order you have picked up.";
    case "AWAY_REASON_REQUIRED":
      return `You are ${metres ?? "away"} from the customer's pin. To deliver here, write why and ask the customer for their delivery code.`;
    case "CODE_REQUIRED":
      return "Ask the customer for their 4-digit delivery code (on their order page).";
    case "WRONG_CODE":
      return `That code is wrong.${detail ? ` ${detail} ${detail === "1" ? "try" : "tries"} left.` : ""}`;
    case "CODE_LOCKED":
      return "Too many wrong codes. Call support: an admin can let this order go without the code.";
    case "COLLECTION_REQUIRED":
      return "Choose whether the customer paid by cash or UPI.";
    case "COD_BLOCKED_DUES":
      return "Cash on delivery is off until your dues are paid. Pay them in Account > Dues, or pay online.";
    case "INSUFFICIENT_WALLET":
      return "Your RationMart wallet does not have enough balance.";
    case "WALLET_OFF":
      return "The wallet is not available right now. Please pay online or at a store.";
    case "DUES_SETTLED":
      return "These dues are already settled.";
    // build pay: the last checkout could not be stopped while a payment on it is going through.
    case "PAYMENT_IN_PROGRESS":
      return "Your last payment is still going through. Please wait a minute and try again.";
    case "PAYMENT_UNAVAILABLE":
      return "Online payment is not available right now. Pay from your RationMart wallet or try again later.";
    case "REASON_REQUIRED":
      return "Write the reason.";
    case "BAD_RULES":
      return "Check the values: one of them is outside what is allowed.";
    case "FORBIDDEN":
      return "You do not have permission to do that.";
    case "ORDER_NOT_FOUND":
      return "This order is no longer assigned to you.";
    case "INVALID_TRANSITION":
      return "That step is not available yet.";
    default:
      return m;
  }
};
