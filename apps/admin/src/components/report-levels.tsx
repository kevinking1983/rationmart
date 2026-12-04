"use client";

import { MORNING_NUMBERS, SCORECARD_MEASURES, describeReportsError, levelInputText, morningLevelUnit, parseLevelInput, scorecardUnit, targetLine, type MorningKey, type ReportLevels } from "@ration/api";
// b2bbill build (0155): the B2B shops' targets (a B2B row per measure).
import { B2B_SCORECARD_MEASURES, type ScorecardTargetKey } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { reportsNext } from "@/lib/api";

import { SettingChanges } from "./setting-changes";
import { Button, Card, Field } from "./ui";

// reports build (0142): Settings > Reports. The levels that turn a morning number red and the
// scorecard's targets: owner settings, never numbers in the code. Every change is in the settings log.

const LEVELS_KEY = ["report-levels"] as const;
const unitWord = (u: "paise" | "number", key: string) => (u === "paise" ? "₹" : key === "on_time" || key.endsWith("_pct") ? "%" : key === "packing_minutes" || key === "b2b_confirm_minutes" ? "min" : "");

/** The level per morning number: red below it (above it for problems and wastage); empty = never red. */
export function MorningLevelsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: LEVELS_KEY, queryFn: reportsNext.levels });
  const [typed, setTyped] = useState<Partial<Record<MorningKey, string>>>({});
  const save = useMutation({
    mutationFn: async () => {
      let out: ReportLevels | null = null;
      for (const [key, text] of Object.entries(typed) as [MorningKey, string][]) {
        const level = text.trim() === "" ? null : parseLevelInput(morningLevelUnit(key), text);
        if (text.trim() !== "" && level === null) throw new Error(`BAD_VALUE:${key}`);
        out = await reportsNext.setMorningLevel(key, level);
      }
      return out;
    },
    onSuccess: (v) => {
      if (v) qc.setQueryData(LEVELS_KEY, v);
      setTyped({});
      void qc.invalidateQueries({ queryKey: ["morning"] });
    },
  });
  if (!q.data) return null;
  return (
    <Card title="Morning page levels">
      <p className="mb-3 text-xs text-muted">
        A number on the <Link href="/morning" className="font-semibold text-primary-ink">morning page</Link> turns red only when it crosses its level, with a line on where and when.
        Leave a level empty and that number never turns red. Totals are for all stores together; on time and the average basket also apply to each store&apos;s own page.
      </p>
      <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
        {MORNING_NUMBERS.map((m) => {
          const row = q.data.morning.find((x) => x.key === m.key);
          if (!row) return null;
          const unit = morningLevelUnit(m.key);
          const u = unitWord(unit, m.key);
          return (
            <Field
              key={m.key}
              label={`${m.label}: red ${row.below ? "below" : "above"}${u ? ` (${u})` : ""}`}
              value={typed[m.key] ?? levelInputText(unit, row.level)}
              placeholder="never red"
              inputMode="decimal"
              onChange={(e) => setTyped({ ...typed, [m.key]: e.target.value })}
            />
          );
        })}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button disabled={!Object.keys(typed).length} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        {Object.keys(typed).length ? <Button variant="ghost" onClick={() => setTyped({})}>Cancel</Button> : null}
        {save.error ? <p className="text-xs text-danger-ink">{describeReportsError(save.error)}</p> : null}
      </div>
      <SettingChanges setting="morning_levels" />
    </Card>
  );
}

/** The scorecard's targets: green at the target, amber up to a limit on the worse side, red past it. */
export function ScorecardTargetsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: LEVELS_KEY, queryFn: reportsNext.levels });
  const [typed, setTyped] = useState<Partial<Record<ScorecardTargetKey, { target?: string; amber?: string }>>>({});
  const save = useMutation({
    mutationFn: async () => {
      let out: ReportLevels | null = null;
      for (const [key, t] of Object.entries(typed) as [ScorecardTargetKey, { target?: string; amber?: string }][]) {
        const row = q.data?.scorecard.find((x) => x.key === key);
        if (!row) continue;
        const unit = scorecardUnit(key);
        const target = t.target === undefined ? row.target : parseLevelInput(unit, t.target);
        const amber = t.amber === undefined ? row.amber : parseLevelInput(unit, t.amber);
        if (target === null || amber === null) throw new Error(`BAD_VALUE:${key}`);
        out = await reportsNext.setScorecardTarget(key, target, amber);
      }
      return out;
    },
    onSuccess: (v) => {
      if (v) qc.setQueryData(LEVELS_KEY, v);
      setTyped({});
      void qc.invalidateQueries({ queryKey: ["store-scorecard"] });
    },
  });
  if (!q.data) return null;
  return (
    <Card title="Store scorecard targets">
      <p className="mb-3 text-xs text-muted">
        On the <Link href="/reports/scorecard" className="font-semibold text-primary-ink">store scorecard</Link> a measure is green at its target, amber up to the limit
        beside it, red past that. The limit is on the worse side of the target (higher for packing time, wastage, cash and busy pauses, and the B2B
        shops&apos; confirm time and cancellations; lower for the rest).
      </p>
      <div className="space-y-2">
        {[...SCORECARD_MEASURES.map((m) => ({ ...m, b2b: false })), ...B2B_SCORECARD_MEASURES.map((m) => ({ ...m, b2b: true }))].map((m) => {
          const row = q.data.scorecard.find((x) => x.key === m.key);
          if (!row) return null;
          const unit = scorecardUnit(m.key);
          const u = unitWord(unit, m.key);
          const t = typed[m.key] ?? {};
          return (
            <div key={m.key} className="flex flex-wrap items-end gap-2">
              <div className="w-48 pb-2 text-sm">
                <p className="font-bold">{m.b2b ? <span className="mr-1 rounded bg-sunken px-1 text-[10px] font-black uppercase tracking-wide text-muted">B2B</span> : null}{m.label}</p>
                <p className="text-[11px] text-muted">{targetLine(row)}</p>
              </div>
              <Field className="w-32" label={`Target${u ? ` (${u})` : ""}`} inputMode="decimal" value={t.target ?? levelInputText(unit, row.target)}
                onChange={(e) => setTyped({ ...typed, [m.key]: { ...t, target: e.target.value } })} />
              <Field className="w-32" label={`Amber up to${u ? ` (${u})` : ""}`} inputMode="decimal" value={t.amber ?? levelInputText(unit, row.amber)}
                onChange={(e) => setTyped({ ...typed, [m.key]: { ...t, amber: e.target.value } })} />
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button disabled={!Object.keys(typed).length} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        {Object.keys(typed).length ? <Button variant="ghost" onClick={() => setTyped({})}>Cancel</Button> : null}
        {save.error ? <p className="text-xs text-danger-ink">{describeReportsError(save.error)}</p> : null}
      </div>
      <SettingChanges setting="scorecard_targets" />
    </Card>
  );
}
