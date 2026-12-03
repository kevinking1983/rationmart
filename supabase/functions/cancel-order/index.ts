/**
 * POST /cancel-order  Body: { order_id, reason? }
 * Once ordered is ordered (migration 0054): a customer cannot cancel an order. This only closes an
 * order whose online payment never completed at checkout (the payment sheet was cancelled or
 * failed), so its stock is free again at once; cancel_order refuses anything else with
 * ORDER_CANNOT_BE_CANCELLED. The one exception (migration 0086): an order nobody accepted within
 * the longer limit in Settings, which its customer may cancel with a full refund (reason
 * "Not accepted in time"); cancel_order checks the time itself.
 *
 * Cashfree first: a payment that went through after all places the order instead (answers status
 * "placed"); one still waiting (UPI) refuses with PAYMENT_PENDING, so the customer never pays for
 * a second order while the first may still be charged. Otherwise the Cashfree order is stopped
 * before RATION's order closes. Should a refund still be queued, it is worked here straight away,
 * and by payments-worker if the gateway does not answer. A RATION wallet part (0089) comes back to
 * the wallet at once (refund_wallet).
 */
import { cashfreeConfigFor, cashfreeConfigured, cashfreeTestConfigFromEnv, terminateCashfreeOrder } from "../_shared/cashfree.ts";
import { orderTestMode } from "../_shared/checkout.ts";
import { gatewayConfigs } from "../_shared/gateway.ts";
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { type Db, processDueRefunds, settleCashfreeOrder } from "../_shared/payments.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";

/** The customer's reason for an order nobody accepted in time, and what the order then says. */
const NOT_ACCEPTED = "Not accepted in time";
const NOT_ACCEPTED_REASON = "Cancelled by you: the store did not accept it in time. Full refund.";

Deno.serve(timed("cancel-order", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const user = await requireUser(req);
    const { order_id, reason } = await req.json();
    if (!order_id) throw new HttpError(400, "BAD_REQUEST");

    const db = adminClient();
    const { data: order } = await db.from("orders").select("id, user_id, status").eq("id", order_id).maybeSingle();
    if (!order || order.user_id !== user.id) throw new HttpError(404, "ORDER_NOT_FOUND");

    const { data: open } = await db
      .from("payments")
      .select("provider_order_id")
      .eq("order_id", order_id)
      .eq("provider", "cashfree")
      .not("provider_order_id", "is", null);
    // The demo store's orders (0116) were opened in Cashfree's test mode.
    const testMode = open?.length ? await orderTestMode(db, order_id) : false;
    if (open?.length && order.status === "pending_payment" && (testMode ? !!cashfreeTestConfigFromEnv(Deno.env) : cashfreeConfigured(Deno.env))) {
      const cfg = cashfreeConfigFor(Deno.env, testMode);
      for (const p of open) {
        const cf = p.provider_order_id as string;
        const state = await settleCashfreeOrder(db as unknown as Db, cfg, order_id, cf);
        if (state === "paid") return json({ order_id, status: "placed", refund_online: 0, refund_wallet: 0 });
        if (state === "pending") throw new HttpError(409, "PAYMENT_PENDING", "Your payment is still being confirmed");
        await terminateCashfreeOrder(cfg, cf);
      }
    }

    const { data, error } = await db.rpc("cancel_order", {
      p_order_id: order_id,
      p_actor: user.id,
      p_reason: reason === "Payment failed" ? "Payment failed" : reason === NOT_ACCEPTED ? NOT_ACCEPTED_REASON : "Payment cancelled",
      p_by_customer: true,
    });
    if (error) throw new Error(error.message);
    const result = data as { refund_online: number; refund_wallet?: number };

    if (result.refund_online > 0) {
      try {
        await processDueRefunds(db as unknown as Db, gatewayConfigs(Deno.env));
      } catch (e) {
        console.error("refund will be retried by payments-worker:", e instanceof Error ? e.message : e);
      }
    }
    return json({ order_id, status: "cancelled", refund_online: result.refund_online, refund_wallet: result.refund_wallet ?? 0 });
  } catch (e) {
    return errorResponse(e);
  }
}));
