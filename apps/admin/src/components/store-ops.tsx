"use client";

import type { ConsoleAlert } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Button, Card, Field, fmtDate, fmtTime } from "@/components/ui";
import { describeError } from "@/lib/api";
import { storeOpsSettings } from "@/lib/store-ops";
import { SettingChanges } from "./setting-changes";

// Store operations (0088): the cold-chain setting and the alerts it and the 2-day planner raise.

/** Settings > Cold chain: how long a packed cold order may wait before the store and admins are alerted. */
export function StoreOpsSettingsCard() {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ["store-ops-settings"], queryFn: storeOpsSettings.get });
  const [minutes, setMinutes] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const n = Number(minutes);
      if (!Number.isInteger(n) || n < 1 || n > 240) throw new Error("Enter 1 to 240 minutes.");
      return storeOpsSettings.update({ cold_wait_min: n });
    },
    onSuccess: (v) => { qc.setQueryData(["store-ops-settings"], v); setMinutes(null); },
  });
  if (!s.data) return null;
  return (
    <Card title="Cold chain">
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">
          Items marked Cold chain (Products) are picked last, checked into the insulated bag, shown to the rider as &quot;deliver first&quot; and asked
          &quot;arrived cold?&quot; at intake. A packed order with cold items that waits longer than this opens an alert for the store and the admins (10 min, 2 day, B2B).
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Alert when a packed cold order waits more than (minutes)" value={minutes ?? String(s.data.cold_wait_min)} onChange={(e) => setMinutes(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="w-28" />
          <Button disabled={minutes === null} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        </div>
        {save.error ? <p className="text-xs text-danger-ink">{describeError(save.error)}</p> : null}
      </div>
      <SettingChanges setting="cold_chain" />
    </Card>
  );
}

