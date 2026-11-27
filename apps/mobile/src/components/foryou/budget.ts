import type { Order } from "@/lib/api/orders";

/** Orders that count as spending: placed and not cancelled, refunded or waiting to be paid. */
const NOT_SPENT = new Set(["pending_payment", "cancelled", "refunded"]);

/** The first day of this month in India, as an instant. */
export function monthStartIndia(now = new Date()): Date {
  const [y, m] = now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).split("-");
  return new Date(`${y}-${m}-01T00:00:00+05:30`);
}

/** Paise spent this month in a section, from the customer's own orders. */
export function spentThisMonth(orders: readonly Order[], section: string, now = new Date()): number {
  const from = monthStartIndia(now).getTime();
  return orders
    .filter((o) => o.channel === section && !NOT_SPENT.has(o.status) && new Date(o.created_at).getTime() >= from)
    .reduce((sum, o) => sum + o.total, 0);
}

/**
 * The budget line in warm words (never a scold): on track, close, or a little over. Under 80% of
 * the month's budget is comfortably on track.
 */
export function budgetWords(spent: number, budget: number): string {
  if (budget <= 0) return "";
  const share = spent / budget;
  if (share <= 0.8) return "Comfortably on track";
  if (share <= 1) return "Close to your budget";
  return "A little over this month";
}
