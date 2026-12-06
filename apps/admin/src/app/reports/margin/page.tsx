"use client";

import type { OrderProfitRow } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Definitions } from "@/components/definitions";
import { EmptyState, NotForRole, PageHead, StatGrid, Toolbar } from "@/components/page-head";
import { Button, Card, Field, Select, Spinner, Stat, Table } from "@/components/ui";
import { downloadCsv } from "@/lib/csv";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
// signals build (0181, point 215): marks an estimate still in use.
import { GuessMark } from "@/components/real-figures";
import { admin, describeError, qk, reports } from "@/lib/api";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr, indiaDay, indiaDaysAgo } from "@ration/shared";

/** Profit and loss by location: what sold, what it cost, margin, refunds and write-offs. */
export default function MarginPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [from, setFrom] = useState(() => indiaDaysAgo(29));
  const [to, setTo] = useState(() => indiaDay());
  const [storeId, setStoreId] = useState("");
  useUrlFilters({ from: setFrom, to: setTo, store: setStoreId });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  // A built-in extension may serve the numbers while its filter is on (src/extension).
  const source = useStatsSource();
  const rep = useQuery({
    queryKey: ["margin", from, to, storeId, source?.key ?? ""],
    queryFn: () => (source ? source.load("margin", { from, to, storeId: storeId || null }) : reports.margin(from, to, storeId || null)),
    enabled: adminUser && !!from && !!to,
  });
  if (!adminUser) return <NotForRole crumbs={["Reports"]} title="Profit by location" />;
  const r = rep.data;
  const totals = (r?.stores ?? []).reduce(
    (t, s) => ({ orders: t.orders + s.orders, sales: t.sales + s.item_sales, margin: t.margin + s.gross_margin, refunds: t.refunds + s.refunds, writeoffs: t.writeoffs + s.write_offs, failed: t.failed + (s.served_no_income ?? 0), profit: t.profit + (s.true_profit ?? 0), instantFees: t.instantFees + (s.instant_refund_fees ?? 0), instant: t.instant + (s.instant_refunds ?? 0) }),
    { orders: 0, sales: 0, margin: 0, refunds: 0, writeoffs: 0, failed: 0, profit: 0, instantFees: 0, instant: 0 },
  );

  return (
    <div className="space-y-4">
      {/* console3 build (p30): the mockup's filters card under the head; Console 2's Real figures filter on its right. */}
      <PageHead crumbs={["Reports"]} title="Profit by location" sub="Delivered orders only. Margin needs the unit cost entered when goods are received." />
      <Toolbar card right={<ExtensionStatsFilter report="margin" />}>
        <div className="w-40"><Field label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="w-40"><Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="w-56"><Select label="Location" value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">All locations</option>{(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</Select></div>
      </Toolbar>
      <GuessMark uses={["bag_cost"]} />
      {rep.error ? <p className="text-sm text-danger-ink">{describeError(rep.error)}</p> : null}
      {!r ? <Spinner /> : (
        <>
          <StatGrid cols={6}>
            <Stat label="Delivered orders" value={totals.orders} />
            <Stat label="Item sales" value={formatInr(totals.sales)} />
            <Stat label="Gross margin" value={formatInr(totals.margin)} />
            {/* pricing build (0141): true profit per order, added up. */}
            <Stat label="True profit" value={formatInr(totals.profit)} tone={totals.profit < 0 ? "danger" : "card"} />
            <Stat label="Refunds and credits" value={formatInr(totals.refunds)} />
            <Stat label="Written off" value={formatInr(totals.writeoffs)} />
            <Stat label="Served, no income (failed deliveries)" value={formatInr(totals.failed)} />
            {/* recall build (0195, point 216): the gateway's fees for refunds sent at the instant speed (Settings > Small refunds in minutes). */}
            {totals.instant ? <Stat label="Instant refund fees" value={formatInr(totals.instantFees)} sub={`${totals.instant} instant refund(s)`} /> : null}
          </StatGrid>
          {r.stores.length ? <Card><Table head={["Location", "Orders", "Avg. order", "Item sales", "Cost", "Margin", "Margin %", "Cost known for", "Fees", "Discounts", "Refunds", "Written off", "Served, no income", ...(totals.instant ? ["Instant refund fees"] : [])]}>
            {r.stores.map((s) => (
              <tr key={s.store_id}>
                <td className="px-3 py-2 font-bold">{s.name}<span className="block text-xs text-muted">{s.code}</span></td>
                <td className="px-3 py-2">{s.orders}</td>
                <td className="px-3 py-2">{s.avg_order !== null ? formatInr(s.avg_order) : "—"}</td>
                <td className="px-3 py-2">{formatInr(s.item_sales)}</td>
                <td className="px-3 py-2">{formatInr(s.cogs)}</td>
                <td className="px-3 py-2 font-bold">{formatInr(s.gross_margin)}</td>
                <td className="px-3 py-2">{s.margin_pct ?? "—"}{s.margin_pct !== null ? " %" : ""}</td>
                <td className={`px-3 py-2 ${(s.cost_coverage_pct ?? 0) < 80 ? "text-gold-ink" : ""}`}>{s.cost_coverage_pct ?? 0} %</td>
                <td className="px-3 py-2">{formatInr(s.fees)}</td>
                <td className="px-3 py-2">{formatInr(s.discounts)}</td>
                <td className="px-3 py-2">{formatInr(s.refunds)}</td>
                <td className="px-3 py-2">{formatInr(s.write_offs)}</td>
                <td className="px-3 py-2">{s.failed_orders ? <>{formatInr(s.served_no_income ?? 0)}<span className="block text-xs text-muted">{s.failed_orders} failed</span></> : "—"}</td>
                {totals.instant ? <td className="px-3 py-2">{s.instant_refunds ? <>{formatInr(s.instant_refund_fees ?? 0)}<span className="block text-xs text-muted">{s.instant_refunds} instant</span></> : "—"}</td> : null}
              </tr>
            ))}
          </Table></Card> : <EmptyState title="No delivered orders in this period." hint="Pick other dates or another location." />}
          {r.orders?.length ? <OrderProfits rows={r.orders} count={r.orders_count ?? r.orders.length} from={from} to={to} /> : null}
          <div className="grid gap-4 lg:grid-cols-2">
            {([["Most margin", r.top_items], ["Least margin", r.bottom_items]] as const).map(([title, rows]) => (
              <Card key={title} title={title}>
                {rows.length ? (
                  <ul className="divide-y divide-line-soft text-sm">
                    {rows.map((i) => <li key={i.product_id} className="flex gap-3 py-1.5"><span className="font-mono text-xs text-muted">{i.item_code}</span><span className="flex-1">{i.name} <span className="text-muted">· {i.units} sold</span></span><span className={i.margin < 0 ? "text-danger-ink" : ""}>{formatInr(i.margin)}{i.margin_pct !== null ? ` (${i.margin_pct} %)` : ""}</span></li>)}
                  </ul>
                ) : <p className="text-sm text-muted">No items with a known cost.</p>}
              </Card>
            ))}
          </div>
          <Definitions keys={["orders", "item_sales", "fees", "discounts", "cogs", "gross_margin", "true_profit", "refunds", "write_offs", "served_no_income", "instant_refund_fees"]} />
        </>
      )}
    </div>
  );
}

