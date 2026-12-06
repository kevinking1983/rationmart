"use client";

import { businessTypeLabel, clockWords, createB2bOrdersApi, orderWindowWords, receivingWords, type B2bOrderSettings } from "@ration/api";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Tag } from "@/components/page-head";
import { SettingChanges } from "@/components/setting-changes";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { Button, Card, Field, Spinner } from "./ui";

// b2border build (0151): Business orders in the Console. Built once here (Console 1), so Console 2 has it
// too: the Settings card (the standing orders' evening message and cut-off, the delivery times offered at
// checkout), and the Standing tag with the chosen delivery time and the receiving hours on Orders, All orders
// and the partner's Orders. Fixed rules the team sets in Settings; nothing here is AI.

const api = createB2bOrdersApi(supabase);
const settingsKey = ["b2b-order-settings"] as const;
const err = (e: unknown) => {
  const m = e instanceof Error ? e.message : "";
  return /BAD_REQUEST/.test(m) ? "Check the times: the message comes before the cut-off, the notice is 0 to 1,440 minutes and the days ahead 1 to 14." : /FORBIDDEN/.test(m) ? "Only admins can change this." : m || "Something went wrong. Please try again.";
};

/** What a B2B order shows the Console: the standing order it came from, the chosen time and the receiving hours. */
export interface B2bOrderBits {
  channel?: string;
  standing_order_id?: string | null;
  deliver_from?: string | null;
  deliver_to?: string | null;
  business_snapshot?: { business_name?: string | null; business_type?: string | null; receiving_days?: number[] | null; receiving_times?: { from: string; to: string }[] | null } | null;
}

/** The "Standing" tag (an order a standing order made at the cut-off). */
export function StandingTag({ order }: { order: B2bOrderBits }) {
  return order.standing_order_id ? <Tag tone="cream" title="Made by the customer's standing order at the evening cut-off">Standing</Tag> : null;
}

/**
 * A Business order's chosen delivery time and the business's receiving hours, one line each (nothing for
 * other orders, or a B2B order from before 0151). `compact`: one line, for cards and table rows.
 */
export function B2bOrderTimes({ order, compact }: { order: B2bOrderBits; compact?: boolean }) {
  if (order.channel !== "b2b") return null;
  const when = orderWindowWords(order);
  const b = order.business_snapshot;
  const hours = receivingWords(b?.receiving_days, b?.receiving_times);
  if (!when && !hours && !order.standing_order_id) return null;
  if (compact) {
    return (
      <p className="mt-1 text-xs text-muted">
        <StandingTag order={order} />{order.standing_order_id && (when || hours) ? " " : ""}
        {when ? <b className="text-ink">Deliver {when}</b> : null}{when && hours ? " · " : ""}{hours ? `Receiving ${hours}` : ""}
      </p>
    );
  }
  return (
    <div className="space-y-0.5 text-sm">
      {order.standing_order_id ? <p><StandingTag order={order} /> <span className="text-muted">Made by a standing order at the evening cut-off.</span></p> : null}
      {when ? <p><span className="text-muted">Delivery time:</span> <b>{when}</b></p> : null}
      {hours ? <p><span className="text-muted">Receiving hours:</span> {hours}</p> : null}
      {b?.business_type ? <p><span className="text-muted">Type of business:</span> {businessTypeLabel(b.business_type)}</p> : null}
    </div>
  );
}

/** For rows that only carry an order's id (All orders): the B2B bits of those orders, read once per page. */
export function useB2bOrderBits(ids: string[]) {
  const key = [...ids].sort().join(",");
  return useQuery({
    queryKey: ["b2b-order-bits", key],
    enabled: ids.length > 0,
    staleTime: 60_000,
    queryFn: () => fetchB2bOrderBits(key.split(",")),
  });
}

/**
 * The same bits for any number of orders, read 200 at a time (leftovers build: All orders' CSV export has
 * the Standing and delivery-time columns too).
 */
