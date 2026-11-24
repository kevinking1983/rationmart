"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Card, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { admin, controls, describeControlError, qk } from "@/lib/api";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

const istDay = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${Math.round(Number(v) * 1000) / 10}%`);
const METHOD: Record<string, string> = { upi: "UPI", card: "Cards", netbanking: "Netbanking", wallet: "Gateway wallets", cod: "Cash on delivery", ration_wallet: "RATION wallet" };

/**
 * Reports > Payments (0087): online payment success rate, how customers pay, and why payments fail.
 * Attempts are online payments started at the gateway; abandoned ones were started over 30 minutes
 * ago and never finished. Dates are India days.
 */
export default function PaymentsReportPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [from, setFrom] = useState(() => istDay(new Date(Date.now() - 29 * 86_400_000)));
  const [to, setTo] = useState(() => istDay(new Date()));
  const [storeId, setStoreId] = useState("");
  useUrlFilters({ from: setFrom, to: setTo, store: setStoreId });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  // Console 2 serves the same report with its real-figures filter (its own and pushed orders left out).
  const source = useStatsSource();
  const rep = useQuery({
    queryKey: ["payment-figures", from, to, storeId, source?.key ?? ""],
    queryFn: () => (source ? source.load("payments", { from, to, storeId: storeId || null }) : controls.payments.figures(from, to, storeId || null)),
    enabled: adminUser && !!from && !!to,
  });
  if (!adminUser) return <p className="text-muted">Only admins see this report.</p>;
  const r = rep.data;
  const maxDay = Math.max(1, ...(r?.days ?? []).map((d) => d.attempts));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-2xl font-bold">Payments</h1>
          <p className="max-w-3xl text-sm text-muted">How online payments went (success rate, by method, why they failed) and how customers paid for the orders they placed. What checkout offers is in <Link href="/settings" className="font-semibold text-primary">Settings &gt; Payment options</Link>.</p>
        </div>
        <div className="ml-auto flex flex-wrap items-end gap-3">
          <div className="w-40"><Field label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="w-40"><Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="w-56"><Select label="Location" value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">All locations</option>{(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</Select></div>
        </div>
      </div>
      <ExtensionStatsFilter report="payments" />
      {rep.error ? <p className="text-sm text-danger">{describeControlError(rep.error)}</p> : null}
      {rep.isLoading ? <Spinner /> : r ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            {([
              ["Success rate", pct(r.online.success_rate)],
              ["Online attempts", String(r.online.attempts)],
              ["Paid", String(r.online.succeeded)],
              ["Failed", String(r.online.failed)],
              ["Abandoned", String(r.online.abandoned)],
              ["Paid online", formatInr(r.online.amount)],
            ] as [string, string][]).map(([l, v]) => <div key={l} className="rounded-card border border-border bg-surface p-4"><p className="text-xs uppercase tracking-wide text-muted">{l}</p><p className="mt-1 text-2xl font-bold">{v}</p></div>)}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="How customers paid (orders placed)">
              {r.mix.length ? (
                <Table head={["Method", "Orders", "Share", "Value"]}>
                  {r.mix.map((m) => <tr key={m.method}><td className="px-3 py-2">{METHOD[m.method] ?? m.method}</td><td className="px-3 py-2">{m.orders}</td><td className="px-3 py-2">{pct(m.share)}</td><td className="px-3 py-2">{formatInr(m.value)}</td></tr>)}
                </Table>
              ) : <p className="text-sm text-muted">No orders in these days.</p>}
              <p className="mt-2 text-xs text-muted">Cash on delivery: {r.cod.orders} orders, {r.cod.delivered} delivered, {r.cod.collected} marked collected.</p>
            </Card>
            <Card title="Online payments by method">
              {r.methods.length ? (
                <Table head={["Method", "Attempts", "Paid", "Failed", "Abandoned", "Success"]}>
                  {r.methods.map((m) => <tr key={m.method}><td className="px-3 py-2">{METHOD[m.method] ?? m.method}</td><td className="px-3 py-2">{m.attempts}</td><td className="px-3 py-2">{m.succeeded}</td><td className="px-3 py-2">{m.failed}</td><td className="px-3 py-2">{m.abandoned}</td><td className="px-3 py-2">{pct(m.success_rate)}</td></tr>)}
                </Table>
              ) : <p className="text-sm text-muted">No online payments in these days.</p>}
            </Card>
          </div>
          <Card title="Online attempts per day">
            <div className="flex h-32 items-end gap-1" role="img" aria-label="Online payment attempts per day, paid part darker">
              {r.days.map((d) => (
                <div key={d.day} className="flex flex-1 flex-col justify-end" title={`${d.day}: ${d.attempts} attempts, ${d.succeeded} paid, ${d.failed} failed`}>
                  <div className="bg-danger-tint" style={{ height: `${((d.attempts - d.succeeded) / maxDay) * 100}%` }} />
                  <div className="bg-primary" style={{ height: `${(d.succeeded / maxDay) * 100}%` }} />
                </div>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted">Dark: paid. Light: failed, abandoned or still open. {r.days[0]?.day} to {r.days[r.days.length - 1]?.day}.</p>
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Why payments failed">
              {r.reasons.length ? (
                <ul className="divide-y divide-divider text-sm">{r.reasons.map((x) => <li key={x.reason} className="flex gap-2 py-1.5"><span className="flex-1">{x.reason}</span><b>{x.times}</b></li>)}</ul>
              ) : <p className="text-sm text-muted">No failed payments.</p>}
            </Card>
            <Card title="Latest failures">
              {r.recent_failures.length ? (
                <ul className="divide-y divide-divider text-sm">
                  {r.recent_failures.map((f) => (
                    <li key={`${f.order_id}${f.at}`} className="py-1.5">
                      <Link href={`/orders/${f.order_id}`} className="font-semibold text-primary">#{f.order_number}</Link> · {METHOD[f.method] ?? f.method} · {formatInr(f.amount)} · <span className="text-muted">{fmtDate(f.at)}</span>
                      <span className="block text-xs text-muted">{f.reason}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted">None.</p>}
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
