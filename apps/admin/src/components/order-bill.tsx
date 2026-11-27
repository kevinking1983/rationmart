"use client";

import { billView, describeBillError, type BillRow } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { Card, Spinner } from "@/components/ui";
import { bills, qk } from "@/lib/api";

const TONE: Record<NonNullable<BillRow["tone"]>, string> = { muted: "text-muted", success: "text-mint-ink", danger: "text-danger-ink", strong: "font-semibold" };

function Rows({ title, rows }: { title?: string; rows: BillRow[] }) {
  if (!rows.length) return null;
  return (
    <div className="space-y-1 border-t border-line-soft pt-2">
      {title ? <p className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</p> : null}
      {rows.map((r, i) => (
        <p key={i} className={`flex justify-between gap-3 text-sm ${r.tone ? TONE[r.tone] : ""}`}>
          <span className="min-w-0">
            <span className={r.struck ? "line-through" : ""}>{r.label}</span>
            {r.sub ? <span className="block text-xs text-muted">{r.sub}</span> : null}
          </span>
          <span className="shrink-0">{r.value}</span>
        </p>
      ))}
    </div>
  );
}

/**
 * The order's bill (0077), as its customer sees it in the app and on the website: items as
 * ordered and delivered, fees, discount, tip, total, how it was paid, refunds and credits ending in
 * net paid, and the GST in it by rate. Every number comes from the server (order_bill).
 */
export function OrderBillCard({ orderId }: { orderId: string }) {
  const bill = useQuery({ queryKey: [...qk.order(orderId), "bill"], queryFn: () => bills.get(orderId) });
  return (
    <Card title="Bill">
      {bill.isLoading ? <Spinner /> : !bill.data ? <p className="text-sm text-muted">{describeBillError(bill.error)}</p> : (() => {
        const v = billView(bill.data, { staff: true });
        return (
          <div className="space-y-3">
            <div className="text-xs text-muted">{v.header.map((h) => <p key={h}>{h}</p>)}</div>
            <Rows rows={v.items} />
            <Rows rows={[...v.charges, v.total]} />
            {v.savings ? <p className="text-xs text-mint-ink">{v.savings}</p> : null}
            <Rows title="Payment" rows={v.payments} />
            <Rows title="Refunds and credits" rows={v.net ? [...v.after, v.net] : v.after} />
            <Rows title="Of which GST" rows={v.gst} />
            <p className="text-xs text-muted">{v.gstNote}</p>
            {v.notes.map((n) => <p key={n} className="text-xs text-muted">{n}</p>)}
            <div className="border-t border-line-soft pt-2 text-xs text-muted">{v.seller.map((s) => <p key={s}>{s}</p>)}</div>
          </div>
        );
      })()}
    </Card>
  );
}
