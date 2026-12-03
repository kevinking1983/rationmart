"use client";

import { SPEED_TARGETS, describeSpeedError, formatMs, parseGoalMs, type SpeedSettings, type SpeedTargetKey } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { speed } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

import { SettingChanges } from "./setting-changes";
import { Button, Card, Field, fmtDate } from "./ui";

// speed build (0152): Settings > Speed targets (the owner's seven goals, review point 18; values the
// team changes, never numbers in the code) and the catalogue purge alert on every Console page. Built
// once here, so Console 2 has both too.

export const SPEED_SETTINGS_KEY = ["speed-settings"] as const;

/** Settings > Speed targets: the seven goals, the report pages' limit and the purge alert's wait. */
export function SpeedTargetsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: SPEED_SETTINGS_KEY, queryFn: speed.settings });
  const [typed, setTyped] = useState<Partial<Record<SpeedTargetKey | "report" | "purge", string>>>({});
  const save = useMutation({
    mutationFn: async () => {
      let out: SpeedSettings | null = null;
      for (const [key, text] of Object.entries(typed) as [SpeedTargetKey | "report" | "purge", string][]) {
        if (key === "purge") {
          const n = Number(text.trim());
          if (!Number.isInteger(n)) throw new Error("BAD_VALUE");
          out = await speed.set({ purgeAlertMinutes: n });
        } else {
          const ms = parseGoalMs(text);
          if (ms === null) throw new Error("BAD_VALUE");
          out = key === "report" ? await speed.set({ reportBuildMs: ms }) : await speed.setTarget(key, ms);
        }
      }
      return out;
    },
    onSuccess: (v) => {
      if (v) qc.setQueryData(SPEED_SETTINGS_KEY, v);
      setTyped({});
      void qc.invalidateQueries({ queryKey: ["speed-report"] });
    },
  });
  if (!q.data) return null;
  const s = q.data;
  return (
    <Card title="Speed targets">
      <p className="mb-3 text-xs text-muted">
        Goals until measured (approved 3 Dec 2026). On <Link href="/reports/speed" className="font-semibold text-primary-ink">Reports &gt; Speed</Link> each
        one is green when this week&apos;s slowest 5% is at or under its goal, red when it is over. Type milliseconds (300) or seconds (1.5 s).
      </p>
      <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        {SPEED_TARGETS.map((t) => {
          const row = s.targets.find((x) => x.key === t.key);
          if (!row) return null;
          return (
            <div key={t.key}>
              <Field label={`${t.label} (ms)`} inputMode="decimal" value={typed[t.key] ?? String(row.goal_ms)} onChange={(e) => setTyped({ ...typed, [t.key]: e.target.value })} />
              <p className="mt-0.5 text-[11px] text-muted">{t.how}. Now {formatMs(row.goal_ms)}.</p>
            </div>
          );
        })}
      </div>
      <div className="mt-4 grid gap-x-4 gap-y-2 border-t border-line pt-3 sm:grid-cols-2">
        <div>
          <Field label="Morning page and scorecard: slow above (ms)" inputMode="decimal" value={typed.report ?? String(s.report_build_ms)} onChange={(e) => setTyped({ ...typed, report: e.target.value })} />
          <p className="mt-0.5 text-[11px] text-muted">Slower than this (slowest 5% this week), Reports &gt; Speed shows &ldquo;Report totals: time to build&rdquo;.</p>
        </div>
        <div>
          <Field label="Catalogue purge alert after (minutes)" inputMode="numeric" value={typed.purge ?? String(s.purge_alert_minutes)} onChange={(e) => setTyped({ ...typed, purge: e.target.value })} />
          <p className="mt-0.5 text-[11px] text-muted">
            A changed product or category page still saved at Cloudflare after this long shows an alert. Without a Cloudflare API token in production&apos;s settings there is no purge:
            every saved page simply expires after 5 minutes.
          </p>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button disabled={!Object.keys(typed).length} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        {Object.keys(typed).length ? <Button variant="ghost" onClick={() => setTyped({})}>Cancel</Button> : null}
        {save.error ? <p className="text-xs text-danger-ink">{describeSpeedError(save.error)}</p> : null}
      </div>
      <SettingChanges setting="speed_targets" />
      <SettingChanges setting="speed_settings" className="mt-2" />
    </Card>
  );
}

/** On every Console page for admins: catalogue pages Cloudflare has not forgotten after the setting's minutes. */
export function CatalogPurgeBanner() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: ["catalog-purge-alert"], queryFn: speed.purgeAlert, enabled: admin, refetchInterval: 60_000, retry: 1 });
  const a = q.data;
  if (!admin || !a?.alert) return null;
  return (
    <p className="border-b border-danger bg-danger-tint px-4 py-1.5 text-xs text-danger-ink" role="alert">
      <b>Catalogue pages:</b> {a.late} changed {a.late === 1 ? "page has" : "pages have"} not been cleared at Cloudflare for {a.minutes} minutes or more
      {a.oldest_at ? <> (waiting since {fmtDate(a.oldest_at)})</> : null}; customers may still see the old description or photo until it expires (5 minutes).
      {a.last_error ? <> Last answer: {a.last_error}.</> : null} <Link href="/reports/speed#purge" className="font-semibold underline">Reports &gt; Speed</Link>
    </p>
  );
}
