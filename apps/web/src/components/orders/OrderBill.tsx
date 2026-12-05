"use client";

import { billView, describeBillError, type BillRow } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { Card, Spinner } from "@/components/ui";
import { billApi, companyApi } from "@/lib/api";
import { word } from "@ration/shared/src/words";

const TONE: Record<NonNullable<BillRow["tone"]>, string> = { muted: "text-muted", success: "text-mint-ink", danger: "text-danger-ink", strong: "font-semibold" };

function Row({ row }: { row: BillRow }) {
  return (
    <div className={`flex justify-between gap-3 text-body ${row.tone ? TONE[row.tone] : ""}`}>
      <span className="min-w-0">
        <span className={row.struck ? "line-through" : ""}>{row.label}</span>
        {row.sub ? <span className="block text-caption text-muted">{row.sub}</span> : null}
      </span>
      <span className="shrink-0">{row.value}</span>
    </div>
  );
}

function Section({ title, rows }: { title?: string; rows: BillRow[] }) {
  if (!rows.length) return null;
  return (
    <div className="space-y-1.5 border-t border-line-soft pt-2">
      {title ? <p className="text-caption font-semibold uppercase tracking-wide text-muted">{title}</p> : null}
      {rows.map((r, i) => <Row key={i} row={r} />)}
    </div>
  );
}

/** The order's bill (0077): every number from the server, the same as the app and the Console. */
export function OrderBill({ orderId }: { orderId: string }) {
  const bill = useQuery({ queryKey: ["order", orderId, "bill"], queryFn: () => billApi.get(orderId) });
  // The brand's trademark sign on the bill (RationMart™ or ®, Console > Company); the built-in one until it loads.
  const company = useQuery({ queryKey: ["company"], queryFn: () => companyApi.get(), staleTime: 24 * 60 * 60 * 1000 });
  if (bill.isLoading) return <Card><Spinner /></Card>;
  if (!bill.data) return <Card><p className="text-body text-muted">{describeBillError(bill.error)}</p></Card>;
  const v = billView(bill.data, { company: company.data });
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="text-card-title font-extrabold">{word("common.bill")}</h2>
        {v.header.map((h) => <p key={h} className="text-caption text-muted">{h}</p>)}
      </div>
      <Section rows={v.items} />
      <Section rows={[...v.charges, v.total]} />
      {v.savings ? <p className="text-caption text-mint-ink">{v.savings}</p> : null}
      <Section title={word("common.payment")} rows={v.payments} />
      <Section title={word("orders.refundsAndCredits")} rows={v.net ? [...v.after, v.net] : v.after} />
      <Section title={word("orders.ofWhichGst")} rows={v.gst} />
      <p className="text-caption text-muted">{v.gstNote}</p>
      {v.notes.map((n) => <p key={n} className="text-caption text-muted">{n}</p>)}
      <div className="border-t border-line-soft pt-2 text-caption text-muted">
        {v.seller.map((s) => <p key={s}>{s}</p>)}
      </div>
    </Card>
  );
}
