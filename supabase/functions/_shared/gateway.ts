/**
 * Which payment gateway takes online payments. PAYMENT_PROVIDER=cashfree|razorpay picks one;
 * without it, Cashfree when its keys are set, otherwise Razorpay when its keys are set. A gateway
 * without its keys is never chosen, so online payment is simply off.
 */
import { cashfreeConfigFromEnv, cashfreeConfigured } from "./cashfree.ts";
import type { GatewayConfigs } from "./payments.ts";
import { razorpayConfigFromEnv } from "./razorpay.ts";

export type Gateway = "cashfree" | "razorpay";
type Env = { get(k: string): string | undefined };

export const razorpayConfigured = (env: Env): boolean => !!(env.get("RAZORPAY_KEY_ID") && env.get("RAZORPAY_KEY_SECRET"));

export const chosenGateway = (env: Env): Gateway | null => {
  const wanted = (env.get("PAYMENT_PROVIDER") ?? "").trim().toLowerCase();
  if (wanted === "razorpay") return razorpayConfigured(env) ? "razorpay" : null;
  if (wanted === "cashfree") return cashfreeConfigured(env) ? "cashfree" : null;
  if (cashfreeConfigured(env)) return "cashfree";
  if (razorpayConfigured(env)) return "razorpay";
  return null;
};

/** What the apps may offer (payment-options). Never a key or a secret. */
export const paymentOptions = (env: Env) => {
  const provider = chosenGateway(env);
  const hosted = !!(env.get("SITE_URL") ?? "").trim();
  return {
    online: provider !== null,
    provider,
    // UPI first; cards and netbanking under "More ways to pay".
    methods: provider ? ["upi", "card", "netbanking"] : [],
    // The app pays with Cashfree through the website's payment page; Razorpay has its own SDK.
    app: provider === "razorpay" || (provider === "cashfree" && hosted),
  };
};

/** Both gateways' settings where their keys are set: refunds and late payments go to the gateway that took the money. */
export const gatewayConfigs = (env: Env): GatewayConfigs => ({
  razorpay: razorpayConfigured(env) ? razorpayConfigFromEnv(env) : null,
  cashfree: cashfreeConfigured(env) ? cashfreeConfigFromEnv(env) : null,
});
