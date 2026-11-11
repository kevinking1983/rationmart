/**
 * POST /payment-options
 * What the website and the apps may offer at checkout, from the server's own settings: online
 * payment only when a gateway's keys are set (Cashfree, or Razorpay as the backup), so a build
 * never decides it. Answers { online, provider, methods, app }; never a key.
 */
import { paymentOptions } from "../_shared/gateway.ts";
import { errorResponse, handleOptions, json } from "../_shared/http.ts";

Deno.serve((req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    return json(paymentOptions(Deno.env), 200, { "Cache-Control": "max-age=60" });
  } catch (e) {
    return errorResponse(e);
  }
});
