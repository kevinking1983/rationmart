"use client";

import { MORNING_NUMBERS, formatMorningValue, morningCompare, morningLevelLine, morningWhyLine, type MorningNumber, timedConsoleLoad } from "@ration/api";
import { formatIndiaDay, formatInr } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

// closeday build (0187, point 146): Close the day, on a store's page; yesterday's for every store on the all-stores page.
import { CloseDayBoardCard, CloseDayCard } from "@/components/close-day";
import { Definitions } from "@/components/definitions";
import { NeedsYouCard } from "@/components/needs-you";
import { EmptyState, NotForRole, PageHead } from "@/components/page-head";
import { Button, Card, Spinner, Table } from "@/components/ui";
// signals build (0181, point 215): marks an estimate still in use.
import { GuessMark } from "@/components/real-figures";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { admin, describeError, qk, reportsNext, speed } from "@/lib/api";
import { useWorkLocations } from "@/lib/shop";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, isStaff, useAuth } from "@/stores/auth";

/**
 * The owner's morning page (reports build, 0142; review point 7): admins land here. Nine numbers for
 * yesterday (an India day) against the same day last week, red only where a number crosses a level set
 * in Settings, with one line on where and when; "Needs you today" (grouped, needs build 0178); per store with one tap. Plain
 * figures from the database, no AI. Console 2 shows the same page with its real-figures filter.
 * Store staff see only Close the day for their stores (closeday build, 0187): the numbers are the admins'.
 */
export default function MorningPage() {
  const profile = useAuth((s) => s.profile);
  if (!isAdmin(profile) && isStaff(profile)) return <StaffCloseDay />;
  return <AdminMorning />;
}

/** Store staff: their store's Close the day (one tap per store when they work at more than one). */
function StaffCloseDay() {
  const { locations, isLoading } = useWorkLocations();
  const [storeId, setStoreId] = useState("");
  useUrlFilters({ store: setStoreId });
  const chosen = locations.find((s) => s.id === storeId) ?? locations[0];
  return (
    <div className="space-y-5">
      <PageHead crumbs={["Close the day"]} title="Close the day" sub="At the end of the day, close your store: what is still open is saved with your name and the time." />
      {locations.length > 1 ? (
        <div role="group" aria-label="Store" className="flex flex-wrap gap-2">
          {locations.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={chosen?.id === s.id}
              onClick={() => setStoreId(s.id)}
              className={`cursor-pointer rounded-full border px-3 py-1.5 text-[13px] font-bold transition ${chosen?.id === s.id ? "border-primary bg-primary text-on-primary" : "border-line bg-card text-ink hover:bg-mint"}`}
            >
              {s.name}
            </button>
          ))}
        </div>
      ) : null}
      {isLoading ? <Spinner /> : chosen ? <CloseDayCard storeId={chosen.id} /> : <EmptyState title="No store assigned yet." hint="Ask an admin to add you to your store's staff." />}
    </div>
  );
}

