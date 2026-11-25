"use client";

import { isOff, type AlertKind, type AlertSettings, type AnalyticsAlert } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { AiSuggestion } from "@/components/ai";
import { Badge, Button, Card, Field, Spinner, fmtDate } from "@/components/ui";
import { SettingChanges } from "@/components/setting-changes";
import { analytics, describeError } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const KIND_LABEL: Record<AlertKind, string> = {
  refund_abuse: "Refund and missing-item claims",
  stock_lost: "Stock lost",
  failed_rider: "Failed deliveries by rider",
  failed_area: "Failed deliveries by area",
  demand_spike: "Sudden demand",
};
const KINDS = Object.keys(KIND_LABEL) as AlertKind[];

/** The thresholds the team sets (fixed rules, not AI). */
const SETTINGS: [keyof AlertSettings, string][] = [
  ["refund_window_days", "Claims: days looked at"], ["refund_min_claims", "Claims: at least"], ["refund_ratio", "Claims: times the usual rate"],
  ["refund_min_rate", "Claims: share of orders at least (0-1)"], ["recent_days", "Recent days"], ["baseline_days", "Compared with the days before"],
  ["stock_lost_ratio", "Stock lost: times usual"], ["stock_lost_min_value", "Stock lost: at least (paise)"], ["failed_ratio", "Failed deliveries: times usual"],
  ["failed_min", "Failed deliveries: at least"], ["demand_ratio", "Demand: times expected"], ["demand_min_units", "Demand: units above expected at least"],
];

function AlertRow({ a }: { a: AnalyticsAlert }) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const seen = useMutation({ mutationFn: () => analytics.reviewAlert(a.key, note), onSuccess: () => void qc.invalidateQueries({ queryKey: ["alerts"] }) });
  const s = a.subject;
  return (
    <li className="space-y-1 border-b border-divider py-3 last:border-0">
      <div className="flex flex-wrap items-center gap-2">
        <Badge value={a.severity === "high" ? "cancelled" : "open"} label={a.severity === "high" ? "High" : "Medium"} />
        <span className="font-semibold">{a.title}</span>
        <Link href={a.href} className="ml-auto text-sm text-primary hover:underline">Open</Link>
      </div>
      <p className="text-sm">{a.detail}</p>
      {a.kind === "refund_abuse" ? <p className="text-xs text-muted">Customer: {s.name || "No name"} · {s.phone ?? "no phone"} (shown to admins only; never sent to an AI model)</p> : null}
      {a.review ? (
        <p className="text-xs text-success">Seen by {a.review.by ?? "an admin"} on {fmtDate(a.review.at)}{a.review.note ? `: ${a.review.note}` : ""}</p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <Field aria-label="Note" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} className="h-8 w-64" />
          <Button size="sm" variant="ghost" loading={seen.isPending} onClick={() => seen.mutate()}>Mark as seen</Button>
          {seen.error ? <span className="text-xs text-danger">{describeError(seen.error)}</span> : null}
        </div>
      )}
    </li>
  );
}

function SettingsCard({ settings }: { settings: AlertSettings }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => analytics.updateAlertSettings(Object.fromEntries(Object.entries(draft).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, Number(v)]))),
    onSuccess: () => { setDraft({}); void qc.invalidateQueries({ queryKey: ["alerts"] }); },
  });
  return (
    <Card title="Thresholds (fixed rules the team sets)">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {SETTINGS.map(([k, label]) => (
          <Field key={k} label={label} inputMode="decimal" value={draft[k] ?? String(settings[k])} onChange={(e) => setDraft({ ...draft, [k]: e.target.value.replace(/[^\d.]/g, "") })} />
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button size="sm" disabled={!Object.keys(draft).length} loading={save.isPending} onClick={() => save.mutate()}>Save thresholds</Button>
        {save.error ? <span className="text-sm text-danger">{describeError(save.error)}</span> : null}
      </div>
      <SettingChanges setting="alerts" />
    </Card>
  );
}

/**
 * Reports > Alerts (admins): unusual patterns worked out from RATION's own records. Information
 * only (CLAUDE.md): nothing is blocked, refunded or changed by an alert; any action is a person's,
 * through the usual pages.
 */
export default function AlertsPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const rep = useQuery({ queryKey: ["alerts"], queryFn: () => analytics.alerts(), enabled: adminUser });
  if (!adminUser) return <p className="text-muted">Only admins see alerts.</p>;
  const r = rep.data;
  const d = r && !isOff(r) ? r : null;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Alerts</h1>
        <p className="max-w-3xl text-sm text-muted">Unusual patterns: customers with many refund or missing-item claims, stock lost at a location, failed deliveries by rider or area, sudden demand for an item. Checked each time this page opens.</p>
      </div>
      {rep.error ? <p className="text-sm text-danger">{describeError(rep.error)}</p> : null}
      {rep.isLoading ? <Spinner /> : r && isOff(r) ? (
        <Card><p className="text-sm">Alerts are switched off. Turn them on (Admins only) in <Link href="/ai" className="text-primary hover:underline">AI features</Link>.</p></Card>
      ) : d ? (
        <>
          <AiSuggestion title="Alerts (AI): information only">
            <p>An alert is a pattern worth a look, not a finding. Nothing is blocked, refunded or changed by it: check the orders, tickets and stock yourself and act through the usual pages. As of {d.as_of}.</p>
          </AiSuggestion>
          {!d.alerts.length ? <Card><p className="text-lg font-semibold text-success">Nothing unusual.</p></Card> : null}
          {KINDS.map((k) => {
            const list = d.alerts.filter((a) => a.kind === k);
            return list.length ? (
              <Card key={k} title={`${KIND_LABEL[k]} (${list.length})`}>
                <ul>{list.map((a) => <AlertRow key={a.key} a={a} />)}</ul>
              </Card>
            ) : null;
          })}
          <SettingsCard key={d.settings.updated_at} settings={d.settings} />
        </>
      ) : null}
    </div>
  );
}
