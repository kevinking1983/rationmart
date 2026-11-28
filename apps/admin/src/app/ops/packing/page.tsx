"use client";

import { STATUS_LABEL } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { useAiFeature } from "@/components/ai";
import { EmptyState, LinkButton, PageHead } from "@/components/page-head";
import { Badge, Button, Card, Spinner, fmtTime } from "@/components/ui";
import { admin, describeError, qk } from "@/lib/api";
import { useAuth } from "@/stores/auth";

/**
 * Orders to pack at the locations this person works at (store staff see only theirs), the earliest
 * promised first. Each opens the order page, where packing happens: the racks, "can't find", the
 * substitutes within the customer's choice and, when the AI feature is on, the packer assistant.
 */
export default function PackingPage() {
  const storeId = useAuth((s) => s.storeId);
  const assistant = useAiFeature("packer_assistant");
  const orders = useQuery({ queryKey: qk.orders(storeId, true), queryFn: () => admin.orders.list({ storeId: storeId ?? undefined, active: true }), refetchInterval: 20_000 });
  const toPack = (orders.data ?? [])
    .filter((o) => ["placed", "accepted", "packing"].includes(o.status))
    .sort((a, b) => (a.promised_at ?? a.created_at).localeCompare(b.promised_at ?? b.created_at));
  const now = orders.dataUpdatedAt;
  return (
    <div className="max-w-3xl space-y-4">
      <PageHead crumbs={["Ops"]} title="Packing" sub={<>
        Open an order to pack it: items in rack order, the batch to take first, and what to do when one is out. Short-life items (milk, curd, bread…) ask for the expiry printed on the pack before they count.
        {assistant ? " The packer assistant (AI) reads the list aloud and takes spoken commands; you confirm every step." : ""}
      </>} />
      {orders.isLoading ? <Spinner /> : orders.isError && !orders.data ? (
        // A failed read is never shown as "Nothing to pack" (the packer would wait while orders wait).
        <Card title="To pack">
          <p className="text-sm text-danger-ink" role="alert">Could not load the orders to pack: {describeError(orders.error)}</p>
          <Button size="sm" variant="secondary" className="mt-2" loading={orders.isFetching} onClick={() => void orders.refetch()}>Try again</Button>
        </Card>
      ) : (
        <Card title={`To pack (${toPack.length})`}>
          {toPack.length ? (
            <ul className="divide-y divide-line-soft text-sm">
              {toPack.map((o) => {
                const late = o.promised_at ? new Date(o.promised_at).getTime() < now : false;
                return (
                  <li key={o.id} className="flex flex-wrap items-center gap-3 py-2">
                    <Link href={`/orders/${o.id}`} className="font-bold text-primary-ink">#{o.order_number}</Link>
                    <Badge value={o.status} label={STATUS_LABEL[o.status]} />
                    <span className="text-muted">{o.order_items.length} items · {o.order_items.reduce((n, i) => n + i.quantity, 0)} units</span>
                    <span className={`ml-auto ${late ? "font-semibold text-danger-ink" : "text-muted"}`}>{o.promised_at ? `by ${fmtTime(o.promised_at)}` : fmtTime(o.created_at)}</span>
                    <LinkButton href={`/orders/${o.id}`} variant="secondary" size="sm">Pack</LinkButton>
                  </li>
                );
              })}
            </ul>
          ) : <EmptyState compact title="Nothing to pack right now" hint="New orders show here as soon as they are accepted." />}
        </Card>
      )}
    </div>
  );
}
