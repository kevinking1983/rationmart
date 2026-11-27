/**
 * Which payment gateway takes online payments. PAYMENT_PROVIDER=cashfree|razorpay picks one;
 * without it, Cashfree when its keys are set, otherwise Razorpay when its keys are set. A gateway
 * without its keys is never chosen, so online payment is simply off.
 */
import { cashfreeConfigFromEnv, cashfreeConfigured, cashfreeTestConfigFromEnv } from "./cashfree.ts";
import type { GatewayConfigs } from "./payments.ts";
import { razorpayConfigFromEnv } from "./razorpay.ts";

export type Gateway = "cashfree" | "razorpay";
type Env = { get(k: string): string | undefined };

export const razorpayConfigured = (env: Env): boolean => !!(env.get("RAZORPAY_KEY_ID") && env.get("RAZORPAY_KEY_SECRET"));

/**
 * testMode (the demo store's orders, 0116): Cashfree's test mode only, whatever the main gateway is,
 * so a reviewer's order never moves real money.
 */
export const chosenGateway = (env: Env, testMode = false): Gateway | null => {
  if (testMode) return cashfreeTestConfigFromEnv(env) ? "cashfree" : null;
  const wanted = (env.get("PAYMENT_PROVIDER") ?? "").trim().toLowerCase();
  if (wanted === "razorpay") return razorpayConfigured(env) ? "razorpay" : null;
  if (wanted === "cashfree") return cashfreeConfigured(env) ? "cashfree" : null;
  if (cashfreeConfigured(env)) return "cashfree";
  if (razorpayConfigured(env)) return "razorpay";
  return null;
};

/** Console > Settings > Payment options (public.payment_settings, 0087): what the team offers. */
export interface PaymentSettings {
  online_on: boolean;
  upi_on: boolean;
  card_on: boolean;
  netbanking_on: boolean;
  cod_on: boolean;
}
export const ALL_PAYMENTS_ON: PaymentSettings = { online_on: true, upi_on: true, card_on: true, netbanking_on: true, cod_on: true };

const ONLINE_METHODS = ["upi", "card", "netbanking"] as const;
type OnlineMethod = (typeof ONLINE_METHODS)[number];
const isOn = (s: PaymentSettings, m: OnlineMethod) => (m === "upi" ? s.upi_on : m === "card" ? s.card_on : s.netbanking_on);

/** What the apps may offer (payment-options): the Console's settings, online only with a gateway's keys. Never a key or a secret. */
export const paymentOptions = (env: Env, settings: PaymentSettings = ALL_PAYMENTS_ON, testMode = false) => {
  const gateway = chosenGateway(env, testMode);
  // UPI first; cards and netbanking under "More ways to pay".
  const methods: OnlineMethod[] = gateway && settings.online_on ? ONLINE_METHODS.filter((m) => isOn(settings, m)) : [];
  const provider = methods.length ? gateway : null;
  const hosted = !!(env.get("SITE_URL") ?? "").trim();
  return {
    online: provider !== null,
    provider,
    methods,
    // The app pays with Cashfree through the website's payment page; Razorpay has its own SDK.
    app: provider === "razorpay" || (provider === "cashfree" && hosted),
    // Cash on delivery for 10-minute and 2-day orders.
    cod: settings.cod_on,
  };
};

/**
 * Whether a 10-minute or 2-day order may be placed with this method under the Console's settings:
 * cash on delivery when it is on; an online method when online payment and that method are on
 * ("wallet", a gateway's wallets, follows online payment). The RATION wallet always.
 */
export const methodAllowed = (method: string, settings: PaymentSettings): boolean => {
  if (method === "cod") return settings.cod_on;
  if (method === "ration_wallet") return true;
  if (!settings.online_on) return false;
  return (ONLINE_METHODS as readonly string[]).includes(method) ? isOn(settings, method as OnlineMethod) : method === "wallet";
};

type SettingsDb = { from(t: string): { select(c: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> } } };

/** The Console's payment settings; when they cannot be read, everything stays on as before the setting existed. */
export const readPaymentSettings = async (db: SettingsDb): Promise<PaymentSettings> => {
  try {
    const { data, error } = await db.from("payment_settings").select("online_on, upi_on, card_on, netbanking_on, cod_on").maybeSingle();
    if (error || !data) return ALL_PAYMENTS_ON;
    return { ...ALL_PAYMENTS_ON, ...(data as Partial<PaymentSettings>) };
  } catch {
    return ALL_PAYMENTS_ON;
  }
};

/** Both gateways' settings where their keys are set: refunds and late payments go to the gateway that took the money. */
export const gatewayConfigs = (env: Env): GatewayConfigs => ({
  razorpay: razorpayConfigured(env) ? razorpayConfigFromEnv(env) : null,
  cashfree: cashfreeConfigured(env) ? cashfreeConfigFromEnv(env) : null,
  // The demo store's orders (0116) were paid in Cashfree's test mode: refunds and checks go there.
  cashfreeTest: cashfreeTestConfigFromEnv(env),
});
