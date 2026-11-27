import { formatInr, type Bill } from "@ration/shared";
import type { ReactNode } from "react";

function Row({ l, v, extra }: { l: ReactNode; v: ReactNode; extra?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-body">
      <span className="flex items-center gap-2 text-ink">{l}{extra}</span>
      <span className="text-ink">{v}</span>
    </div>
  );
}

/**
 * What the customer saves on this order: MRP, the coupon (a free-delivery coupon's discount is the
 * delivery fee), and the delivery fee waived above the store's free-delivery amount.
 */
export const orderSavings = (bill: Bill, storeDeliveryFee: number, freeDeliveryCoupon = false): number =>
  bill.item_savings + bill.discount + (bill.delivery_fee === 0 && !freeDeliveryCoupon && storeDeliveryFee > 0 ? storeDeliveryFee : 0);

/**
 * The bill (mockup screen 5): items with "You save", MRP struck; delivery struck FREE; the tip; To pay;
 * "Your savings on this order". storeDeliveryFee: the store's usual fee (struck when free); 0 hides it.
 */
export function BillRows({ bill, storeDeliveryFee = 0, freeDeliveryCoupon = false }: { bill: Bill; storeDeliveryFee?: number; freeDeliveryCoupon?: boolean }) {
  // A free-delivery coupon shows as free delivery, not as money off the items.
  const freeByCoupon = freeDeliveryCoupon && !!bill.coupon_code;
  const saved = orderSavings(bill, storeDeliveryFee, freeByCoupon);
  return (
    <div className="space-y-2">
      <Row l="Items" extra={bill.item_savings > 0 ? <span className="rounded-tag bg-mint px-1.5 py-0.5 text-small font-extrabold text-mint-ink">You save {formatInr(bill.item_savings)}</span> : null}
        v={<>{bill.mrp_total > bill.subtotal ? <s className="mr-1.5 text-muted">{formatInr(bill.mrp_total)}</s> : null}{formatInr(bill.subtotal)}</>} />
      {bill.discount > 0 && !freeByCoupon ? <Row l={`Coupon ${bill.coupon_code ?? ""}`} v={<span className="font-bold text-mint-ink">−{formatInr(bill.discount)}</span>} /> : null}
      <Row l="Delivery" v={bill.delivery_fee === 0 ? <>{storeDeliveryFee > 0 ? <s className="mr-1.5 text-muted">{formatInr(storeDeliveryFee)}</s> : null}<b className="font-extrabold text-mint-ink">FREE</b></> : formatInr(bill.delivery_fee)}
        extra={freeByCoupon ? <span className="text-caption text-muted">with {bill.coupon_code}</span> : null} />
      {bill.small_order_fee > 0 ? <Row l="Small order fee" v={formatInr(bill.small_order_fee)} /> : null}
      {bill.handling_fee > 0 ? <Row l="Handling fee" v={formatInr(bill.handling_fee)} /> : null}
      {bill.tip > 0 ? <Row l="Delivery partner tip" v={formatInr(bill.tip)} /> : null}
      <div className="flex items-center justify-between border-t border-line-soft pt-3 text-heading font-extrabold">
        <span>To pay</span>
        <span>{formatInr(bill.total)}</span>
      </div>
      {saved > 0 ? (
        <p className="flex items-center justify-between rounded-btn bg-primary px-3 py-2 text-label font-extrabold text-on-primary">
          <span>Your savings on this order</span><span>{formatInr(saved)}</span>
        </p>
      ) : null}
      <p className="text-caption text-muted">Prices include all taxes.</p>
    </div>
  );
}
