/**
 * The Cashfree webhook's work, apart from the server so it can be tested with a fake store.
 *
 * Order of work (audit: the old Razorpay webhook recorded an event before handling it and ignored
 * errors, so a failed confirmation was never retried):
 *   1. the signature is checked (x-webhook-signature over x-webhook-timestamp + the raw body), and
 *      the timestamp must be within the replay window (build pay);
 *   2. an event already handled is answered "duplicate" and nothing runs again;
 *   3. the event is handled; any error answers 500 and the event is NOT recorded, so Cashfree
 *      delivers it again;
 *   4. only then is the event recorded. Handling is idempotent (confirm_payment records each
 *      payment once, refunds are matched by id), so a delivery that races another is harmless.
 */
import { mapCashfreeGroup, toPaise, verifyCashfreeWebhook } from "../_shared/cashfree.ts";
import { isDuesCfOrder } from "../pay-dues/handler.ts";
import { isMorningCfOrder } from "../morning-pay/handler.ts";

export interface WebhookStore {
  /** Was this event handled already? */
  seen(eventId: string): Promise<boolean>;
  /** Records a handled event (throws when it cannot). */
  remember(eventId: string): Promise<void>;
  /** RATION's order for a Cashfree order id, or null. */
  orderFor(cfOrderId: string): Promise<string | null>;
  /** Runs a database function; throws on an error. */
  rpc(fn: string, args: Record<string, unknown>): Promise<void>;
  /** Whether a RATION order is the demo store's (0116): only those take test-mode events. */
  isTestOrder?(orderId: string): Promise<boolean>;
  /** Whether a refund (our id, or Cashfree's) is of a demo store order. */
  isTestRefund?(refundId: string | null, cfRefundId: string): Promise<boolean>;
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
  /** When it arrived (ms); with it, a signed delivery older than the replay window is refused (build pay). */
  receivedAt?: number;
}

/**
 * The replay window (build pay; b3 finding 9, r3): Cashfree signs each delivery with the time it was
 * sent (x-webhook-timestamp, milliseconds), so an old signed delivery sent again is refused. Ten
 * minutes back, five ahead for clocks that differ.
 */
export const REPLAY_WINDOW_MS = 10 * 60 * 1000;
const CLOCK_AHEAD_MS = 5 * 60 * 1000;

/** Whether a signed timestamp is within the replay window of receivedAt. */
export const freshTimestamp = (timestamp: string | null, receivedAt: number): boolean => {
  const sent = Number(timestamp);
  if (!timestamp || !Number.isFinite(sent)) return false;
  // Seconds or milliseconds: Cashfree sends milliseconds; a 10-digit value is read as seconds.
  const ms = sent < 1e11 ? sent * 1000 : sent;
  return ms >= receivedAt - REPLAY_WINDOW_MS && ms <= receivedAt + CLOCK_AHEAD_MS;
};

export interface WebhookAnswer {
  status: number;
  body: Record<string, unknown>;
}

/**
 * testMode: the event was signed with Cashfree's test keys (the demo store, 0116). Such an event
 * records nothing for a real order, a real refund or dues: whoever holds the test keys can sign one.
 */
