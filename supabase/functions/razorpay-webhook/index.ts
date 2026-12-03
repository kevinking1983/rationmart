/**
 * POST /razorpay-webhook  (configure in the Razorpay dashboard; events: payment.captured,
 * payment.failed, refund.processed, refund.failed)
 * Verified with the webhook secret; idempotent on the X-Razorpay-Event-Id header. If handling an
 * event fails, the event is forgotten and a 500 returned, so Razorpay delivers it again.
 * verify_jwt = false in supabase/config.toml, since Razorpay cannot send a Supabase JWT.
 */
import { errorResponse, handleOptions, json } from "../_shared/http.ts";
import { mapRazorpayMethod, razorpayConfigFromEnv, verifyWebhookSignature } from "../_shared/razorpay.ts";
import { adminClient } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";

interface RazorpayPaymentEntity {
  id: string;
  order_id: string;
  amount?: number;
  method?: string;
  notes?: { order_id?: string };
}

interface RazorpayRefundEntity {
  id: string;
  payment_id: string;
  receipt?: string | null;
  notes?: { refund_id?: string } | unknown[];
}

interface RazorpayWebhook {
  event: string;
  payload: {
    payment?: { entity: RazorpayPaymentEntity };
    refund?: { entity: RazorpayRefundEntity };
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Our refund id travels as the refund's receipt and in its notes. */
const ourRefundId = (r: RazorpayRefundEntity): string | null => {
  const fromNotes = !Array.isArray(r.notes) ? r.notes?.refund_id : undefined;
  const id = fromNotes ?? r.receipt ?? null;
  return id && UUID.test(id) ? id : null;
};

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

    const eventId = req.headers.get("X-Razorpay-Event-Id") ?? crypto.randomUUID();
    const db = adminClient();
    const { error: dupError } = await db.from("webhook_events").insert({ provider: "razorpay", event_id: eventId });
    if (dupError) return json({ ok: true, duplicate: true });

    try {
      const event = JSON.parse(raw) as RazorpayWebhook;
      const payment = event.payload.payment?.entity;
      const refund = event.payload.refund?.entity;

      if (event.event === "payment.captured" && payment) {
        let orderId = payment.notes?.order_id;
        if (!orderId) {
          const found = await db.from("payments").select("order_id").eq("provider_order_id", payment.order_id).limit(1);
          check(found);
          orderId = found.data?.[0]?.order_id;
        }
        if (orderId) {
          check(
            await db.rpc("confirm_payment", {
              p_order_id: orderId,
              p_provider_order_id: payment.order_id,
              p_provider_payment_id: payment.id,
              p_method: mapRazorpayMethod(payment.method),
              p_raw: payment,
              p_amount: payment.amount ?? null,
            }),
          );
        } else {
          console.error(`payment ${payment.id}: no order for Razorpay order ${payment.order_id}`);
        }
      } else if (event.event === "payment.failed" && payment) {
        check(
          await db
            .from("payments")
            .update({ status: "failed", raw: payment })
            .eq("provider_order_id", payment.order_id)
            .is("provider_payment_id", null)
            .in("status", ["created", "authorized"]),
        );
      } else if ((event.event === "refund.processed" || event.event === "refund.failed") && refund) {
        check(
          await db.rpc("record_refund_event", {
            p_provider_refund_id: refund.id,
            p_refund_id: ourRefundId(refund),
            p_processed: event.event === "refund.processed",
            p_error: event.event === "refund.failed" ? "Refund failed at Razorpay" : null,
          }),
        );
      }
    } catch (e) {
      await db.from("webhook_events").delete().eq("provider", "razorpay").eq("event_id", eventId);
      throw e;
    }
    return json({ ok: true });
  } catch (e) {
    const res = errorResponse(e);
    // Razorpay retries only on non-2xx; a known error code would otherwise be a 400 it gives up on.
    return res.status >= 500 ? res : json(await res.json(), 500);
  }
}));
