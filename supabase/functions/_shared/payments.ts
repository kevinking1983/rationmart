/**
 * Background payment work, run by the payments-worker function (and inline after a
 * cancellation so refunds usually start at once):
 *
 *   processDueRefunds    sends queued refunds (public.refunds) to Razorpay; failures are
 *                        retried with backoff by the database, then marked failed.
 *   reconcileUnpaidOrders asks Razorpay about online orders still unpaid after 30 minutes:
 *                        a captured payment places the order (its webhook was lost),
 *                        otherwise the order expires and its stock is released.
 */
import { createRazorpayRefund, fetchRazorpayOrderPayments, mapRazorpayMethod, type RazorpayConfig } from "./razorpay.ts";
import type { adminClient } from "./supabase.ts";

type Db = ReturnType<typeof adminClient>;

interface DueRefund {
  refund_id: string;
  payment_id: string;
  provider_payment_id: string;
  amount: number;
  order_id: string;
  attempts: number;
}

export const processDueRefunds = async (db: Db, cfg: RazorpayConfig, limit = 10): Promise<{ sent: number; failed: number }> => {
  const { data, error } = await db.rpc("claim_due_refunds", { p_limit: limit });
  if (error) throw new Error(error.message);
  let sent = 0;
  let failed = 0;
  for (const r of (data ?? []) as DueRefund[]) {
    let result: { p_provider_refund_id: string | null; p_provider_status: string | null; p_error: string | null };
    try {
      const refund = await createRazorpayRefund(cfg, r.provider_payment_id, r.amount, { order_id: r.order_id, refund_id: r.refund_id }, r.refund_id);
      result = { p_provider_refund_id: refund.id, p_provider_status: refund.status, p_error: null };
      sent++;
    } catch (e) {
      result = { p_provider_refund_id: null, p_provider_status: null, p_error: e instanceof Error ? e.message : String(e) };
      failed++;
      console.error(`refund ${r.refund_id} attempt ${r.attempts} failed:`, result.p_error);
    }
    const { error: recordError } = await db.rpc("record_refund_attempt", { p_refund_id: r.refund_id, ...result });
    if (recordError) console.error(`refund ${r.refund_id}: could not record the result:`, recordError.message);
  }
  return { sent, failed };
};

interface StaleOrder {
  order_id: string;
  provider_order_id: string | null;
  created_at: string;
}

/** A payment can sit authorized for a while before Razorpay captures it; wait this long for one. */
const AUTHORIZED_GRACE_MS = 3 * 60 * 60 * 1000;

export const reconcileUnpaidOrders = async (db: Db, cfg: RazorpayConfig): Promise<{ placed: number; expired: number }> => {
  const { data, error } = await db.rpc("stale_unpaid_orders", { p_minutes: 30, p_limit: 20 });
  if (error) throw new Error(error.message);
  let placed = 0;
  let expired = 0;
  for (const o of (data ?? []) as StaleOrder[]) {
    try {
      if (o.provider_order_id) {
        const payments = await fetchRazorpayOrderPayments(cfg, o.provider_order_id);
        const captured = payments.filter((p) => p.status === "captured");
        for (const p of captured) {
          const { error: confirmError } = await db.rpc("confirm_payment", {
            p_order_id: o.order_id,
            p_provider_order_id: o.provider_order_id,
            p_provider_payment_id: p.id,
            p_method: mapRazorpayMethod(p.method),
            p_raw: p,
            p_amount: p.amount,
          });
          if (confirmError) throw new Error(confirmError.message);
        }
        if (captured.length) {
          placed++;
          continue;
        }
        if (payments.some((p) => p.status === "authorized") && Date.now() - Date.parse(o.created_at) < AUTHORIZED_GRACE_MS) continue;
      }
      const { data: done, error: expireError } = await db.rpc("expire_unpaid_order", { p_order_id: o.order_id });
      if (expireError) throw new Error(expireError.message);
      if (done) expired++;
    } catch (e) {
      console.error(`unpaid order ${o.order_id}:`, e instanceof Error ? e.message : e);
    }
  }
  return { placed, expired };
};
