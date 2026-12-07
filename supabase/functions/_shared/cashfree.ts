/**
 * Minimal Cashfree Payment Gateway client for Edge Functions (Deno/Web APIs only), API version
 * 2023-08-01. Docs: https://docs.cashfree.com/reference/pg-new-apis-endpoint
 *
 * Amounts: Cashfree works in rupees (a number with up to 2 decimals); RATION stores paise.
 * Every call takes an optional fetch so the tests can answer for Cashfree.
 */
export const CASHFREE_API_VERSION = "2023-08-01";

const BASES = { sandbox: "https://sandbox.cashfree.com/pg", production: "https://api.cashfree.com/pg" } as const;

export interface CashfreeConfig {
  appId: string;
  secretKey: string;
  env: "sandbox" | "production";
  baseUrl: string;
  /** Where Cashfree sends the customer back after a payment that leaves the page (netbanking, some cards). */
  returnUrl: string | null;
  /** The website page the app opens to pay (the app has no Cashfree SDK of its own). */
  hostedUrl: string | null;
  /** The cashfree-webhook function's address, sent with each order. */
  notifyUrl: string | null;
}

type Env = { get(k: string): string | undefined };
type Fetch = typeof fetch;

export const cashfreeConfigured = (env: Env): boolean => !!(env.get("CASHFREE_APP_ID") && env.get("CASHFREE_SECRET_KEY"));

const configWith = (env: Env, appId: string, secretKey: string, mode: "sandbox" | "production", baseUrl: string | undefined): CashfreeConfig => {
  const site = (env.get("SITE_URL") ?? "").replace(/\/$/, "");
  const functions = (env.get("CASHFREE_NOTIFY_URL") ?? "").trim();
  return {
    appId,
    secretKey,
    env: mode,
    // Override with CASHFREE_BASE_URL to point at a local mock (testing only).
    baseUrl: (baseUrl ?? BASES[mode]).replace(/\/$/, ""),
    returnUrl: site ? `${site}/payment/return?cf_order={order_id}` : null,
    hostedUrl: site ? `${site}/pay/cashfree` : null,
    notifyUrl: /^https:\/\//.test(functions) ? functions : null,
  };
};

export const cashfreeConfigFromEnv = (env: Env): CashfreeConfig => {
  const appId = env.get("CASHFREE_APP_ID");
  const secretKey = env.get("CASHFREE_SECRET_KEY");
  if (!appId || !secretKey) throw new Error("CASHFREE_NOT_CONFIGURED:Set CASHFREE_APP_ID and CASHFREE_SECRET_KEY");
  return configWith(env, appId, secretKey, env.get("CASHFREE_ENV") === "production" ? "production" : "sandbox", env.get("CASHFREE_BASE_URL"));
};

/**
 * Cashfree's test mode, for the demo store's orders (0116: "Demo for reviewers"): no real money.
 * CASHFREE_TEST_APP_ID and CASHFREE_TEST_SECRET_KEY (Cashfree's test keys) when set; otherwise the
 * main keys while they are test keys themselves (CASHFREE_ENV is not "production"). Never the live
 * keys: without test keys a live system offers the demo store no online payment.
 */
export const cashfreeTestConfigFromEnv = (env: Env): CashfreeConfig | null => {
  const appId = env.get("CASHFREE_TEST_APP_ID");
  const secretKey = env.get("CASHFREE_TEST_SECRET_KEY");
  if (appId && secretKey) return configWith(env, appId, secretKey, "sandbox", env.get("CASHFREE_TEST_BASE_URL") ?? env.get("CASHFREE_BASE_URL"));
  if (cashfreeConfigured(env) && env.get("CASHFREE_ENV") !== "production") return cashfreeConfigFromEnv(env);
  return null;
};

/** The keys for an order: test mode for the demo store's, the main keys for every other. */
export const cashfreeConfigFor = (env: Env, testMode: boolean): CashfreeConfig => {
  if (!testMode) return cashfreeConfigFromEnv(env);
  const cfg = cashfreeTestConfigFromEnv(env);
  if (!cfg) throw new Error("CASHFREE_NOT_CONFIGURED:Set CASHFREE_TEST_APP_ID and CASHFREE_TEST_SECRET_KEY for the demo store");
  return cfg;
};

export const toRupees = (paise: number): number => Math.round(paise) / 100;
export const toPaise = (rupees: number | string): number => Math.round(Number(rupees) * 100);

/** Cashfree order ids: letters, digits, "-" and "_", unique per attempt (a new one for each new Cashfree order). */
export const cashfreeOrderId = (orderNumber: string, now = Date.now()): string =>
  `${orderNumber.replace(/[^A-Za-z0-9_-]/g, "")}_${now.toString(36)}`.slice(0, 45);

/** Cashfree needs the customer's 10-digit mobile number. */
export const customerPhone = (phone: string | null | undefined): string | null => {
  const digits = (phone ?? "").replace(/\D/g, "");
  const ten = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(ten) ? ten : null;
};

