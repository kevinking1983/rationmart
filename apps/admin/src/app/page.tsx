"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { BuiltWaitingCard } from "@/components/built-waiting";
import { AlertsCard } from "@/components/console-controls";
import { EmptyState, PageHead, StatGrid } from "@/components/page-head";
import { Badge, Card, Spinner, Stat, fmtTime } from "@/components/ui";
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

  // Value first: what is moving now, then today's work, then stock and customers.
  const tiles: { label: string; value: string; sub?: string; tone?: "card" | "mint" | "cream" | "danger" }[] = stats.data
    ? [
        { label: "Active orders", value: String(stats.data.active_orders), sub: "on the board now", tone: stats.data.active_orders ? "mint" : "card" },
        { label: "Orders today", value: String(stats.data.orders_today) },
        { label: "Revenue today", value: formatInr(stats.data.revenue_today) },
        { label: "Delivered today", value: String(stats.data.delivered_today) },
        { label: "Low stock lines", value: stats.data.low_stock === null ? "—" : String(stats.data.low_stock), sub: "at or below their stock level", tone: stats.data.low_stock ? "cream" : "card" },
        { label: "Customers", value: stats.data.customers === null ? "—" : String(stats.data.customers) },
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHead title="Dashboard" sub="Today at a glance: live orders, the day's numbers and what needs you." actions={<ExtensionStatsFilter report="dashboard" />} />
      <ExtensionHomeBanner />
      {stats.isLoading ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-[92px] animate-pulse rounded-box bg-skeleton" />)}</div>
      ) : (
        <StatGrid cols={6}>
          {tiles.map((t) => <Stat key={t.label} label={t.label} value={t.value} sub={t.sub} tone={t.tone} />)}
        </StatGrid>
      )}
      {/* Mockup: what is moving (live orders) on the left; what needs you (failed today, alerts) on the
          right. The right column hides itself when it has nothing to say, and the list takes the width. */}
      <div className="flex flex-col items-start gap-4 lg:flex-row">
        <Card className="w-full lg:flex-[1.45]" title="Live orders" actions={<Link href="/orders" className="text-sm font-bold text-primary-ink">Open board</Link>}>
          {active.isLoading ? <Spinner /> : active.data?.length ? (
            <ul className="divide-y divide-line-soft">
              {active.data.map((o) => (
                <li key={o.id} className="flex items-center gap-3 py-2 text-sm">
                  <Link href={`/orders/${o.id}`} className="font-bold text-primary-ink">#{o.order_number}</Link>
                  <Badge value={o.status} label={STATUS_LABEL[o.status]} />
                  <span className="min-w-0 flex-1 truncate text-muted">{o.order_items.length} items · {o.address_snapshot.line1}</span>
                  <b>{formatInr(o.total)}</b>
                  <span className="w-16 text-right text-muted">{fmtTime(o.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No active orders right now" hint="New orders show here and on the board as customers place them." />}
        </Card>
        <div className="flex w-full flex-col gap-4 empty:hidden lg:flex-1">
          {stats.data && stats.data.failed_today !== undefined ? (
            <Card>
              <p className="text-sm">
                Failed deliveries today: <b>{stats.data.failed_today}</b>
                {stats.data.failed_today ? <> · {formatInr(stats.data.failed_value_today ?? 0)} served, no income</> : null}
                {isAdmin(profile) ? <> · <Link href="/orders/failed" className="font-bold text-primary-ink">Failed deliveries</Link></> : null}
              </p>
            </Card>
          ) : null}
          <AlertsCard storeId={storeId} />
        </div>
      </div>
      {/* needs build (0178, point 209): owner and admins: what is built and not running yet (only shows). */}
      {isAdmin(profile) ? <BuiltWaitingCard /> : null}
    </div>
  );
}
