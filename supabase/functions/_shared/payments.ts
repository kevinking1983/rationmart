/**
 * Background payment work, run by the payments-worker function (and inline after a
 * cancellation so refunds usually start at once), for whichever gateway took the money:
 *
 *   processDueRefunds     sends queued refunds (public.refunds) to Cashfree or Razorpay; failures
 *                         are retried with backoff by the database, then marked failed.
 *   reconcileUnpaidOrders asks the gateway about online orders still unpaid after 30 minutes: a
 *                         payment that went through places the order (its webhook was lost),
 *                         otherwise the order expires and its stock is released.
 *   settleCashfreeOrder   records every successful payment on a Cashfree order (idempotent:
 *                         confirm_payment records each payment once) and says where it stands.
 *   checkSubmittedRefunds asks the gateway about refunds left "submitted" for hours (their webhook
 *                         was lost) and records the answer as the webhook would (money build, 0161).
 *   checkSubmittedExtraRefunds  the same for money paid twice (extra_payments; rvmoney, 0167).
 *   closeStandingCheckouts  closes at the gateway the online checkouts of prepaid standing orders that went
 *                         to cash at the door at the delivery-day switch (leftovers build, 0185).
 */
import {
  type CashfreeConfig,
  type CashfreeState,
  cashfreeState,
  createCashfreeRefund,
  fetchCashfreePayments,
  fetchCashfreeRefund,
  mapCashfreeGroup,
  terminateCashfreeOrder,
  toPaise,
} from "./cashfree.ts";
import { createRazorpayRefund, fetchRazorpayOrderPayments, findRazorpayRefund, mapRazorpayMethod, type RazorpayConfig } from "./razorpay.ts";
import { cashfreeRefundSpeed, razorpayRefundSpeed, type RefundSpeed, tookStandard } from "./refundSpeed.ts";

/** The part of the Supabase client this needs (the tests pass a fake). */
export interface Db {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export interface GatewayConfigs {
  razorpay: RazorpayConfig | null;
  cashfree: CashfreeConfig | null;
  /** Cashfree's test mode: the demo store's orders (0116). */
  cashfreeTest?: CashfreeConfig | null;
}

type Fetch = typeof fetch;

const call = async (db: Db, fn: string, args: Record<string, unknown>): Promise<unknown> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
};

interface DueRefund {
  refund_id: string;
  payment_id: string;
  provider: string;
  provider_order_id: string | null;
  provider_payment_id: string;
  amount: number;
  order_id: string;
  attempts: number;
  /** recall build (0195, point 216): instant or standard while Small refunds in minutes is On; empty (or absent): as before. */
  speed?: RefundSpeed;
}

/**
 * The Cashfree keys for an order: the demo store's orders (0116) were paid in test mode, every
 * other with the main keys. Null when those keys are not set.
 */
export const cashfreeFor = async (db: Db, cfg: GatewayConfigs, orderId: string): Promise<CashfreeConfig | null> =>
  (await call(db, "payment_test_mode", { p_order_id: orderId })) === true ? cfg.cashfreeTest ?? null : cfg.cashfree;

type Attempt = { p_provider_refund_id: string | null; p_provider_status: string | null; p_error: string | null };
/** The attempt, and whether the gateway took an instant refund at standard speed (recall build, 0195). */
type Sent = Attempt & { standard?: boolean };

