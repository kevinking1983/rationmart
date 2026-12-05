/**
 * Deleting an account (0112; Google Play and the App Store require it in the app, and Play a web
 * page too). The person asks from the app's, the website's or the delivery app's Account; a
 * customer's account waits the grace days (Console > People > Account deletions), then is emptied
 * once nothing is open. A delivery partner's is closed by an admin. Orders, bills, payments, the
 * wallet and dues are kept under "Deleted customer", as the privacy policy says.
 */
import type { Client } from "./client";

type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

/** Where the request was made. */
export type DeletionSource = "app" | "website" | "rider_app";
/** What still runs: the erase waits for it. */
/** money build (0161): "dues": dues from a failed delivery still to pay hold the deletion too. */
export type DeletionWaitingFor = "open_orders" | "refunds" | "dues" | null;

export interface MyAccountDeletion {
  /** False for staff, shop and owner accounts: an admin closes those. */
  can_delete: boolean;
  kind: "customer" | "rider" | null;
  grace_days: number;
  /** When the account would be deleted if asked now (customers); shown before confirming. */
  erase_if_asked_now: string | null;
  /** A request is waiting. */
  waiting: boolean;
  requested_at: string | null;
  /** When the account is emptied (customers); null for a delivery partner (an admin closes it). */
  erase_after: string | null;
  waiting_for: DeletionWaitingFor;
  /** Paise: store credit that goes with the account. */
  wallet_balance: number;
  /** Paise still owed: the account is deleted once they are paid (money build, 0161). */
  dues: number;
}

export interface AccountDeletionRow {
  id: string;
  user_id: string;
  kind: "customer" | "rider";
  source: DeletionSource | "support";
  reason: string | null;
  status: "waiting" | "cancelled" | "done";
  requested_at: string;
  erase_after: string | null;
  done_at: string | null;
  cancelled_at: string | null;
  /** "Deleted customer" once done. */
  name: string | null;
  phone: string | null;
  waiting_for: DeletionWaitingFor;
  requested_by_name: string | null;
  /** Support filed it for the person. */
  filed_by_staff: boolean;
  cancelled_by_name: string | null;
  /** Null: the timed job. */
  done_by_name: string | null;
  summary: { kind: string; erased: Record<string, number>; kept: Record<string, number>; login_removed: boolean } | null;
}

export interface AccountDeletionList {
  grace_days: number;
  counts: { waiting: number; done: number; cancelled: number };
  requests: AccountDeletionRow[];
}

const MESSAGES: Record<string, string> = {
  STAFF_ACCOUNT: "This account works in the RationMart Console or runs a shop. Ask an admin to close it.",
  OPEN_ORDERS: "An order is still on its way. The account can be deleted once it is delivered or cancelled.",
  OPEN_REFUNDS: "A refund is still being paid. The account can be deleted once it is done.",
  OPEN_DUES: "Dues from a failed delivery are still to pay. The account can be deleted once they are paid or waived.",
  NOT_WAITING: "This request is no longer waiting.",
  // console build (0165, R23); rvconsole (0169): customers only (a delivery partner's request has no grace days).
  SECOND_ADMIN: "You filed this customer's request, so another admin deletes it now. Otherwise it is deleted after the grace days.",
  USER_NOT_FOUND: "No RationMart account uses that number.",
  FORBIDDEN: "Only admins can do this.",
  BAD_REQUEST: "Check the details and try again.",
  UNAUTHENTICATED: "Log in first.",
};

/** A readable message for an account deletion error. */
export const describeDeletionError = (e: unknown): string => {
  const msg = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  return MESSAGES[msg] ?? "Something went wrong. Check your internet connection and try again.";
};

/** What is kept and what goes, in the words every screen uses (the privacy policy says the same). */
export const DELETION_ERASED = [
  "Your name, phone number and e-mail",
  "Saved addresses, and the street address on past orders",
  "Your cart, family cart, monthly plan, saved choices and shopping history",
  "Reviews, notifications on your phones, and your words in help requests",
];
export const DELETION_KEPT = [
  "Orders, bills, payments and refunds (tax law), under \"Deleted customer\" with the area and pincode only",
  "Wallet entries and any dues, as records (the wallet balance cannot be used after deletion)",
  "B2B business details (GSTIN) on business orders, for the invoices",
];

/** What is kept, as the customer is told: no word of the wallet while the Wallet switch is Off (0114, wallet build). */
export const deletionKept = (walletOn: boolean): string[] =>
  walletOn ? DELETION_KEPT : DELETION_KEPT.map((t) => (t.startsWith("Wallet entries") ? "Any dues, as records" : t));

