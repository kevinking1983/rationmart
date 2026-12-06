"use client";

import { SPEED_TARGETS, describeSpeedError, formatMs, parseGoalMs, type ConsoleAlert, type SpeedSettings, type SpeedTargetKey } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { speed } from "@/lib/api";

import { SettingChanges } from "./setting-changes";
import { Button, Card, Field, fmtDate } from "./ui";

// speed build (0152): Settings > Speed targets (the owner's seven goals, review point 18; values the
// team changes, never numbers in the code) and the catalogue purge alert (Dashboard > Alerts since the leftovers build). Built
// once here, so Console 2 has both too.

export const SPEED_SETTINGS_KEY = ["speed-settings"] as const;

/** Settings > Speed targets: the seven goals, the report pages' limit and the purge alert's wait. */
export function SpeedTargetsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: SPEED_SETTINGS_KEY, queryFn: speed.settings });
  // signals build (0181): + the two trigger lines and the fewest samples.
  type TypedKey = SpeedTargetKey | "report" | "purge" | "repeat" | "share" | "samples";
  const [typed, setTyped] = useState<Partial<Record<TypedKey, string>>>({});
  const save = useMutation({
    mutationFn: async () => {
      let out: SpeedSettings | null = null;
      for (const [key, text] of Object.entries(typed) as [TypedKey, string][]) {
        if (key === "repeat" || key === "share" || key === "samples") {
          const n = Number(text.trim().replace(/[%,]/g, ""));
          if (!Number.isInteger(n)) throw new Error("BAD_VALUE");
          out = await speed.setSignals(key === "repeat" ? { repeatSearchPct: n } : key === "share" ? { placeOrderSharePct: n } : { signalMinSamples: n });
        } else if (key === "purge") {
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
      void qc.invalidateQueries({ queryKey: ["speed-signals"] });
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
      {/* signals build (0181, point 214): the signals' trigger lines (Reports > Speed, Signals). */}
      <div className="mt-4 grid gap-x-4 gap-y-2 border-t border-line pt-3 sm:grid-cols-3">
        <div>
          <Field label="Repeated searches: line (%)" inputMode="numeric" value={typed.repeat ?? String(s.repeat_search_pct)} onChange={(e) => setTyped({ ...typed, repeat: e.target.value })} />
          <p className="mt-0.5 text-[11px] text-muted">The same words at the same store within a minute, as a share of the week&apos;s searches. At or above it: time to merge them (point 27).</p>
        </div>
        <div>
          <Field label="Place-order's share of checkout: line (%)" inputMode="numeric" value={typed.share ?? String(s.place_order_share_pct)} onChange={(e) => setTyped({ ...typed, share: e.target.value })} />
          <p className="mt-0.5 text-[11px] text-muted">Place-order&apos;s middle time against checkout to payment&apos;s. At or above it: time for fewer trips inside place-order (point 26 B).</p>
        </div>
        <div>
          <Field label="Fewest samples before a signal counts" inputMode="numeric" value={typed.samples ?? String(s.signal_min_samples)} onChange={(e) => setTyped({ ...typed, samples: e.target.value })} />
          <p className="mt-0.5 text-[11px] text-muted">Searches in the week, and timings of each kind, below this: too little to judge, no alert.</p>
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

/**
 * Dashboard > Alerts (admins): catalogue pages Cloudflare has not forgotten after the setting's minutes. leftovers
 * build (0185): one of the Console's alerts (kind catalog_purge, opened and closed by run_catalog_purge), no
 * longer a banner of its own on every page. Seen marks it; it closes once the pages are cleared.
 */
export function CatalogPurgeAlerts({ alerts, onSeen, busy }: { alerts: ConsoleAlert[]; onSeen: (id: string) => void; busy: boolean }) {
  const mine = (alerts as (Omit<ConsoleAlert, "kind"> & { kind: string })[]).filter((a) => a.kind === "catalog_purge");
  if (!mine.length) return null;
  return (
    <ul className="divide-y divide-line-soft rounded-lg border border-danger/30 bg-danger-tint">
      {mine.map((a) => {
        const d = a.details as { late?: number; minutes?: number; oldest_at?: string | null; last_error?: string | null };
        const late = d.late ?? 0;
        return (
          <li key={a.id} className={`flex flex-wrap items-center gap-2 px-3 py-1.5 ${a.seen_at ? "opacity-60" : ""}`}>
            <span className="min-w-0 flex-1">
              <b>Catalogue pages:</b> {late} changed {late === 1 ? "page has" : "pages have"} not been cleared at Cloudflare for {d.minutes ?? "–"} minutes or more
              {d.oldest_at ? <> (waiting since {fmtDate(d.oldest_at)})</> : null}; customers may still see the old description or photo until it expires (5 minutes).
              {d.last_error ? <> Last answer: {d.last_error}.</> : null} <Link href="/reports/speed#purge" className="font-semibold text-primary-ink">Reports &gt; Speed</Link>
            </span>
            {a.seen_at ? <span className="text-xs text-muted">seen</span> : <Button size="sm" variant="ghost" loading={busy} onClick={() => onSeen(a.id)}>Seen</Button>}
          </li>
        );
      })}
    </ul>
  );
}
