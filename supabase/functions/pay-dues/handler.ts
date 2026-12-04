/**
 * Paying dues online (0073): a penalty for a failed delivery that the refund did not cover. Uses
 * the same Cashfree checkout as orders; the money is recorded against the dues
 * (customer_dues_payments), never an order. Kept apart from the server so it can be tested with
 * fakes.
 *
 *   start  opens a Cashfree order for what is owed, or gives back the checkout still open for the
 *          same amount; a Cashfree order paid meanwhile is recorded instead.
 *   check  after the checkout closes: asks Cashfree about every checkout opened for the dues and
 *          records what went through (confirm_dues_payment records each payment once).
 */
import { type CashfreeOrder, type CashfreePayment, type CashfreeState, cashfreeState, toPaise } from "../_shared/cashfree.ts";
import { HttpError } from "../_shared/http.ts";

export interface DuesInfo {
  dues_id: string;
  order_number: string;
  owed: number;
  status: "open" | "paid" | "waived";
  attempts: { provider_order_id: string; amount: number; status: "created" | "captured" }[];
}

/** What the handler needs: the database and Cashfree (the tests pass fakes). */
export interface DuesDeps {
  info(duesId: string, userId: string): Promise<DuesInfo>;
  attach(duesId: string, cfOrderId: string, amount: number): Promise<void>;
  confirm(cfOrderId: string, paymentId: string, amount: number, raw: unknown): Promise<string>;
  phone(): Promise<string>;
  cashfree: {
    mode: "sandbox" | "production";
    hostedUrl: string | null;
    create(p: { orderId: string; amountPaise: number; customerId: string; phone: string; note: string; tags: Record<string, string> }): Promise<CashfreeOrder>;
    order(cfOrderId: string): Promise<CashfreeOrder>;
    payments(cfOrderId: string): Promise<CashfreePayment[]>;
    /** Stops a Cashfree order; false when Cashfree did not stop it. */
    terminate(cfOrderId: string): Promise<boolean>;
  };
}

/** Cashfree order ids for dues: "DUES-" (never in an order number) + the dues id's start + time. */
export const duesCfOrderId = (duesId: string, now = Date.now()): string => `DUES-${duesId.replace(/[^A-Za-z0-9]/g, "").slice(0, 12)}_${now.toString(36)}`.slice(0, 45);
export const isDuesCfOrder = (cfOrderId: string): boolean => cfOrderId.startsWith("DUES-");

export interface DuesCheckoutAnswer {
  dues_id: string;
  amount: number;
  status: DuesInfo["status"];
  checkout: Record<string, unknown> | null;
}

/** Records the successful payments on one Cashfree order and says where it stands. */
const settle = async (deps: DuesDeps, cfOrderId: string): Promise<CashfreeState> => {
  const payments = await deps.cashfree.payments(cfOrderId);
  for (const p of payments.filter((x) => x.payment_status === "SUCCESS")) {
    await deps.confirm(cfOrderId, String(p.cf_payment_id), toPaise(p.payment_amount), p);
  }
  return cashfreeState(payments);
};

const checkoutOf = (deps: DuesDeps, cf: CashfreeOrder, amount: number, orderNumber: string) => ({
  provider: "cashfree",
  cf_order_id: cf.order_id,
  payment_session_id: cf.payment_session_id,
  mode: deps.cashfree.mode,
  hosted_url: deps.cashfree.hostedUrl,
  amount,
  order_number: orderNumber,
});

export const startDuesPayment = async (deps: DuesDeps, duesId: string, userId: string): Promise<DuesCheckoutAnswer> => {
  const info = await deps.info(duesId, userId);
  if (info.status !== "open" || info.owed <= 0) throw new HttpError(400, "DUES_SETTLED");
  const answer = { dues_id: info.dues_id, amount: info.owed, status: info.status };
  const open = info.attempts.find((a) => a.status === "created");
  if (open) {
    const cf = await deps.cashfree.order(open.provider_order_id);
    if (cf.order_status === "PAID") {
      await settle(deps, open.provider_order_id);
      const now = await deps.info(duesId, userId);
      return { ...answer, status: now.status, checkout: null };
    }
    if (cf.order_status === "ACTIVE" && Math.round(cf.order_amount * 100) === info.owed && cf.payment_session_id) {
      return { ...answer, checkout: checkoutOf(deps, cf, info.owed, info.order_number) };
    }
    // The amount changed or the checkout closed: the old Cashfree order takes nothing more.
    if (!(await deps.cashfree.terminate(open.provider_order_id))) {
      // build pay (R17): not stopped. Look again: paid meanwhile is recorded; one still open (a UPI
      // payment going through) is not left open beside a new checkout, or both could be paid.
      const again = await deps.cashfree.order(open.provider_order_id);
      if (again.order_status === "PAID") {
        await settle(deps, open.provider_order_id);
        const now = await deps.info(duesId, userId);
        return { ...answer, status: now.status, checkout: null };
      }
      if (again.order_status === "ACTIVE") throw new HttpError(409, "PAYMENT_IN_PROGRESS", "Your last payment is still going through. Please wait a minute and try again.");
    }
  }
  const cf = await deps.cashfree.create({
    orderId: duesCfOrderId(info.dues_id),
    amountPaise: info.owed,
    customerId: userId,
    phone: await deps.phone(),
    note: `RationMart dues for order ${info.order_number}`,
    tags: { ration_dues_id: info.dues_id, order_number: info.order_number },
  });
  await deps.attach(info.dues_id, cf.order_id, info.owed);
  return { ...answer, checkout: checkoutOf(deps, cf, info.owed, info.order_number) };
};

export const checkDuesPayment = async (deps: DuesDeps, duesId: string, userId: string): Promise<{ dues_id: string; status: DuesInfo["status"]; payment: CashfreeState }> => {
  const info = await deps.info(duesId, userId);
  let payment: CashfreeState = "none";
  for (const a of info.attempts) {
    const state = await settle(deps, a.provider_order_id);
    if (state === "paid" || (state === "pending" && payment !== "paid") || (state === "failed" && payment === "none")) payment = state;
  }
  const now = await deps.info(duesId, userId);
  return { dues_id: info.dues_id, status: now.status, payment };
};
