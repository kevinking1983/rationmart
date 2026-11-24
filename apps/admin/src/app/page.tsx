"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { AlertsCard } from "@/components/console-controls";
import { Badge, Card, Spinner, fmtTime } from "@/components/ui";
import { ExtensionHomeBanner, ExtensionStatsFilter, useStatsSource } from "@/extension";
import { admin, qk, reports } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { STATUS_LABEL } from "@ration/api";
import { formatInr } from "@ration/shared";

export default function DashboardPage() {
  const storeId = useAuth((s) => s.storeId);
  const profile = useAuth((s) => s.profile);
  // A built-in extension may serve the numbers while its filter is on (src/extension).
  const source = useStatsSource();
  const stats = useQuery({
    queryKey: [...qk.dashboard(storeId), source?.key ?? ""],
    queryFn: () => (source ? source.load("dashboard", { storeId }) : reports.dashboard(storeId)),
    refetchInterval: 30_000,
  });
  const active = useQuery({ queryKey: qk.orders(storeId, true), queryFn: () => admin.orders.list({ storeId: storeId ?? undefined, active: true, limit: 8 }), refetchInterval: 15_000 });

  const tiles: [string, string][] = stats.data
    ? [
        ["Active orders", String(stats.data.active_orders)],
        ["Orders today", String(stats.data.orders_today)],
        ["Revenue today", formatInr(stats.data.revenue_today)],
        ["Delivered today", String(stats.data.delivered_today)],
        ["Low stock lines (5 or fewer)", stats.data.low_stock === null ? "—" : String(stats.data.low_stock)],
        ["Customers", stats.data.customers === null ? "—" : String(stats.data.customers)],
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">Dashboard</h1><ExtensionStatsFilter report="dashboard" /></div>
      <ExtensionHomeBanner />
      {stats.isLoading ? <Spinner /> : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          {tiles.map(([l, v]) => <div key={l} className="rounded-card border border-border bg-surface p-4"><p className="text-xs uppercase tracking-wide text-muted">{l}</p><p className="mt-1 text-2xl font-bold">{v}</p></div>)}
        </div>
      )}
      {stats.data && stats.data.failed_today !== undefined ? (
        <p className="text-sm">
          Failed deliveries today: <b>{stats.data.failed_today}</b>
          {stats.data.failed_today ? <> · {formatInr(stats.data.failed_value_today ?? 0)} served, no income</> : null}
          {isAdmin(profile) ? <> · <Link href="/orders/failed" className="font-semibold text-primary">Failed deliveries</Link></> : null}
        </p>
      ) : null}
      <AlertsCard storeId={storeId} />
      <Card title="Live orders" actions={<Link href="/orders" className="text-sm font-semibold text-primary">Open board</Link>}>
        {active.isLoading ? <Spinner /> : active.data?.length ? (
          <ul className="divide-y divide-divider">
            {active.data.map((o) => (
              <li key={o.id} className="flex items-center gap-3 py-2 text-sm">
                <Link href={`/orders/${o.id}`} className="font-semibold text-primary">#{o.order_number}</Link>
                <Badge value={o.status} label={STATUS_LABEL[o.status]} />
                <span className="truncate text-muted">{o.order_items.length} items · {o.address_snapshot.line1}</span>
                <span className="ml-auto">{formatInr(o.total)}</span>
                <span className="text-muted">{fmtTime(o.created_at)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">No active orders right now.</p>}
      </Card>
    </div>
  );
}
