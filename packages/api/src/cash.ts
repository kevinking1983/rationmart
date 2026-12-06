// Rider cash, confirmed at every hand (cash build, 0171; review point 128). Fixed rules the owner sets in
// Console 1 (Riders > Delivery rules > Cash); nothing here is AI.
//
// * The rider confirms each handover the store recorded (amount and store) in the delivery app. A different
//   answer shows as "Doesn't match" for an admin on Ops > Cash; nothing changes by itself.
// * The store records "handed Rs X to the admin"; an admin confirms "I took Rs X" (the admin's own record).
// * Alerts for the admins (Dashboard > Alerts, kind 'cash'); a rider above the limit may be paused by an admin.
import type { Client } from "./client";
import { errorMessage } from "./errors";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

/** Settings > Cash (cash_rules). Amounts in paise. */
export interface CashRules {
  rider_cash_limit: number;
  store_alert_amount: number;
  rider_handover_hours: number;
  updated_at?: string;
  updated_by_name?: string | null;
}

/** What the delivery app shows: the pause, the cash held, the handovers to confirm and the week's answers. */
export interface RiderCashStatus {
  held: number;
  limit: number;
  confirm_hours: number;
  paused: { reason: string; at: string } | null;
  to_confirm: { id: string; store_id: string; store: string; amount: number; at: string; received_by: string }[];
  answered: { id: string; store: string; amount: number; at: string; rider_amount: number; store_ok: boolean; answered_at: string; matches: boolean }[];
}

export interface StoreCash {
  store_id: string;
  name: string;
  code: string | null;
  /** Received from riders (all time, handovers as corrected). */
  received: number;
  /** Handed to the admin (the admin's amount once confirmed, else the store's). */
  handed: number;
  confirmed: number;
  /** Recorded by the store, not confirmed by an admin yet. */
  waiting: number;
  /** Still at the store (no time limit to the admin since 0189: only the alert amount). */
  at_store: number;
  /** Above the store alert amount. */
  over: boolean;
}

export type CashMatch = "waiting" | "confirmed" | "mismatch";

export interface StoreCashHandover {
  id: string;
  store_id: string;
  store: string;
  amount: number;
  note: string | null;
  recorded_at: string;
  recorded_by: string;
  /** The signed-in person recorded it (they cannot confirm it). */
  mine: boolean;
  admin_answered_at: string | null;
  admin_amount: number | null;
  admin_note: string | null;
  admin_by: string | null;
  match: CashMatch;
}

export interface RiderCashRow {
  rider_id: string;
  name: string;
  phone: string | null;
  held: number;
  /** Collected longer ago than the rider's handover time and not handed over. */
  late: number;
  over: boolean;
  paused: { reason: string; at: string; held: number; by: string } | null;
}

export interface CashMismatch {
  id: string;
  rider_id: string;
  rider: string;
  store_id: string;
  store: string;
  amount: number;
  created_at: string;
  received_by: string;
  rider_amount: number;
  rider_store_ok: boolean;
  rider_note: string | null;
  rider_answered_at: string;
  corrections: number;
}

export interface CashWaiting {
  id: string;
  rider_id: string;
  rider: string;
  store: string;
  amount: number;
  created_at: string;
  late: boolean;
}

/** Ops > Cash: the stores (their staff and admins); riders, mismatches and waiting confirmations (admins; null for staff). */
export interface CashOverview {
  rules: Omit<CashRules, "updated_at" | "updated_by_name">;
  stores: StoreCash[];
  to_admin: StoreCashHandover[];
  riders: RiderCashRow[] | null;
  mismatches: CashMismatch[] | null;
  waiting: CashWaiting[] | null;
}

/** A handover's rider confirmation on the day's list (null: recorded before riders confirmed them). */
export interface HandoverRiderAnswer {
  rider_match: CashMatch | null;
  rider_amount: number | null;
  rider_store_ok: boolean | null;
  rider_note: string | null;
  rider_answered_at: string | null;
  checked_at: string | null;
  check_note: string | null;
  checked_by: string | null;
}

/**
 * The cash alert's case (console_alerts kind 'cash', details.what). store_late and admin_unconfirmed are no longer
 * opened (money build, 0189: no time limit from the store to the admin); kept for the alerts closed before.
 */
export type CashAlertWhat = "rider_late" | "rider_unconfirmed" | "rider_limit" | "store_late" | "admin_unconfirmed" | "store_amount";