const sendRefund = async (db: Db, r: DueRefund, cfg: GatewayConfigs, f: Fetch): Promise<Sent> => {
  if (r.provider === "cashfree") {
    const cashfree = await cashfreeFor(db, cfg, r.order_id);
    if (!cashfree) throw new Error("CASHFREE_NOT_CONFIGURED");
    if (!r.provider_order_id) throw new Error("CASHFREE_ORDER_MISSING");
    const refund = await createCashfreeRefund(cashfree, r.provider_order_id, r.amount, r.refund_id, `RationMart refund ${r.refund_id.slice(0, 8)}`, f, cashfreeRefundSpeed(r.speed));
    // An error with Cashfree's refund id: Cashfree's own answer for this refund id, which it takes only
    // once, so the database fails the refund at once and keeps the id (rvmoney, 0167; no Try again).
    if (refund.refund_status === "CANCELLED" || refund.refund_status === "REJECTED") return { p_provider_refund_id: String(refund.cf_refund_id), p_provider_status: null, p_error: "Refund cancelled at Cashfree" };
    return { p_provider_refund_id: String(refund.cf_refund_id), p_provider_status: refund.refund_status === "SUCCESS" ? "processed" : "pending", p_error: null, standard: tookStandard(r.speed, refund) };
  }
  if (!cfg.razorpay) throw new Error("RAZORPAY_NOT_CONFIGURED");
  // A try again: the last one may have refunded with its answer lost, and Razorpay would refund twice.
  const made = r.attempts > 1 ? await findRazorpayRefund(cfg.razorpay, r.provider_payment_id, r.refund_id, f) : null;
  const refund = made ?? (await createRazorpayRefund(cfg.razorpay, r.provider_payment_id, r.amount, { order_id: r.order_id, refund_id: r.refund_id }, r.refund_id, f, razorpayRefundSpeed(r.speed)));
  return { p_provider_refund_id: refund.id, p_provider_status: refund.status, p_error: null, standard: tookStandard(r.speed, refund as { speed_processed?: string | null }) };
};

export const processDueRefunds = async (db: Db, cfg: GatewayConfigs, limit = 10, f: Fetch = fetch): Promise<{ sent: number; failed: number }> => {
  const due = (await call(db, "claim_due_refunds", { p_limit: limit })) as DueRefund[] | null;
  let sent = 0;
  let failed = 0;
  for (const r of due ?? []) {
    let result: Sent;
    try {
      result = await sendRefund(db, r, cfg, f);
    } catch (e) {
      result = { p_provider_refund_id: null, p_provider_status: null, p_error: e instanceof Error ? e.message : String(e) };
    }
    // recall build (0195): an instant refund the gateway took at standard speed is recorded so (no "minutes", no fee).
    const { standard, ...attempt } = result;
    if (standard) {
      const { error: speedError } = await db.rpc("record_refund_speed", { p_refund_id: r.refund_id, p_speed: "standard" });
      if (speedError) console.error(`refund ${r.refund_id}: could not record its standard speed:`, speedError.message);
    }
    result = attempt;
    if (result.p_error) {
      failed++;
      console.error(`refund ${r.refund_id} (${r.provider}) attempt ${r.attempts} failed:`, result.p_error);
    } else {
      sent++;
    }
    const { error: recordError } = await db.rpc("record_refund_attempt", { p_refund_id: r.refund_id, ...result });
    if (recordError) console.error(`refund ${r.refund_id}: could not record the result:`, recordError.message);
  }
  return { sent, failed };
};

interface DueExtraRefund {
  id: string;
  provider: string;
  provider_order_id: string;
  provider_payment_id: string;
  amount: number;
  attempts: number;
}

/**
 * Money that came in and that we cannot use (build pay, 0160: a morning booking paid twice or with
 * another amount, dues paid twice or beyond what was owed) goes back on the Cashfree order that took
 * it, with the extra payment's id as our refund id (so trying again never refunds twice). These are
 * never test-mode payments (the webhook ignores test-signed money for dues and morning bookings).
 */
