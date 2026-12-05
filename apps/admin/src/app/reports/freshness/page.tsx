"use client";

import { formatInr } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Definitions } from "@/components/definitions";
import { EmptyState, PageHead } from "@/components/page-head";
// signals build (0181, point 215): marks an estimate still in use.
import { GuessMark } from "@/components/real-figures";
import { Button, Card, Field, Select, Spinner, Stat, Table, fmtDate } from "@/components/ui";
import { admin, purchasing, qk } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import { REASON_LABEL, daysBetween, describeFreshnessError, freshnessReport, indiaToday, toDmy } from "@/lib/freshness";
import { isAdmin, useAuth } from "@/stores/auth";

const minusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const istDate = (ts: string) => new Date(Date.parse(ts) + 330 * 60_000).toISOString().slice(0, 10);
const num = (n: number | null | undefined, unit = "") => (n === null || n === undefined ? "—" : `${n}${unit}`);

/** Spoiled / expired / damaged / other units of one row, short. */
function Split({ r }: { r: { spoiled: number; expired: number; damaged: number; other: number } }) {
  const parts = (["spoiled", "expired", "damaged", "other"] as const).filter((k) => r[k] > 0).map((k) => `${REASON_LABEL[k]} ${r[k]}`);
  return <span className="text-xs text-muted">{parts.join(" · ") || "—"}</span>;
}

/**
 * Reports > Freshness and wastage (0130): what was thrown out (by item, store and supplier, at the
 * last goods-received cost, as Written off), how long it was held, the reasons and the weekly trend;
 * and from the expiries typed at packing, how fresh short-life items left us. Fixed rules, no AI.
 */
