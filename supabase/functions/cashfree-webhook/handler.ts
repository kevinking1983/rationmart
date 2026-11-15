/**
 * The Cashfree webhook's work, apart from the server so it can be tested with a fake store.
 *
 * Order of work (audit: the old Razorpay webhook recorded an event before handling it and ignored
 * errors, so a failed confirmation was never retried):
 *   1. the signature is checked (x-webhook-signature over x-webhook-timestamp + the raw body);
 *   2. an event already handled is answered "duplicate" and nothing runs again;
 *   3. the event is handled; any error answers 500 and the event is NOT recorded, so Cashfree
 *      delivers it again;
 *   4. only then is the event recorded. Handling is idempotent (confirm_payment records each
 *      payment once, refunds are matched by id), so a delivery that races another is harmless.
 */
import { mapCashfreeGroup, toPaise, verifyCashfreeWebhook } from "../_shared/cashfree.ts";
import { isDuesCfOrder } from "../pay-dues/handler.ts";

export interface WebhookStore {
  /** Was this event handled already? */
  seen(eventId: string): Promise<boolean>;
  /** Records a handled event (throws when it cannot). */
  remember(eventId: string): Promise<void>;
  /** RATION's order for a Cashfree order id, or null. */
  orderFor(cfOrderId: string): Promise<string | null>;
  /** Runs a database function; throws on an error. */
  rpc(fn: string, args: Record<string, unknown>): Promise<void>;
}

interface CashfreeEvent {
  type?: string;
  event_time?: string;
  data?: {
    order?: { order_id?: string; order_amount?: number; order_tags?: Record<string, string> | null };
    payment?: { cf_payment_id?: string | number; payment_status?: string; payment_amount?: number; payment_group?: string; payment_message?: string };
    refund?: { cf_refund_id?: string | number; refund_id?: string; order_id?: string; refund_status?: string; refund_amount?: number };
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cashfree's idempotency key when it sends one; otherwise the event's own identity. */
export const eventIdOf = (event: CashfreeEvent, idempotencyKey: string | null): string => {
  if (idempotencyKey) return idempotencyKey;
  const d = event.data ?? {};
  const subject = d.refund?.cf_refund_id ?? d.payment?.cf_payment_id ?? d.order?.order_id ?? "unknown";
  const status = d.refund?.refund_status ?? d.payment?.payment_status ?? "";
  return `${event.type ?? "event"}:${subject}:${status}`;
};

export interface WebhookRequest {
  raw: string;
  signature: string | null;
  timestamp: string | null;
  idempotencyKey: string | null;
}

export interface WebhookAnswer {
  status: number;
  body: Record<string, unknown>;
}

const handle = async (store: WebhookStore, event: CashfreeEvent): Promise<void> => {
  const d = event.data ?? {};
  switch (event.type) {
    case "PAYMENT_SUCCESS_WEBHOOK": {
      const payment = d.payment;
      const cfOrderId = d.order?.order_id;
      if (!payment?.cf_payment_id || !cfOrderId) return;
      // Dues (0073): a penalty paid online, recorded against the dues, never an order.
      const duesTag = d.order?.order_tags?.ration_dues_id;
      if ((duesTag && UUID.test(duesTag)) || isDuesCfOrder(cfOrderId)) {
        await store.rpc("confirm_dues_payment", {
          p_provider_order_id: cfOrderId,
          p_provider_payment_id: String(payment.cf_payment_id),
          p_amount: typeof payment.payment_amount === "number" ? toPaise(payment.payment_amount) : null,
          p_raw: payment,
        });
        return;
      }
      const tagged = d.order?.order_tags?.ration_order_id;
      const orderId = tagged && UUID.test(tagged) ? tagged : await store.orderFor(cfOrderId);
      if (!orderId) {
        console.error(`cashfree payment ${payment.cf_payment_id}: no RATION order for Cashfree order ${cfOrderId}`);
        return;
      }
      await store.rpc("confirm_payment", {
        p_order_id: orderId,
        p_provider_order_id: cfOrderId,
        p_provider_payment_id: String(payment.cf_payment_id),
        p_method: mapCashfreeGroup(payment.payment_group),
        p_raw: payment,
        p_amount: typeof payment.payment_amount === "number" ? toPaise(payment.payment_amount) : null,
        p_provider: "cashfree",
      });
      return;
    }
    case "REFUND_STATUS_WEBHOOK": {
      const refund = d.refund;
      if (!refund?.cf_refund_id || (refund.refund_status !== "SUCCESS" && refund.refund_status !== "CANCELLED" && refund.refund_status !== "REJECTED")) return;
      await store.rpc("record_refund_event", {
        p_provider_refund_id: String(refund.cf_refund_id),
        p_refund_id: refund.refund_id && UUID.test(refund.refund_id) ? refund.refund_id : null,
        p_processed: refund.refund_status === "SUCCESS",
        p_error: refund.refund_status === "CANCELLED" || refund.refund_status === "REJECTED" ? `Refund ${refund.refund_status === "REJECTED" ? "rejected" : "cancelled"} at Cashfree` : null,
      });
      return;
    }
    default:
      // PAYMENT_FAILED_WEBHOOK, PAYMENT_USER_DROPPED_WEBHOOK and the rest: nothing to record. The
      // same Cashfree order can still take another UPI app or a card, so the order stays open.
      return;
  }
};

export const handleCashfreeWebhook = async (store: WebhookStore, secretKey: string, req: WebhookRequest): Promise<WebhookAnswer> => {
  if (!(await verifyCashfreeWebhook(secretKey, req.timestamp, req.raw, req.signature))) return { status: 400, body: { error: "INVALID_SIGNATURE" } };
  let event: CashfreeEvent;
  try {
    event = JSON.parse(req.raw) as CashfreeEvent;
  } catch {
    return { status: 400, body: { error: "BAD_REQUEST" } };
  }
  const eventId = eventIdOf(event, req.idempotencyKey);
  try {
    if (await store.seen(eventId)) return { status: 200, body: { ok: true, duplicate: true } };
    await handle(store, event);
    await store.remember(eventId);
  } catch (e) {
    console.error(`cashfree event ${eventId} not handled; Cashfree will send it again:`, e instanceof Error ? e.message : e);
    return { status: 500, body: { error: "INTERNAL" } };
  }
  return { status: 200, body: { ok: true } };
};
