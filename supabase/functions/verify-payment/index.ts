/**
 * POST /verify-payment
 * Called by the website and the app when the gateway's checkout closes. The webhook is the
 * authoritative backstop if they never call.
 *
 * Cashfree: Body { order_id, provider: "cashfree" }. Asks Cashfree about the order's payments and
 * records any that went through. Answers payment "paid", "pending" (UPI still waiting: do not pay
 * again), "failed" (tried, nothing went through) or "none" (not tried).
 * Razorpay: Body { order_id, razorpay_order_id, razorpay_payment_id, razorpay_signature }: verifies
 * the checkout signature and records the payment.
 */
import { cashfreeConfigFor } from "../_shared/cashfree.ts";
import { orderTestMode } from "../_shared/checkout.ts";
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { type Db, settleCashfreeOrder } from "../_shared/payments.ts";
import { razorpayConfigFromEnv, verifyPaymentSignature } from "../_shared/razorpay.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";

Deno.serve(timed("verify-payment", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const user = await requireUser(req);
    const body = await req.json();
    const { order_id } = body;
    if (!order_id) throw new HttpError(400, "BAD_REQUEST");

    const db = adminClient();
    const { data: order } = await db.from("orders").select("id, user_id, status").eq("id", order_id).maybeSingle();
    if (!order || order.user_id !== user.id) throw new HttpError(404, "ORDER_NOT_FOUND");

    if (body.provider === "cashfree") {
      const { data: payments } = await db
        .from("payments")
        .select("provider_order_id, status")
        .eq("order_id", order_id)
        .eq("provider", "cashfree")
        .not("provider_order_id", "is", null)
        .order("created_at", { ascending: false });
      const cfOrders = [...new Set((payments ?? []).map((p) => p.provider_order_id as string))];
      if (!cfOrders.length) throw new HttpError(400, "ORDER_MISMATCH");
      // The demo store's orders (0116) were paid in Cashfree's test mode.
      const cfg = cashfreeConfigFor(Deno.env, await orderTestMode(db, order_id));
      let payment: "paid" | "pending" | "failed" | "none" = "none";
      for (const cf of cfOrders) {
        const state = await settleCashfreeOrder(db as unknown as Db, cfg, order_id, cf);
        if (state === "paid" || (state === "pending" && payment !== "paid") || (state === "failed" && payment === "none")) payment = state;
      }
      const { data: now } = await db.from("orders").select("status").eq("id", order_id).single();
      return json({ order_id, status: now?.status ?? order.status, payment });
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) throw new HttpError(400, "BAD_REQUEST");
    const { data: payments } = await db.from("payments").select("id").eq("order_id", order_id).eq("provider", "razorpay").eq("provider_order_id", razorpay_order_id).limit(1);
    if (!payments?.length) throw new HttpError(400, "ORDER_MISMATCH");

    const cfg = razorpayConfigFromEnv(Deno.env);
    const ok = await verifyPaymentSignature(cfg, razorpay_order_id, razorpay_payment_id, razorpay_signature);
    if (!ok) throw new HttpError(400, "INVALID_SIGNATURE");

    const { data: status, error } = await db.rpc("confirm_payment", {
      p_order_id: order_id,
      p_provider_order_id: razorpay_order_id,
      p_provider_payment_id: razorpay_payment_id,
      p_provider: "razorpay",
    });
    if (error) throw new Error(error.message);
    return json({ order_id, status, payment: "paid" });
  } catch (e) {
    return errorResponse(e);
  }
}));