export const processExtraRefunds = async (db: Db, cfg: GatewayConfigs, limit = 10, f: Fetch = fetch): Promise<{ sent: number; failed: number }> => {
  const due = (await call(db, "claim_extra_refunds", { p_limit: limit })) as DueExtraRefund[] | null;
  let sent = 0;
  let failed = 0;
  for (const r of due ?? []) {
    let result: Attempt;
    try {
      if (r.provider !== "cashfree") throw new Error("ONLY_CASHFREE");
      if (!cfg.cashfree) throw new Error("CASHFREE_NOT_CONFIGURED");
      const refund = await createCashfreeRefund(cfg.cashfree, r.provider_order_id, r.amount, r.id, `RationMart money back ${r.id.slice(0, 8)}`, f);
      result = refund.refund_status === "CANCELLED" || refund.refund_status === "REJECTED"
        ? { p_provider_refund_id: String(refund.cf_refund_id), p_provider_status: null, p_error: "Refund cancelled at Cashfree" }
        : { p_provider_refund_id: String(refund.cf_refund_id), p_provider_status: refund.refund_status === "SUCCESS" ? "processed" : "pending", p_error: null };
    } catch (e) {
      result = { p_provider_refund_id: null, p_provider_status: null, p_error: e instanceof Error ? e.message : String(e) };
    }
    if (result.p_error) {
      failed++;
      console.error(`extra payment ${r.id} refund attempt ${r.attempts} failed:`, result.p_error);
    } else {
      sent++;
    }
    const { error: recordError } = await db.rpc("record_extra_refund_attempt", { p_id: r.id, ...result });
    if (recordError) console.error(`extra payment ${r.id}: could not record the result:`, recordError.message);
  }
  return { sent, failed };
};

/** Records the successful payments on a Cashfree order and says where it stands. */
export const settleCashfreeOrder = async (db: Db, cfg: CashfreeConfig, orderId: string, cfOrderId: string, f: Fetch = fetch): Promise<CashfreeState> => {
  const payments = await fetchCashfreePayments(cfg, cfOrderId, f);
  for (const p of payments.filter((x) => x.payment_status === "SUCCESS")) {
    await call(db, "confirm_payment", {
      p_order_id: orderId,
      p_provider_order_id: cfOrderId,
      p_provider_payment_id: String(p.cf_payment_id),
      p_method: mapCashfreeGroup(p.payment_group),
      p_raw: p,
      p_amount: toPaise(p.payment_amount),
      p_provider: "cashfree",
    });
  }
  return cashfreeState(payments);
};

interface StaleOrder {
  order_id: string;
  provider: string | null;
  provider_order_id: string | null;
  created_at: string;
  /** When the customer started paying (the gateway order attached; 0161); older databases: absent. */
  payment_started_at?: string | null;
}

/**
 * A payment can sit authorized (Razorpay) or pending (UPI at Cashfree) for a while; wait this long for
 * one, counted from when the customer started paying (0161: was the order's creation, so a standing
 * order made the night before and paid in the morning got no grace).
 */
const PENDING_GRACE_MS = 3 * 60 * 60 * 1000;

export const reconcileUnpaidOrders = async (db: Db, cfg: GatewayConfigs, f: Fetch = fetch): Promise<{ placed: number; expired: number }> => {
  const stale = (await call(db, "stale_unpaid_orders", { p_minutes: 30, p_limit: 20 })) as StaleOrder[] | null;
  let placed = 0;
  let expired = 0;
  for (const o of stale ?? []) {
    try {
      const young = Date.now() - Date.parse(o.payment_started_at ?? o.created_at) < PENDING_GRACE_MS;
      if (o.provider_order_id && o.provider === "cashfree") {
        const cashfree = await cashfreeFor(db, cfg, o.order_id);
        if (!cashfree) continue; // cannot ask Cashfree: the database's own 24-hour expiry still applies
        const state = await settleCashfreeOrder(db, cashfree, o.order_id, o.provider_order_id, f);
        if (state === "paid") {
          placed++;
          continue;
        }
        if (state === "pending" && young) continue;
        await terminateCashfreeOrder(cashfree, o.provider_order_id, f);
      } else if (o.provider_order_id) {
        if (!cfg.razorpay) continue;
        const payments = await fetchRazorpayOrderPayments(cfg.razorpay, o.provider_order_id);
        const captured = payments.filter((p) => p.status === "captured");
        for (const p of captured) {
          await call(db, "confirm_payment", {
            p_order_id: o.order_id,
            p_provider_order_id: o.provider_order_id,
            p_provider_payment_id: p.id,
            p_method: mapRazorpayMethod(p.method),
            p_raw: p,
            p_amount: p.amount,
            p_provider: "razorpay",
          });
        }
        if (captured.length) {
          placed++;
          continue;
        }
        if (payments.some((p) => p.status === "authorized") && young) continue;
      }
      if (await call(db, "expire_unpaid_order", { p_order_id: o.order_id })) expired++;
    } catch (e) {
      console.error(`unpaid order ${o.order_id}:`, e instanceof Error ? e.message : e);
    }
  }
  return { placed, expired };
};

