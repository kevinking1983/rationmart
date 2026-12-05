/**
 * Paying for morning deliveries (0144): the whole booking upfront, and each paid change (more of an
 * item, an extra day, extra items). The same Cashfree checkout as orders and dues; the money is
 * recorded against the booking's payment (morning_payments), and each morning's order later carries
 * its share as a payments row, so a refund goes back to source through the normal paths. Kept apart
 * from the server so it can be tested with fakes.
 *
 *   start  opens a Cashfree order for the payment, or gives back the checkout still open for the
 *          same amount; a Cashfree order paid meanwhile is recorded instead.
 *   check  after the checkout closes: asks Cashfree about every checkout opened for the payment and
 *          records what went through (confirm_morning_payment records a payment once).
 */
import { type CashfreeOrder, type CashfreePayment, type CashfreeState, cashfreeState, mapCashfreeGroup, toPaise } from "../_shared/cashfree.ts";
import { HttpError } from "../_shared/http.ts";

export interface MorningPaymentInfo {
  payment_id: string;
  kind: "booking" | "increase" | "extra_day" | "extra_items";
  booking_number: string;
  amount: number;
  status: "created" | "captured" | "expired";
  /** failed (rvmoney, 0167): paid with another amount (refunded); no longer the open checkout. */
  attempts: { provider_order_id: string; amount: number; status: "created" | "captured" | "failed" }[];
}

/** What the handler needs: the database and Cashfree (the tests pass fakes). */
export interface MorningDeps {
  info(paymentId: string, userId: string): Promise<MorningPaymentInfo>;
  attach(paymentId: string, cfOrderId: string, amount: number): Promise<void>;
  confirm(cfOrderId: string, paymentId: string, amount: number, method: string | null, raw: unknown): Promise<string>;
  phone(): Promise<string>;
  cashfree: {
    mode: "sandbox" | "production";
    hostedUrl: string | null;
    create(p: { orderId: string; amountPaise: number; customerId: string; phone: string; note: string; tags: Record<string, string>; method: string }): Promise<CashfreeOrder>;
    order(cfOrderId: string): Promise<CashfreeOrder>;
    payments(cfOrderId: string): Promise<CashfreePayment[]>;
    /** Stops a Cashfree order; false when Cashfree did not stop it. */
    terminate(cfOrderId: string): Promise<boolean>;
  };
}

/** Cashfree order ids for morning payments: "MORN-" (never in an order number) + the payment id's start + time. */
export const morningCfOrderId = (paymentId: string, now = Date.now()): string => `MORN-${paymentId.replace(/[^A-Za-z0-9]/g, "").slice(0, 12)}_${now.toString(36)}`.slice(0, 45);
export const isMorningCfOrder = (cfOrderId: string): boolean => cfOrderId.startsWith("MORN-");

const NOTE: Record<MorningPaymentInfo["kind"], string> = {
  booking: "RationMart morning deliveries",
  increase: "RationMart morning deliveries: more of an item",
  extra_day: "RationMart morning deliveries: an extra day",
  extra_items: "RationMart morning deliveries: extra items",
};

export interface MorningCheckoutAnswer {
  payment_id: string;
  amount: number;
  status: MorningPaymentInfo["status"];
  checkout: Record<string, unknown> | null;
}

const settle = async (deps: MorningDeps, cfOrderId: string): Promise<CashfreeState> => {
  const payments = await deps.cashfree.payments(cfOrderId);
  for (const p of payments.filter((x) => x.payment_status === "SUCCESS")) {
    await deps.confirm(cfOrderId, String(p.cf_payment_id), toPaise(p.payment_amount), mapCashfreeGroup(p.payment_group), p);
  }
  return cashfreeState(payments);
};

const checkoutOf = (deps: MorningDeps, cf: CashfreeOrder, amount: number, bookingNumber: string) => ({
  provider: "cashfree",
  cf_order_id: cf.order_id,
  payment_session_id: cf.payment_session_id,
  mode: deps.cashfree.mode,
  hosted_url: deps.cashfree.hostedUrl,
  amount,
  order_number: bookingNumber,
});

/** method: "upi", "card" or "netbanking" (the customer's choice on the payment screen), else any. */
export const startMorningPayment = async (deps: MorningDeps, paymentId: string, userId: string, method = "any"): Promise<MorningCheckoutAnswer> => {
  const info = await deps.info(paymentId, userId);
  if (info.status === "captured") return { payment_id: info.payment_id, amount: info.amount, status: info.status, checkout: null };
  if (info.status !== "created") throw new HttpError(400, "PAYMENT_EXPIRED");
  const answer = { payment_id: info.payment_id, amount: info.amount, status: info.status };
  const open = info.attempts.find((a) => a.status === "created");
  if (open) {
    const cf = await deps.cashfree.order(open.provider_order_id);
    if (cf.order_status === "PAID") {
      await settle(deps, open.provider_order_id);
      const now = await deps.info(paymentId, userId);
      return { ...answer, status: now.status, checkout: null };
    }
    // A checkout still open is given back only when no particular way to pay was chosen this time.
    if (method === "any" && cf.order_status === "ACTIVE" && Math.round(cf.order_amount * 100) === info.amount && cf.payment_session_id) {
      return { ...answer, checkout: checkoutOf(deps, cf, info.amount, info.booking_number) };
    }
    // Closed (or another amount): the old Cashfree order takes nothing more.
    if (!(await deps.cashfree.terminate(open.provider_order_id))) {
      // build pay (R2): not stopped. Look again: paid meanwhile is recorded; one still open (a UPI
      // payment going through) is not left open beside a new checkout, or both could be paid.
      const again = await deps.cashfree.order(open.provider_order_id);
      if (again.order_status === "PAID") {
        await settle(deps, open.provider_order_id);
        const now = await deps.info(paymentId, userId);
        return { ...answer, status: now.status, checkout: null };
      }
      if (again.order_status === "ACTIVE") throw new HttpError(409, "PAYMENT_IN_PROGRESS", "Your last payment is still going through. Please wait a minute and try again.");
    }
  }
  const cf = await deps.cashfree.create({
    orderId: morningCfOrderId(info.payment_id),
    amountPaise: info.amount,
    customerId: userId,
    phone: await deps.phone(),
    note: `${NOTE[info.kind]} ${info.booking_number}`,
    tags: { ration_morning_payment_id: info.payment_id, booking_number: info.booking_number },
    method,
  });
  await deps.attach(info.payment_id, cf.order_id, info.amount);
  return { ...answer, checkout: checkoutOf(deps, cf, info.amount, info.booking_number) };
};

export const checkMorningPayment = async (deps: MorningDeps, paymentId: string, userId: string): Promise<{ payment_id: string; status: MorningPaymentInfo["status"]; payment: CashfreeState }> => {
  const info = await deps.info(paymentId, userId);
  let payment: CashfreeState = info.status === "captured" ? "paid" : "none";
  for (const a of info.attempts) {
    const state = await settle(deps, a.provider_order_id);
    if (state === "paid" || (state === "pending" && payment !== "paid") || (state === "failed" && payment === "none")) payment = state;
  }
  const now = await deps.info(paymentId, userId);
  return { payment_id: info.payment_id, status: now.status, payment: now.status === "captured" ? "paid" : payment };
};