export default function FreshnessReportPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const today = indiaToday();
  const [from, setFrom] = useState(minusDays(today, 27));
  const [to, setTo] = useState(today);
  const [storeId, setStoreId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: purchasing.suppliers.list, enabled: adminUser });
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to && daysBetween(from, to) <= 731;
  const rep = useQuery({
    queryKey: ["freshness-report", from, to, storeId, supplierId],
    queryFn: () => freshnessReport(from, to, storeId || null, supplierId || null),
    enabled: adminUser && valid,
  });
  if (!adminUser) return <p className="text-muted">Only admins see this report. Store staff record throw-outs in Inventory &gt; Throw out.</p>;
  const r = rep.data;
  const w = r?.wasted;
  const name = `freshness-${from}-to-${to}`;

  const csvWaste = () => r && downloadCsv(`${name}-thrown-out.csv`, [
    ["Date", "Store", "Store code", "Item", "Size", "Item ID", "Batch", "Supplier", "Arrived", "Expiry", "Days held", "Reason", "Note", "Units", "Value (Rs)", "Photo", "Recorded by"],
    ...r.rows.map((x) => [istDate(x.recorded_at), x.store, x.store_code, x.product, x.unit_label, x.item_code, x.batch_code, x.supplier ?? "No supplier on record",
      istDate(x.arrived_at), x.expiry_date, x.days_held, REASON_LABEL[x.reason], x.note, x.quantity, (x.value / 100).toFixed(2), x.photo_path ? "yes" : "", x.recorded_by_name]),
  ]);
  const csvSold = () => r && downloadCsv(`${name}-expiry-at-packing.csv`, [
    ["Packed", "Order", "Store", "Item", "Size", "Item ID", "Batch", "Supplier", "Units", "Expiry typed", "Batch expiry", "Days left", "Check", "Typed by"],
    ...r.sold_rows.map((x) => [istDate(x.typed_at), x.order_number, x.store, x.product, x.unit_label, x.item_code, x.batch_code, x.supplier ?? "No supplier on record",
      x.quantity, x.expiry_date, x.batch_expiry, x.days_left,
      x.outcome === "mismatch" ? "Mismatch" : x.outcome === "filled" ? "Saved on the batch" : x.outcome === "matched" ? "Same as the batch" : "No batch date", x.typed_by_name]),
  ]);

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Reports"]} title="Freshness and wastage"
        sub={<>What we throw out and how fresh short-life items leave us, by item, store and supplier: for talks with suppliers and better ordering.
          Throw-outs come from <Link href="/inventory/throw-out" className="font-semibold text-primary-ink">Inventory &gt; Throw out</Link>; days left at sale from the expiry typed while packing.</>}
        actions={<div className="flex flex-wrap items-end gap-2">
          <Field label="From" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="w-40" />
          <Field label="To" type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="w-40" />
          <div className="w-48"><Select label="Store" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
            <option value="">All stores</option>
            {(stores.data ?? []).filter((s) => s.kind !== "retailer").map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
          </Select></div>
          <div className="w-48"><Select label="Supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">All suppliers</option>
            {(suppliers.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select></div>
        </div>} />
      <GuessMark uses={["shelf_life"]} />
      {!valid ? <p className="text-sm text-danger-ink">Choose a start date on or before the end date, at most two years apart.</p> : null}
      {rep.error ? <p className="text-sm text-danger-ink">{describeFreshnessError(rep.error)}</p> : null}
      {valid && !r && !rep.error ? <Spinner /> : null}
      {r && w ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={!r.rows.length} onClick={csvWaste}>Download thrown out (CSV)</Button>
            <Button size="sm" variant="secondary" disabled={!r.sold_rows.length} onClick={csvSold}>Download expiries at packing (CSV)</Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Thrown out" value={formatInr(w.value)} sub={`${w.units} unit(s) in ${w.throw_outs} throw-out(s)`} tone={w.units ? "danger" : "card"} />
            <Stat label="Average days held" value={num(w.avg_days_held)} sub="From arrival to throw-out" />
            <Stat label="Spoiled · Expired" value={`${w.spoiled} · ${w.expired}`} sub={`${formatInr(w.spoiled_value)} · ${formatInr(w.expired_value)}; damaged ${w.damaged}, other ${w.other}`} tone="cream" />
            <Stat label="Days left at sale" value={num(r.sold.avg_days_left)} sub={`${r.sold.units} short-life unit(s) packed; ${r.sold.near_units} with ${r.near_expiry_days} day(s) or fewer; ${r.sold.mismatches} mismatch(es)`} tone="mint" />
          </div>

          <Card title="Thrown out by item">
            {r.by_item.length ? (
              <Table head={["Item", "Units", "Value", "Avg. days held", "Reasons"]}>
                {r.by_item.map((x) => (
                  <tr key={x.product_id}>
                    <td className="px-3 py-2 font-medium">{x.name} <span className="block text-xs text-muted">{x.unit_label}{x.item_code ? ` · ${x.item_code}` : ""}</span></td>
                    <td className="px-3 py-2">{x.units}</td><td className="px-3 py-2">{formatInr(x.value)}</td><td className="px-3 py-2">{num(x.avg_days_held)}</td>
                    <td className="px-3 py-2"><Split r={x} /></td>
                  </tr>
                ))}
              </Table>
            ) : <EmptyState compact title="Nothing thrown out in these dates" hint="Throw-outs show here as soon as a store records one." />}
          </Card>

          {r.by_item.length ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="By store">
                <Table head={["Store", "Units", "Value", "Avg. days held", "Reasons"]}>
                  {r.by_store.map((x) => (
                    <tr key={x.store_id}><td className="px-3 py-2 font-medium">{x.name}</td><td className="px-3 py-2">{x.units}</td><td className="px-3 py-2">{formatInr(x.value)}</td>
                      <td className="px-3 py-2">{num(x.avg_days_held)}</td><td className="px-3 py-2"><Split r={x} /></td></tr>
                  ))}
                </Table>
              </Card>
              <Card title="By supplier">
                <Table head={["Supplier", "Units", "Value", "Avg. days held", "Days left at sale"]}>
                  {r.by_supplier.map((x) => (
                    <tr key={x.supplier_id ?? "none"}><td className="px-3 py-2 font-medium">{x.name}<span className="block"><Split r={x} /></span></td><td className="px-3 py-2">{x.units}</td>
                      <td className="px-3 py-2">{formatInr(x.value)}</td><td className="px-3 py-2">{num(x.avg_days_held)}</td><td className="px-3 py-2">{num(x.avg_days_left_at_sale)}</td></tr>
                  ))}
                </Table>
              </Card>
            </div>
          ) : null}

          {r.weekly.length ? (
            <Card title="Week by week (weeks start on Monday)">
              <Table head={["Week of", "Units", "Value", "Spoiled", "Expired", "Damaged", "Other"]}>
                {r.weekly.map((x) => (
                  <tr key={x.week}><td className="px-3 py-2">{toDmy(x.week)}</td><td className="px-3 py-2">{x.units}</td><td className="px-3 py-2">{formatInr(x.value)}</td>
                    <td className="px-3 py-2">{x.spoiled}</td><td className="px-3 py-2">{x.expired}</td><td className="px-3 py-2">{x.damaged}</td><td className="px-3 py-2">{x.other}</td></tr>
                ))}
              </Table>
            </Card>
          ) : null}

          <Card title="Short-life items: days left when packed">
            {r.sold_by_item.length ? (
              <Table head={["Item", "Units", "Avg. days left", "Fewest", `${r.near_expiry_days} day(s) or fewer`, "Mismatches"]}>
                {r.sold_by_item.map((x) => (
                  <tr key={x.product_id}>
                    <td className="px-3 py-2 font-medium">{x.name} <span className="block text-xs text-muted">{x.unit_label}{x.item_code ? ` · ${x.item_code}` : ""}</span></td>
                    <td className="px-3 py-2">{x.units}</td><td className="px-3 py-2">{num(x.avg_days_left)}</td><td className="px-3 py-2">{x.min_days_left}</td>
                    <td className={`px-3 py-2 ${x.near_units ? "font-semibold text-gold-ink" : ""}`}>{x.near_units}</td>
                    <td className={`px-3 py-2 ${x.mismatches ? "font-semibold text-danger-ink" : ""}`}>{x.mismatches}</td>
                  </tr>
                ))}
              </Table>
            ) : <EmptyState compact title="No expiries typed in these dates" hint="Packers type the expiry of short-life items in Check items; Settings > Stock and freshness says which items are short-life." />}
          </Card>

          {r.near_expiry.length || r.mismatches.length ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {r.near_expiry.length ? (
                <Card title={`Sold near expiry (${r.near_expiry_days} day(s) left or fewer)`}>
                  <ul className="divide-y divide-line-soft text-sm">
                    {r.near_expiry.map((x, i) => (
                      <li key={i} className="flex flex-wrap gap-2 py-1.5">
                        <Link href={`/orders/${x.order_id}`} className="font-semibold text-primary-ink">#{x.order_number}</Link>
                        <span className="min-w-0 flex-1">{x.quantity} × {x.product} <span className="text-muted">· {x.store}</span></span>
                        <span className="text-gold-ink">{toDmy(x.expiry_date)} ({x.days_left} d)</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : null}
              {r.mismatches.length ? (
                <Card title="Expiry mismatches (typed vs the batch)">
                  <ul className="divide-y divide-line-soft text-sm">
                    {r.mismatches.map((x, i) => (
                      <li key={i} className="py-1.5">
                        <Link href={`/orders/${x.order_id}`} className="font-semibold text-primary-ink">#{x.order_number}</Link> {x.product} <span className="text-muted">· batch {x.batch_code ?? "without a code"} · {x.store}</span>
                        <span className="block text-xs">Typed {toDmy(x.expiry_date)}, the batch says {toDmy(x.batch_expiry)}<span className="text-muted"> · {fmtDate(x.typed_at)}{x.typed_by_name ? ` · ${x.typed_by_name}` : ""}</span></span>
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : null}
            </div>
          ) : null}
          <Definitions keys={["wasted", "days_held", "days_left_at_sale", "near_expiry", "expiry_mismatch", "write_offs"]} />
        </>
      ) : null}
    </div>
  );
}
