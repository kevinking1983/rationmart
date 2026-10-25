import type { Order, Ticket } from "@ration/api";

/** Waiting on RATION support or on the customer; resolved and closed requests are done. */
export const isOpenTicket = (t: Ticket) => t.status !== "resolved" && t.status !== "closed";

/** Paid online, so a refund can go back to the original payment method (cash and wallet cannot). */
export const paidOnline = (o: Order) => o.payment_method !== "cod" && o.payment_method !== "ration_wallet";

/** Why item problems cannot be reported on this order yet or any more (null when they can). */
export const itemIssueBlock = (o: Order | null, windowHours: number, now: number): string | null => {
  if (!o) return "Choose the order this is about.";
  if (o.status !== "delivered" || !o.delivered_at) return "Item problems can be reported once the order is delivered.";
  if (Date.parse(o.delivered_at) < now - windowHours * 3_600_000) return `Item problems can be reported within ${windowHours} hours of delivery.`;
  return null;
};

/** Problems that are about an order; only "Something else" can be raised without one. */
export const needsOrder = (category: string) => category !== "other";
