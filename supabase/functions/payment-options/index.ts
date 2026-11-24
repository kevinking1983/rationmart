/**
 * POST /payment-options
 * What the website and the apps may offer at checkout, from the server's own settings: the Console's
 * payment options (online payment, UPI, cards, netbanking, cash on delivery; 0087), and online payment
 * only when a gateway's keys are set (Cashfree, or Razorpay as the backup), so a build never decides
 * it. Answers { online, provider, methods, app, cod }; never a key.
 */
import { paymentOptions, readPaymentSettings } from "../_shared/gateway.ts";
import { errorResponse, handleOptions, json } from "../_shared/http.ts";
import { adminClient } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    const settings = await readPaymentSettings(adminClient());
    return json(paymentOptions(Deno.env, settings), 200, { "Cache-Control": "max-age=60" });
  } catch (e) {
    return errorResponse(e);
  }
});
