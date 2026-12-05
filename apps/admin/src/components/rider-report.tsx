"use client";

import {
  createOpsReportsApi,
  describeOpsReportsError,
  lastWeeks,
  shortDay,
  thisIndiaMonday,
  type OnlineLog,
  type OpsReportRules,
  type RiderScorecard,
} from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { EmptyState, NotForRole, PageHead, Toolbar } from "@/components/page-head";
import { SettingChanges } from "@/components/setting-changes";
import { Button, Card, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { describeError } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

// opsreports build (0179, review point 143): Reports > Rider scorecard. Admins only; plain figures, no AI.
// It never blocks, fines or ranks a rider by itself (riders are listed by name) and riders do not see it.
// (1) Per rider for a chosen India week: offers sent and missed, minutes waiting at the store ("Picked up"
// tap minus "reached the store", which the server notes from the location the app already sends), deliveries,
// on time, average rating, and deliveries picked up without the rider's tap. (2) The online log per dark
// store, hour by hour: riders online against the orders that came in. Console 2 shows the same page with its
// real-figures filter (orders follow it; riders online belong to no order).
// Also the settings card (Settings > Orders and delivery, Riders > Delivery rules): bag size and store distance.

const api = createOpsReportsApi(supabase);
const err = (e: unknown) => describeOpsReportsError(e) ?? describeError(e);
const istToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const pct = (n: number, of: number) => (of ? `${Math.round((n * 100) / of)}%` : "–");
const hourText = (h: number) => {
  const f = (x: number) => `${x % 12 === 0 ? 12 : x % 12} ${x % 24 < 12 ? "am" : "pm"}`;
  return `${f(h)} – ${f(h + 1)}`;
};

export function RiderReportPage() {
  const admin = isAdmin(useAuth((s) => s.profile));
  if (!admin) return <NotForRole crumbs={["Reports"]} title="Rider scorecard" />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Reports"]} title="Rider scorecard"
        sub={<>Plain figures for admins (no AI). It never blocks, fines or ranks a rider by itself, and riders do not see it. &ldquo;Reached the store&rdquo; is noted by the server when the
          location the delivery app already sends comes near the store (the distance is in <Link href="/settings#ops-report-rules" className="font-semibold text-primary-ink">Settings</Link>);
          it never replaces the rider&apos;s &ldquo;Picked up from store&rdquo; tap.</>} />
      <ScorecardCard />
      <OnlineLogCard />
    </div>
  );
}

function ScorecardCard() {
  const thisMonday = thisIndiaMonday();
  const [week, setWeek] = useState(thisMonday);
  const source = useStatsSource();
  const q = useQuery({
    queryKey: ["rider-scorecard", week, source?.key ?? ""],
    queryFn: () => (source ? source.load("riderScorecard", { week }) : api.riderScorecard(week)),
  });
  const r = q.data;
  return (
    <Card title="Per rider" sub="India weeks, Monday to Sunday. Riders listed by name.">
      <div className="space-y-3">
        <Toolbar right={<ExtensionStatsFilter report="riderScorecard" />}>
          <div className="w-60">
            <Select label="Week" value={week} onChange={(e) => setWeek(e.target.value)}>
              {lastWeeks(thisMonday, 12).map((w, i) => <option key={w} value={w}>{i === 0 ? `This week (from ${shortDay(w)})` : `Week of ${shortDay(w)}`}</option>)}
            </Select>
          </div>
        </Toolbar>
        {q.error ? <p className="text-sm text-danger-ink">{err(q.error)}</p> : !r ? <Spinner /> : r.riders.length ? <ScorecardTable r={r} /> : (
          <EmptyState compact title="No offers or deliveries this week" hint="Riders show here once they get an offer or deliver an order in the week." />
        )}
      </div>
    </Card>
  );
}

