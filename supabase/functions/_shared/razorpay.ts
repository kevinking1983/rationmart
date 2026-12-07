/**
 * Minimal Razorpay REST client for Edge Functions (Deno/Web APIs only).
 * Docs: https://razorpay.com/docs/api/
 */
/** Override with RAZORPAY_BASE_URL to point at the local mock gateway (testing only). */
const BASE = Deno.env.get("RAZORPAY_BASE_URL") ?? "https://api.razorpay.com/v1";

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

export const razorpayConfigFromEnv = (env: { get(k: string): string | undefined }): RazorpayConfig => {
  const keyId = env.get("RAZORPAY_KEY_ID");
  const keySecret = env.get("RAZORPAY_KEY_SECRET");
  const webhookSecret = env.get("RAZORPAY_WEBHOOK_SECRET") ?? "";
  if (!keyId || !keySecret) throw new Error("RAZORPAY_NOT_CONFIGURED:Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET");
  return { keyId, keySecret, webhookSecret };
};

const authHeader = (c: RazorpayConfig) => `Basic ${btoa(`${c.keyId}:${c.keySecret}`)}`;

export interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: string;
}

export const createRazorpayOrder = async (
  c: RazorpayConfig,
  params: { amountPaise: number; receipt: string; notes?: Record<string, string> },
): Promise<RazorpayOrder> => {
  const res = await fetch(`${BASE}/orders`, {
    method: "POST",
    headers: { Authorization: authHeader(c), "Content-Type": "application/json" },
    body: JSON.stringify({ amount: params.amountPaise, currency: "INR", receipt: params.receipt, notes: params.notes ?? {} }),
  });
  if (!res.ok) throw new Error(`RAZORPAY_ORDER_FAILED:${await res.text()}`);
  return (await res.json()) as RazorpayOrder;
};

/** receipt: our refund id, so a refund.processed webhook can be matched even if this call's reply was lost. */
export const createRazorpayRefund = async (
  c: RazorpayConfig,
  paymentId: string,
  amountPaise: number,
  notes?: Record<string, string>,
  receipt?: string,
  f: typeof fetch = fetch,
  // recall build (0195, point 216): optimum as always; normal for a refund the Settings rule sends at standard speed.
  speed: "optimum" | "normal" = "optimum",
): Promise<{ id: string; status: string; speed_processed?: string | null }> => {
  const res = await f(`${BASE}/payments/${paymentId}/refund`, {
    method: "POST",
    headers: { Authorization: authHeader(c), "Content-Type": "application/json" },
    body: JSON.stringify({ amount: amountPaise, speed, notes: notes ?? {}, ...(receipt ? { receipt } : {}) }),
  });
  if (!res.ok) throw new Error(`RAZORPAY_REFUND_FAILED:${await res.text()}`);
  return (await res.json()) as { id: string; status: string; speed_processed?: string | null };
};

/**
 * The refund made for our refund id on a payment, if there is one (hunt-server). Razorpay takes no
 * idempotency key for refunds, so a try whose answer was lost (a timeout, the network) may already
 * have refunded: before trying again, the worker looks for it by its receipt (our refund id).
 */
export const findRazorpayRefund = async (c: RazorpayConfig, paymentId: string, refundId: string, f: typeof fetch = fetch): Promise<{ id: string; status: string } | null> => {
  const res = await f(`${BASE}/payments/${paymentId}/refunds?count=100`, { headers: { Authorization: authHeader(c) } });
  if (!res.ok) throw new Error(`RAZORPAY_REFUNDS_UNREAD:${res.status}`);
  const list = (await res.json()) as { items?: { id: string; status: string; receipt?: string | null; notes?: { refund_id?: string } | unknown[] }[] };
  return (list.items ?? []).find((x) => x.receipt === refundId || (!Array.isArray(x.notes) && x.notes?.refund_id === refundId)) ?? null;
};

/**
 * The RATION order a Razorpay order was opened for (rvmoney): its notes.order_id, which our server set
 * when it made the order (_shared/checkout.ts, with the key secret). Unlike a payment's notes, the
 * customer's checkout cannot set an order's notes. Null when the order has none (or no UUID there).
 */
export const fetchRazorpayOrderNote = async (c: RazorpayConfig, orderId: string, f: typeof fetch = fetch): Promise<string | null> => {
  const res = await f(`${BASE}/orders/${encodeURIComponent(orderId)}`, { headers: { Authorization: authHeader(c) } });
  if (!res.ok) throw new Error(`RAZORPAY_ORDER_UNREAD:${res.status}`);
  const order = (await res.json()) as { notes?: { order_id?: unknown } | unknown[] };
  const id = !Array.isArray(order.notes) ? order.notes?.order_id : undefined;
  return typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
};

export interface RazorpayPayment {
  id: string;
  order_id: string;
  amount: number;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  method?: string;
}

/** Every payment attempt made against a Razorpay order. */
export const fetchRazorpayOrderPayments = async (c: RazorpayConfig, orderId: string): Promise<RazorpayPayment[]> => {
  const res = await fetch(`${BASE}/orders/${orderId}/payments`, { headers: { Authorization: authHeader(c) } });
  if (!res.ok) throw new Error(`RAZORPAY_LOOKUP_FAILED:${await res.text()}`);
  return ((await res.json()) as { items?: RazorpayPayment[] }).items ?? [];
};

const hmacSha256Hex = async (secret: string, message: string): Promise<string> => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
};

const timingSafeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

/** Checkout success handler: signature = HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
export const verifyPaymentSignature = async (c: RazorpayConfig, orderId: string, paymentId: string, signature: string): Promise<boolean> =>
  timingSafeEqual(await hmacSha256Hex(c.keySecret, `${orderId}|${paymentId}`), signature);

/** Webhook: X-Razorpay-Signature = HMAC_SHA256(raw body, webhook_secret). */
export const verifyWebhookSignature = async (c: RazorpayConfig, rawBody: string, signature: string): Promise<boolean> =>
  !!c.webhookSecret && timingSafeEqual(await hmacSha256Hex(c.webhookSecret, rawBody), signature);

/** Maps Razorpay's payment.method to our payment_method enum. */
export const mapRazorpayMethod = (method: string | undefined): "upi" | "card" | "netbanking" | "wallet" | null => {
  switch (method) {
    case "upi":
      return "upi";
    case "card":
    case "emi":
      return "card";
    case "netbanking":
      return "netbanking";
    case "wallet":
    case "paylater":
      return "wallet";
    default:
      return null;
  }
};
