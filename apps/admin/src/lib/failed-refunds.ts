"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "./supabase";

// Failed refunds (money build, 0161, R50): refunds the gateway could not make (six errors, or cancelled
// by it). An admin tries one again or records that it was paid by bank or UPI transfer; both are logged
// under that admin. Built once here, so Console 2 has it too.
const db = supabase as unknown as SupabaseClient;

export interface FailedRefund {
  id: string;
  amount: number;
  reason: string | null;
  status: "failed" | "pending" | "processing" | "submitted" | "processed" | "paid_outside";
  last_error: string | null;
  attempts: number;
  asked_at: string;
  failed_at: string;
  order_id: string;
  order_number: string;
  store_code: string | null;
  customer_name: string | null;
  provider: string;
  method: string | null;
  resolved_at: string | null;
  resolved_by_name: string | null;
  resolve_note: string | null;
  paid_reference: string | null;
  /** The payment still holds the amount, so the gateway can be asked again. */
  can_retry: boolean;
  /**
   * Why Try again is not offered (rvmoney, 0167): gateway_cancelled, Cashfree cancelled or rejected this
   * refund and takes its id only once; no_room, the payment no longer holds the amount.
   */
  no_retry?: "gateway_cancelled" | "no_room" | null;
}

export interface FailedRefunds {
  failed: FailedRefund[];
  /** Tried again or paid by transfer in the last 30 days. */
  settled: FailedRefund[];
}

const rpc = async <T>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export const failedRefundsKey = ["failed-refunds"] as const;

export const failedRefunds = {
  list: () => rpc<FailedRefunds>("admin_failed_refunds"),
  retry: (id: string) => rpc<FailedRefund>("admin_refund_retry", { p_refund_id: id }),
  paidOutside: (id: string, reference: string, note?: string | null) =>
    rpc<FailedRefund>("admin_refund_paid_outside", { p_refund_id: id, p_reference: reference, p_note: note?.trim() || null }),
};

const MESSAGES: Record<string, string> = {
  NOT_FAILED: "This refund is no longer failed. Refresh the list.",
  REFUND_EXCEEDS_PAYMENT: "The payment no longer holds this amount (another refund took it). Pay it by bank or UPI transfer instead.",
  GATEWAY_CANCELLED: "Cashfree cancelled this refund, and it cannot be sent again. Pay it by bank or UPI transfer instead.",
  REFERENCE_REQUIRED: "Type the transfer's reference (3 to 100 characters).",
  FORBIDDEN: "Only admins can do this.",
};

/** Why Try again is not offered on a failed refund (rvmoney). */
export const NO_RETRY: Record<string, string> = {
  gateway_cancelled: "Cashfree cancelled it, so it cannot be sent again: pay it by transfer.",
  no_room: "The payment no longer holds this amount: pay it by transfer.",
};

export const describeFailedRefundError = (e: unknown): string | null => {
  const m = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  return Object.entries(MESSAGES).find(([k]) => m.includes(k))?.[1] ?? null;
};
