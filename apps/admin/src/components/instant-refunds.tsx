"use client";

// recall build (0195, next-level review point 216): Settings > Prices and money > Small refunds in minutes. Built and
// kept Off. On: a customer's refund up to the amount set goes at the gateway's instant speed (Cashfree INSTANT,
// Razorpay optimum), bigger ones at standard speed; Off: each gateway as before. Who decides a refund does not change
// (support's limits and approvals); only how fast the money moves once it is decided. A fixed rule, not AI.

import { createInstantRefundsApi, describeInstantRefundsError, type InstantRefundSettings } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { SettingChanges } from "@/components/setting-changes";
import { Button, Card, Field, Spinner, fmtDate } from "@/components/ui";
import { correctedPaise } from "@/lib/handover-amount";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

const api = createInstantRefundsApi(supabase);
const KEY = ["instant-refunds"];
const rupeesText = (paise: number) => String(paise / 100);

export function InstantRefundsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const s = useQuery({ queryKey: KEY, queryFn: api.get, enabled: admin });
  if (!admin) return null;
  return (
    <Card title="Small refunds in minutes">
      <p className="mb-3 text-xs text-muted">
        On: a customer&apos;s refund to UPI, card or bank up to the amount below goes at the gateway&apos;s instant speed and should reach them in
        minutes; bigger ones go at standard speed (5 to 7 working days). The order page and the SMS say &quot;in minutes&quot; only for the instant
        ones. Who decides a refund does not change (support&apos;s limits and approvals). The gateway&apos;s fee for each instant refund is a cost
        line in <Link href="/reports/margin" className="font-bold text-primary-ink">Reports &gt; Margin</Link>. B2B orders are not included. Off:
        nothing changes.
      </p>
      {s.isLoading ? <Spinner /> : s.data ? <Form key={`${s.data.updated_at}`} v={s.data} /> : <p className="text-sm text-danger-ink">{describeInstantRefundsError(s.error)}</p>}
      <SettingChanges setting="instant_refunds" />
    </Card>
  );
}

function Form({ v }: { v: InstantRefundSettings }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const [max, setMax] = useState(rupeesText(v.max_paise));
  const [fee, setFee] = useState(rupeesText(v.fee_paise));
  const save = useMutation({
    mutationFn: (x: Parameters<typeof api.set>[0]) => api.set(x),
    onSuccess: (next) => { qc.setQueryData(KEY, next); void qc.invalidateQueries({ queryKey: ["setting-changes"] }); },
  });
  const maxP = correctedPaise(max);
  const feeP = correctedPaise(fee);
  const changed = maxP !== v.max_paise || feeP !== v.fee_paise;
  const flip = async () => {
    const yes = v.is_on
      ? await ask.confirm({ title: "Turn small refunds in minutes off?", body: "New refunds go at standard speed, as before. Refunds already sent are not changed.", confirmLabel: "Turn off", danger: true })
      : await ask.confirm({ title: "Turn small refunds in minutes on?", body: `Refunds up to ${formatInr(v.max_paise)} go at the instant speed, each with the gateway's fee (${formatInr(v.fee_paise)} set here).`, confirmLabel: "Turn on" });
    if (yes) save.mutate({ is_on: !v.is_on });
  };
  return (
    <div className="space-y-3 text-sm">
      <p>
        Small refunds in minutes are <b>{v.is_on ? "On" : "Off"}</b>
        {v.updated_by_name ? <span className="text-xs text-muted"> · last changed by {v.updated_by_name}, {fmtDate(v.updated_at)}</span> : null}
      </p>
      <Button variant={v.is_on ? "secondary" : "primary"} loading={save.isPending} onClick={() => void flip()}>{v.is_on ? "Turn off" : "Turn on"}</Button>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Instant up to (₹, each refund)" value={max} onChange={(e) => setMax(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" />
        <Field label="The gateway's fee for one instant refund (₹)" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" />
      </div>
      <Button size="sm" loading={save.isPending} disabled={!changed || maxP == null || feeP == null} onClick={() => save.mutate({ max_paise: maxP!, fee_paise: feeP! })}>Save</Button>
      {save.error ? <p className="text-sm text-danger-ink">{describeInstantRefundsError(save.error)}</p> : null}
      <p className="text-xs text-muted">
        Last 30 days: {v.last_30_days.instant} instant, {v.last_30_days.standard} standard, fees {formatInr(v.last_30_days.fees)}.{" "}
        {v.sms_ready ? "The SMS \"Refund done in minutes\" is ready." : "Until the SMS \"Refund done in minutes\" has its DLT template ID (Settings > SMS messages), instant refunds get the usual \"Refund done\" SMS."}
      </p>
    </div>
  );
}
