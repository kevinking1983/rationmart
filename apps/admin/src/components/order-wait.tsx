"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { describeError } from "@/lib/api";
import { orderWaitRules, setOrderWaitRules, waitingOrders, type OrderWaitRules } from "@/lib/console-a";

import { Button, Card, Field, Spinner, fmtTime } from "./ui";
import { SettingChanges } from "./setting-changes";

const STAGE_TEXT: Record<string, string> = {
  store: "store alerted",
  admins: "admins alerted · customer told",
  cancel: "customer may cancel (full refund)",
};

/** The control room's red card: orders nobody has accepted past the store's time, longest first. */
export function WaitingOrdersCard() {
  const list = useQuery({ queryKey: ["waiting-orders"], queryFn: waitingOrders, refetchInterval: 30_000 });
  const rows = list.data ?? [];
  if (list.error) return <p className="text-sm text-danger-ink">{describeError(list.error)}</p>;
  if (!rows.length) return null;
  return (
    <section className="rounded-card border-2 border-danger bg-danger-tint p-4">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-3xl font-bold text-danger-ink">{rows.length}</span>
        <span className="font-semibold text-danger-ink">Order{rows.length === 1 ? "" : "s"} nobody has accepted</span>
        <Link href="/settings#orders-nobody-accepts" className="ml-auto text-xs text-primary-ink">Times in Settings</Link>
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {rows.map((o) => (
          <li key={o.id} className="flex flex-wrap gap-2">
            <Link href={`/orders/${o.id}`} className="font-semibold text-primary-ink hover:underline">#{o.order_number}</Link>
            <span>{o.store_name}</span>
            <span className="font-semibold text-danger-ink">waiting {o.minutes} min</span>
            <span className="text-muted">since {fmtTime(o.waiting_since)} · {STAGE_TEXT[o.stage] ?? o.stage}{o.store_alerted_at && !o.store_people ? " · nobody at the store to alert" : ""}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const FIELDS: { key: keyof OrderWaitRules; label: string }[] = [
  { key: "ten_min_store_min", label: "10 min: alert the store's manager after (minutes)" },
  { key: "b2b_store_min", label: "B2B: alert the shop's owner after (minutes)" },
  { key: "admins_after_min", label: "Then alert the admins and tell the customer, after another (minutes)" },
  { key: "ten_min_cancel_min", label: "10 min: offer the customer a cancel with full refund after (minutes)" },
  { key: "b2b_cancel_min", label: "B2B: offer the customer a cancel with full refund after (minutes)" },
];

/** Settings: the times for an order nobody accepts (fixed rules the team controls, not AI). */
export function OrderWaitSettingsCard() {
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: ["order-wait-rules"], queryFn: orderWaitRules });
  const [draft, setDraft] = useState<Partial<Record<keyof OrderWaitRules, string>>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = useMutation({
    mutationFn: () => setOrderWaitRules(Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, Number(v)]))),
    onSuccess: (r) => {
      qc.setQueryData(["order-wait-rules"], r);
      setDraft({});
      setMsg({ ok: true, text: "Saved." });
    },
    onError: (e) => {
      const m = describeError(e);
      setMsg({ ok: false, text: m === "BAD_RULES" ? "Check the times: whole minutes, and the cancel offer must come after the admins are alerted (store time + the admins' extra time)." : m });
    },
  });
  return (
    <Card title="Orders nobody accepts">
      <p className="mb-3 text-xs text-muted">
        A 10-minute order still not accepted, or a B2B order the shop has not confirmed, alerts the store&apos;s manager (the location&apos;s owner, else its staff). A few minutes later the admins are alerted, the order shows red in the control room, and the customer is told &ldquo;the store is taking longer to confirm, we&apos;re on it&rdquo;. After the longer time the customer may cancel it for a full refund.
      </p>
      {!rules.data ? <Spinner /> : (
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setMsg(null); save.mutate(); }}>
          {FIELDS.map((f) => (
            <Field key={f.key} label={f.label} inputMode="numeric" value={draft[f.key] ?? String(rules.data[f.key] ?? "")} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value.replace(/\D/g, "") })} />
          ))}
          <div className="flex items-center gap-3 sm:col-span-2">
            <Button type="submit" size="sm" loading={save.isPending} disabled={!Object.keys(draft).length}>Save times</Button>
            {msg ? <span className={`text-sm ${msg.ok ? "text-mint-ink" : "text-danger-ink"}`}>{msg.text}</span> : null}
          </div>
        </form>
      )}
      <SettingChanges setting="order_wait" />
    </Card>
  );
}