interface SubmittedRefund {
  refund_id: string;
  payment_id: string;
  provider: string;
  provider_order_id: string | null;
  provider_payment_id: string | null;
  provider_refund_id: string | null;
  amount: number;
  order_id: string;
}

/**
 * Refunds the gateway accepted but whose result never came (the webhook was lost): claim_submitted_refunds
 * hands those submitted over 6 hours ago (each at most every 6 hours) and this asks the gateway. Done:
 * processed; cancelled, rejected or failed there: failed (the Console's failed-refund alert opens).
 * Still pending: asked again later.
 */
export const checkSubmittedRefunds = async (db: Db, cfg: GatewayConfigs, f: Fetch = fetch): Promise<{ processed: number; failed: number }> => {
  const due = (await call(db, "claim_submitted_refunds", { p_hours: 6, p_limit: 10 })) as SubmittedRefund[] | null;
  let processed = 0;
  let failed = 0;
  for (const r of due ?? []) {
    try {
      let state: "processed" | "failed" | null = null;
      let providerRefundId = r.provider_refund_id;
      let why = "";
      if (r.provider === "cashfree") {
        const cashfree = await cashfreeFor(db, cfg, r.order_id);
        if (!cashfree || !r.provider_order_id) continue;
        const refund = await fetchCashfreeRefund(cashfree, r.provider_order_id, r.refund_id, f);
        providerRefundId = providerRefundId ?? String(refund.cf_refund_id);
        if (refund.refund_status === "SUCCESS") state = "processed";
        else if (refund.refund_status === "CANCELLED" || refund.refund_status === "REJECTED") {
          state = "failed";
          why = "Refund cancelled at Cashfree";
        }
      } else if (r.provider === "razorpay") {
        if (!cfg.razorpay || !r.provider_payment_id) continue;
        const refund = await findRazorpayRefund(cfg.razorpay, r.provider_payment_id, r.refund_id, f);
        if (!refund) continue;
        providerRefundId = providerRefundId ?? refund.id;
        if (refund.status === "processed") state = "processed";
        else if (refund.status === "failed") {
          state = "failed";
          why = "Refund failed at Razorpay";
        }
      }
      if (!state) continue;
      await call(db, "record_refund_event", {
        p_provider_refund_id: providerRefundId,
        p_refund_id: r.refund_id,
        p_processed: state === "processed",
        p_error: state === "failed" ? why : null,
      });
      if (state === "processed") processed++;
      else failed++;
    } catch (e) {
      console.error(`submitted refund ${r.refund_id}:`, e instanceof Error ? e.message : e);
    }
  }
  return { processed, failed };
};

interface SubmittedExtraRefund {
  id: string;
  provider: string;
  provider_order_id: string;
  provider_refund_id: string | null;
  amount: number;
}

/**
 * rvmoney (0167): refunds of money paid twice (extra_payments) left "submitted" (their webhook lost)
 * are asked about too: claim_submitted_extra_refunds hands those submitted over 6 hours ago, each at
 * most every 6 hours. They are Cashfree refunds whose refund id is the extra payment's id. The answer
 * goes through record_refund_event as the webhook's would: a cancelled one fails and alerts the Console.
 */
