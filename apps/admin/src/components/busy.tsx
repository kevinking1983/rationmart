"use client";

import { describeBusyError, errorMessage, type BusyRules } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Button, Card, Checkbox, Field, fmtDate } from "@/components/ui";
import { describeError, storeControl } from "@/lib/api";
import { SettingChanges } from "./setting-changes";

/**
 * When riders are busy (0081, owner's point 33), in Console 1 and so in Console 2: a fixed rule
 * the team sets here; nothing is AI. Every change of a store's state is in the busy log.
 */
type NumKey = "stretch_per_rider" | "pause_per_rider" | "stretch_from_min" | "stretch_to_min" | "busy_retry_min" | "no_riders_retry_min";
const ROWS: { key: NumKey; label: string; unit?: string }[] = [
  { key: "stretch_per_rider", label: "Longer promise over", unit: "open orders per rider" },
  { key: "stretch_from_min", label: "Longer promise from", unit: "min" },
  { key: "stretch_to_min", label: "Longer promise to", unit: "min" },
  { key: "pause_per_rider", label: "Pause new orders over", unit: "open orders per rider" },
  { key: "busy_retry_min", label: "Riders busy: try again in about", unit: "min" },
  { key: "no_riders_retry_min", label: "No rider online: try again in about", unit: "min" },
];

const busyError = (e: unknown) => describeBusyError(errorMessage(e)) ?? describeError(e);

export function BusyRulesCard({ admin }: { admin: boolean }) {
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: ["busy-rules"], queryFn: storeControl.busyRules });
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (patch: Partial<BusyRules>) => storeControl.setBusyRules(patch),
    onSuccess: (r) => {
      qc.setQueryData(["busy-rules"], r);
      void qc.invalidateQueries({ queryKey: ["store-busy-now"] });
      setEdit(null); setError(null); setDone("Saved. Stores follow the new numbers now.");
    },
    onError: (e) => { setDone(null); setError(busyError(e)); },
  });
  const r = rules.data;
  if (!r) return rules.error ? <p className="text-sm text-danger-ink">{busyError(rules.error)}</p> : null;
  const submit = () => {
    if (!edit) return;
    const patch: Record<string, number> = {};
    for (const row of ROWS) {
      const v = (edit[row.key] ?? "").trim();
      if (v === "" || !Number.isFinite(Number(v))) return setError("Enter every value as a number.");
      patch[row.key] = Number(v);
    }
    save.mutate(patch as Partial<BusyRules>);
  };
  return (
    <Card title="When riders are busy" actions={admin && !edit ? <Button size="sm" variant="secondary" onClick={() => { setDone(null); setEdit(Object.fromEntries(ROWS.map((row) => [row.key, String(r[row.key])]))); }}>Change</Button> : null}>
      <div className="space-y-4">
        <p className="text-xs text-muted">
          For each dark store: its open 10-minute orders for each rider online there. Over the first limit customers see the longer promise and
          orders are due by its end; over the second, or with no rider online, new 10-minute orders pause and customers see why and when to try
          again. They reopen by themselves when it clears. 2-day and B2B orders are never paused. Every change is in the{" "}
          <Link href="/stores/log" className="text-primary-ink underline">busy log</Link>.
        </p>
        <Checkbox label="Stretch and pause 10-minute orders when riders are busy" checked={r.is_on} disabled={!admin || save.isPending} onChange={(e) => save.mutate({ is_on: e.target.checked })} />
        <div className="grid gap-3 sm:grid-cols-2">
          {ROWS.map((row) => (
            <div key={row.key}>
              {edit ? (
                <Field label={`${row.label}${row.unit ? ` (${row.unit})` : ""}`} value={edit[row.key] ?? ""} inputMode="decimal" onChange={(e) => setEdit({ ...edit, [row.key]: e.target.value })} />
              ) : (
                <p className="text-sm"><span className="text-muted">{row.label}: </span><span className="font-semibold">{Number(r[row.key])}{row.unit ? ` ${row.unit}` : ""}</span></p>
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
      <SettingChanges setting="busy_rule" />
    </Card>
  );
}
