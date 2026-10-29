"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Definitions } from "@/components/definitions";
import { Card, Select, Spinner, Table } from "@/components/ui";
import { admin, describeError, qk, reports } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

/** Availability, time out of stock and waste. */
export default function StockHealthPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [days, setDays] = useState(30);
  const [storeId, setStoreId] = useState("");
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  const rep = useQuery({ queryKey: ["stock-health", days, storeId], queryFn: () => reports.stockHealth(days, storeId || null), enabled: adminUser });
  if (!adminUser) return <p className="text-muted">Only admins see this report.</p>;
  const r = rep.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-2xl font-bold">Stock health</h1>
          <p className="text-sm text-muted">Are items there when customers want them, and how much is wasted.</p>
        </div>
        <div className="ml-auto flex gap-3">
          <div className="w-40"><Select label="Period" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option></Select></div>
          <div className="w-56"><Select label="Location" value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">All locations</option>{(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</Select></div>
        </div>
      </div>
      {rep.error ? <p className="text-sm text-danger">{describeError(rep.error)}</p> : null}
      {!r ? <Spinner /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {r.availability.map((a) => (
              <Card key={a.store_id}><p className="text-xs text-muted">{a.name}: available now</p><p className={`text-2xl font-bold ${(a.pct ?? 0) < 90 ? "text-danger" : "text-success"}`}>{a.pct ?? 0} %</p><p className="text-xs text-muted">{a.in_stock} of {a.listed} listed items</p></Card>
            ))}
          </div>
          <Card title="Longest out of stock (items that sell here)">
            {r.hours_out.length ? (
              <Table head={["Item", "Location", "Hours out", "Now"]}>
                {r.hours_out.map((h, i) => (
                  <tr key={i}><td className="px-3 py-2">{h.name} <span className="block text-xs text-muted">{h.item_code}</span></td><td className="px-3 py-2">{h.store}</td><td className="px-3 py-2">{h.hours}</td><td className="px-3 py-2">{h.out_now ? <span className="text-danger">Out</span> : "In stock"}</td></tr>
                ))}
              </Table>
            ) : <p className="text-sm text-muted">Nothing that sells here was out of stock in this period.</p>}
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Waste by reason (at cost)">
              {r.waste_by_reason.length ? <ul className="space-y-1 text-sm">{r.waste_by_reason.map((w) => <li key={w.reason} className="flex justify-between"><span>{w.reason} <span className="text-muted">· {w.units} unit(s)</span></span><b>{formatInr(w.value)}</b></li>)}</ul> : <p className="text-sm text-muted">Nothing written off.</p>}
            </Card>
            <Card title="Most-wasted items">
              {r.waste_items.length ? <ul className="space-y-1 text-sm">{r.waste_items.map((w, i) => <li key={i} className="flex gap-2"><span className="font-mono text-xs text-muted">{w.item_code}</span><span className="flex-1">{w.name} <span className="text-muted">· {w.units}</span></span><b>{formatInr(w.value)}</b></li>)}</ul> : <p className="text-sm text-muted">Nothing written off.</p>}
            </Card>
          </div>
          <Definitions keys={["availability", "hours_out", "write_offs"]} />
        </>
      )}
    </div>
  );
}
