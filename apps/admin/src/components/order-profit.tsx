"use client";

import { useQuery } from "@tanstack/react-query";

import { Card, Spinner } from "@/components/ui";
// signals build (0181, point 215): marks an estimate still in use.
import { GuessMark } from "@/components/real-figures";
import { describeError, pricing, qk } from "@/lib/api";
import { formatInr } from "@ration/shared";

function Line({ label, value, sub, strong, minus }: { label: string; value: number; sub?: string | null; strong?: boolean; minus?: boolean }) {
  return (
    <p className={`flex justify-between gap-3 text-sm ${strong ? "font-extrabold" : ""}`}>
      <span className="min-w-0">{label}{sub ? <span className="block text-xs font-normal text-muted">{sub}</span> : null}</span>
      <span className={`shrink-0 ${strong && value < 0 ? "text-danger-ink" : ""}`}>{minus && value > 0 ? `−${formatInr(value)}` : value < 0 ? `−${formatInr(-value)}` : formatInr(value)}</span>
    </p>
  );
}

/**
 * Money on this order (review point 3; admins only, like costs): one true profit number. Sale
 * (items, delivery fee, small cart fee) plus the carry-bag charge, minus item costs, the GST to pay
 * (money build, 0161: the sale's GST less the GST in the item costs), the delivery cost (the rider's drop pay; a shared trip's km pay by this order's share of the distance), the
 * discount and the bags' cost. The tip goes to the rider in full; the payment fee is not in it yet.
 */
export function OrderProfitCard({ orderId }: { orderId: string }) {
  const q = useQuery({ queryKey: [...qk.order(orderId), "profit"], queryFn: () => pricing.orderProfit(orderId) });
  const p = q.data;
  return (
    <Card title="Money on this order" sub="Admins only.">
      {q.isLoading ? <Spinner /> : q.error ? <p className="text-sm text-danger-ink">{describeError(q.error)}</p> : !p ? <p className="text-sm text-muted">No figures for this order.</p> : (
        <div className="space-y-1">
          <Line label="Items sold" value={p.items} />
          {p.fees ? <Line label="Delivery and small cart fees" value={p.fees} /> : null}
          {p.bag_charge ? <Line label="Carry bags charged" value={p.bag_charge} /> : null}
          {p.discount ? <Line label="Discount" value={p.discount} minus /> : null}
          <Line label="Item costs" value={p.item_cost} minus sub={p.cost_known ? null : "Some items had no cost when sold: profit is higher than it really is."} />
          {p.sale_gst - p.cost_gst ? <Line label="GST to pay" value={p.sale_gst - p.cost_gst} minus sub={`${formatInr(p.sale_gst)} in the sale, less ${formatInr(p.cost_gst)} in the item costs`} /> : null}
          <Line
            label="Delivery cost"
            value={p.delivery_cost}
            minus
            sub={p.delivery_cost
              ? [`drop ${formatInr(p.drop_pay)}`, `km ${formatInr(p.km_pay)}${p.shared_trip ? ` (its share of a trip with ${p.trip_orders} orders)` : ""}`, p.minimum_top_up ? `up to the minimum ${formatInr(p.minimum_top_up)}` : null].filter(Boolean).join(" · ")
              : "No rider pay on this order (yet)."}
          />
          {p.bag_cost ? <Line label="Bags' cost" value={p.bag_cost} minus /> : null}
          {p.bag_cost ? <GuessMark uses={["bag_cost"]} /> : null}
          <div className="border-t border-line-soft pt-1"><Line label="True profit" value={p.profit} strong /></div>
          <p className="text-xs text-muted">{p.tip ? `The tip (${formatInr(p.tip)}) goes to the rider in full. ` : ""}The payment fee is not counted yet.{p.delivered_at ? "" : " The order is not delivered yet: the figures can still change."}</p>
        </div>
      )}
    </Card>
  );
}
