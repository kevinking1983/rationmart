"use client";

// signals build (0181, review point 214): the three "must watch" signals on Reports > Speed, each with its trigger
// line. A crossed line opens an admin alert ("time to build this upgrade") at the daily check; nothing is built by
// itself, the owner decides. Plain measurements, no AI. Console 1 = Console 2.
import { SPEED_SIGNALS, formatMs, type ConsoleAlert, type SpeedSignalKey, type SpeedSignals } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { Tag } from "@/components/page-head";
import { Button, Card, Spinner, Table, fmtDate } from "@/components/ui";
import { describeError, speed } from "@/lib/api";

const n = (x: number | null | undefined) => (x === null || x === undefined ? "–" : x.toLocaleString("en-IN"));

function State({ enough, crossed }: { enough: boolean; crossed: boolean }) {
  if (crossed) return <Tag tone="danger">Time to build this upgrade</Tag>;
  if (!enough) return <Tag tone="grey">Too little data to judge yet</Tag>;
  return <Tag tone="mint">Under the line</Tag>;
}

/** One row per signal: what is measured, this week's figure, its trigger line, the state and the open alert. */
function rows(s: SpeedSignals): { key: SpeedSignalKey; figure: string; line: string; detail: string; enough: boolean; crossed: boolean }[] {
  const r = s.repeat_searches;
  const p = s.place_order_share;
  const t = s.report_totals;
  const slowest = t.pages.reduce<number | null>((m, x) => (x.p95_ms !== null && (m === null || x.p95_ms > m) ? x.p95_ms : m), null);
  return [
    {
      key: "report_totals",
      figure: `Slowest 5%: ${formatMs(slowest)}`,
      line: `Over ${formatMs(t.line_ms)}`,
      detail: t.pages.map((x) => `${x.page === "morning" ? "Morning page" : "Store scorecard"} ${formatMs(x.p95_ms)} (${n(x.samples)} opened)`).join(" · "),
      enough: t.enough,
      crossed: t.crossed,
    },
    {
      key: "repeat_searches",
      figure: r.pct === null ? "–" : `${r.pct}% repeated`,
      line: `${r.line_pct}% or more, with ${n(r.min_samples)} searches at least`,
      detail: `${n(r.repeats)} of ${n(r.searches)} searches had the same words at the same store as one less than a minute before.`,
      enough: r.enough,
      crossed: r.crossed,
    },
    {
      key: "place_order_share",
      figure: p.pct === null ? "–" : `${p.pct}% of checkout`,
      line: `${p.line_pct}% or more, with ${n(p.min_samples)} timings of each at least`,
      detail: `Place-order's middle answer ${formatMs(p.place_order_ms)} (${n(p.place_order_samples)} orders) against checkout to payment's middle ${formatMs(p.checkout_ms)} (${n(p.checkout_samples)} timings).`,
      enough: p.enough,
      crossed: p.crossed,
    },
  ];
}

export function SpeedSignalsCard() {
  const q = useQuery({ queryKey: ["speed-signals"], queryFn: speed.signals, refetchInterval: 5 * 60_000 });
  const s = q.data;
  return (
    <Card id="signals" title="Signals: when to build the next upgrade"
      sub="Three things to watch, each against its trigger line, for this India week. When one crosses its line, admins get an alert at the daily check (23:41). Nothing is built by itself: the owner decides."
      actions={<Link href="/settings#speed-targets" className="text-sm font-bold text-primary-ink hover:underline">Lines in Settings ›</Link>}>
      {q.error ? <p className="text-sm text-danger-ink">{describeError(q.error)}</p> : null}
      {q.isLoading ? <Spinner /> : s ? (
        <Table head={["Signal", "This week", "Trigger line", "", "Alert"]}>
          {rows(s).map((x) => {
            const meta = SPEED_SIGNALS.find((m) => m.key === x.key);
            const alert = s.alerts.find((a) => a.signal === x.key);
            return (
              <tr key={x.key} className="align-top">
                <td className="px-3 py-2">
                  <b>{meta?.title ?? x.key}</b> <span className="text-xs text-muted">({meta?.point})</span>
                  <span className="block text-xs text-muted">Upgrade: {meta?.upgrade}</span>
                  <span className="block text-xs text-muted">{x.detail}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-2 font-bold">{x.figure}</td>
                <td className="px-3 py-2 text-xs">{x.line}</td>
                <td className="px-3 py-2"><State enough={x.enough} crossed={x.crossed} /></td>
                <td className="px-3 py-2 text-xs">
                  {alert ? (
                    <>
                      <Tag tone="danger">Open</Tag>
                      <span className="block text-muted">Since {fmtDate(alert.opened_at)}{alert.seen_at ? ` · seen ${fmtDate(alert.seen_at)}` : ""}</span>
                    </>
                  ) : (
                    <span className="text-muted">None</span>
                  )}
                </td>
              </tr>
            );
          })}
        </Table>
      ) : null}
      <p className="mt-3 text-xs text-muted">
        Measured from what is already recorded (the searches, the place-order function&apos;s own timing, the checkout timings and the report pages&apos; times):
        nothing extra is stored. An alert closes by itself only when its signal is measured back under the line with enough data.
      </p>
    </Card>
  );
}

/** Dashboard > Alerts (admins): a signal crossed its trigger line. Seen marks it; it closes when the signal is back under the line. */
export function SpeedSignalAlerts({ alerts, onSeen, busy }: { alerts: ConsoleAlert[]; onSeen: (id: string) => void; busy: boolean }) {
  const mine = (alerts as (Omit<ConsoleAlert, "kind"> & { kind: string })[]).filter((a) => a.kind === "speed_signal");
  if (!mine.length) return null;
  return (
    <div>
      <p className="mb-1 text-xs text-muted">
        Speed signals over their trigger line: time to build the upgrade. Nothing is built by itself; the owner decides. Each closes once the signal is back under its line.{" "}
        <Link href="/reports/speed#signals" className="font-semibold text-primary-ink">Reports &gt; Speed</Link>
      </p>
      <ul className="divide-y divide-line-soft rounded-lg border border-danger/30 bg-danger-tint">
        {mine.map((a) => {
          const meta = SPEED_SIGNALS.find((m) => m.key === a.details.signal);
          const d = a.details as { pct?: number | null; line_pct?: number; line_ms?: number; pages?: { page: string; p95_ms: number | null; red: boolean }[] };
          const figure =
            a.details.signal === "report_totals"
              ? (d.pages ?? []).filter((p) => p.red).map((p) => `${p.page === "morning" ? "Morning page" : "Store scorecard"} ${formatMs(p.p95_ms)}`).join(", ") + ` (line ${formatMs(d.line_ms)})`
              : `${d.pct ?? "–"}% (line ${d.line_pct ?? "–"}%)`;
          return (
            <li key={a.id} className={`flex flex-wrap items-center gap-2 px-3 py-1.5 ${a.seen_at ? "opacity-60" : ""}`}>
              <span className="min-w-0 flex-1">
                <b>Time to build this upgrade: {meta?.upgrade ?? String(a.details.signal)}.</b> {meta?.title}: {figure}, since {fmtDate(a.opened_at)}.
              </span>
              {a.seen_at ? <span className="text-xs text-muted">seen</span> : <Button size="sm" variant="ghost" loading={busy} onClick={() => onSeen(a.id)}>Seen</Button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
