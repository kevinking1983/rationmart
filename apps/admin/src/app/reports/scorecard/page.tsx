"use client";

import { SCORECARD_MEASURES, formatMeasure, targetLine, type ScorecardStatus, type ScorecardStore, type ScorecardTarget, timedConsoleLoad } from "@ration/api";
// b2bbill build (0155): the B2B shops' section.
import { B2B_SCORECARD_MEASURES, type ScorecardShop, type ScorecardTargetKey } from "@ration/api";
import { formatIndiaDay } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Definitions } from "@/components/definitions";
import { EmptyState, NotForRole, PageHead, Toolbar } from "@/components/page-head";
import { Card, Select, Spinner } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { admin, describeError, qk, reportsNext, speed } from "@/lib/api";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";

/**
 * Reports > Store scorecard (reports build, 0142; review point 8): one card per RATION location for
 * the last whole weeks, side by side: seven measures, each with its 8-week line and last week's figure,
 * green, amber or red against the targets set in Settings. Plain figures, no AI. Admins only;
 * Console 2 shows the same page with its real-figures filter.
 *
 * b2bbill build (0155): a "B2B shops" section with each shop's five measures (confirm time, fill rate,
 * on time in receiving hours, standing orders that came, cancelled by the shop), targets in Settings
 * (the B2B rows), and the Stores choice "All stores and B2B shops, side by side" or one shop.
 */
export default function ScorecardPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [weeks, setWeeks] = useState(8);
  const [storeId, setStoreId] = useState("");
  useUrlFilters({ store: setStoreId });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  const source = useStatsSource();
  const rep = useQuery({
    queryKey: ["store-scorecard", weeks, storeId, source?.key ?? ""],
    // speed build (0152): how long the figures take to show (Reports > Speed; over 2 s: "Report totals: time to build").
    queryFn: timedConsoleLoad((ms) => speed.logConsole("scorecard", ms), () => (source ? source.load("scorecard", { weeks, storeId: storeId || null }) : reportsNext.scorecard(weeks, storeId || null))),
    enabled: adminUser,
  });
  if (!adminUser) return <NotForRole crumbs={["Reports"]} title="Store scorecard" />;
  const r = rep.data;
  const ours = (stores.data ?? []).filter((s) => s.kind === "dark_store" || s.kind === "godown");
  const shops = (stores.data ?? []).filter((s) => s.kind === "retailer");
  const shopRows = r?.shops ?? [];

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Reports"]} title="Store scorecard" sub="One card per store for the last weeks, side by side. Plain figures (no AI); India weeks, Monday to Sunday." />
      <Toolbar card right={<><ExtensionStatsFilter report="scorecard" /><Link href="/settings#scorecard-targets" className="text-sm font-bold text-primary-ink hover:underline">Targets in Settings ›</Link></>}>
        <div className="w-52">
          <Select label="Weeks" value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
            {[4, 8, 12, 26].map((w) => <option key={w} value={w}>Last {w} weeks{r && w === weeks ? ` (to ${formatIndiaDay(r.to, { weekday: "short", day: "numeric", month: "short" })})` : ""}</option>)}
          </Select>
        </div>
        <div className="w-64">
          <Select label="Stores" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
            <option value="">All stores and B2B shops, side by side</option>
            <optgroup label="Stores">{ours.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</optgroup>
            {shops.length ? <optgroup label="B2B shops">{shops.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</optgroup> : null}
          </Select>
        </div>
      </Toolbar>
      <p className="text-xs text-muted">Green, amber or red against the targets you set; amber is close to the target (up to a limit set with it).</p>
      {rep.error ? <p className="text-sm text-danger-ink">{describeError(rep.error)}</p> : null}
      {!r ? <Spinner /> : r.stores.length || shopRows.length ? (
        <>
          {r.stores.length ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {r.stores.map((s) => <StoreCard key={s.store_id} s={s} targets={r.targets} lists={r.lists} />)}
            </div>
          ) : null}
          {shopRows.length ? (
            <section aria-labelledby="scorecard-b2b" className="space-y-2">
              <h2 id="scorecard-b2b" className="text-base font-black">B2B shops</h2>
              <p className="text-xs text-muted">The shops&apos; Business orders: how fast they answer, what comes as ordered, on time inside the receiving hours, standing orders and their own cancellations.</p>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {shopRows.map((s) => <ShopCard key={s.store_id} s={s} targets={r.targets} />)}
              </div>
            </section>
          ) : null}
          <p className="text-xs text-muted">
            Each line: the weeks shown, oldest on the left; the dashed line is the target; the number is last week.
            {r.lists ? " With Console 2's filter on, cash differences show no figure: cash handed over cannot be split by order." : ""}
          </p>
          <Definitions keys={[
            "scorecard_packing", "morning_on_time", "scorecard_fill", "scorecard_checks", "scorecard_wastage", "scorecard_cash", "scorecard_busy",
            ...(shopRows.length ? ["scorecard_b2b_confirm", "scorecard_b2b_fill", "scorecard_b2b_on_time", "scorecard_b2b_standing", "scorecard_b2b_cancelled"] : []),
          ]} />
        </>
      ) : <EmptyState title="No dark stores, godowns or B2B shops yet." hint="The scorecard shows RATION's own locations and the B2B shops." />}
    </div>
  );
}

