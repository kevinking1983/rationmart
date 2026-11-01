"use client";

import { FAILED_GOODS_LABEL, FAILED_REASON_LABEL } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Definitions } from "@/components/definitions";
import { Badge, Card, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { admin, describeError, qk, reports } from "@/lib/api";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Orders that could not be delivered (approved from a support ticket): served, no income. Counts,
 * order value, money given back, reasons, per location and per rider.
 */
export default function FailedDeliveriesPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [from, setFrom] = useState(() => day(new Date(Date.now() - 29 * 86_400_000)));
  const [to, setTo] = useState(() => day(new Date()));
  const [storeId, setStoreId] = useState("");
  useUrlFilters({ from: setFrom, to: setTo, store: setStoreId });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  // A built-in extension may serve the numbers while its filter is on (src/extension).
  const source = useStatsSource();
  const rep = useQuery({
    queryKey: ["failed-deliveries", from, to, storeId, source?.key ?? ""],
    queryFn: () => (source ? source.load("failedDeliveries", { from, to, storeId: storeId || null }) : reports.failedDeliveries(from, to, storeId || null)),
    enabled: adminUser && !!from && !!to,
  });
  if (!adminUser) return <p className="text-muted">Only admins see this report.</p>;
  const r = rep.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-2xl font-bold">Failed deliveries</h1>
          <p className="text-sm text-muted">Orders that went out but could not be delivered. Support records them from a ticket and an admin approves: the order is cancelled, money paid in advance goes back, and the stock registers show the goods back in stock or lost.</p>
        </div>
        <ExtensionStatsFilter report="failedDeliveries" />
        <div className="ml-auto flex flex-wrap gap-3">
          <div className="w-40"><Field label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="w-40"><Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="w-56"><Select label="Location" value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">All locations</option>{(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</Select></div>
        </div>
      </div>
      {rep.error ? <p className="text-sm text-danger">{describeError(rep.error)}</p> : null}
      {!r ? <Spinner /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Card><p className="text-xs text-muted">Failed deliveries</p><p className="text-2xl font-bold">{r.totals.orders}</p></Card>
            <Card><p className="text-xs text-muted">Served, no income</p><p className="text-2xl font-bold">{formatInr(r.totals.order_value)}</p></Card>
            <Card><p className="text-xs text-muted">Money given back</p><p className="text-2xl font-bold">{formatInr(r.totals.refunds)}</p><p className="text-xs text-muted">{formatInr(r.totals.refunds_online)} online · {formatInr(r.totals.refunds_wallet)} wallet</p></Card>
            <Card><p className="text-xs text-muted">Goods back in stock</p><p className="text-2xl font-bold">{r.totals.back_in_stock}</p><p className="text-xs text-muted">orders</p></Card>
            <Card><p className="text-xs text-muted">Goods lost</p><p className="text-2xl font-bold">{r.totals.lost}</p><p className="text-xs text-muted">{r.totals.lost_units} units · {formatInr(r.totals.lost_value)} at cost</p></Card>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Reasons">
              {r.reasons.length ? (
                <ul className="divide-y divide-divider text-sm">
                  {r.reasons.map((x) => <li key={x.reason} className="flex justify-between py-1.5"><span>{x.label}</span><span>{x.orders} · {formatInr(x.order_value)}</span></li>)}
                </ul>
              ) : <p className="text-sm text-muted">None in this period.</p>}
            </Card>
            <Card title="By location">
              {r.stores.length ? (
                <ul className="divide-y divide-divider text-sm">
                  {r.stores.map((x) => <li key={x.store_id} className="flex justify-between gap-2 py-1.5"><span>{x.name} <span className="text-muted">{x.code}</span></span><span>{x.orders} · {formatInr(x.order_value)}{x.lost ? <span className="block text-right text-xs text-muted">{x.lost} lost</span> : null}</span></li>)}
                </ul>
              ) : <p className="text-sm text-muted">None in this period.</p>}
            </Card>
            <Card title="By rider">
              {r.riders.length ? (
                <ul className="divide-y divide-divider text-sm">
                  {r.riders.map((x) => <li key={x.rider_id ?? "none"} className="flex justify-between gap-2 py-1.5"><span>{x.rider_id ? (x.name ?? "Rider") : "No rider"}</span><span>{x.orders} · {formatInr(x.order_value)}{x.lost ? <span className="block text-right text-xs text-muted">{x.lost} lost</span> : null}</span></li>)}
                </ul>
              ) : <p className="text-sm text-muted">None in this period.</p>}
            </Card>
          </div>
          <Table head={["Order", "When", "Location", "Rider", "Reason", "Goods", "Order value", "Given back", "Ticket"]}>
            {r.orders.map((o) => (
              <tr key={o.order_id}>
                <td className="px-3 py-2"><Link href={`/orders/${o.order_id}`} className="font-semibold text-primary">#{o.order_number}</Link></td>
                <td className="whitespace-nowrap px-3 py-2 text-muted">{fmtDate(o.failed_at)}</td>
                <td className="px-3 py-2">{o.store}</td>
                <td className="px-3 py-2">{o.rider ?? "—"}</td>
                <td className="px-3 py-2">{FAILED_REASON_LABEL[o.reason] ?? o.reason}{o.note ? <span className="block text-xs text-muted">{o.note}</span> : null}</td>
                <td className="px-3 py-2"><Badge value={o.goods === "lost" ? "rejected" : "resolved"} label={FAILED_GOODS_LABEL[o.goods] ?? o.goods} />{o.lost_units ? <span className="block text-xs text-muted">{o.lost_units} units</span> : null}</td>
                <td className="px-3 py-2">{formatInr(o.order_total)}</td>
                <td className="px-3 py-2">{o.refund ? formatInr(o.refund) : "—"}</td>
                <td className="px-3 py-2">{o.ticket_id ? <Link href={`/support/${o.ticket_id}`} className="text-primary">{o.ticket_number}</Link> : "—"}</td>
              </tr>
            ))}
            {!r.orders.length ? <tr><td colSpan={9} className="px-3 py-6 text-center text-muted">No failed deliveries in this period.</td></tr> : null}
          </Table>
          <Definitions keys={["failed_deliveries", "served_no_income"]} />
        </>
      )}
    </div>
  );
}
