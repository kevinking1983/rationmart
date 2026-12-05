/**
 * The Razorpay webhook's work, apart from the server so it can be tested with a fake store (build
 * pay). The signature is checked first, in index.ts.
 *
 *   H1: the RATION order is found only through the Razorpay order it was opened for
 *       (payments.provider_order_id). The payment's notes are never trusted: the customer's own
 *       checkout can set them, so one order's small payment could have placed another, bigger one.
 *       confirm_payment also refuses a Razorpay order attached to another order, and a payment short
 *       of what is due (0160).
 *   rvmoney: a payment on an older Razorpay order of the same RATION order (pay-order opens a new one
 *   each time and only the newest stays in payments.provider_order_id; an old tab can still be paid)
 *   is found through that Razorpay order's own notes.order_id, set by our server when it made it
 *   (read from Razorpay, never from the webhook's body). confirm_payment then checks the amount as
 *   for any payment; a paid order takes it as paid twice and refunds it.
 *   A payment whose Razorpay order belongs to no order here (lost in a restore) is held for a person
 *   with an alert (record_unmatched_payment), never dropped.
 *   Repeats: Razorpay's X-Razorpay-Event-Id, or else the event's own identity (event, entity id and
 *   status), so a repeat without the header is still caught (a random id never matched before).
 *   If handling fails, the event is forgotten and a 500 answered, so Razorpay delivers it again.
 */
import { mapRazorpayMethod } from "../_shared/razorpay.ts";

export interface RazorpayPaymentEntity {
  id: string;
  order_id: string;
  amount?: number;
  method?: string;
  status?: string;
  notes?: { order_id?: string } | unknown[];
}

export interface RazorpayRefundEntity {
  id: string;
  payment_id: string;
  status?: string;
  receipt?: string | null;
  notes?: { refund_id?: string } | unknown[];
}

export interface RazorpayWebhook {
  event: string;
  payload: {
    payment?: { entity: RazorpayPaymentEntity };
    refund?: { entity: RazorpayRefundEntity };
  };
}

/** What the handler needs (the tests pass a fake). */
export interface RazorpayStore {
  /** Records the event id; false when it was there already (a repeat). */
  claim(eventId: string): Promise<boolean>;
  /** Forgets the event id (handling failed: Razorpay sends it again). */
  release(eventId: string): Promise<void>;
  /** RATION's order for a Razorpay order id, or null. */
  orderFor(razorpayOrderId: string): Promise<string | null>;
  /** rvmoney: the RATION order named in the Razorpay order's own notes (asked of Razorpay), or null. */
  orderFromGateway?(razorpayOrderId: string): Promise<string | null>;
  /** Runs a database function; throws on an error. */
  rpc(fn: string, args: Record<string, unknown>): Promise<void>;
  /** Marks the open payment of a Razorpay order failed. */
  markFailed(razorpayOrderId: string, payment: RazorpayPaymentEntity): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Our refund id travels as the refund's receipt and in its notes. */
const ourRefundId = (r: RazorpayRefundEntity): string | null => {
  const fromNotes = !Array.isArray(r.notes) ? r.notes?.refund_id : undefined;
  const id = fromNotes ?? r.receipt ?? null;
  return id && UUID.test(id) ? id : null;
};

/** Razorpay's event id when it sends one; otherwise the event's own identity. */
export const razorpayEventId = (event: RazorpayWebhook, header: string | null): string => {
  if (header) return header;
  const payment = event.payload?.payment?.entity;
  const refund = event.payload?.refund?.entity;
  const subject = refund?.id ?? payment?.id ?? "unknown";
  return `${event.event ?? "event"}:${subject}:${refund?.status ?? payment?.status ?? ""}`;
};

export interface RazorpayAnswer {
  status: number;
  body: Record<string, unknown>;
}

const handle = async (store: RazorpayStore, event: RazorpayWebhook): Promise<void> => {
  const payment = event.payload?.payment?.entity;
  const refund = event.payload?.refund?.entity;
  if (event.event === "payment.captured" && payment) {
    const unmatched = async () => {
      console.error(`razorpay payment ${payment.id}: no RATION order for Razorpay order ${payment.order_id}; held for a person`);
      if (!payment.order_id) return;
      const noted = !Array.isArray(payment.notes) ? payment.notes?.order_id : undefined;
      await store.rpc("record_unmatched_payment", {
        p_provider: "razorpay",
        p_provider_order_id: payment.order_id,
        p_provider_payment_id: payment.id,
        p_amount: payment.amount ?? null,
        p_ref: typeof noted === "string" ? noted.slice(0, 100) : null,
      });
    };
    let orderId = payment.order_id ? await store.orderFor(payment.order_id) : null;
    // rvmoney: an older Razorpay order of the same RATION order (no longer attached): ask Razorpay.
    const fromGateway = !orderId && !!payment.order_id && !!store.orderFromGateway;
    if (fromGateway && store.orderFromGateway) orderId = await store.orderFromGateway(payment.order_id);
    if (!orderId) return await unmatched();
    try {
      await store.rpc("confirm_payment", {
        p_order_id: orderId,
        p_provider_order_id: payment.order_id,
        p_provider_payment_id: payment.id,
        p_method: mapRazorpayMethod(payment.method),
        p_raw: payment,
        p_amount: payment.amount ?? null,
        p_provider: "razorpay",
      });
    } catch (e) {
      // The Razorpay order names an order that is not here (lost in a restore): held, as above.
      if (fromGateway && e instanceof Error && e.message.startsWith("ORDER_NOT_FOUND")) return await unmatched();
      throw e;
    }
  } else if (event.event === "payment.failed" && payment) {
    await store.markFailed(payment.order_id, payment);
  } else if ((event.event === "refund.processed" || event.event === "refund.failed") && refund) {
    await store.rpc("record_refund_event", {
      p_provider_refund_id: refund.id,
      p_refund_id: ourRefundId(refund),
      p_processed: event.event === "refund.processed",
      p_error: event.event === "refund.failed" ? "Refund failed at Razorpay" : null,
    });
  }
};

/** raw: the body whose signature index.ts has checked; eventIdHeader: X-Razorpay-Event-Id. */
export const handleRazorpayWebhook = async (store: RazorpayStore, raw: string, eventIdHeader: string | null): Promise<RazorpayAnswer> => {
  let event: RazorpayWebhook;
  try {
    event = JSON.parse(raw) as RazorpayWebhook;
  } catch {
    return { status: 400, body: { error: "BAD_REQUEST" } };
  }
  const eventId = razorpayEventId(event, eventIdHeader);
  if (!(await store.claim(eventId))) return { status: 200, body: { ok: true, duplicate: true } };
  try {
    await handle(store, event);
  } catch (e) {
    await store.release(eventId).catch(() => undefined);
    console.error(`razorpay event ${eventId} not handled; Razorpay will send it again:`, e instanceof Error ? e.message : e);
    // Razorpay retries only on non-2xx.
    return { status: 500, body: { error: "INTERNAL" } };
  }
  return { status: 200, body: { ok: true } };
};