export const checkSubmittedExtraRefunds = async (db: Db, cfg: GatewayConfigs, f: Fetch = fetch): Promise<{ processed: number; failed: number }> => {
  const due = (await call(db, "claim_submitted_extra_refunds", { p_hours: 6, p_limit: 10 })) as SubmittedExtraRefund[] | null;
  let processed = 0;
  let failed = 0;
  for (const r of due ?? []) {
    try {
      if (r.provider !== "cashfree" || !cfg.cashfree) continue;
      const refund = await fetchCashfreeRefund(cfg.cashfree, r.provider_order_id, r.id, f);
      const cancelled = refund.refund_status === "CANCELLED" || refund.refund_status === "REJECTED";
      if (refund.refund_status !== "SUCCESS" && !cancelled) continue;
      await call(db, "record_refund_event", {
        p_provider_refund_id: r.provider_refund_id ?? String(refund.cf_refund_id),
        p_refund_id: r.id,
        p_processed: !cancelled,
        p_error: cancelled ? "Refund cancelled at Cashfree" : null,
      });
      if (cancelled) failed++;
      else processed++;
    } catch (e) {
      console.error(`submitted extra refund ${r.id}:`, e instanceof Error ? e.message : e);
    }
  }
  return { processed, failed };
};

// ------------------------------------------------------------------------------------------------
// leftovers build (0185): a prepaid standing order not paid by the delivery-day switch is paid at the
// door (core.standing_to_door); its online checkout is closed there and queued here, so the customer
// cannot pay it online as well. Cashfree: a payment that went through meanwhile is recorded (paid; the
// database refunds what is not due), otherwise the order is terminated (closed). Razorpay orders cannot be
// closed: a payment found is recorded (paid), otherwise nothing more is done (gone; a later payment is
// refunded by confirm_payment as before). An error is tried again on the next run, for a day.
// ------------------------------------------------------------------------------------------------

interface StandingCheckout {
  payment_id: string;
  order_id: string;
  provider: string;
  provider_order_id: string | null;
  tries: number;
}

export const closeStandingCheckouts = async (db: Db, cfg: GatewayConfigs, f: Fetch = fetch): Promise<{ closed: number; paid: number; gone: number; failed: number }> => {
  const due = (await call(db, "standing_checkouts_to_close", { p_limit: 20 })) as StandingCheckout[] | null;
  const out = { closed: 0, paid: 0, gone: 0, failed: 0 };
  for (const c of due ?? []) {
    let outcome: "closed" | "paid" | "gone" | null = null;
    let error: string | null = null;
    try {
      if (!c.provider_order_id) outcome = "gone";
      else if (c.provider === "cashfree") {
        const cashfree = await cashfreeFor(db, cfg, c.order_id);
        if (!cashfree) continue; // the keys are not set here: left for a run that has them
        const state = await settleCashfreeOrder(db, cashfree, c.order_id, c.provider_order_id, f);
        if (state === "paid") outcome = "paid";
        else if (await terminateCashfreeOrder(cashfree, c.provider_order_id, f)) outcome = "closed";
        else error = "Cashfree did not close the checkout";
      } else if (c.provider === "razorpay") {
        if (!cfg.razorpay) continue;
        const captured = (await fetchRazorpayOrderPayments(cfg.razorpay, c.provider_order_id)).filter((p) => p.status === "captured");
        for (const p of captured) {
          await call(db, "confirm_payment", {
            p_order_id: c.order_id,
            p_provider_order_id: c.provider_order_id,
            p_provider_payment_id: p.id,
            p_method: mapRazorpayMethod(p.method),
            p_raw: p,
            p_amount: p.amount,
            p_provider: "razorpay",
          });
        }
        outcome = captured.length ? "paid" : "gone";
      } else outcome = "gone";
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    try {
      await call(db, "standing_checkout_closed", { p_payment_id: c.payment_id, p_outcome: outcome, p_error: error });
    } catch (e) {
      console.error(`standing checkout ${c.payment_id}:`, e instanceof Error ? e.message : e);
    }
    if (outcome) out[outcome]++;
    else out.failed++;
  }
  return out;
};