const handle = async (store: WebhookStore, event: CashfreeEvent, testMode = false): Promise<void> => {
  const d = event.data ?? {};
  switch (event.type) {
    case "PAYMENT_SUCCESS_WEBHOOK": {
      const payment = d.payment;
      const cfOrderId = d.order?.order_id;
      if (!payment?.cf_payment_id || !cfOrderId) return;
      // Dues (0073): a penalty paid online, recorded against the dues, never an order.
      const duesTag = d.order?.order_tags?.ration_dues_id;
      if ((duesTag && UUID.test(duesTag)) || isDuesCfOrder(cfOrderId)) {
        if (testMode) {
          console.error(`cashfree test-mode payment ${payment.cf_payment_id} for dues ignored`);
          return;
        }
        await store.rpc("confirm_dues_payment", {
          p_provider_order_id: cfOrderId,
          p_provider_payment_id: String(payment.cf_payment_id),
          p_amount: typeof payment.payment_amount === "number" ? toPaise(payment.payment_amount) : null,
          p_raw: payment,
        });
        return;
      }
      // morning build (0144): a morning-deliveries booking or change, recorded against its payment.
      const morningTag = d.order?.order_tags?.ration_morning_payment_id;
      if ((morningTag && UUID.test(morningTag)) || isMorningCfOrder(cfOrderId)) {
        if (testMode) {
          console.error(`cashfree test-mode payment ${payment.cf_payment_id} for morning deliveries ignored`);
          return;
        }
        await store.rpc("confirm_morning_payment", {
          p_provider_order_id: cfOrderId,
          p_provider_payment_id: String(payment.cf_payment_id),
          p_amount: typeof payment.payment_amount === "number" ? toPaise(payment.payment_amount) : null,
          p_method: mapCashfreeGroup(payment.payment_group),
          p_raw: payment,
        });
        return;
      }
      const tagged = d.order?.order_tags?.ration_order_id;
      const orderId = tagged && UUID.test(tagged) ? tagged : await store.orderFor(cfOrderId);
      const amount = typeof payment.payment_amount === "number" ? toPaise(payment.payment_amount) : null;
      // R61 (build pay): money paid for an order this database does not have (lost in a restore) is
      // held for a person with an alert; before, it was only logged and the event marked handled.
      const unmatched = async () => {
        console.error(`cashfree payment ${payment.cf_payment_id}: no RATION order for Cashfree order ${cfOrderId}; held for a person`);
        if (testMode) return; // test keys never record money for real
        await store.rpc("record_unmatched_payment", {
          p_provider: "cashfree",
          p_provider_order_id: cfOrderId,
          p_provider_payment_id: String(payment.cf_payment_id),
          p_amount: amount,
          p_ref: d.order?.order_tags?.order_number ?? tagged ?? null,
        });
      };
      if (!orderId) return await unmatched();
      if (testMode && !(await store.isTestOrder?.(orderId))) {
        console.error(`cashfree test-mode payment ${payment.cf_payment_id} for a real order ignored`);
        return;
      }
      try {
        await store.rpc("confirm_payment", {
          p_order_id: orderId,
          p_provider_order_id: cfOrderId,
          p_provider_payment_id: String(payment.cf_payment_id),
          p_method: mapCashfreeGroup(payment.payment_group),
          p_raw: payment,
          p_amount: amount,
          p_provider: "cashfree",
        });
      } catch (e) {
        // The tag names an order that is not here (any other error: Cashfree sends the event again).
        if (e instanceof Error && e.message.startsWith("ORDER_NOT_FOUND")) return await unmatched();
        throw e;
      }
      return;
    }
    case "REFUND_STATUS_WEBHOOK": {
      const refund = d.refund;
      if (!refund?.cf_refund_id || (refund.refund_status !== "SUCCESS" && refund.refund_status !== "CANCELLED" && refund.refund_status !== "REJECTED")) return;
      if (testMode && !(await store.isTestRefund?.(refund.refund_id && UUID.test(refund.refund_id) ? refund.refund_id : null, String(refund.cf_refund_id)))) {
        console.error(`cashfree test-mode refund ${refund.cf_refund_id} for a real order ignored`);
        return;
      }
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

/** testSecretKey: Cashfree's test secret (the demo store's payments, 0116), when it is a different one. */
export const handleCashfreeWebhook = async (store: WebhookStore, secretKey: string, req: WebhookRequest, testSecretKey = ""): Promise<WebhookAnswer> => {
  const live = await verifyCashfreeWebhook(secretKey, req.timestamp, req.raw, req.signature);
  const testMode = !live && !!testSecretKey && testSecretKey !== secretKey && (await verifyCashfreeWebhook(testSecretKey, req.timestamp, req.raw, req.signature));
  if (!live && !testMode) return { status: 400, body: { error: "INVALID_SIGNATURE" } };
  if (req.receivedAt !== undefined && !freshTimestamp(req.timestamp, req.receivedAt)) {
    console.error(`cashfree webhook: a signed delivery outside the replay window refused (sent ${req.timestamp})`);
    return { status: 400, body: { error: "STALE_TIMESTAMP" } };
  }
  let event: CashfreeEvent;
  try {
    event = JSON.parse(req.raw) as CashfreeEvent;
  } catch {
    return { status: 400, body: { error: "BAD_REQUEST" } };
  }
  // Test-mode events are remembered apart, so one never stands in for a live event's id.
  const eventId = `${testMode ? "test:" : ""}${eventIdOf(event, req.idempotencyKey)}`;
  // The idempotency key is not signed, so a resent delivery with another key is also caught by the
  // event's own identity (build pay).
  const ownId = `${testMode ? "test:" : ""}${eventIdOf(event, null)}`;
  try {
    if ((await store.seen(eventId)) || (ownId !== eventId && (await store.seen(ownId)))) return { status: 200, body: { ok: true, duplicate: true } };
    await handle(store, event, testMode);
    await store.remember(eventId);
    if (ownId !== eventId) await store.remember(ownId);
  } catch (e) {
    console.error(`cashfree event ${eventId} not handled; Cashfree will send it again:`, e instanceof Error ? e.message : e);
    return { status: 500, body: { error: "INTERNAL" } };
  }
  return { status: 200, body: { ok: true } };
};
