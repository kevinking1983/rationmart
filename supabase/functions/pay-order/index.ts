/**
 * POST /pay-order  Body: { order_id, upi_intent? }
 * Pays online for an order already waiting for payment: a B2B order the retailer has confirmed,
 * an accepted photo-order bill, or a checkout the customer left before paying; or (standing build,
 * 0173) a prepaid standing order's bill, made as it left the shop, while it is on its way. Returns the
 * same checkout parameters as place-order; the website or app then calls verify-payment as usual.
 *
 * The amount is what is still due (order_amount_due): the total, less a RATION wallet part (0089).
 *
 * Cashfree: an order whose Cashfree checkout is still open gets the same checkout again (another
 * UPI app or a card on the same Cashfree order, which takes one payment only), so trying again
 * never charges twice. A Cashfree order that was paid meanwhile is recorded instead.
 *
 * checkout build (point 133): with upi_intent the Cashfree checkout also carries upi_link, the UPI
 * intent link the app opens with the phone's own chooser of UPI apps (null when Cashfree gives none:
 * the app opens Cashfree's page instead). The app asks right after place-order, for the same
 * Cashfree order, so the payment is confirmed as on the page (webhook, verify-payment).
 */
import { cashfreeConfigFor, cashfreeUpiIntent, fetchCashfreeOrder, terminateCashfreeOrder } from "../_shared/cashfree.ts";
import { orderTestMode, startCheckout } from "../_shared/checkout.ts";
import { chosenGateway, readPaymentSettings } from "../_shared/gateway.ts";
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { type Db, settleCashfreeOrder } from "../_shared/payments.ts";
import { sameAmount } from "../_shared/split.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";
import { awaitsOnlinePayment } from "./awaits.ts";

Deno.serve(timed("pay-order", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const user = await requireUser(req);
    const { order_id, upi_intent } = await req.json();
    if (!order_id) throw new HttpError(400, "BAD_REQUEST");
    const db = adminClient();

    const { data: order } = await db.from("orders").select("id, user_id, status, total, order_number, payment_method, standing_billed_at").eq("id", order_id).maybeSingle();
    if (!order || order.user_id !== user.id) throw new HttpError(404, "ORDER_NOT_FOUND");
    if (!awaitsOnlinePayment(order)) throw new HttpError(400, "NOT_AWAITING_PAYMENT");
    const { data: payments } = await db
      .from("payments")
      .select("id, provider, provider_order_id")
      .eq("order_id", order_id)
      .in("provider", ["razorpay", "cashfree"])
      .eq("status", "created")
      .limit(1);
    if (!payments?.length) throw new HttpError(400, "NOT_AWAITING_PAYMENT");
    const open = payments[0] as { provider: string; provider_order_id: string | null };

    // Online payment switched off in the Console (0087): the order waits to be paid on delivery.
    // The demo store's orders (0116) take Cashfree's test mode.
    const testMode = await orderTestMode(db, order.id);
    const gateway = (await readPaymentSettings(db)).online_on ? chosenGateway(Deno.env, testMode) : null;
    if (!gateway) throw new HttpError(400, "PAYMENT_UNAVAILABLE", "Online payment is not set up yet");
    // What is still due: the total, less what the RATION wallet paid of it (0089).
    const { data: dueData, error: dueError } = await db.rpc("order_amount_due", { p_order_id: order.id });
    if (dueError) throw new Error(dueError.message);
    const due = Number(dueData ?? order.total);
    if (!(due > 0)) throw new HttpError(400, "NOT_AWAITING_PAYMENT");
    const answer = { order_id: order.id, order_number: order.order_number, status: order.status, total: order.total, to_pay: due };

    if (open.provider === "cashfree" && open.provider_order_id && gateway === "cashfree") {
      const cfg = cashfreeConfigFor(Deno.env, testMode);
      const cf = await fetchCashfreeOrder(cfg, open.provider_order_id);
      if (cf.order_status === "PAID") {
        await settleCashfreeOrder(db as unknown as Db, cfg, order.id, open.provider_order_id);
        // Waiting for payment it is now placed; a standing order's bill (0173) stays on its way.
        return json({ ...answer, status: order.status === "pending_payment" ? "placed" : order.status, checkout: null });
      }
      if (cf.order_status === "ACTIVE" && sameAmount(cf.order_amount, due) && cf.payment_session_id) {
        const checkout = {
          provider: "cashfree",
          cf_order_id: cf.order_id,
          payment_session_id: cf.payment_session_id,
          mode: cfg.env,
          hosted_url: cfg.hostedUrl,
          amount: due,
          order_number: order.order_number,
        };
        return json({ ...answer, checkout: upi_intent === true ? { ...checkout, upi_link: await upiLink(cfg, cf.payment_session_id) } : checkout });
      }
      // The total changed or the checkout closed: the old Cashfree order takes nothing more.
      await terminateCashfreeOrder(cfg, open.provider_order_id);
    }

    const checkout = await startCheckout(db, Deno.env, gateway, { id: order.id, order_number: order.order_number, amount: due }, user, order.payment_method, testMode);
    if (upi_intent === true && checkout.provider === "cashfree") {
      return json({ ...answer, checkout: { ...checkout, upi_link: await upiLink(cashfreeConfigFor(Deno.env, testMode), String(checkout.payment_session_id)) } });
    }
    return json({ ...answer, checkout });
  } catch (e) {
    return errorResponse(e);
  }
}));

/** The UPI intent link for a session, or null (the app then opens Cashfree's page); never fails the payment. */
const upiLink = async (cfg: Parameters<typeof cashfreeUpiIntent>[0], sessionId: string): Promise<string | null> => {
  try {
    return await cashfreeUpiIntent(cfg, sessionId);
  } catch {
    return null;
  }
};