export const createAccountApi = (client: Client) => ({
  mine: () => call<MyAccountDeletion>(client, "my_account_deletion"),
  request: (source: DeletionSource, reason?: string) => call<MyAccountDeletion>(client, "request_account_deletion", { p_reason: reason?.trim() || null, p_source: source }),
  /** "Keep my account". */
  cancel: () => call<MyAccountDeletion>(client, "cancel_account_deletion"),

  // Admins (Console > People > Account deletions)
  list: (status?: AccountDeletionRow["status"] | null, limit = 200) => call<AccountDeletionList>(client, "admin_account_deletions", { p_status: status ?? null, p_limit: limit }),
  /** For a person who asked by phone or e-mail, once support checked it is them. */
  fileFor: (phone: string, reason?: string) => call<string>(client, "admin_request_account_deletion", { p_phone: phone, p_reason: reason?.trim() || null }),
  adminCancel: (id: string) => call<void>(client, "admin_cancel_account_deletion", { p_id: id }),
  eraseNow: (id: string) => call<AccountDeletionRow["summary"]>(client, "admin_erase_account_now", { p_id: id }),
  setGraceDays: (days: number) => call<unknown>(client, "admin_update_account_deletion_settings", { p_grace_days: days }),
});

// ---------------------------------------------------------------------------------------------
// Reporting an AI answer (0112; Google Play's AI-generated content rule). Every AI answer a
// customer sees has a Report button; the report goes to Console > AI features > AI reports.
// ---------------------------------------------------------------------------------------------
/** delivery_time_estimate: the delivery estimate on checkout and tracking; rider_assistant: the delivery app's voice (0127). */
export type AiReportFeature =
  | "voice_order"
  | "smart_search"
  | "photo_search"
  | "lens_search"
  | "list_to_cart"
  | "photo_reading"
  | "delivery_time_estimate"
  | "rider_assistant";
export type AiReportReason = "wrong" | "harmful" | "offensive" | "not_relevant" | "other";

export const AI_REPORT_REASONS: { key: AiReportReason; label: string }[] = [
  { key: "wrong", label: "Wrong or misleading" },
  { key: "not_relevant", label: "Not what I asked" },
  { key: "harmful", label: "Unsafe or harmful" },
  { key: "offensive", label: "Offensive" },
  { key: "other", label: "Something else" },
];

export interface AiReportInput {
  feature: AiReportFeature;
  /** What the AI answered, as shown. */
  answer: string;
  reason: AiReportReason;
  /** What the customer asked (typed or said); "(a photo)" for photos, which are never kept. */
  asked?: string | null;
  note?: string | null;
  recommendationId?: string | null;
  surface: "website" | "app";
}

export interface AiReportRow {
  id: string;
  feature: string;
  feature_name: string;
  recommendation_id: string | null;
  surface: "website" | "app";
  reason: AiReportReason;
  note: string | null;
  asked: string | null;
  answer: string;
  status: "new" | "reviewed" | "dismissed";
  staff_note: string | null;
  handled_at: string | null;
  handled_by_name: string | null;
  created_at: string;
  provider: string | null;
  model: string | null;
  suggestion_status: string | null;
}

export interface AiReportList {
  counts: { new: number; reviewed: number; dismissed: number };
  reports: AiReportRow[];
}

const REPORT_MESSAGES: Record<string, string> = {
  REPORT_LIMIT: "You have sent a lot of reports today. Try again tomorrow, or write to us from Help and support.",
  UNAUTHENTICATED: "Log in to send a report.",
  BAD_REQUEST: "Choose what is wrong and try again.",
};

export const describeReportError = (e: unknown): string => {
  const msg = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  return REPORT_MESSAGES[msg] ?? "Could not send the report. Check your internet connection and try again.";
};

export const createAiReportsApi = (client: Client) => ({
  report: (r: AiReportInput) =>
    call<string>(client, "report_ai_answer", {
      p_feature: r.feature,
      p_answer: r.answer.slice(0, 3000),
      p_reason: r.reason,
      p_asked: r.asked?.slice(0, 1000) ?? null,
      p_note: r.note?.trim().slice(0, 500) || null,
      p_recommendation_id: r.recommendationId ?? null,
      p_surface: r.surface,
    }),
  // Admins (Console > AI features > AI reports)
  list: (status: AiReportRow["status"] | null = "new", limit = 200) => call<AiReportList>(client, "admin_ai_reports", { p_status: status, p_limit: limit }),
  handle: (id: string, status: AiReportRow["status"], note?: string) => call<void>(client, "admin_handle_ai_report", { p_id: id, p_status: status, p_note: note ?? null }),
});
