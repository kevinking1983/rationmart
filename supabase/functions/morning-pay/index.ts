/**
 * POST /morning-pay  Body: { payment_id, action: "start" | "check" }
 * Pays a morning-deliveries booking (or a paid change to it) online with the same Cashfree checkout as
 * orders and dues (0144): start answers the checkout (the website opens Cashfree's window, the app the
 * website's payment page); check runs after it closes and answers whether it is paid. The webhook
 * (cashfree-webhook) records a payment the app never reports. On the test system Cashfree's keys are
 * its test-mode keys, so nothing real is paid there.
 */
import { cashfreeConfigFromEnv, cashfreeConfigured, createCashfreeOrder, fetchCashfreeOrder, fetchCashfreePayments, paymentMethodsFor, terminateCashfreeOrder } from "../_shared/cashfree.ts";
import { phoneFor } from "../_shared/checkout.ts";
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { checkMorningPayment, type MorningDeps, type MorningPaymentInfo, startMorningPayment } from "./handler.ts";
import { timed } from "../_shared/timing.ts";

Deno.serve(timed("morning-pay", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const user = await requireUser(req);
    const { payment_id, action, method } = (await req.json()) as { payment_id?: string; action?: string; method?: string };
    if (!payment_id || (action !== "start" && action !== "check")) throw new HttpError(400, "BAD_REQUEST");
    if (!cashfreeConfigured(Deno.env)) throw new HttpError(400, "PAYMENT_UNAVAILABLE", "Online payment is not available right now");
    const db = adminClient();
    const cfg = cashfreeConfigFromEnv(Deno.env);
    const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
      const { data, error } = await db.rpc(fn, args);
      if (error) throw new HttpError(400, error.message);
      return data as T;
    };
    const deps: MorningDeps = {
      info: (paymentId, userId) => rpc<MorningPaymentInfo>("morning_payment_checkout", { p_payment_id: paymentId, p_user_id: userId }),
      attach: (paymentId, cfOrderId, amount) => rpc("attach_morning_payment", { p_payment_id: paymentId, p_provider_order_id: cfOrderId, p_amount: amount }),
      confirm: (cfOrderId, paymentId, amount, method, raw) =>
        rpc<string>("confirm_morning_payment", { p_provider_order_id: cfOrderId, p_provider_payment_id: paymentId, p_amount: amount, p_method: method, p_raw: raw }),
      phone: () => phoneFor(db, user),
      cashfree: {
        mode: cfg.env,
        hostedUrl: cfg.hostedUrl,
        create: ({ method: way, ...p }) => createCashfreeOrder(cfg, { ...p, methods: paymentMethodsFor(way) }),
        order: (id) => fetchCashfreeOrder(cfg, id),
        payments: (id) => fetchCashfreePayments(cfg, id),
        terminate: (id) => terminateCashfreeOrder(cfg, id),
      },
    };
    const way = method === "upi" || method === "card" || method === "netbanking" ? method : "any";
    return json(action === "start" ? await startMorningPayment(deps, payment_id, user.id, way) : await checkMorningPayment(deps, payment_id, user.id));
  } catch (e) {
    return errorResponse(e);
  }
}));