const STATUS_WORD: Record<ScorecardStatus, string> = { green: "on target", amber: "close to the target", red: "off target" };
const STATUS_DOT: Record<ScorecardStatus, string> = { green: "bg-primary", amber: "bg-gold", red: "bg-danger" };

function Dot({ status }: { status: ScorecardStatus | null }) {
  if (!status) return <span className="inline-block h-2.5 w-2.5 rounded-full border border-line" title="No figure" />;
  return <span className={`inline-block h-2.5 w-2.5 rounded-full ${STATUS_DOT[status]}`} title={STATUS_WORD[status]}><span className="sr-only">{STATUS_WORD[status]}</span></span>;
}

function StoreCard({ s, targets, lists }: { s: ScorecardStore; targets: ScorecardTarget[]; lists: boolean }) {
  return (
    <Card
      title={s.name}
      actions={
        <span className="flex items-center gap-2 text-xs font-bold text-muted" aria-label={`${s.counts.green} on target, ${s.counts.amber} close, ${s.counts.red} off target`}>
          <span className="flex items-center gap-1"><Dot status="green" />{s.counts.green}</span>
          <span className="flex items-center gap-1"><Dot status="amber" />{s.counts.amber}</span>
          <span className="flex items-center gap-1"><Dot status="red" />{s.counts.red}</span>
        </span>
      }
    >
      <ul className="divide-y divide-line-soft">
        {SCORECARD_MEASURES.map((m) => {
          const t = targets.find((x) => x.key === m.key);
          const last = s.last?.[m.key];
          const values = s.weeks.map((w) => w[m.key] as number | null);
          return (
            <li key={m.key} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">{m.label}</p>
                <p className="text-[11px] text-muted">{m.what}{t ? ` · ${targetLine(t)}` : ""}</p>
              </div>
              <Spark measure={m.key} label={m.label} values={values} weeks={s.weeks.map((w) => w.week_start)} target={t?.target ?? null} />
              <div className="flex w-20 items-center justify-end gap-1.5 text-right">
                <span className="text-sm font-black">{m.key === "cash_diff" && lists ? "—" : formatMeasure(m.key, last?.value ?? null)}</span>
                <Dot status={last?.status ?? null} />
              </div>
            </li>
          );
        })}
      </ul>
      <Link href={`/stores/log?store=${s.store_id}`} className="mt-2 inline-block text-xs font-bold text-primary-ink hover:underline">This store&apos;s orders and log ›</Link>
    </Card>
  );
}

