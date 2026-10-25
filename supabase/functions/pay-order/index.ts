/**
 * POST /pay-order  Body: { order_id }
 * Pays online for an order already waiting for payment: a B2B order the retailer has confirmed,
 * an accepted photo-order bill, or a checkout the customer left before paying. Creates a Razorpay
 * order for the current total and returns the same checkout parameters as place-order; the app
 * then calls verify-payment as usual.
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { createRazorpayOrder, razorpayConfigFromEnv } from "../_shared/razorpay.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const user = await requireUser(req);
    const { order_id } = await req.json();
    if (!order_id) throw new HttpError(400, "BAD_REQUEST");
    const cfg = razorpayConfigFromEnv(Deno.env);
    const db = adminClient();

    const { data: order } = await db.from("orders").select("id, user_id, status, total, order_number").eq("id", order_id).maybeSingle();
    if (!order || order.user_id !== user.id) throw new HttpError(404, "ORDER_NOT_FOUND");
    if (order.status !== "pending_payment") throw new HttpError(400, "NOT_AWAITING_PAYMENT");
    const { data: payments } = await db.from("payments").select("id").eq("order_id", order_id).eq("provider", "razorpay").eq("status", "created").limit(1);
    if (!payments?.length) throw new HttpError(400, "NOT_AWAITING_PAYMENT");

    const rzp = await createRazorpayOrder(cfg, {
      amountPaise: order.total,
      receipt: order.order_number,
      notes: { order_id: order.id, user_id: user.id },
    });
    const { error } = await db.from("payments").update({ provider_order_id: rzp.id }).eq("id", payments[0].id);
    if (error) throw new Error(error.message);

    return json({
      order_id: order.id,
      order_number: order.order_number,
      status: order.status,
      total: order.total,
      checkout: {
        key_id: cfg.keyId,
        razorpay_order_id: rzp.id,
        amount: rzp.amount,
        currency: rzp.currency,
        name: "RATION",
        description: `Order ${order.order_number}`,
        prefill: { contact: user.phone ?? undefined },
        theme: { color: "#20543B" },
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
});