/** Dashboard > Alerts: packed cold orders waiting, orders without a rider (0156), unpaid standing orders of businesses with dues (0162), the road-map engine being off (2-day plans), and transfer lines received short (0172). */
export function StoreOpsAlerts({ alerts, onSeen, busy }: { alerts: ConsoleAlert[]; onSeen: (id: string) => void; busy: boolean }) {
  const all = alerts as (Omit<ConsoleAlert, "kind"> & { kind: string })[];
  const road = all.filter((a) => a.kind === "road_map");
  const cold = all.filter((a) => a.kind === "cold_wait");
  // checkout build (0156): orders still without a rider past the setting.
  const riderless = all.filter((a) => a.kind === "no_rider");
  // b2bfix (0162): a business with open dues whose prepaid standing order is still unpaid on its delivery day.
  const dues = all.filter((a) => a.kind === "b2b_dues");
  // money build (0161): refunds the gateway could not make (admins); they close once settled.
  const refunds = all.filter((a) => a.kind === "refund_failed");
  // transfer build (0172): transfer lines the receiving store counted short (admins); they close once settled.
  const gaps = all.filter((a) => a.kind === "transfer_gap");
  if (!road.length && !cold.length && !riderless.length && !dues.length && !refunds.length && !gaps.length) return null;
  return (
    <div className="space-y-2">
      {gaps.length ? (
        <div className="rounded-lg bg-cream p-2">
          <b>{gaps.length === 1 ? "A transfer arrived short" : `${gaps.length} transfer lines arrived short`}.</b>{" "}
          {gaps.slice(0, 5).map((a, i) => {
            const d = a.details as { transfer_number?: string; gap?: number; from?: string };
            return <span key={a.id}>{i ? ", " : ""}{a.name ?? "An item"}: {d.gap ?? "?"} short on {d.transfer_number} ({d.from ?? "?"} → {a.store_name ?? "?"})</span>;
          })}
          {gaps.length > 5 ? ` and ${gaps.length - 5} more` : ""}. Nothing changes until you settle each one.{" "}
          <Link href="/stock/transfers?view=gaps" className="font-semibold text-primary-ink">Settle gaps</Link>
        </div>
      ) : null}
      {refunds.length ? (
        <div className="rounded-lg bg-danger-tint p-2">
          <b>{refunds.length === 1 ? "A refund failed" : `${refunds.length} refunds failed`}.</b> The customer is still owed the money:{" "}
          {refunds.slice(0, 5).map((a, i) => {
            const d = a.details as { order_id?: string; order_number?: string; amount?: number };
            return <span key={a.id}>{i ? ", " : ""}<Link href={`/orders/${d.order_id}`} className="font-semibold text-primary-ink">#{d.order_number}</Link>{typeof d.amount === "number" ? ` ${formatInr(d.amount)}` : ""}</span>;
          })}
          {refunds.length > 5 ? ` and ${refunds.length - 5} more` : ""}.{" "}
          <Link href="/support/refunds" className="font-semibold text-primary-ink">Failed refunds</Link>
        </div>
      ) : null}
      {road.map((a) => {
        const d = a.details as { why?: string; slot_start?: string };
        return (
          <div key={a.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-danger-tint p-2">
            <span className="min-w-0 flex-1">
              <b>Road map engine is {d.why === "down" ? "down" : "off"}: plan not released.</b> {a.store_name ?? "Godown"}{d.slot_start ? `, slot ${fmtDate(d.slot_start)}` : ""}.
              Start the road map on the PC (road-map status); the plan is made again within 10 minutes.{" "}
              <Link href="/ops/two-day" className="font-semibold text-primary-ink">2-day plan</Link>
            </span>
            <Button size="sm" variant="ghost" loading={busy} onClick={() => onSeen(a.id)}>Seen</Button>
          </div>
        );
      })}
      {riderless.length ? (
        <div>
          <p className="mb-1 text-xs text-muted">Orders still without a rider. Each is tried again every minute and closes once a rider has it.</p>
          <ul className="divide-y divide-line-soft rounded-lg border border-danger/30 bg-danger-tint">
            {riderless.map((a) => {
              const d = a.details as { order_id?: string; order_number?: string; since?: string };
              return (
                <li key={a.id} className={`flex flex-wrap items-center gap-2 px-3 py-1.5 ${a.seen_at ? "opacity-60" : ""}`}>
                  <span className="min-w-0 flex-1">
                    <Link href={`/orders/${d.order_id}`} className="font-bold text-primary-ink">#{d.order_number}</Link> · no rider since {d.since ? fmtTime(d.since) : "—"}
                    <span className="text-muted"> · {a.store_code}</span>
                  </span>
                  {a.seen_at ? <span className="text-xs text-muted">seen</span> : <Button size="sm" variant="ghost" loading={busy} onClick={() => onSeen(a.id)}>Seen</Button>}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {dues.length ? (
        <div>
          <p className="mb-1 text-xs text-muted">
            Standing orders not paid online on the delivery day, from businesses with open dues: paying at the door is off for them, so each waits for
            its online payment until its delivery time, then is cancelled as unpaid. Each closes once the order is paid or closed.
          </p>
          <ul className="divide-y divide-line-soft rounded-lg border border-line">
            {dues.map((a) => {
              const d = a.details as { order_id?: string; order_number?: string; business?: string; deliver_from?: string };
              return (
                <li key={a.id} className={`flex flex-wrap items-center gap-2 px-3 py-1.5 ${a.seen_at ? "opacity-60" : ""}`}>
                  <span className="min-w-0 flex-1">
                    <Link href={`/orders/${d.order_id}`} className="font-bold text-primary-ink">#{d.order_number}</Link> · {d.business ?? "Business"} · unpaid, dues open
                    {d.deliver_from ? ` · delivery ${fmtDate(d.deliver_from)}` : ""}
                    <span className="text-muted"> · {a.store_code}</span>
                  </span>
                  {a.seen_at ? <span className="text-xs text-muted">seen</span> : <Button size="sm" variant="ghost" loading={busy} onClick={() => onSeen(a.id)}>Seen</Button>}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {cold.length ? (
        <div>
          <p className="mb-1 text-xs text-muted">Packed orders with cold items waiting for a rider. Each closes once the order is picked up.</p>
          <ul className="divide-y divide-line-soft rounded-lg border border-line">
            {cold.map((a) => {
              const d = a.details as { order_id?: string; order_number?: string; since?: string; cold?: string };
              return (
                <li key={a.id} className={`flex flex-wrap items-center gap-2 px-3 py-1.5 ${a.seen_at ? "opacity-60" : ""}`}>
                  <span className="min-w-0 flex-1">
                    <Link href={`/orders/${d.order_id}`} className="font-bold text-primary-ink">#{d.order_number}</Link> · {d.cold === "frozen" ? "frozen" : "chilled"} items · packed since {d.since ? fmtTime(d.since) : "—"}
                    <span className="text-muted"> · {a.store_code}</span>
                  </span>
                  {a.seen_at ? <span className="text-xs text-muted">seen</span> : <Button size="sm" variant="ghost" loading={busy} onClick={() => onSeen(a.id)}>Seen</Button>}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
