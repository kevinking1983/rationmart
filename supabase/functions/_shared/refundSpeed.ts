/**
 * recall build (0195, next-level review point 216): small refunds in minutes, a Settings rule kept Off
 * (Settings > Prices and money > Small refunds in minutes). The database chooses each refund's speed when it is
 * queued (refunds.speed: instant up to the amount set, standard above; empty while the rule is Off) and the payments
 * worker sends it at that speed. One speed for both gateways, so moving to the backup changes nothing by itself:
 *
 *   speed       Cashfree refund_speed   Razorpay speed
 *   instant     INSTANT                 optimum (instant where the bank allows it)
 *   standard    STANDARD                normal
 *   empty (Off) STANDARD                optimum   (each gateway exactly as before the rule)
 *
 * A gateway may take an instant request at standard speed (a payment method without instant refunds); the worker
 * then records the refund as standard (record_refund_speed), so the order page and the SMS never say "minutes" for it.
 */
export type RefundSpeed = "instant" | "standard" | null | undefined;

export const cashfreeRefundSpeed = (s: RefundSpeed): "INSTANT" | "STANDARD" => (s === "instant" ? "INSTANT" : "STANDARD");

export const razorpayRefundSpeed = (s: RefundSpeed): "optimum" | "normal" => (s === "standard" ? "normal" : "optimum");

/** Cashfree's answer about the speed (refund_speed on the refund). */
export interface CashfreeRefundSpeedAnswer {
  requested?: string | null;
  accepted?: string | null;
  processed?: string | null;
}

/**
 * Whether the gateway answered an instant request with standard speed: Cashfree's accepted or processed speed is
 * STANDARD; Razorpay's processed speed is normal. Unknown (no answer yet) counts as taken as asked.
 */
export const tookStandard = (
  requested: RefundSpeed,
  answer: { refund_speed?: CashfreeRefundSpeedAnswer | null; speed_processed?: string | null } | null | undefined,
): boolean => {
  if (requested !== "instant" || !answer) return false;
  const cf = answer.refund_speed;
  if (cf && [cf.accepted, cf.processed].some((x) => typeof x === "string" && x.toUpperCase() === "STANDARD")) return true;
  return typeof answer.speed_processed === "string" && answer.speed_processed.toLowerCase() === "normal";
};
