/**
 * POST /cancel-order  Body: { order_id, reason? }
 * Customers may cancel until the store starts packing. The RPC releases stock, refunds wallet
 * payments and queues refunds for online payments; the queue is then worked here straight
 * away, and by payments-worker if Razorpay does not answer.
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { processDueRefunds } from "../_shared/payments.ts";
import { razorpayConfigFromEnv } from "../_shared/razorpay.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const user = await requireUser(req);
    const { order_id, reason } = await req.json();
    if (!order_id) throw new HttpError(400, "BAD_REQUEST");

    const db = adminClient();
    const { data, error } = await db.rpc("cancel_order", {
      p_order_id: order_id,
      p_actor: user.id,
      p_reason: reason ?? "Cancelled by customer",
      p_by_customer: true,
    });
    if (error) throw new Error(error.message);
    const result = data as { refund_online: number };

    if (result.refund_online > 0) {
      try {
        await processDueRefunds(db, razorpayConfigFromEnv(Deno.env));
      } catch (e) {
        console.error("refund will be retried by payments-worker:", e instanceof Error ? e.message : e);
      }
    }
    return json({ order_id, status: "cancelled", refund_online: result.refund_online });
  } catch (e) {
    return errorResponse(e);
  }
});