export async function fetchB2bOrderBits(ids: string[]): Promise<Record<string, B2bOrderBits>> {
  const out: Record<string, B2bOrderBits> = {};
  for (let i = 0; i < ids.length; i += 200) {
    // The columns are newer than the generated types (0151): an untyped client.
    const { data, error } = await (supabase as unknown as SupabaseClient)
      .from("orders").select("id, channel, standing_order_id, deliver_from, deliver_to, business_snapshot").in("id", ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const o of (data ?? []) as (B2bOrderBits & { id: string })[]) out[o.id] = o;
  }
  return out;
}

/** Settings › Orders and delivery › Business orders. */
export function B2bOrdersSettingsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: settingsKey, queryFn: api.adminSettings, enabled: admin });
  return (
    <Card title="Business orders">
      <p className="mb-4 text-xs text-muted">
        Standing orders (B2B): the evening before each delivery day the business gets the day&rsquo;s estimate at that evening&rsquo;s prices;
        changes and skips close at the cut-off, and the order is made then and sent to the shop. The bill is made just before the order
        leaves the shop, at the prices then (standing build, 0173); other business orders are billed when ordered.
        The evening message is always sent (it is the business&rsquo;s own order). Times are India time.
      </p>
      {q.data ? <Form key={q.data.updated_at ?? "new"} s={q.data} /> : q.error ? <p className="text-sm text-danger-ink">{err(q.error)}</p> : <Spinner />}
    </Card>
  );
}

function Form({ s }: { s: B2bOrderSettings }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ message_at: s.message_at, cutoff: s.cutoff, lead_minutes: String(s.lead_minutes), days_ahead: String(s.days_ahead), rider_before_min: String(s.rider_before_min ?? 60) });
  const [saved, setSaved] = useState(false);
  const lead = Number(form.lead_minutes);
  const days = Number(form.days_ahead);
  const riderBefore = Number(form.rider_before_min);
  const ok = form.message_at < form.cutoff && Number.isInteger(lead) && lead >= 0 && lead <= 1440 && Number.isInteger(days) && days >= 1 && days <= 14
    && form.rider_before_min !== "" && Number.isInteger(riderBefore) && riderBefore >= 0 && riderBefore <= 720;
  const save = useMutation({
    mutationFn: () => api.adminSetSettings({ message_at: form.message_at, cutoff: form.cutoff, lead_minutes: lead, days_ahead: days, rider_before_min: riderBefore }),
    onSuccess: (r) => { setSaved(true); qc.setQueryData(settingsKey, r); },
  });
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setSaved(false); setForm({ ...form, [k]: e.target.value }); } });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Evening message with the day's amount at" type="time" step={900} {...field("message_at")} />
        <Field label="Changes and skips close, the order is made, at" type="time" step={900} {...field("cutoff")} />
        <Field label="Checkout: first delivery time at least (minutes from now)" type="number" min={0} max={1440} {...field("lead_minutes")} />
        <Field label="Checkout: delivery times offered for (days)" type="number" min={1} max={14} {...field("days_ahead")} />
      </div>
      {/* b2bfix (0162): a shop whose riders are given automatically (Stores) does not hold a rider for an order due hours later. */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Riders given automatically: look for a rider from (minutes before the delivery time)" type="number" min={0} max={720} {...field("rider_before_min")} />
        <p className="self-end text-xs text-muted sm:col-span-1 lg:col-span-3">
          Only at shops with &ldquo;Assign riders automatically&rdquo; ticked (Stores). An order without a rider after that time is tried again every minute and alerts the Console, as 10-minute orders do.
        </p>
      </div>
      {form.message_at >= form.cutoff ? <p className="text-xs text-danger-ink">The evening message must come before the cut-off.</p> : null}
      <p className="text-xs text-muted">
        Now: the message at {clockWords(s.message_at)}, changes until {clockWords(s.cutoff)} the evening before. {s.active} standing {s.active === 1 ? "order is" : "orders are"} running.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={!ok} onClick={() => save.mutate()}>Save</Button>
        {saved ? <span className="text-sm text-mint-ink">Saved.</span> : null}
        {save.error ? <span className="text-sm text-danger-ink">{err(save.error)}</span> : null}
      </div>
      <SettingChanges setting="b2b_orders" />
    </div>
  );
}
