/**
 * POST /payments-worker
 * Called with Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY> by the database: when a refund
 * is queued (trigger refunds_kick) and every 5 minutes (pg_cron job ration-payments-worker),
 * both through pg_net with the settings from set_notify_config (migration 0008).
 * Sends due refunds to the gateway that took the money (Cashfree or Razorpay), refunds money paid
 * twice for morning bookings and dues (extra_payments, 0160), settles online orders left unpaid, and asks
 * about refunds left "submitted" for hours (0161; money paid twice too, 0167), and closes the online checkouts of
 * prepaid standing orders that went to cash at the door (leftovers, 0185). verify_jwt = false in supabase/config.toml.
 */
import { gatewayConfigs } from "../_shared/gateway.ts";
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { checkSubmittedExtraRefunds, checkSubmittedRefunds, closeStandingCheckouts, type Db, processDueRefunds, processExtraRefunds, reconcileUnpaidOrders } from "../_shared/payments.ts";
import { adminClient } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";
import { isServiceCall } from "../_shared/serviceKey.ts";

Deno.serve(timed("payments-worker", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const auth = req.headers.get("Authorization") ?? "";
    if (!isServiceCall(auth, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))) throw new HttpError(401, "UNAUTHENTICATED");
    const db = adminClient() as unknown as Db;
    const cfg = gatewayConfigs(Deno.env);
    const refunds = await processDueRefunds(db, cfg);
    // build pay (0160): money paid twice for morning bookings or dues goes back.
    const extras = await processExtraRefunds(db, cfg);
    const orders = await reconcileUnpaidOrders(db, cfg);
    // money build (0161): refunds whose gateway answer never came.
    const submitted = await checkSubmittedRefunds(db, cfg);
    // rvmoney (0167): the same for refunds of money paid twice.
    const submittedExtras = await checkSubmittedExtraRefunds(db, cfg);
    // leftovers build (0185): standing orders' checkouts closed at the delivery-day switch.
    const standing = await closeStandingCheckouts(db, cfg);
    return json({ refunds, extras, orders, submitted, submittedExtras, standing });
  } catch (e) {
    return errorResponse(e);
  }
}));
