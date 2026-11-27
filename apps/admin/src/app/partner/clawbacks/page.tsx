"use client";

import { useQuery } from "@tanstack/react-query";

import { EmptyState, PageHead } from "@/components/page-head";
import { Badge, Card, Spinner, fmtDate } from "@/components/ui";
import { describeWorkError } from "@/lib/api";
import { useMyShops } from "@/lib/shop";
import { shops } from "@/lib/store-ops";
import { formatInr } from "@ration/shared";

const STATUS = { open: "To be deducted", waived: "Waived by RATION", settled: "Deducted" } as const;

/** Partner area > Complaints charged: refunds for the shop's items that RATION charges back (0088). */
export default function ShopClawbacksPage() {
  const { shop } = useMyShops();
  const list = useQuery({ queryKey: ["shop-clawbacks", shop?.id], queryFn: () => shops.clawbacks(shop!.id), enabled: !!shop });
  if (!shop) return <Spinner />;
  const open = (list.data ?? []).filter((c) => c.status === "open").reduce((n, c) => n + c.amount, 0);
  return (
    <div className="max-w-3xl space-y-4">
      <PageHead crumbs={["Shop"]} title="Complaints charged" sub={<>When a buyer reports a missing, damaged, wrong or expired item with a photo and RATION refunds it, the item&apos;s value is charged back to your shop and deducted from your next payout.
          Mark items unavailable before sending (Orders &gt; Not available) so buyers are refunded at once instead.</>} />
      {list.isLoading ? <Spinner /> : list.error ? <p className="text-sm text-danger-ink">{describeWorkError(list.error)}</p> : (
        <Card title={open ? `To be deducted: ${formatInr(open)}` : "Nothing to be deducted"}>
          {list.data?.length ? (
            <ul className="divide-y divide-line-soft text-sm">
              {list.data.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="min-w-0 flex-1">
                    <b>#{c.order_number}</b> · {c.items.map((i) => `${i.name} ${i.unit_label} × ${i.quantity}`).join(", ")}
                    <span className="block text-xs text-muted">{fmtDate(c.created_at)}{c.note ? ` · ${c.note}` : ""}</span>
                  </span>
                  <Badge value={c.status === "open" ? "pending" : c.status === "settled" ? "delivered" : "cancelled"} label={STATUS[c.status]} />
                  <span className="font-semibold">{formatInr(c.amount)}</span>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No complaints charged to your shop" hint="When a complaint about your shop's order is charged back, it shows here with the ticket." />}
        </Card>
      )}
    </div>
  );
}