/** b2bbill build (0155): a B2B shop's card, the same shape as a store's. */
function ShopCard({ s, targets }: { s: ScorecardShop; targets: ScorecardTarget[] }) {
  const placed = s.weeks.reduce((x, w) => x + w.orders, 0);
  return (
    <Card
      title={s.name}
      sub={`${s.delivery_mode === "ration" ? "We deliver" : "Delivers itself"} · ${placed} Business order${placed === 1 ? "" : "s"} in these weeks`}
      actions={
        <span className="flex items-center gap-2 text-xs font-bold text-muted" aria-label={`${s.counts.green} on target, ${s.counts.amber} close, ${s.counts.red} off target`}>
          <span className="flex items-center gap-1"><Dot status="green" />{s.counts.green}</span>
          <span className="flex items-center gap-1"><Dot status="amber" />{s.counts.amber}</span>
          <span className="flex items-center gap-1"><Dot status="red" />{s.counts.red}</span>
        </span>
      }
    >
      <ul className="divide-y divide-line-soft">
        {B2B_SCORECARD_MEASURES.map((m) => {
          const t = targets.find((x) => x.key === m.key);
          const last = s.last?.[m.key];
          const values = s.weeks.map((w) => w[m.key]);
          return (
            <li key={m.key} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">{m.label}</p>
                <p className="text-[11px] text-muted">{m.what}{t ? ` · ${targetLine(t)}` : ""}</p>
              </div>
              <Spark measure={m.key} label={m.label} values={values} weeks={s.weeks.map((w) => w.week_start)} target={t?.target ?? null} />
              <div className="flex w-20 items-center justify-end gap-1.5 text-right">
                <span className="text-sm font-black">{formatMeasure(m.key, last?.value ?? null)}</span>
                <Dot status={last?.status ?? null} />
              </div>
            </li>
          );
        })}
      </ul>
      <Link href={`/orders/history?store=${s.store_id}&view=b2b`} className="mt-2 inline-block text-xs font-bold text-primary-ink hover:underline">This shop&apos;s orders and log ›</Link>
    </Card>
  );
}

/** A measure's weeks as a small line (one series, the target dashed); each point says its week and figure on hover. */
function Spark({ measure, label, values, weeks, target }: { measure: ScorecardTargetKey; label: string; values: (number | null)[]; weeks: string[]; target: number | null }) {
  const W = 96;
  const H = 30;
  const pad = 4;
  const known = values.filter((v): v is number => v !== null);
  if (!known.length) return <span className="w-24 text-center text-[11px] text-muted">no figures</span>;
  const all = target !== null ? [...known, target] : known;
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const span = hi - lo || 1;
  const x = (i: number) => pad + (values.length > 1 ? (i * (W - 2 * pad)) / (values.length - 1) : (W - 2 * pad) / 2);
  const y = (v: number) => H - pad - ((v - lo) * (H - 2 * pad)) / span;
  const points = values.map((v, i) => (v === null ? null : [x(i), y(v)] as const));
  const path = points.reduce((d, p, i) => (p ? `${d}${d && points[i - 1] ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)} ` : d), "");
  const summary = `${label}, ${values.length} weeks: ${values.map((v) => formatMeasure(measure, v)).join(", ")}`;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary} className="shrink-0 overflow-visible">
      {target !== null ? <line x1={pad} x2={W - pad} y1={y(target)} y2={y(target)} className="stroke-muted" strokeWidth={1} strokeDasharray="3 3" /> : null}
      <path d={path} fill="none" className="stroke-primary-ink" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) =>
        p ? (
          <g key={weeks[i]}>
            <circle cx={p[0]} cy={p[1]} r={i === values.length - 1 ? 3 : 0} className="fill-primary-ink" />
            {/* A hit area bigger than the mark, with the week and its figure. */}
            <circle cx={p[0]} cy={p[1]} r={7} fill="transparent">
              <title>{`Week of ${formatIndiaDay(weeks[i], { day: "numeric", month: "short" })}: ${formatMeasure(measure, values[i])}`}</title>
            </circle>
          </g>
        ) : null,
      )}
    </svg>
  );
}
