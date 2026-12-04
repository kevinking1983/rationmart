/**
 * POST /cashfree-webhook  (in the Cashfree dashboard: Developers > Webhooks, API version 2023-08-01;
 * payment success, failed and dropped, and refund status). Cashfree signs each delivery with the
 * account's secret key (CASHFREE_SECRET_KEY); there is no separate webhook secret. The demo store's
 * payments (0116) come signed with the test keys (CASHFREE_TEST_SECRET_KEY) and count only for its orders. Payments and
 * refunds are recorded idempotently, and an event is recorded only after it was handled (see
 * handler.ts). verify_jwt = false in supabase/config.toml, since Cashfree cannot send a Supabase JWT.
 */
import { handleOptions, json } from "../_shared/http.ts";
import { adminClient } from "../_shared/supabase.ts";
import { handleCashfreeWebhook, type WebhookStore } from "./handler.ts";
import { timed } from "../_shared/timing.ts";

Deno.serve(timed("cashfree-webhook", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  const secretKey = Deno.env.get("CASHFREE_SECRET_KEY") ?? "";
  // The demo store's payments (0116) are signed with Cashfree's test keys.
  const testSecretKey = Deno.env.get("CASHFREE_TEST_SECRET_KEY") ?? "";
  if (!secretKey && !testSecretKey) return json({ error: "CASHFREE_NOT_CONFIGURED" }, 500);
  const db = adminClient();
  const store: WebhookStore = {
    seen: async (eventId) => {
      const { data, error } = await db.from("webhook_events").select("event_id").eq("provider", "cashfree").eq("event_id", eventId).maybeSingle();
      if (error) throw new Error(error.message);
      return !!data;
    },
    remember: async (eventId) => {
      const { error } = await db.from("webhook_events").upsert({ provider: "cashfree", event_id: eventId }, { onConflict: "provider,event_id", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    },
    orderFor: async (cfOrderId) => {
      const { data, error } = await db.from("payments").select("order_id").eq("provider", "cashfree").eq("provider_order_id", cfOrderId).limit(1);
      if (error) throw new Error(error.message);
      return (data?.[0]?.order_id as string | undefined) ?? null;
    },
    rpc: async (fn, args) => {
      const { error } = await db.rpc(fn, args);
      if (error) throw new Error(error.message);
    },
    isTestOrder: async (orderId) => {
      const { data, error } = await db.rpc("payment_test_mode", { p_order_id: orderId });
      if (error) throw new Error(error.message);
      return data === true;
    },
    isTestRefund: async (refundId, cfRefundId) => {
      const { data, error } = await db.rpc("refund_test_mode", { p_refund_id: refundId, p_provider_refund_id: cfRefundId });
      if (error) throw new Error(error.message);
      return data === true;
    },
  };
  const answer = await handleCashfreeWebhook(store, secretKey, {
    raw: await req.text(),
    signature: req.headers.get("x-webhook-signature"),
    timestamp: req.headers.get("x-webhook-timestamp"),
    idempotencyKey: req.headers.get("x-idempotency-key"),
    receivedAt: Date.now(),
  }, testSecretKey);
  return json(answer.body, answer.status);
}));