/** What Cashfree's checkout offers for the customer's choice. UPI first; cards and netbanking under "More ways to pay". */
export const paymentMethodsFor = (method: string): string => {
  switch (method) {
    case "upi":
      return "upi";
    case "card":
      return "cc,dc";
    case "netbanking":
      return "nb";
    default:
      return "upi,cc,dc,nb";
  }
};

/** Maps Cashfree's payment_group to our payment_method enum. */
export const mapCashfreeGroup = (group: string | undefined): "upi" | "card" | "netbanking" | "wallet" | null => {
  if (!group) return null;
  if (group === "upi") return "upi";
  if (/card/.test(group)) return "card";
  if (group === "net_banking") return "netbanking";
  if (group === "wallet" || group === "pay_later" || group === "cardless_emi") return "wallet";
  return null;
};

const headers = (c: CashfreeConfig, extra: Record<string, string> = {}) => ({
  "x-client-id": c.appId,
  "x-client-secret": c.secretKey,
  "x-api-version": CASHFREE_API_VERSION,
  "Content-Type": "application/json",
  Accept: "application/json",
  ...extra,
});

export interface CashfreeOrder {
  cf_order_id: string | number;
  order_id: string;
  order_amount: number;
  order_currency: string;
  order_status: "ACTIVE" | "PAID" | "EXPIRED" | "TERMINATED" | "TERMINATION_REQUESTED";
  payment_session_id: string;
  order_expiry_time?: string;
}

export interface CashfreePayment {
  cf_payment_id: string | number;
  order_id: string;
  payment_amount: number;
  payment_status: "SUCCESS" | "NOT_ATTEMPTED" | "FAILED" | "USER_DROPPED" | "VOID" | "CANCELLED" | "PENDING";
  payment_group?: string;
  payment_message?: string;
}

export interface CashfreeRefund {
  cf_refund_id: string | number;
  refund_id: string;
  order_id: string;
  refund_amount: number;
  refund_status: "SUCCESS" | "PENDING" | "PENDING_APPROVAL" | "CANCELLED" | "ONHOLD" | "REJECTED";
  /** recall build (0195): the speed asked for and the one taken (an instant request may be taken at standard speed). */
  refund_speed?: { requested?: string | null; accepted?: string | null; processed?: string | null; message?: string | null } | null;
}

const fail = async (code: string, res: Response): Promise<never> => {
  throw new Error(`${code}:${res.status} ${(await res.text()).slice(0, 500)}`);
};

export const createCashfreeOrder = async (
  c: CashfreeConfig,
  p: { orderId: string; amountPaise: number; customerId: string; phone: string; methods: string; note: string; tags: Record<string, string>; expiresInMinutes?: number },
  f: Fetch = fetch,
): Promise<CashfreeOrder> => {
  const expiry = new Date(Date.now() + (p.expiresInMinutes ?? 25) * 60_000).toISOString();
  const res = await f(`${c.baseUrl}/orders`, {
    method: "POST",
    headers: headers(c, { "x-idempotency-key": p.orderId }),
    body: JSON.stringify({
      order_id: p.orderId,
      order_amount: toRupees(p.amountPaise),
      order_currency: "INR",
      customer_details: { customer_id: p.customerId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 50), customer_phone: p.phone },
      order_meta: {
        payment_methods: p.methods,
        ...(c.returnUrl ? { return_url: c.returnUrl } : {}),
        ...(c.notifyUrl ? { notify_url: c.notifyUrl } : {}),
      },
      order_expiry_time: expiry,
      order_note: p.note.slice(0, 200),
      order_tags: p.tags,
    }),
  });
  if (!res.ok) return fail("CASHFREE_ORDER_FAILED", res);
  return (await res.json()) as CashfreeOrder;
};

export const fetchCashfreeOrder = async (c: CashfreeConfig, orderId: string, f: Fetch = fetch): Promise<CashfreeOrder> => {
  const res = await f(`${c.baseUrl}/orders/${encodeURIComponent(orderId)}`, { headers: headers(c) });
  if (!res.ok) return fail("CASHFREE_LOOKUP_FAILED", res);
  return (await res.json()) as CashfreeOrder;
};

/** Every payment attempt made against a Cashfree order. */
export const fetchCashfreePayments = async (c: CashfreeConfig, orderId: string, f: Fetch = fetch): Promise<CashfreePayment[]> => {
  const res = await f(`${c.baseUrl}/orders/${encodeURIComponent(orderId)}/payments`, { headers: headers(c) });
  if (!res.ok) return fail("CASHFREE_LOOKUP_FAILED", res);
  const body = await res.json();
  return Array.isArray(body) ? (body as CashfreePayment[]) : [];
};

/**
 * checkout build (point 133): pay by UPI straight from the app. Cashfree's "Order Pay" call with the
 * UPI "link" channel answers the UPI intent links for a payment session; the app opens the general
 * one (upi://pay?..., the amount filled in) and the phone shows its own chooser of UPI apps. The
 * payment is then confirmed the same way as on Cashfree's page (the webhook, verify-payment).
 * The call needs only the payment session (no secret key is sent). Null when Cashfree gives no
 * usable link (UPI intent not turned on for the account, or the session closed): the app then
 * opens Cashfree's page as before.
 */
