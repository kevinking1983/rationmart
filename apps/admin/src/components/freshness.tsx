"use client";

import type { PickBatch } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { describeError } from "@/lib/api";
import { daysLeftText, describeFreshnessError, expiries, freshnessSettings, indiaToday, monthChoices, parseExpiry, toDmy, type ExpiryAnswer } from "@/lib/freshness";
import type { CheckLine } from "@/lib/store-ops";

import { SettingChanges } from "./setting-changes";
import { Button, Card, Field } from "./ui";

// Freshness (0130): the expiry typed while packing a short-life item, and its settings card. Built
// once in Console 1, so Console 2 has it too.

const OUTCOME_NOTE: Record<string, string | null> = {
  matched: null,
  filled: "Saved on its batch too (it had no date).",
  mismatch: null,
  no_batch_date: null,
};

/**
 * A short-life line in Check items: the packer types the expiry printed on the pack (the day; the
 * month is this month unless changed, or the whole date DD/MM/YYYY) before the line counts.
 * batches: the line's batches in the order the stock rules take them (the packing list).
 */
export function ExpiryField({ line, batches, canCheck, onSaved }: { line: CheckLine; batches?: PickBatch[]; canCheck: boolean; onSaved: (a: ExpiryAnswer) => void }) {
  const qc = useQueryClient();
  const months = monthChoices();
  const [day, setDay] = useState("");
  const [month, setMonth] = useState(months[0].value);
  const [batchId, setBatchId] = useState("");
  const [units, setUnits] = useState("");
  const [error, setError] = useState<string | null>(null);
  const left = Math.max(0, line.quantity - line.expiry_units);
  const save = useMutation({
    mutationFn: () => {
      const iso = parseExpiry(day, month);
      if (!iso) throw new Error("Type the day (or the whole date as DD/MM/YYYY).");
      const n = units ? Number(units) : null;
      return expiries.type(line.order_item_id, iso, batchId || null, n);
    },
    onSuccess: (a) => { setError(null); setDay(""); setUnits(""); setBatchId(""); onSaved(a); },
    onError: (e) => setError(describeFreshnessError(e)),
  });
  const clear = useMutation({
    mutationFn: () => expiries.clear(line.order_item_id),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["order-check"] }); onSaved({ result: "matched" } as ExpiryAnswer); },
    onError: (e) => setError(describeFreshnessError(e)),
  });
  const preview = parseExpiry(day, month);
  const today = indiaToday();
  return (
    <div className="mt-1 w-full space-y-1 rounded-btn bg-cream px-2 py-1.5 text-xs">
      {line.expiries.length ? (
        <ul className="space-y-0.5">
          {line.expiries.map((x, i) => (
            <li key={`${x.batch_id ?? "none"}-${i}`}>
              <b>Expiry {toDmy(x.expiry_date)}</b> · {daysLeftText(x.days_left)} · {x.quantity} unit{x.quantity === 1 ? "" : "s"}
              {x.batch_code ? <span className="text-muted"> · batch {x.batch_code}</span> : null}
              {x.outcome === "mismatch" && x.batch_expiry ? <span className="text-gold-ink"> · the batch says {toDmy(x.batch_expiry)} (kept for the report)</span> : null}
              {OUTCOME_NOTE[x.outcome] ? <span className="text-muted"> · {OUTCOME_NOTE[x.outcome]}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canCheck && left > 0 ? (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <label className="space-y-0.5">
            <span className="font-semibold">Expiry on the pack{line.expiry_units ? ` (${left} more)` : ""}</span>
            <span className="flex items-center gap-1">
              <input value={day} onChange={(e) => setDay(e.target.value.replace(/[^\d/.-]/g, "").slice(0, 10))} inputMode="numeric" placeholder="DD"
                     aria-label={`Expiry day for ${line.name}`} className="h-9 w-24 rounded-lg border border-line bg-card px-2 font-mono" />
              <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Expiry month" className="h-9 rounded-lg border border-line bg-card px-1">
                {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </span>
          </label>
          {batches && batches.length > 1 ? (
            <label className="space-y-0.5">
              <span className="font-semibold">Batch</span>
              <select value={batchId} onChange={(e) => setBatchId(e.target.value)} className="block h-9 max-w-52 rounded-lg border border-line bg-card px-1">
                <option value="">The next to go</option>
                {batches.map((b) => <option key={b.batch_id} value={b.batch_id}>{b.batch_code ?? "No code"}{b.expiry_date ? ` · ${toDmy(b.expiry_date)}` : ""} · {b.quantity_left} left</option>)}
              </select>
            </label>
          ) : null}
          {left > 1 ? (
            <label className="space-y-0.5">
              <span className="font-semibold">Units</span>
              <input value={units} onChange={(e) => setUnits(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder={String(left)} aria-label="Units with this date"
                     className="block h-9 w-16 rounded-lg border border-line bg-card px-2" />
            </label>
          ) : null}
          <Button size="sm" type="submit" loading={save.isPending} disabled={!day.trim()}>Save expiry</Button>
          {preview ? <span className="pb-2 text-muted">{toDmy(preview)}{preview >= today ? "" : " · has passed"}</span> : null}
        </form>
      ) : null}
      {canCheck && line.expiries.length ? (
        <Button size="sm" variant="ghost" loading={clear.isPending} onClick={() => clear.mutate()}>Clear dates</Button>
      ) : null}
      {error ? <p className="text-danger-ink">{error}</p> : null}
    </div>
  );
}

/** Settings > Stock and freshness: what counts as short-life, and "sold near expiry" for the report. */
export function FreshnessSettingsCard() {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ["freshness-settings"], queryFn: freshnessSettings.get });
  const [shortDays, setShortDays] = useState<string | null>(null);
  const [nearDays, setNearDays] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const a = Number(shortDays ?? s.data?.short_life_days);
      const b = Number(nearDays ?? s.data?.near_expiry_days);
      if (!Number.isInteger(a) || a < 1 || a > 365) throw new Error("Short-life: enter 1 to 365 days.");
      if (!Number.isInteger(b) || b < 0 || b > 30) throw new Error("Near expiry: enter 0 to 30 days.");
      return freshnessSettings.update(a, b);
    },
    onSuccess: (v) => { qc.setQueryData(["freshness-settings"], v); setShortDays(null); setNearDays(null); },
  });
  if (!s.data) return null;
  const d = s.data;
  return (
    <Card title="Short-life items and expiry">
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">
          An item with this shelf life or less is short-life (its own shelf life, else its kind&apos;s in Shelf life by kind): when packing it at a dark store or godown,
          the packer types the expiry printed on it before the line counts. Loose items (no printed date) rely on their arrival batch. Long-life items need no expiry:
          the first batch in goes out first. {d.kinds_with_shelf_life ? `${d.short_life_kinds} of ${d.kinds_with_shelf_life} kinds with a shelf life are short-life now.` : "No kind has a shelf life yet: fill Shelf life by kind, or no item counts as short-life."}{" "}
          <Link href="/reports/freshness" className="font-semibold text-primary-ink">Freshness and wastage</Link> (10 min, 2 day).
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Short-life: a shelf life of at most (days)" value={shortDays ?? String(d.short_life_days)} onChange={(e) => setShortDays(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="w-28" />
          <Field label="Sold near expiry: at most (days left)" value={nearDays ?? String(d.near_expiry_days)} onChange={(e) => setNearDays(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="w-28" />
          <Button disabled={shortDays === null && nearDays === null} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        </div>
        {save.error ? <p className="text-xs text-danger-ink">{describeError(save.error)}</p> : null}
      </div>
      <SettingChanges setting="stock_freshness" />
    </Card>
  );
}