function ScorecardTable({ r }: { r: RiderScorecard }) {
  const noTap = r.riders.flatMap((x) => x.no_tap.map((o) => ({ ...o, rider: x.name })));
  const t = r.totals;
  return (
    <>
      <Table head={["Rider", "Offers sent", "Missed", "Waiting at the store", "Deliveries", "On time", "Rating"]}>
        {r.riders.map((x) => (
          <tr key={x.rider_id} className="border-b border-line-soft last:border-0">
            <td className="px-2 py-2 font-semibold"><Link href={`/people/${x.rider_id}`} className="hover:underline">{x.name}</Link></td>
            <td className="px-2 py-2">{x.offers_sent}</td>
            <td className="px-2 py-2">{x.offers_missed}</td>
            <td className="px-2 py-2">{x.waits ? <>{x.wait_avg_min} min on average <span className="text-xs text-muted">({x.waits} {x.waits === 1 ? "pickup" : "pickups"}, {x.wait_total_min} min)</span></> : <span className="text-muted">–</span>}</td>
            <td className="px-2 py-2">{x.deliveries}</td>
            <td className="px-2 py-2">{x.timed ? <>{x.on_time} of {x.timed} <span className="text-xs text-muted">({pct(x.on_time, x.timed)})</span></> : "–"}</td>
            <td className="px-2 py-2">{x.ratings ? <>{Number(x.rating).toFixed(1)} <span className="text-xs text-muted">({x.ratings})</span></> : "–"}</td>
          </tr>
        ))}
        <tr className="border-t-2 border-line font-bold">
          <td className="px-2 py-2">All {t.riders} riders</td>
          <td className="px-2 py-2">{t.offers_sent}</td>
          <td className="px-2 py-2">{t.offers_missed}</td>
          <td className="px-2 py-2">{t.waits ? `${Math.round((Number(t.wait_total_min) / t.waits) * 10) / 10} min on average` : "–"}</td>
          <td className="px-2 py-2">{t.deliveries}</td>
          <td className="px-2 py-2">{t.timed ? `${t.on_time} of ${t.timed} (${pct(t.on_time, t.timed)})` : "–"}</td>
          <td className="px-2 py-2" />
        </tr>
      </Table>
      <p className="text-xs text-muted">
        Missed: the offer&apos;s time ran out before the rider accepted. Waiting at the store: from &ldquo;reached the store&rdquo; (within {r.reach_m} m) to the rider&apos;s own
        &ldquo;Picked up&rdquo; tap, for the week&apos;s deliveries that have both; leaving before the pickup starts it again. On time: delivered by the promised time or the slot&apos;s end.
      </p>
      {noTap.length ? (
        <div role="status" className="rounded-card border border-danger/30 bg-danger-tint px-3 py-2 text-sm text-danger-ink">
          <p className="font-bold">Picked up without the rider&apos;s tap ({noTap.length})</p>
          <p className="text-xs">The &ldquo;Picked up from store&rdquo; tap is required. These deliveries were marked picked up another way; their waiting is not counted.</p>
          <ul className="mt-1 list-disc pl-5">
            {noTap.map((o) => <li key={o.order_id}><Link href={`/orders/${o.order_id}`} className="font-semibold hover:underline">#{o.order_number}</Link> · {o.rider}</li>)}
          </ul>
        </div>
      ) : null}
    </>
  );
}

function OnlineLogCard() {
  const [day, setDay] = useState(istToday());
  const [storeId, setStoreId] = useState<string | null>(null);
  const source = useStatsSource();
  const q = useQuery({
    queryKey: ["online-log", day, storeId, source?.key ?? ""],
    queryFn: () => (source ? source.load("onlineLog", { day, storeId }) : api.onlineLog(day, storeId)),
  });
  const v = q.data;
  return (
    <Card title="Online log" sub="One dark store, one India day, hour by hour: the riders who could take its orders online, against the orders that came in.">
      <div className="space-y-3">
        <Toolbar right={<ExtensionStatsFilter report="onlineLog" />}>
          <div className="w-48"><Field label="Day" type="date" value={day} max={istToday()} onChange={(e) => setDay(e.target.value || istToday())} /></div>
          {v && v.stores.length > 1 ? (
            <div className="w-60">
              <Select label="Dark store" value={v.store?.id ?? ""} onChange={(e) => setStoreId(e.target.value)}>
                {v.stores.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
              </Select>
            </div>
          ) : null}
        </Toolbar>
        {q.error ? <p className="text-sm text-danger-ink">{err(q.error)}</p> : !v ? <Spinner /> : !v.store ? <EmptyState compact title="No dark store yet" /> : <OnlineTable v={v} />}
      </div>
    </Card>
  );
}

function OnlineTable({ v }: { v: OnlineLog }) {
  const most = Math.max(1, ...v.hours.map((h) => Math.max(h.orders, h.riders ?? 0)));
  return (
    <>
      <Table head={["Hour", "Riders online", "On average", "Orders in", ""]}>
        {v.hours.map((h) => (
          <tr key={h.hour} className={`border-b border-line-soft last:border-0 ${h.future ? "text-muted" : ""}`}>
            <td className="px-2 py-1.5 whitespace-nowrap">{hourText(h.hour)}</td>
            <td className="px-2 py-1.5 font-semibold">{h.riders ?? "–"}</td>
            <td className="px-2 py-1.5">{h.avg_online ?? "–"}</td>
            <td className="px-2 py-1.5 font-semibold">{h.orders}</td>
            <td className="w-1/3 px-2 py-1.5" aria-hidden>
              <div className="h-1.5 rounded bg-primary" style={{ width: `${((h.riders ?? 0) / most) * 100}%` }} />
              <div className="mt-0.5 h-1.5 rounded bg-gold" style={{ width: `${(h.orders / most) * 100}%` }} />
            </td>
          </tr>
        ))}
      </Table>
      <p className="text-xs text-muted">
        Riders online: switched online and heard from by the app in the last 10 minutes (as rider assignment counts them), at any time in the hour; on average: their minutes online divided by 60. Riders counted are the store&apos;s own delivery riders and RATION&apos;s shared riders.
        Orders in: placed in that hour (not morning deliveries, which the system makes at night). Bars: green riders, gold orders.
        {v.log_from ? <> The online/offline record started {fmtDate(v.log_from)}; earlier hours show no riders.</> : null}
      </p>
    </>
  );
}

// ---- Settings: 2-day bags and the rider report -------------------------------------------------------

export function OpsReportRulesCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: ["ops-report-rules"], queryFn: api.rules, enabled: admin });
  const [edit, setEdit] = useState<{ bag_kg: string; store_reach_m: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const bag = Number(edit?.bag_kg.trim());
      const m = Number(edit?.store_reach_m.trim());
      if (!edit?.bag_kg.trim() || !Number.isFinite(bag)) throw new Error("Enter the kilograms a bag holds.");
      if (!edit?.store_reach_m.trim() || !Number.isInteger(m)) throw new Error("Enter the distance in whole metres.");
      return api.setRules({ bag_kg: bag, store_reach_m: m });
    },
    onSuccess: (r: OpsReportRules) => { qc.setQueryData(["ops-report-rules"], r); void qc.invalidateQueries({ queryKey: ["two-day-sheets"] }); setEdit(null); setError(null); },
    onError: (e) => setError(describeOpsReportsError(e) ?? (e instanceof Error ? e.message : describeError(e))),
  });
  if (!admin) return null;
  const r = rules.data;
  return (
    <Card title="2-day bags and the rider report"
      actions={r && !edit ? <Button size="sm" variant="secondary" onClick={() => setEdit({ bag_kg: String(Number(r.bag_kg)), store_reach_m: String(r.store_reach_m) })}>Change</Button> : null}>
      {rules.isLoading ? <Spinner /> : rules.error ? <p className="text-sm text-danger-ink">{err(rules.error)}</p> : r ? (
        <div className="space-y-3">
          {edit ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="A bag holds (kg)" inputMode="decimal" value={edit.bag_kg} onChange={(e) => setEdit({ ...edit, bag_kg: e.target.value })} />
              <Field label="Reached the store within (m)" inputMode="numeric" value={edit.store_reach_m} onChange={(e) => setEdit({ ...edit, store_reach_m: e.target.value })} />
            </div>
          ) : (
            <>
              <p className="text-sm"><span className="text-muted">A bag holds: </span><span className="font-semibold">{Number(r.bag_kg)} kg</span></p>
              <p className="text-sm"><span className="text-muted">Reached the store within: </span><span className="font-semibold">{r.store_reach_m} m</span></p>
            </>
          )}
          <p className="text-xs text-muted">
            The bag size gives each order&apos;s bag count on the 2-day bag labels (its weight divided by this, rounded up). The distance is when the server notes that a rider
            reached the store, for the minutes waiting on <Link href="/reports/riders" className="font-semibold text-primary-ink">Reports › Rider scorecard</Link>; it never marks an order picked up.
          </p>
          {edit ? (
            <div className="flex gap-3">
              <Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
              <Button variant="ghost" onClick={() => { setEdit(null); setError(null); }}>Cancel</Button>
            </div>
          ) : r.updated_by_name ? <p className="text-xs text-muted">Last changed by {r.updated_by_name}{r.updated_at ? `, ${fmtDate(r.updated_at)}` : ""}.</p> : null}
          {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        </div>
      ) : null}
      <SettingChanges setting="ops_report_rules" />
    </Card>
  );
}
