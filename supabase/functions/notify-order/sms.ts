/**
 * Which SMS an order's change sends (Console > Settings > SMS messages, migration 0111): order placed
 * (a new order placed at once, or one that becomes placed: paid online, confirmed by a shop), out for
 * delivery, delivered. Refunds send "refund done" from the database (type "SMS"). Kept apart from
 * index.ts so it can be tested without a database.
 */
import type { SmsKind } from "../_shared/sms.ts";

export const orderSmsKind = (type: string, status: string, oldStatus: string | null): SmsKind | null => {
  if (type === "INSERT") return status === "placed" ? "order_placed" : null;
  if (type !== "UPDATE" || oldStatus === status) return null;
  if (status === "placed") return "order_placed";
  if (status === "out_for_delivery") return "out_for_delivery";
  if (status === "delivered") return "delivered";
  return null;
};

/** The values an SMS kind takes, in its {#var#} order, from what the database sent. */
export const smsValues = (kind: SmsKind, orderNumber: string, values?: unknown): string[] | null => {
  // recall build (0195): the instant refund's text takes the same two values; the recall's the item and the order.
  if (kind === "refund_done" || kind === "refund_instant" || kind === "recall") {
    return Array.isArray(values) && values.length === 2 && values.every((v) => typeof v === "string") ? (values as string[]) : null;
  }
  // customer build (0166, R36): the waitlist texts have no values (the same words for every area).
  if (kind === "waitlist_open" || kind === "business_open") return [];
  return kind === "login_otp" ? null : [orderNumber];
};
