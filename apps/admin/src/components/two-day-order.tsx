"use client";

// twoday build (0194, points 217 and 218): the 2-day customers' rules (Riders > Delivery rules) and a 2-day order's
// delivery time, slot change and redelivery on the order page. Built once here: Console 2 has the same.
// Fixed rules the owner sets; nothing here is AI.

import { createTwoDayOrderApi, createTwoDayRulesApi, describeTwoDayRulesError, twoDaySlotText, twoDayWhen, twoDayWindowText, type TwoDayRules } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button, Card, Checkbox, Field, fmtDate } from "@/components/ui";
import { describeError } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { SettingChanges } from "./setting-changes";

const rulesApi = createTwoDayRulesApi(supabase);
const orderApi = createTwoDayOrderApi(supabase);
const rulesError = (e: unknown) => describeTwoDayRulesError(e) ?? describeError(e);

type NumKey = "redelivery_fee" | "redelivery_hours" | "window_min";
const ROWS: { key: NumKey; label: string; unit: string; money?: boolean }[] = [
  { key: "redelivery_fee", label: "Redelivery fee", unit: "₹", money: true },
  { key: "redelivery_hours", label: "Time to choose another slot", unit: "hours" },
  { key: "window_min", label: "Delivery window width", unit: "minutes" },
];
const shownRule = (r: TwoDayRules, k: NumKey, money?: boolean) => (money ? String(r[k] / 100) : String(r[k]));

/** Riders > Delivery rules: "2-day customers". The switch is Off until the owner turns it on (Built, waiting for you). */
export function TwoDayRulesCard({ admin }: { admin: boolean }) {
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: ["two-day-rules"], queryFn: rulesApi.get });
  const [edit, setEdit] = useState<Record<NumKey, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: rulesApi.set,
    onSuccess: (r) => { qc.setQueryData(["two-day-rules"], r); setEdit(null); setError(null); setDone("Saved."); },
    onError: (e) => { setDone(null); setError(rulesError(e)); },
  });
  const r = rules.data;
  if (!r) return rules.error ? <p className="text-sm text-danger-ink">{rulesError(rules.error)}</p> : null;
  const submit = () => {
    if (!edit) return;
    const patch: Partial<Record<NumKey, number>> = {};
    for (const row of ROWS) {
      const v = edit[row.key].trim();
      if (v === "" || !Number.isFinite(Number(v))) return setError("Enter every value as a number.");
      patch[row.key] = row.money ? Math.round(Number(v) * 100) : Math.round(Number(v));
    }
    save.mutate(patch);
  };
  return (
    <Card id="two-day-customers" title="2-day customers"
      actions={admin && !edit ? <Button size="sm" variant="secondary" onClick={() => { setDone(null); setEdit({ redelivery_fee: shownRule(r, "redelivery_fee", true), redelivery_hours: shownRule(r, "redelivery_hours"), window_min: shownRule(r, "window_min") }); }}>Change</Button> : null}>
      <div className="space-y-3 text-sm">
        <Checkbox label="Customers may change a 2-day order's slot once, and choose another slot when nobody was home"
          checked={r.slot_change_on} disabled={!admin || save.isPending} onChange={(e) => save.mutate({ slot_change_on: e.target.checked })} />
        <p className="text-xs text-muted">
          Change of slot: once per order, until the slot&apos;s cut-off, to a slot with room (checked when they choose). Nobody home: instead of the
          failed-delivery charge, the customer may choose another slot once, for the redelivery fee (paid at the door), within the time below. The bags
          stay at the godown and the next plan takes the order. No choice in time: the usual failed-delivery rules. Fixed rules, not AI.
        </p>
        <p className="text-xs text-muted">
          Delivery window (always on): when the night&apos;s plan is released, each customer gets one message with the window around their stop&apos;s
          time, and the order page shows it until pickup (then the live map). A plan changed after release tells the customer once. No released plan:
          only the slot.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {ROWS.map((row) => (
            <div key={row.key}>
              {edit ? (
                <Field label={`${row.label} (${row.unit})`} value={edit[row.key]} inputMode="decimal" onChange={(e) => setEdit({ ...edit, [row.key]: e.target.value })} />
              ) : (
                <p><span className="text-muted">{row.label}: </span><span className="font-semibold">{row.money ? formatInr(r[row.key]) : `${r[row.key]} ${row.unit}`}</span></p>
              )}
            </div>
          ))}
        </div>
        {edit ? (
          <div className="flex gap-3">
            <Button loading={save.isPending} onClick={submit}>Save</Button>
            <Button variant="ghost" onClick={() => { setEdit(null); setError(null); }}>Cancel</Button>
          </div>
        ) : null}
        {r.updated_by_name ? <p className="text-xs text-muted">Last changed by {r.updated_by_name}{r.updated_at ? `, ${fmtDate(r.updated_at)}` : ""}.</p> : null}
        {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        {done ? <p className="text-sm text-mint-ink">{done}</p> : null}
      </div>
      <SettingChanges setting="two_day_rules" />
    </Card>
  );
}

const REDELIVERY_STATE: Record<string, string> = {
  open: "waiting for the customer",
  chosen: "chosen",
  lapsed: "not chosen in time (the failed-delivery rules apply)",
  closed: "closed",
};

/** The order page: a 2-day order's window, slot change and redelivery (read-only; the customer chooses). */
export function TwoDayOrderCard({ orderId }: { orderId: string }) {
  const q = useQuery({ queryKey: ["two-day-order", orderId], queryFn: () => orderApi.state(orderId), refetchInterval: 60_000 });
  const s = q.data;
  if (!s) return null;
  const c = s.slot_change;
  const r = s.redelivery;
  if (!s.window && !c.done && !r && !s.switch_on) return null;
  return (
    <Card title="2-day delivery">
      <div className="space-y-2 text-sm">
        <p><span className="text-muted">Slot: </span><span className="font-semibold">{twoDaySlotText(s)}</span></p>
        {s.live ? <p className="text-muted">Picked up: the customer follows the live map.</p>
          : s.window ? <p><span className="text-muted">Window told to the customer: </span><span className="font-semibold">{twoDayWindowText(s.window)}</span>{s.window.changed ? " (moved after release)" : ""}</p>
          : <p className="text-muted">No released plan yet: the customer sees the slot.</p>}
        {c.done ? (
          <p><span className="text-muted">Slot changed{c.done.by_customer ? " by the customer" : ""}, {fmtDate(c.done.at)}: </span>{twoDaySlotText({ slot_start: c.done.from_start, slot_end: c.done.from_end })} → {twoDaySlotText({ slot_start: c.done.to_start, slot_end: c.done.to_end })}</p>
        ) : s.switch_on ? (
          <p className="text-muted">{c.can ? `The customer may change the slot once, until ${twoDayWhen(c.until)}.` : "The slot can't be changed now."}</p>
        ) : null}
        {r ? (
          <div className="rounded-btn bg-cream p-2">
            <p className="font-semibold">Nobody home: redelivery offered ({formatInr(r.fee)}), {REDELIVERY_STATE[r.state] ?? r.state}.</p>
            <p className="text-xs text-muted">
              Offered {fmtDate(r.offered_at)}, to choose by {twoDayWhen(r.expires_at)}.
              {r.state === "chosen" && r.to_start ? ` New slot: ${twoDaySlotText({ slot_start: r.to_start, slot_end: r.to_end })}. The fee is collected at the door.` : ""}
              {r.state === "open" ? " Support can file the failed delivery only after this time." : ""}
            </p>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
