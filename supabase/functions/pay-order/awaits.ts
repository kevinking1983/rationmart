/**
 * Whether an order can be paid online now (pay-order): one waiting for its payment, or (standing build,
 * 0173) a standing order whose bill was made as it left the shop, while it is on its way. A prepaid one has
 * an online payment opened for its bill (core.standing_bill); one without is refused later (no open payment).
 */
export const awaitsOnlinePayment = (o: { status: string; standing_billed_at?: string | null }): boolean =>
  o.status === "pending_payment" || (!!o.standing_billed_at && (o.status === "picked_up" || o.status === "out_for_delivery"));
