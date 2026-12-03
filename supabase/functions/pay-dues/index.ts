/**
 * POST /pay-dues  Body: { dues_id, action: "start" | "check" }
 * Pays dues online (0073: a penalty for a failed delivery that the refund did not cover) with the
 * same Cashfree checkout as orders, whenever Cashfree's keys are set (without them, dues are paid
 * from the RATION wallet or at a store). start answers the checkout (the website opens Cashfree's
 * window, the app the website's payment page); check runs after it closes and answers whether the
 * dues are paid. The webhook (cashfree-webhook) records a payment the app never reports.
 */
import { cashfreeConfigFromEnv, cashfreeConfigured, createCashfreeOrder, fetchCashfreeOrder, fetchCashfreePayments, paymentMethodsFor, terminateCashfreeOrder } from "../_shared/cashfree.ts";
import { phoneFor } from "../_shared/checkout.ts";
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { checkDuesPayment, type DuesDeps, type DuesInfo, startDuesPayment } from "./handler.ts";
import { timed } from "../_shared/timing.ts";

Deno.serve(timed("pay-dues", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const user = await requireUser(req);
    const { dues_id, action } = (await req.json()) as { dues_id?: string; action?: string };
    if (!dues_id || (action !== "start" && action !== "check")) throw new HttpError(400, "BAD_REQUEST");
    if (!cashfreeConfigured(Deno.env)) throw new HttpError(400, "PAYMENT_UNAVAILABLE", "Online payment of dues is not available right now");
    const db = adminClient();
    const cfg = cashfreeConfigFromEnv(Deno.env);
    const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
      const { data, error } = await db.rpc(fn, args);
      if (error) throw new Error(error.message);
      return data as T;
    };
    const deps: DuesDeps = {
      info: (duesId, userId) => rpc<DuesInfo>("dues_checkout", { p_dues_id: duesId, p_user_id: userId }),
      attach: (duesId, cfOrderId, amount) => rpc("attach_dues_payment", { p_dues_id: duesId, p_provider_order_id: cfOrderId, p_amount: amount }),
      confirm: (cfOrderId, paymentId, amount, raw) =>
        rpc<string>("confirm_dues_payment", { p_provider_order_id: cfOrderId, p_provider_payment_id: paymentId, p_amount: amount, p_raw: raw }),
      phone: () => phoneFor(db, user),
      cashfree: {
        mode: cfg.env,
        hostedUrl: cfg.hostedUrl,
        create: (p) => createCashfreeOrder(cfg, { ...p, methods: paymentMethodsFor("any") }),
        order: (id) => fetchCashfreeOrder(cfg, id),
        payments: (id) => fetchCashfreePayments(cfg, id),
        terminate: (id) => terminateCashfreeOrder(cfg, id),
      },
    };
    return json(action === "start" ? await startDuesPayment(deps, dues_id, user.id) : await checkDuesPayment(deps, dues_id, user.id));
  } catch (e) {
    return errorResponse(e);
  }
}));
