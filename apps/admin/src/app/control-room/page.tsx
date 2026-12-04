"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { NoRiderOrdersCard, riderlessKey } from "@/components/no-rider";
import { riderApp } from "@/components/riders-app";
import { WaitingOrdersCard } from "@/components/order-wait";
import { NotForRole, PageHead, Tag } from "@/components/page-head";
import { AiBadge, Card, Spinner, fmtDate } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { analytics, describeError, reports } from "@/lib/api";
import { waitingOrders } from "@/lib/console-a";
import { isOff } from "@ration/api";
import { isAdmin, useAuth } from "@/stores/auth";

/** A list's India day, "Wed 25 Nov" (the morning shows yesterday's "looked for it" too, 0101). */
const dayLabel = (day: string) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/** Expected minutes from order to delivery for orders placed now, per dark store (AI estimate from recent deliveries; information). */
function DeliveryEstimatesCard() {
  const est = useQuery({ queryKey: ["delivery-estimates"], queryFn: analytics.deliveryEstimates, refetchInterval: 5 * 60_000 });
  const d = est.data && !isOff(est.data) ? est.data : null;
  if (!d || !d.stores.length) return null;
  return (
    <Card title="Delivery time now (estimate)" actions={<AiBadge note="information only" />}>
      <p className="mb-2 text-xs text-muted">From the last 28 days&apos; 10-minute deliveries at this hour ({d.hour}:00, India time). Information only. Last 7 days&apos; average miss shown beside it.</p>
      <ul className="grid gap-2 text-sm sm:grid-cols-2 xl:grid-cols-3">
        {d.stores.map((s) => (
          <li key={s.store_id} className="rounded-card border border-line p-3">
            <span className="font-semibold">{s.name}</span> <span className="text-xs text-muted">{s.code}</span>
            <span className={`block text-lg font-black ${s.minutes_now > s.promised_minutes ? "text-danger-ink" : ""}`}>{s.minutes_now} min <span className="text-xs font-normal text-muted">most within {s.p80_now} · promise {s.promised_minutes}</span></span>
            <span className="block text-xs text-muted">{s.basis_now === "promise" ? "Too few deliveries yet: the promise" : `${s.orders_now} deliveries at this hour`}{s.mae_minutes !== null ? ` · off by ${s.mae_minutes} min on average` : ""}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** What needs a person now, across all three sections. Refreshes every 30 seconds. */
export default function ControlRoomPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  // A built-in extension may serve the numbers while its filter is on (src/extension).
  const source = useStatsSource();
  const room = useQuery({
    queryKey: ["control-room", source?.key ?? ""],
    queryFn: () => (source ? source.load("controlRoom", {}) : reports.controlRoom()),
    enabled: adminUser,
    refetchInterval: 30_000,
  });
  // Orders nobody accepts have their own red card above (the same query as the card's).
  const waiting = useQuery({ queryKey: ["waiting-orders"], queryFn: waitingOrders, enabled: adminUser, refetchInterval: 30_000 });
  // checkout build (0156): orders without a rider past the setting have their own red card (the same query as the card's).
  const riderless = useQuery({ queryKey: riderlessKey, queryFn: riderApp.admin.riderless, enabled: adminUser, refetchInterval: 30_000 });
  if (!adminUser) return <NotForRole title="Control room" />;
  return (
    <div className="space-y-4">
      <PageHead
        title="Control room"
        sub="Only what needs a person, across 10-minute, 2-day and B2B. Everything else runs on its own."
        tags={room.data ? <Tag tone="grey">Updated {fmtDate(room.data.at)} · refreshes every 30 s</Tag> : null}
        actions={<ExtensionStatsFilter report="controlRoom" />}
      />
      <WaitingOrdersCard />
      <NoRiderOrdersCard />
      {room.error ? <p className="text-sm text-danger-ink">{describeError(room.error)}</p> : null}
      {room.isLoading ? <Spinner /> : !room.data?.items.length ? (waiting.data?.length || riderless.data?.length ? null : (
        <div className="rounded-box border border-mint bg-mint p-5"><p className="text-lg font-black text-primary-ink">All clear.</p><p className="text-sm text-muted">No late orders, waiting approvals, expiring batches or other problems right now.</p></div>
      )) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {room.data.items.map((i) => (
            <Card key={i.kind}>
              <div className="flex items-baseline gap-2">
                <span className="text-[26px] font-black leading-none text-danger-ink">{i.count}</span>
                <span className="font-extrabold">{i.title}{i.day ? <span className="ml-1 whitespace-nowrap text-xs font-normal text-muted">· {dayLabel(i.day)}</span> : null}</span>
              </div>
              <ul className="mt-2 space-y-1 text-sm">
                {i.examples.map((e, n) => <li key={n}><Link href={e.href} className="font-bold text-primary-ink hover:underline">{e.label}</Link></li>)}
              </ul>
            </Card>
          ))}
        </div>
      )}
      <DeliveryEstimatesCard />
    </div>
  );
}
