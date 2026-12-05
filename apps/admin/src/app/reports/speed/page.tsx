"use client";

import { SPEED_TARGETS, formatMs, speedTargetLabel, type SpeedReport, type SpeedTargetRow } from "@ration/api";
import { formatIndiaDay } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";

import { EmptyState, NotForRole, PageHead, Tag } from "@/components/page-head";
// signals build (0181): the three "must watch" signals with their trigger lines.
import { SpeedSignalsCard } from "@/components/speed-signals";
import { Button, Card, Spinner, Table, fmtDate } from "@/components/ui";
import { describeError, speed } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const REPORT_PAGE: Record<string, { label: string; href: string }> = {
  morning: { label: "Morning page", href: "/morning" },
  scorecard: { label: "Store scorecard", href: "/reports/scorecard" },
};
const weekDay = (iso: string) => formatIndiaDay(iso, { day: "numeric", month: "short" });

/** green, red, or no timings yet. */
function StatusTag({ row }: { row: Pick<SpeedTargetRow, "status" | "samples"> }) {
  if (!row.status) return <Tag tone="grey">No timings yet</Tag>;
  return row.status === "green" ? <Tag tone="mint">On target</Tag> : <Tag tone="danger">Over the goal</Tag>;
}

/** The last weeks' slowest 5%, oldest first, each against the goal (as text: no chart needed for eight numbers). */
function Trend({ row }: { row: SpeedTargetRow }) {
  if (!row.trend.some((w) => w.samples > 0)) return <span className="text-xs text-muted">–</span>;
  return (
    <ol className="flex flex-wrap gap-1" aria-label={`${speedTargetLabel(row.key)}: slowest 5% by week`}>
      {row.trend.map((w) => (
        <li key={w.week} title={`Week of ${weekDay(w.week)}: ${w.samples} timings`}
          className={`rounded-tag px-1.5 py-0.5 text-[11px] font-bold ${w.p95_ms === null ? "bg-sunken text-muted" : w.p95_ms <= row.goal_ms ? "bg-mint text-mint-ink" : "bg-danger-tint text-danger-ink"}`}>
          <span className="sr-only">{weekDay(w.week)}: </span>{formatMs(w.p95_ms)}
        </li>
      ))}
    </ol>
  );
}

function Targets({ r }: { r: SpeedReport }) {
  return (
    <Card title="The seven targets this week" sub={`Week from Monday ${weekDay(r.week)} (India time). The slowest 5% of the week's timings against each goal; the last eight weeks beside it, oldest first.`}>
      <Table head={["Target", "Goal", "Slowest 5%", "", "Timings", "Last 8 weeks"]}>
        {r.targets.map((t) => {
          const meta = SPEED_TARGETS.find((x) => x.key === t.key);
          return (
            <tr key={t.key} className="align-top">
              <td className="px-3 py-2">
                <b>{meta?.label ?? t.key}</b>
                {meta ? <span className="block text-xs text-muted">{meta.how}</span> : null}
                {t.app_p95_ms !== null || t.web_p95_ms !== null ? (
                  <span className="block text-xs text-muted">App {formatMs(t.app_p95_ms)} · Website {formatMs(t.web_p95_ms)}</span>
                ) : null}
              </td>
              <td className="whitespace-nowrap px-3 py-2">{formatMs(t.goal_ms)}</td>
              <td className="whitespace-nowrap px-3 py-2 font-bold">{formatMs(t.p95_ms)}</td>
              <td className="px-3 py-2"><StatusTag row={t} /></td>
              <td className="px-3 py-2">{t.samples.toLocaleString("en-IN")}</td>
              <td className="px-3 py-2"><Trend row={t} /></td>
            </tr>
          );
        })}
      </Table>
      <p className="mt-3 text-xs text-muted">
        Screens are timed on customers&apos; phones and browsers (only the time, the screen, the app version and the network type; nothing personal). The server is
        the edge functions&apos; own time for the answers customers wait for (placing and cancelling an order, payment options and paying, the delivery time, logging in,
        morning and dues payments, the area waitlist); background jobs, the payment gateways&apos; calls, the AI, What-if and the Console&apos;s own functions are left out. Lab numbers on a slowed-down phone come from CI&apos;s timing pass (its &ldquo;speed-timings&rdquo; file).
      </p>
    </Card>
  );
}