export const createCashApi = (client: Client) => ({
  rider: {
    status: (): Promise<RiderCashStatus> => call<RiderCashStatus>(client, "rider_cash_status"),
    /** The amount handed over and whether it was at this store; once only. */
    confirm: (id: string, amount: number, storeOk: boolean, note?: string | null): Promise<{ matches: boolean }> =>
      call(client, "rider_confirm_handover", { p_id: id, p_amount: amount, p_store_ok: storeOk, p_note: note || null }),
  },
  overview: (storeId: string | null): Promise<CashOverview> => call<CashOverview>(client, "cash_overview", { p_store_id: storeId }),
  /** The store's staff: cash handed to the admin (never more than the store holds). */
  recordStoreCash: (storeId: string, amount: number, note?: string | null): Promise<string> =>
    call<string>(client, "staff_record_store_cash", { p_store_id: storeId, p_amount: amount, p_note: note || null }),
  admin: {
    /** "I took Rs X": another amount needs a note and shows as "Doesn't match". */
    confirmStoreCash: (id: string, amount: number, note?: string | null): Promise<{ matches: boolean }> =>
      call(client, "admin_confirm_store_cash", { p_id: id, p_amount: amount, p_note: note || null }),
    /** A mismatch looked at, the records left as they are. */
    checkHandover: (id: string, note: string): Promise<void> => call<void>(client, "admin_check_handover", { p_id: id, p_note: note }),
    pause: (riderId: string, reason: string): Promise<void> => call<void>(client, "admin_freeze_rider", { p_rider_id: riderId, p_reason: reason }),
    unpause: (riderId: string, note?: string | null): Promise<void> => call<void>(client, "admin_unfreeze_rider", { p_rider_id: riderId, p_note: note || null }),
    rules: (): Promise<CashRules> => call<CashRules>(client, "admin_cash_rules"),
    setRules: (patch: Partial<CashRules>): Promise<CashRules> => call<CashRules>(client, "admin_set_cash_rules", { p_rules: patch }),
  },
});

export type CashApi = ReturnType<typeof createCashApi>;

/** The cash calls' refusals in plain words (null when it is not one of them). */
export const describeCashError = (e: unknown): string | null => {
  const m = errorMessage(e);
  const atStore = /^MORE_THAN_AT_STORE:(\d+)$/.exec(m);
  if (atStore) return `That is more than the rider cash at this store (₹${(Number(atStore[1]) / 100).toLocaleString("en-IN")}). Check the amount.`;
  const map: Record<string, string> = {
    ALREADY_ANSWERED: "This has already been answered.",
    NOT_A_MISMATCH: "This handover matches: there is nothing to check.",
    SAME_PERSON: "You recorded this yourself: another admin confirms it.",
    REASON_REQUIRED: "Write a short note saying why.",
    NOT_OVER_LIMIT: "This rider is not above the cash limit, so they cannot be paused.",
    ALREADY_PAUSED: "This rider is already paused.",
    NOT_PAUSED: "This rider is not paused.",
    RIDER_PAUSED: "This rider is paused by an admin (cash above the limit) and cannot get new orders.",
    BAD_RULES: "Check the values: one of them is outside what is allowed.",
  };
  return map[m] ?? null;
};

/** The words for each cash alert on Dashboard > Alerts (rupee amounts given as text). */
export const cashAlertText = (what: string, d: Record<string, unknown>, rupees: (p: number) => string): string => {
  const n = (k: string) => (typeof d[k] === "number" ? (d[k] as number) : 0);
  const s = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  switch (what) {
    case "rider_late":
      return `${s("rider") || "A rider"} still has ${rupees(n("amount"))} collected more than ${n("hours")} hours ago (holding ${rupees(n("held"))} in all).`;
    case "rider_unconfirmed":
      return `${s("rider") || "A rider"} has not confirmed handing ${rupees(n("amount"))} at ${s("store") || "the store"} for more than ${n("hours")} hours.`;
    case "rider_limit":
      return `${s("rider") || "A rider"} holds ${rupees(n("held"))}, above the ${rupees(n("limit"))} limit${d.paused ? " (paused)" : ""}.`;
    case "store_late":
      return `${s("store") || "A store"} still has ${rupees(n("amount"))} of rider cash received more than ${n("hours")} hours ago (${rupees(n("at_store"))} there in all).`;
    case "admin_unconfirmed":
      return `${s("store") || "A store"} recorded handing ${rupees(n("amount"))} to the admin, not confirmed for more than ${n("hours")} hours.`;
    case "store_amount":
      return `${s("store") || "A store"} holds ${rupees(n("at_store"))} of uncollected cash, above the ${rupees(n("alert_amount"))} alert amount.`;
    default:
      return "Cash needs a look.";
  }
};
