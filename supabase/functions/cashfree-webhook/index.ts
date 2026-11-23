/**
 * POST /cashfree-webhook  (in the Cashfree dashboard: Developers > Webhooks, API version 2023-08-01;
 * payment success, failed and dropped, and refund status). Cashfree signs each delivery with the
 * account's secret key (CASHFREE_SECRET_KEY); there is no separate webhook secret. Payments and
 * refunds are recorded idempotently, and an event is recorded only after it was handled (see
 * handler.ts). verify_jwt = false in supabase/config.toml, since Cashfree cannot send a Supabase JWT.
 */
import { handleOptions, json } from "../_shared/http.ts";
import { adminClient } from "../_shared/supabase.ts";
import { handleCashfreeWebhook, type WebhookStore } from "./handler.ts";

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  const secretKey = Deno.env.get("CASHFREE_SECRET_KEY") ?? "";
  if (!secretKey) return json({ error: "CASHFREE_NOT_CONFIGURED" }, 500);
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
  };
  const answer = await handleCashfreeWebhook(store, secretKey, {
    raw: await req.text(),
    signature: req.headers.get("x-webhook-signature"),
    timestamp: req.headers.get("x-webhook-timestamp"),
    idempotencyKey: req.headers.get("x-idempotency-key"),
  });
  return json(answer.body, answer.status);
});
