"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { EmptyState, NotForRole, PageHead, StatGrid } from "@/components/page-head";
import { Card, Select, Spinner, Stat, Table, fmtDate } from "@/components/ui";
// signals build (0181, point 215): marks an estimate still in use.
import { GuessMark } from "@/components/real-figures";
// reports build (0192, point 155): complaints per 100 units sold, from Reports > Complaints for the same days.
import { SupplierComplaintsFilter, useSupplierComplaints } from "@/components/ration-reports";
import { describeBuyingError, purchasing } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import type { SupplierScorecard } from "@ration/api";
import { per100Text } from "@ration/api";
import { formatInr } from "@ration/shared";

// freshness build (0130): the scorecard's Arrived fresh and Wasted figures (newer than the shared type).
type Freshness = { wasted_units: number; wasted_value: number; arrived_fresh_pct: number | null; arrived_fresh_batches: number };

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a * 100) / b)} %` : "—");

/** How suppliers perform: on time, complete, rejections, money to recover, price moves, single-supplier risk. */
export default function SupplierScorecardPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [days, setDays] = useState(90);
  const card = useQuery({ queryKey: ["scorecard", days], queryFn: () => purchasing.scorecard(days), enabled: adminUser });
  const complaints = useSupplierComplaints(days, adminUser);
  const complaintsOf = (id: string) => complaints.data?.suppliers.find((x) => x.supplier_id === id);
  if (!adminUser) return <NotForRole crumbs={["Buying"]} title="Supplier scorecard" />;
  const c = card.data;
  // console2 build (p30): the mockup's totals row, summed from the suppliers' own figures.
  const sum = (k: "deliveries" | "on_time" | "received_units" | "ordered_units" | "claims_open") => (c?.suppliers ?? []).reduce((t, s) => t + (Number(s[k]) || 0), 0);
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Buying"]} title="Supplier scorecard" sub={<>The cheapest supplier can cost more when deliveries are late, short, rejected or not fresh. Figures come from purchase orders, receipts and throw-outs (<Link href="/reports/freshness" className="font-semibold text-primary-ink">Freshness and wastage</Link>).</>}
        actions={<div className="flex flex-wrap items-end gap-2"><div className="w-44"><Select label="Period" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}><option value="30">30 days</option><option value="90">90 days</option><option value="180">180 days</option><option value="365">1 year</option></Select></div><SupplierComplaintsFilter /></div>} />
      <GuessMark uses={["shelf_life"]} />
      {card.error ? <p className="text-sm text-danger-ink">{describeBuyingError(card.error)}</p> : null}
      {!c ? <Spinner /> : (
        <>
          {!c.suppliers.length ? <EmptyState title="No suppliers yet" hint={<>Add them on Suppliers; their scores fill in from purchase orders and receipts.</>} /> : (<>
          <StatGrid cols={4}>
            <Stat label="Deliveries" value={sum("deliveries")} sub={`in ${days === 365 ? "1 year" : `${days} days`}`} />
            <Stat label="On time" value={pct(sum("on_time"), sum("deliveries"))} sub="of deliveries" />
            <Stat label="Fill rate" value={pct(sum("received_units"), sum("ordered_units"))} sub="units received of ordered" tone="mint" />
            <Stat label="Open claims" value={formatInr(sum("claims_open"))} sub="to recover" tone={sum("claims_open") ? "cream" : "card"} />
          </StatGrid>
          <Card title="Suppliers"><Table head={["Supplier", "Orders", "Deliveries", "On time", "Avg. days late", "Fill rate", "Rejected", "Arrived fresh", "Wasted", "Complaints per 100 sold", "Open claims", "Credited", "Price changes"]}>
            {(c.suppliers as (SupplierScorecard["suppliers"][number] & Freshness)[]).map((s) => (
              <tr key={s.id} className={s.is_active ? "" : "text-muted"}>
                <td className="px-3 py-2 font-bold">{s.name}<span className="block text-xs text-muted">promises {s.lead_time_days} d</span></td>
                <td className="px-3 py-2">{s.orders}</td>
                <td className="px-3 py-2">{s.deliveries}</td>
                <td className="px-3 py-2">{pct(s.on_time, s.deliveries)}</td>
                <td className="px-3 py-2">{s.avg_days_late ?? "—"}</td>
                <td className="px-3 py-2">{pct(s.received_units, s.ordered_units)}</td>
                <td className="px-3 py-2">{s.rejected_units ? `${s.rejected_units} unit(s)` : "—"}</td>
                {/* freshness build (0130): from throw-outs and batch expiries (Reports > Freshness and wastage). */}
                <td className="px-3 py-2" title="Share of the shelf life left when their batches arrived">{s.arrived_fresh_pct !== null ? <>{s.arrived_fresh_pct} %<span className="block text-xs text-muted">{s.arrived_fresh_batches} batch(es)</span></> : "—"}</td>
                <td className="px-3 py-2">{s.wasted_units ? <>{s.wasted_units} unit(s)<span className="block text-xs text-muted">{formatInr(s.wasted_value)}{s.received_units ? ` · ${pct(s.wasted_units, s.received_units)}` : ""}</span></> : "—"}</td>
                {/* reports build (0192): Reports > Complaints' figure for the supplier (units sold from its deliveries). */}
                <td className="px-3 py-2">{((f) => f && f.sold ? <span className={f.above ? "font-bold text-danger-ink" : ""}>{per100Text(f.per_100)}<span className="block text-xs font-normal text-muted">{f.complained} of {f.sold} sold</span></span> : "—")(complaintsOf(s.id))}</td>
                <td className="px-3 py-2">{s.claims_open ? formatInr(s.claims_open) : "—"}</td>
                <td className="px-3 py-2">{s.credited ? formatInr(s.credited) : "—"}</td>
                <td className="px-3 py-2">{s.price_changes || "—"}</td>
              </tr>
            ))}
          </Table>
          <p className="mt-2 text-xs text-muted">Complaints per 100 sold: the units customers complained about of the units sold from the supplier&apos;s deliveries (<Link href="/reports/complaints" className="font-semibold text-primary-ink">Reports &gt; Complaints</Link>); red above the line in Settings.</p></Card>
          </>)}
          <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card title="Prices that moved more than 5 %">
            {c.price_changes.length ? (
              <ul className="space-y-1 text-sm">{c.price_changes.map((p, i) => (
                <li key={i} className="flex flex-wrap gap-2"><span className="font-mono text-xs text-muted">{p.item_code}</span><b>{p.product}</b><span className="text-muted">{p.supplier}</span>
                  <span className={p.to > p.from ? "text-danger-ink" : "text-mint-ink"}>{formatInr(p.from)} → {formatInr(p.to)} ({p.to > p.from ? "+" : ""}{Math.round(((p.to - p.from) * 100) / p.from)} %)</span>
                  <span className="ml-auto text-xs text-muted">{fmtDate(p.at)}</span></li>
              ))}</ul>
            ) : <EmptyState compact title="No big price moves in this period" />}
          </Card>
          <Card title="Categories depending on one supplier">
            {c.single_supplier_categories.length ? (
              <ul className="space-y-1 text-sm">{c.single_supplier_categories.map((x) => <li key={x.category}><b>{x.category}</b>: all {x.items} preferred items from {x.supplier}</li>)}</ul>
            ) : <EmptyState compact title="No category depends on a single supplier" hint="Among items with a preferred supplier." />}
            <p className="mt-2 text-xs text-muted">If that supplier fails, the whole category runs out. Consider a second supplier for essentials.</p>
          </Card>
          </div>
        </>
      )}
    </div>
  );
}
