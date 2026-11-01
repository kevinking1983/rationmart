"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Definitions } from "@/components/definitions";
import { Card, Field, Select, Spinner, Table } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { admin, describeError, qk, reports } from "@/lib/api";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Profit and loss by location: what sold, what it cost, margin, refunds and write-offs. */
export default function MarginPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [from, setFrom] = useState(() => day(new Date(Date.now() - 29 * 86_400_000)));
  const [to, setTo] = useState(() => day(new Date()));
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
  if (!adminUser) return <p className="text-muted">Only admins see this report.</p>;
  const r = rep.data;
  const totals = (r?.stores ?? []).reduce(
    (t, s) => ({ orders: t.orders + s.orders, sales: t.sales + s.item_sales, margin: t.margin + s.gross_margin, refunds: t.refunds + s.refunds, writeoffs: t.writeoffs + s.write_offs, failed: t.failed + (s.served_no_income ?? 0) }),
    { orders: 0, sales: 0, margin: 0, refunds: 0, writeoffs: 0, failed: 0 },
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-2xl font-bold">Profit by location</h1>
          <p className="text-sm text-muted">Delivered orders only. Margin needs the unit cost entered when goods are received.</p>
        </div>
        <ExtensionStatsFilter report="margin" />
        <div className="ml-auto flex flex-wrap gap-3">
          <div className="w-40"><Field label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="w-40"><Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="w-56"><Select label="Location" value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">All locations</option>{(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</Select></div>
        </div>
      </div>
      {rep.error ? <p className="text-sm text-danger">{describeError(rep.error)}</p> : null}
      {!r ? <Spinner /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Card><p className="text-xs text-muted">Delivered orders</p><p className="text-2xl font-bold">{totals.orders}</p></Card>
            <Card><p className="text-xs text-muted">Item sales</p><p className="text-2xl font-bold">{formatInr(totals.sales)}</p></Card>
            <Card><p className="text-xs text-muted">Gross margin</p><p className="text-2xl font-bold">{formatInr(totals.margin)}</p></Card>
            <Card><p className="text-xs text-muted">Refunds and credits</p><p className="text-2xl font-bold">{formatInr(totals.refunds)}</p></Card>
            <Card><p className="text-xs text-muted">Written off</p><p className="text-2xl font-bold">{formatInr(totals.writeoffs)}</p></Card>
            <Card><p className="text-xs text-muted">Served, no income (failed deliveries)</p><p className="text-2xl font-bold">{formatInr(totals.failed)}</p></Card>
          </div>
          <Table head={["Location", "Orders", "Avg. order", "Item sales", "Cost", "Margin", "Margin %", "Cost known for", "Fees", "Discounts", "Refunds", "Written off", "Served, no income"]}>
            {r.stores.map((s) => (
              <tr key={s.store_id}>
                <td className="px-3 py-2 font-medium">{s.name}<span className="block text-xs text-muted">{s.code}</span></td>
                <td className="px-3 py-2">{s.orders}</td>
                <td className="px-3 py-2">{s.avg_order !== null ? formatInr(s.avg_order) : "—"}</td>
                <td className="px-3 py-2">{formatInr(s.item_sales)}</td>
                <td className="px-3 py-2">{formatInr(s.cogs)}</td>
                <td className="px-3 py-2 font-semibold">{formatInr(s.gross_margin)}</td>
                <td className="px-3 py-2">{s.margin_pct ?? "—"}{s.margin_pct !== null ? " %" : ""}</td>
                <td className={`px-3 py-2 ${(s.cost_coverage_pct ?? 0) < 80 ? "text-gold-text" : ""}`}>{s.cost_coverage_pct ?? 0} %</td>
                <td className="px-3 py-2">{formatInr(s.fees)}</td>
                <td className="px-3 py-2">{formatInr(s.discounts)}</td>
                <td className="px-3 py-2">{formatInr(s.refunds)}</td>
                <td className="px-3 py-2">{formatInr(s.write_offs)}</td>
                <td className="px-3 py-2">{s.failed_orders ? <>{formatInr(s.served_no_income ?? 0)}<span className="block text-xs text-muted">{s.failed_orders} failed</span></> : "—"}</td>
              </tr>
            ))}
            {!r.stores.length ? <tr><td colSpan={13} className="px-3 py-6 text-center text-muted">No delivered orders in this period.</td></tr> : null}
          </Table>
          <div className="grid gap-4 lg:grid-cols-2">
            {([["Most margin", r.top_items], ["Least margin", r.bottom_items]] as const).map(([title, rows]) => (
              <Card key={title} title={title}>
                {rows.length ? (
                  <ul className="divide-y divide-divider text-sm">
                    {rows.map((i) => <li key={i.product_id} className="flex gap-3 py-1.5"><span className="font-mono text-xs text-muted">{i.item_code}</span><span className="flex-1">{i.name} <span className="text-muted">· {i.units} sold</span></span><span className={i.margin < 0 ? "text-danger" : ""}>{formatInr(i.margin)}{i.margin_pct !== null ? ` (${i.margin_pct} %)` : ""}</span></li>)}
                  </ul>
                ) : <p className="text-sm text-muted">No items with a known cost.</p>}
              </Card>
            ))}
          </div>
          <Definitions keys={["orders", "item_sales", "fees", "discounts", "cogs", "gross_margin", "refunds", "write_offs", "served_no_income"]} />
        </>
      )}
    </div>
  );
}
