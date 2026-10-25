/**
 * POST /payments-worker
 * Called with Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY> by the database: when a refund
 * is queued (trigger refunds_kick) and every 5 minutes (pg_cron job ration-payments-worker),
 * both through pg_net with the settings from set_notify_config (migration 0008).
 * Sends due refunds to Razorpay and settles online orders left unpaid. Deploy with --no-verify-jwt.
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { processDueRefunds, reconcileUnpaidOrders } from "../_shared/payments.ts";
import { razorpayConfigFromEnv } from "../_shared/razorpay.ts";
import { adminClient } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const auth = req.headers.get("Authorization") ?? "";
    if (auth !== `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`) throw new HttpError(401, "UNAUTHENTICATED");
    const db = adminClient();
    const cfg = razorpayConfigFromEnv(Deno.env);
    const refunds = await processDueRefunds(db, cfg);
    const orders = await reconcileUnpaidOrders(db, cfg);
    return json({ refunds, orders });
  } catch (e) {
    return errorResponse(e);
  }
});
