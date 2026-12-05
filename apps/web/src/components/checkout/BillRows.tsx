import { formatInr, type Bill } from "@ration/shared";
import type { ReactNode } from "react";

import { orderSavings } from "./checkoutRules";
import { word } from "@ration/shared/src/words";

export { orderSavings };

function Row({ l, v, extra }: { l: ReactNode; v: ReactNode; extra?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-body">
      <span className="flex items-center gap-2 text-ink">{l}{extra}</span>
      <span className="text-ink">{v}</span>
    </div>
  );
}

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
      <Row l={word("checkout.items")} extra={bill.item_savings > 0 ? <span className="rounded-tag bg-mint px-1.5 py-0.5 text-small font-extrabold text-mint-ink">{word("checkout.youSave")}{formatInr(bill.item_savings)}</span> : null}
        v={<>{bill.mrp_total > bill.subtotal ? <s className="mr-1.5 text-muted">{formatInr(bill.mrp_total)}</s> : null}{formatInr(bill.subtotal)}</>} />
      {bill.discount > 0 && !freeByCoupon ? <Row l={word("checkout.coupon", { value: bill.coupon_code ?? "" })} v={<span className="font-bold text-mint-ink">−{formatInr(bill.discount)}</span>} /> : null}
      <Row l={word("common.delivery")} v={bill.delivery_fee === 0 ? <>{storeDeliveryFee > 0 ? <s className="mr-1.5 text-muted">{formatInr(storeDeliveryFee)}</s> : null}<b className="font-extrabold text-mint-ink">{word("common.free")}</b></> : formatInr(bill.delivery_fee)}
        extra={freeByCoupon ? <span className="text-caption text-muted">{word("checkout.with")}{bill.coupon_code}</span> : null} />
      {/* pricing build (0141): the small cart fee and carry bags (by choice) replace the ₹5 handling fee. */}
      {bill.small_order_fee > 0 ? <Row l={word("checkout.smallCartFee")} v={formatInr(bill.small_order_fee)} /> : null}
      {bill.bag_fee > 0 ? <Row l={word("checkout.carryBags")} v={formatInr(bill.bag_fee)} /> : null}
      {bill.handling_fee > 0 ? <Row l={word("checkout.handlingFee")} v={formatInr(bill.handling_fee)} /> : null}
      {bill.tip > 0 ? <Row l={word("checkout.deliveryPartnerTip")} v={formatInr(bill.tip)} /> : null}
      <div className="flex items-center justify-between border-t border-line-soft pt-3 text-heading font-extrabold">
        <span>{word("checkout.toPay")}</span>
        <span>{formatInr(bill.total)}</span>
      </div>
      {saved > 0 ? (
        <p className="flex items-center justify-between rounded-btn bg-primary px-3 py-2 text-label font-extrabold text-on-primary">
          <span>{word("checkout.yourSavingsOnThis")}</span><span>{formatInr(saved)}</span>
        </p>
      ) : null}
      <p className="text-caption text-muted">{word("checkout.pricesIncludeAllTaxes")}</p>
    </div>
  );
}