type ProfitSort = "lowest" | "highest" | "newest";
const SORTS: Record<ProfitSort, (a: OrderProfitRow, b: OrderProfitRow) => number> = {
  lowest: (a, b) => a.profit - b.profit,
  highest: (a, b) => b.profit - a.profit,
  newest: (a, b) => b.delivered_at.localeCompare(a.delivered_at),
};

/**
 * True profit per order (review point 3): each delivered order's one number, lowest first, with an
 * order link, Download CSV and 50 more at a time. Console 2's real figures show the same list with
 * its own and pushed orders left out (it calls the same report with its lists).
 */
function OrderProfits({ rows, count, from, to }: { rows: OrderProfitRow[]; count: number; from: string; to: string }) {
  const [sort, setSort] = useState<ProfitSort>("lowest");
  const [shown, setShown] = useState(50);
  const sorted = [...rows].sort(SORTS[sort]);
  const money = (n: number) => (n / 100).toFixed(2);
  return (
    <Card
      title="True profit per order"
      sub={`${count} delivered order${count === 1 ? "" : "s"}${count > rows.length ? `; the ${rows.length} with the lowest profit are listed` : ""}. Sale and the carry-bag charge, less item costs, GST to pay, delivery cost, discounts and the bags' cost.`}
      actions={<>
        <div className="w-44"><Select label="Sort" value={sort} onChange={(e) => { setSort(e.target.value as ProfitSort); setShown(50); }}>
          <option value="lowest">Lowest profit first</option>
          <option value="highest">Highest profit first</option>
          <option value="newest">Newest first</option>
        </Select></div>
        <Button size="sm" variant="secondary" onClick={() => downloadCsv(`true-profit-${from}-to-${to}.csv`, [
          ["Order", "Location", "Section", "Delivered", "Items (₹)", "Fees (₹)", "Carry bags (₹)", "Discount (₹)", "Item costs (₹)", "Costs known", "GST to pay (₹)", "Delivery cost (₹)", "Shared trip", "Bags' cost (₹)", "True profit (₹)"],
          ...sorted.map((o) => [o.order_number, o.store_code, o.channel, o.delivered_at, money(o.items), money(o.fees), money(o.bag_charge), money(o.discount), money(o.item_cost), o.cost_known ? "yes" : "no", money(o.gst ?? 0), money(o.delivery_cost), o.shared_trip ? "yes" : "no", money(o.bag_cost), money(o.profit)]),
        ])}>Download CSV</Button>
      </>}
    >
      <Table head={["Order", "Location", "Items", "Fees and bags", "Discount", "Item costs", "GST to pay", "Delivery cost", "Bags' cost", "True profit"]}>
        {sorted.slice(0, shown).map((o) => (
          <tr key={o.order_id}>
            <td className="px-3 py-2"><Link href={`/orders/${o.order_id}`} className="font-bold text-primary-ink">#{o.order_number}</Link></td>
            <td className="px-3 py-2">{o.store_code}</td>
            <td className="px-3 py-2">{formatInr(o.items)}</td>
            <td className="px-3 py-2">{formatInr(o.fees + o.bag_charge)}</td>
            <td className="px-3 py-2">{o.discount ? `−${formatInr(o.discount)}` : "—"}</td>
            <td className={`px-3 py-2 ${o.cost_known ? "" : "text-gold-ink"}`}>{formatInr(o.item_cost)}{o.cost_known ? null : <span className="block text-xs">some costs missing</span>}</td>
            <td className="px-3 py-2">{o.gst ? formatInr(o.gst) : "—"}</td>
            <td className="px-3 py-2">{formatInr(o.delivery_cost)}{o.shared_trip ? <span className="block text-xs text-muted">shared trip</span> : null}</td>
            <td className="px-3 py-2">{o.bag_cost ? formatInr(o.bag_cost) : "—"}</td>
            <td className={`px-3 py-2 font-bold ${o.profit < 0 ? "text-danger-ink" : ""}`}>{o.profit < 0 ? `−${formatInr(-o.profit)}` : formatInr(o.profit)}</td>
          </tr>
        ))}
      </Table>
      {sorted.length > shown ? <Button size="sm" variant="ghost" className="mt-2" onClick={() => setShown(shown + 50)}>Show 50 more</Button> : null}
    </Card>
  );
}
