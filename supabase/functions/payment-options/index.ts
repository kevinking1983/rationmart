/**
 * POST /payment-options
 * What the website and the apps may offer at checkout, from the server's own settings: the Console's
 * payment options (online payment, UPI, cards, netbanking, cash on delivery; 0087), and online payment
 * only when a gateway's keys are set (Cashfree, or Razorpay as the backup), so a build never decides
 * it. Answers { online, provider, methods, app, cod }; never a key. A reviewer login (0116) is answered
 * for the demo store: Cashfree's test mode.
 */
import { paymentOptions, readPaymentSettings } from "../_shared/gateway.ts";
import { errorResponse, handleOptions, json } from "../_shared/http.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";

Deno.serve(timed("payment-options", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    const db = adminClient();
    const settings = await readPaymentSettings(db);
    // A reviewer login (0116) orders only from the demo store, which pays in Cashfree's test mode.
    const user = await requireUser(req).catch(() => null);
    const { data: reviewer } = user ? await db.rpc("reviewer_user", { p_uid: user.id }) : { data: false };
    return json(paymentOptions(Deno.env, settings, reviewer === true), 200, { "Cache-Control": "private, max-age=60", Vary: "Authorization" });
  } catch (e) {
    return errorResponse(e);
  }
}));