export const cashfreeUpiIntent = async (c: CashfreeConfig, paymentSessionId: string, f: Fetch = fetch): Promise<string | null> => {
  const res = await f(`${c.baseUrl}/orders/sessions`, {
    method: "POST",
    headers: { "x-api-version": CASHFREE_API_VERSION, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ payment_session_id: paymentSessionId, payment_method: { upi: { channel: "link" } } }),
  });
  if (!res.ok) {
    await res.body?.cancel();
    return null;
  }
  return upiIntentLink(await res.json().catch(() => null));
};

/** The general UPI link from an Order Pay answer: only a upi://pay link (never another scheme or a web page). */
export const upiIntentLink = (body: unknown): string | null => {
  const payload = (body as { data?: { payload?: Record<string, unknown> } } | null)?.data?.payload;
  const link = typeof payload?.default === "string" ? payload.default.trim() : "";
  return /^upi:\/\/pay\?/i.test(link) && link.length <= 2000 ? link : null;
};

/** Stops a Cashfree order from taking any payment (best effort: a paid order cannot be stopped). */
export const terminateCashfreeOrder = async (c: CashfreeConfig, orderId: string, f: Fetch = fetch): Promise<boolean> => {
  const res = await f(`${c.baseUrl}/orders/${encodeURIComponent(orderId)}`, {
    method: "PATCH",
    headers: headers(c),
    body: JSON.stringify({ order_status: "TERMINATED" }),
  });
  if (!res.ok) await res.body?.cancel();
  return res.ok;
};

export const fetchCashfreeRefund = async (c: CashfreeConfig, orderId: string, refundId: string, f: Fetch = fetch): Promise<CashfreeRefund> => {
  const res = await f(`${c.baseUrl}/orders/${encodeURIComponent(orderId)}/refunds/${encodeURIComponent(refundId)}`, { headers: headers(c) });
  if (!res.ok) return fail("CASHFREE_REFUND_FAILED", res);
  return (await res.json()) as CashfreeRefund;
};

/**
 * Refunds part or all of a Cashfree order. refundId is our refund's id, so trying again never
 * refunds twice: Cashfree refuses a refund id it has seen (409), and we read that refund instead.
 */
export const createCashfreeRefund = async (
  c: CashfreeConfig,
  orderId: string,
  amountPaise: number,
  refundId: string,
  note: string,
  f: Fetch = fetch,
  // recall build (0195, point 216): STANDARD as always, INSTANT for a small refund while the Settings rule is On.
  speed: "STANDARD" | "INSTANT" = "STANDARD",
): Promise<CashfreeRefund> => {
  const res = await f(`${c.baseUrl}/orders/${encodeURIComponent(orderId)}/refunds`, {
    method: "POST",
    headers: headers(c, { "x-idempotency-key": refundId }),
    body: JSON.stringify({ refund_amount: toRupees(amountPaise), refund_id: refundId, refund_note: note.slice(0, 100), refund_speed: speed }),
  });
  if (res.status === 409) {
    await res.body?.cancel();
    return fetchCashfreeRefund(c, orderId, refundId, f);
  }
  if (!res.ok) return fail("CASHFREE_REFUND_FAILED", res);
  return (await res.json()) as CashfreeRefund;
};

// ---------------------------------------------------------------------------
// Webhook signatures
// ---------------------------------------------------------------------------
const hmacSha256Base64 = async (secret: string, message: string): Promise<string> => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  let bin = "";
  for (const b of sig) bin += String.fromCharCode(b);
  return btoa(bin);
};

const timingSafeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

/** The signature Cashfree puts in x-webhook-signature: base64(HMAC_SHA256(timestamp + raw body, secret key)). */
export const cashfreeWebhookSignature = (secretKey: string, timestamp: string, rawBody: string): Promise<string> =>
  hmacSha256Base64(secretKey, timestamp + rawBody);

export const verifyCashfreeWebhook = async (secretKey: string, timestamp: string | null, rawBody: string, signature: string | null): Promise<boolean> => {
  if (!secretKey || !timestamp || !signature) return false;
  return timingSafeEqual(await cashfreeWebhookSignature(secretKey, timestamp, rawBody), signature);
};

// ---------------------------------------------------------------------------
// What the payments on a Cashfree order add up to
// ---------------------------------------------------------------------------
export type CashfreeState = "paid" | "pending" | "failed" | "none";

/** paid: a payment went through; pending: one may still (UPI waiting); failed: tried and none went through; none: not tried. */
export const cashfreeState = (payments: CashfreePayment[]): CashfreeState => {
  if (payments.some((p) => p.payment_status === "SUCCESS")) return "paid";
  if (payments.some((p) => p.payment_status === "PENDING")) return "pending";
  if (payments.some((p) => p.payment_status !== "NOT_ATTEMPTED")) return "failed";
  return "none";
};