function AdminMorning() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [storeId, setStoreId] = useState("");
  useUrlFilters({ store: setStoreId });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  const source = useStatsSource();
  const rep = useQuery({
    queryKey: ["morning", storeId, source?.key ?? ""],
    // speed build (0152): how long the figures take to show (Reports > Speed; over 2 s: "Report totals: time to build").
    queryFn: timedConsoleLoad((ms) => speed.logConsole("morning", ms), () => (source ? source.load("morning", { storeId: storeId || null }) : reportsNext.morning(null, storeId || null))),
    enabled: adminUser,
    refetchInterval: 5 * 60_000,
  });
  if (!adminUser) return <NotForRole crumbs={["Main"]} title="Morning page" />;
  const ours = (stores.data ?? []).filter((s) => s.kind === "dark_store" || s.kind === "godown");
  const r = rep.data;
  const day = r ? formatIndiaDay(r.day, { weekday: "long", day: "numeric", month: "short", year: "numeric" }) : null;
  const store = ours.find((s) => s.id === storeId);
  const levels = (r?.numbers ?? []).filter((n) => n.level !== null);

  return (
    <div className="space-y-5">
      <PageHead
        crumbs={["Morning page"]}
        title="Good morning"
        sub={r ? <>Yesterday, {day}, against the same day last week ({formatIndiaDay(r.compare_day, { day: "numeric", month: "short" })}){store ? <>, at {store.name}</> : null}. Plain figures for India days (midnight to midnight).</> : "Yesterday against the same day last week."}
        actions={<><ExtensionStatsFilter report="morning" /><Link href="/" className="text-sm font-bold text-primary-ink hover:underline">Dashboard ›</Link></>}
      />
      {/* One tap shows the same page for one store. */}
      <div role="group" aria-label="Store" className="flex flex-wrap gap-2">
        {[{ id: "", name: "All stores" }, ...ours].map((s) => (
          <button
            key={s.id || "all"}
            type="button"
            aria-pressed={storeId === s.id}
            onClick={() => setStoreId(s.id)}
            className={`cursor-pointer rounded-full border px-3 py-1.5 text-[13px] font-bold transition ${storeId === s.id ? "border-primary bg-primary text-on-primary" : "border-line bg-card text-ink hover:bg-mint"}`}
          >
            {s.name}
          </button>
        ))}
      </div>
      {rep.error ? <p className="text-sm text-danger-ink">{describeError(rep.error)}</p> : null}
      {!r ? <Spinner /> : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {MORNING_NUMBERS.map((m) => {
              const n = r.numbers.find((x) => x.key === m.key);
              return n ? <NumberTile key={m.key} n={n} label={m.label} sub={m.key === "problems" ? problemParts(r.problems) : m.key === "true_profit" && r.cost_unknown ? `${m.sub}; ${r.cost_unknown} order${r.cost_unknown === 1 ? "" : "s"} with a cost missing` : m.sub} compareDay={r.compare_day} /> : null;
            })}
          </div>
          {/* needs build (0178, point 211): everything waiting for a person, grouped, with links to the filtered lists. */}
          <NeedsYouCard storeId={storeId || null} />
          {/* closeday build (0187, point 146): the store's day and its button; on all stores, yesterday's for each store. */}
          {storeId ? <CloseDayCard storeId={storeId} /> : <CloseDayBoardCard onOpenStore={setStoreId} />}
          {!storeId && r.per_store.length ? (
            <Card title="Per store, yesterday">
              <GuessMark uses={["bag_cost"]} className="mb-2" />
              <Table head={["Store", "Orders", "Sales", "True profit", "On time", "Problems", "Wastage", ""]}>
                {r.per_store.map((s) => (
                  <tr key={s.store_id}>
                    <td className="px-2 py-2 font-bold">{s.name}<span className="block text-xs font-normal text-muted">{s.code}</span></td>
                    <td className="px-2 py-2">{s.orders}</td>
                    <td className="px-2 py-2">{formatInr(s.sales)}</td>
                    <td className={`px-2 py-2 ${s.true_profit < 0 ? "text-danger-ink" : ""}`}>{formatMorningValue("true_profit", s.true_profit)}</td>
                    <td className="px-2 py-2">{formatMorningValue("on_time", s.on_time)}</td>
                    <td className="px-2 py-2">{s.problems}</td>
                    <td className="px-2 py-2">{formatInr(s.wastage)}</td>
                    <td className="px-2 py-2 text-right">
                      {ours.some((o) => o.id === s.store_id) ? <Button size="sm" variant="ghost" onClick={() => setStoreId(s.store_id)}>Open ›</Button> : null}
                    </td>
                  </tr>
                ))}
              </Table>
            </Card>
          ) : null}
          {!r.per_store.length && r.numbers.every((n) => !n.value) ? (
            <EmptyState title="Nothing was delivered yesterday." hint="The numbers fill in from the first delivered order." />
          ) : null}
          <Card title="When a number turns red">
            <p className="text-sm text-muted">
              {levels.length
                ? <>Only where it crosses a level you set: {levels.map((n) => `${MORNING_NUMBERS.find((m) => m.key === n.key)?.label.toLowerCase()} ${n.below ? "below" : "above"} ${formatMorningValue(n.key, n.level)}`).join(", ")}.{storeId ? " On one store's page only the on-time and average-basket levels apply: the others are for all stores together." : ""}</>
                : "No levels are set, so nothing turns red."}{" "}
              Plain figures from the database; no AI on this page.
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <Definitions keys={["morning_orders", "morning_sales", "true_profit", "morning_on_time", "morning_problems", "morning_customers", "morning_avg_basket", "morning_wastage"]} />
              <Link href="/settings#morning-levels" className="text-sm font-bold text-primary-ink hover:underline">Levels in Settings ›</Link>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

const problemParts = (p: { missing_items: number; refunds: number; failed_deliveries: number }) =>
  `missing items ${p.missing_items} · refunds ${p.refunds} · failed deliveries ${p.failed_deliveries}`;

/** One of the nine numbers: red (with the level and the line on where and when) only past its level. */
function NumberTile({ n, label, sub, compareDay }: { n: MorningNumber; label: string; sub?: string; compareDay: string }) {
  const level = n.red ? morningLevelLine(n) : null;
  const why = n.red ? morningWhyLine(n) : null;
  return (
    <div className={`rounded-box border p-4 ${n.red ? "border-danger-ink bg-danger-tint" : "border-line bg-card"}`}>
      <p className="text-xs font-bold text-muted">{label}</p>
      <p className={`mt-1 text-[26px] font-black leading-tight ${n.red ? "text-danger-ink" : "text-ink"}`}>{formatMorningValue(n.key, n.value)}</p>
      <p className="mt-0.5 text-xs text-muted">{morningCompare(n, compareDay)}</p>
      {sub ? <p className="mt-0.5 text-xs text-muted">{sub}</p> : null}
      {n.red ? (
        <p className="mt-2 text-xs font-bold text-danger-ink">
          <span aria-hidden>⚑ </span>
          {[level, why].filter(Boolean).join(" ")}
        </p>
      ) : null}
    </div>
  );
}