function ReportPages({ r }: { r: SpeedReport }) {
  return (
    <Card title="Report pages" sub={`How long the morning page and the store scorecard take to show their figures this week (slowest 5%). Over ${formatMs(r.report_build_ms)}: time to build report totals.`}>
      <Table head={["Page", "Slowest 5%", "Times opened", ""]}>
        {r.reports.map((p) => (
          <tr key={p.page}>
            <td className="px-3 py-2"><Link href={REPORT_PAGE[p.page]?.href ?? "/"} className="font-bold text-primary-ink hover:underline">{REPORT_PAGE[p.page]?.label ?? p.page}</Link></td>
            <td className="px-3 py-2 font-bold">{formatMs(p.p95_ms)}</td>
            <td className="px-3 py-2">{p.samples}</td>
            <td className="px-3 py-2">{p.red ? <Tag tone="danger">Report totals: time to build</Tag> : p.samples ? <Tag tone="mint">Quick enough</Tag> : <Tag tone="grey">Not opened this week</Tag>}</td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

function SlowQueries({ r }: { r: SpeedReport }) {
  const qc = useQueryClient();
  const take = useMutation({ mutationFn: speed.takeSlowQueries, onSuccess: () => void qc.invalidateQueries({ queryKey: ["speed-report"] }) });
  const q = r.slow_queries;
  return (
    <Card id="slow-questions" title="Slowest database questions"
      sub={q.week ? `${q.taken_at ? `Taken ${fmtDate(q.taken_at)}, ` : ""}for the week from ${weekDay(q.week)}: the ten with the highest average time per call. Fixed one by one.` : "Taken every Monday morning for the week before."}
      actions={<Button variant="secondary" size="sm" loading={take.isPending} onClick={() => take.mutate()}>Take the list now</Button>}>
      {take.error ? <p className="mb-2 text-xs text-danger-ink">{describeError(take.error)}</p> : null}
      {q.available === false ? (
        <EmptyState compact title="The database's question statistics are not switched on here." hint={`${q.note ?? ""}. Production's database (Supabase's image) has them; the list fills by itself once they are on.`} />
      ) : !q.rows.length ? (
        <EmptyState compact title="No list yet." hint="The first list comes next Monday morning, or take one now for this week so far." />
      ) : (
        <Table head={["#", "Average", "Calls", "Total", "Question"]}>
          {q.rows.map((x) => (
            <tr key={x.rank} className="align-top">
              <td className="px-3 py-2">{x.rank}</td>
              <td className="whitespace-nowrap px-3 py-2 font-bold">{formatMs(Number(x.mean_ms))}</td>
              <td className="px-3 py-2">{Number(x.calls).toLocaleString("en-IN")}</td>
              <td className="whitespace-nowrap px-3 py-2">{formatMs(Number(x.total_ms))}</td>
              <td className="px-3 py-2"><code className="line-clamp-3 break-all text-[11px] leading-snug" title={x.query}>{x.query}</code></td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

function Purge({ r }: { r: SpeedReport }) {
  const p = r.purge;
  return (
    <Card id="purge" title="Catalogue pages at Cloudflare"
      sub="Product and category pages are kept at Cloudflare for 5 minutes with only their description; price, offers, stock, pack size, the veg mark and the delivery time are always live.">
      {p.alert ? <p className="mb-3 rounded-card bg-danger-tint px-3 py-2 text-sm text-danger-ink" role="alert">{p.late} changed {p.late === 1 ? "page has" : "pages have"} waited {p.minutes} minutes or more to be cleared.{p.last_error ? ` Last answer: ${p.last_error}.` : ""}</p> : null}
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div className="flex justify-between gap-2"><dt className="text-muted">Cloudflare API token</dt><dd className="font-bold">{p.token_seen_at ? `In use (last seen ${fmtDate(p.token_seen_at)})` : "Not set: pages refresh when they expire"}</dd></div>
        <div className="flex justify-between gap-2"><dt className="text-muted">Waiting to be cleared</dt><dd className="font-bold">{p.waiting}{p.oldest_at ? ` (since ${fmtDate(p.oldest_at)})` : ""}</dd></div>
        <div className="flex justify-between gap-2"><dt className="text-muted">Cleared in the last 7 days</dt><dd className="font-bold">{p.done_week}</dd></div>
        <div className="flex justify-between gap-2"><dt className="text-muted">Last cleared</dt><dd className="font-bold">{p.last_ok_at ? fmtDate(p.last_ok_at) : "–"}</dd></div>
      </dl>
      {!p.token_seen_at ? (
        <p className="mt-3 text-xs text-muted">Without a token a change to a description or photo shows within about 6 minutes. The owner&apos;s steps to add one: infra/production/README.md, &ldquo;Cloudflare settings&rdquo;, step 8.</p>
      ) : null}
    </Card>
  );
}

/**
 * Reports > Speed (speed build, 0152; review points 18, 19 and 23's signal): each of the seven targets with
 * this week's slowest 5%, green or red, and its trend; the three signals with their trigger lines (signals build,
 * 0181, point 214); the report pages' times; the week's slowest
 * database questions; the catalogue purge queue. Plain measurements, no AI. Console 1 = Console 2.
 */
export default function SpeedPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const rep = useQuery({ queryKey: ["speed-report"], queryFn: () => speed.report(8), enabled: adminUser, refetchInterval: 5 * 60_000 });
  if (!adminUser) return <NotForRole crumbs={["Reports"]} title="Speed" />;
  const r = rep.data;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Reports"]} title="Speed" sub="How fast customers' screens and the server answer, against the seven targets."
        actions={<Link href="/settings#speed-targets" className="text-sm font-bold text-primary-ink hover:underline">Targets in Settings ›</Link>} />
      {rep.error ? <p className="text-sm text-danger-ink">{describeError(rep.error)}</p> : null}
      {rep.isLoading ? <Spinner /> : r ? (
        <>
          <Targets r={r} />
          <SpeedSignalsCard />
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <ReportPages r={r} />
            <Purge r={r} />
          </div>
          <SlowQueries r={r} />
        </>
      ) : null}
    </div>
  );
}
