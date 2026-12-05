/**
 * POST /razorpay-webhook  (configure in the Razorpay dashboard; events: payment.captured,
 * payment.failed, refund.processed, refund.failed)
 * Verified with the webhook secret; the work is in handler.ts (the order only through the Razorpay
 * order it was opened for, never the payment's notes; repeats caught by the event id, or the event's
 * own identity). If handling an event fails, the event is forgotten and a 500 returned, so Razorpay
 * delivers it again. verify_jwt = false in supabase/config.toml, since Razorpay cannot send a Supabase JWT.
 */
import { handleOptions, json } from "../_shared/http.ts";
import { fetchRazorpayOrderNote, razorpayConfigFromEnv, verifyWebhookSignature } from "../_shared/razorpay.ts";
import { adminClient } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";
import { handleRazorpayWebhook, type RazorpayStore } from "./handler.ts";

const check = ({ error }: { error: { message: string } | null }) => {
  if (error) throw new Error(error.message);
};

Deno.serve(timed("razorpay-webhook", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    const raw = await req.text();
    const cfg = razorpayConfigFromEnv(Deno.env);
    const signature = req.headers.get("X-Razorpay-Signature") ?? "";
    if (!(await verifyWebhookSignature(cfg, raw, signature))) return json({ error: "INVALID_SIGNATURE" }, 400);
    const db = adminClient();
    const store: RazorpayStore = {
      claim: async (eventId) => {
        const { error } = await db.from("webhook_events").insert({ provider: "razorpay", event_id: eventId });
        return !error;
      },
      release: async (eventId) => {
        check(await db.from("webhook_events").delete().eq("provider", "razorpay").eq("event_id", eventId));
      },
      orderFor: async (razorpayOrderId) => {
        const found = await db.from("payments").select("order_id").eq("provider", "razorpay").eq("provider_order_id", razorpayOrderId).limit(1);
        check(found);
        return (found.data?.[0]?.order_id as string | undefined) ?? null;
      },
      // rvmoney: an older Razorpay order of the same order (a failure answers 500: Razorpay sends it again).
      orderFromGateway: (razorpayOrderId) => fetchRazorpayOrderNote(cfg, razorpayOrderId),
      rpc: async (fn, args) => {
        check(await db.rpc(fn, args));
      },
      markFailed: async (razorpayOrderId, payment) => {
        check(
          await db
            .from("payments")
            .update({ status: "failed", raw: payment })
            .eq("provider_order_id", razorpayOrderId)
            .is("provider_payment_id", null)
            .in("status", ["created", "authorized"]),
        );
      },
    };
    const answer = await handleRazorpayWebhook(store, raw, req.headers.get("X-Razorpay-Event-Id"));
    return json(answer.body, answer.status);
  } catch (e) {
    console.error("razorpay-webhook:", e instanceof Error ? e.message : e);
    return json({ error: "INTERNAL" }, 500);
  }
}));
