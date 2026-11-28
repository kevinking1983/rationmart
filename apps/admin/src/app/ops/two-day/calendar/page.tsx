"use client";

import { SLOT_REASON_LABEL, VEHICLE_TYPE_LABEL, formatTimeIst } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { EmptyState, LinkButton, PageHead } from "@/components/page-head";
import { Button, Card, Select, Spinner } from "@/components/ui";
import { describeError } from "@/lib/api";
import { useWorkLocations } from "@/lib/shop";
import { twoDayCalendar, type CalendarSlot } from "@/lib/store-ops";

const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const dayLabel = (day: string) => new Date(`${day}T00:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/** How full a slot is: the share of its capacity used, as a bar. */
function Fill({ s }: { s: CalendarSlot }) {
  const share = s.capacity > 0 ? Math.min(1, s.used / s.capacity) : s.used > 0 ? 1 : 0;
  const tone = share >= 1 ? "bg-danger" : share >= 0.8 ? "bg-gold" : "bg-primary";
  return (
    <div className="space-y-1">
      <div className="h-2 w-full overflow-hidden rounded-full bg-sunken"><div className={`h-full ${tone}`} style={{ width: `${Math.round(share * 100)}%` }} /></div>
      <p className="text-xs text-muted">{s.used} of {s.capacity} used{s.capacity ? ` (${Math.round(share * 100)}%)` : ""}</p>
    </div>
  );
}

function SlotCell({ s }: { s: CalendarSlot }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`space-y-2 rounded-lg border p-2 text-sm ${s.reason === "full" ? "border-danger-ink" : "border-line"}`}>
      <div className="flex items-center gap-2">
        <b>{formatTimeIst(s.slot_start)}–{formatTimeIst(s.slot_end)}</b>
        {s.reason ? <span className="ml-auto rounded-tag bg-sunken px-1.5 text-xs">{SLOT_REASON_LABEL[s.reason as keyof typeof SLOT_REASON_LABEL] ?? s.reason}</span> : s.offered ? <span className="ml-auto rounded-tag bg-mint px-1.5 text-xs text-mint-ink">Open</span> : null}
      </div>
      <Fill s={s} />
      <p className="text-xs">
        <b>{s.booked}</b> order{s.booked === 1 ? "" : "s"} · <b>{s.riders}</b> rider{s.riders === 1 ? "" : "s"} rostered
        {s.plan ? <> · plan {s.plan.status === "released" ? "released" : s.plan.travel === "osrm" ? "draft" : <span className="font-semibold text-danger-ink">not released (road map off)</span>}</> : null}
      </p>
      {s.rostered.length ? <p className="text-xs text-muted">{s.rostered.map((r) => `${r.name ?? "Rider"} (${VEHICLE_TYPE_LABEL[r.vehicle_type as keyof typeof VEHICLE_TYPE_LABEL] ?? r.vehicle_type})`).join(", ")}</p> : null}
      {s.orders.length ? (
        <>
          <Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>{open ? "Hide orders" : "Show orders"}</Button>
          {open ? (
            <ul className="flex flex-wrap gap-1">
              {s.orders.map((o) => <li key={o.id}><Link href={`/orders/${o.id}`} className="rounded-tag bg-mint px-1.5 text-xs font-semibold text-primary-ink">#{o.order_number}</Link></li>)}
            </ul>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/**
 * 2-day slots (future item 19): the coming days at a godown, each slot with its orders, how much of
 * its capacity is used (drops, or orders on the old rule) and the riders rostered.
 */
export default function TwoDayCalendarPage() {
  const { locations, isLoading } = useWorkLocations();
  const godowns = locations.filter((l) => l.kind === "godown");
  const [picked, setPicked] = useState<string | null>(null);
  const storeId = picked ?? godowns[0]?.id ?? "";
  const [days, setDays] = useState(7);
  const [today] = useState(() => istDay(new Date()));
  const cal = useQuery({ queryKey: ["two-day-calendar", storeId, today, days], queryFn: () => twoDayCalendar(storeId, today, days), enabled: !!storeId });
  const byDay = new Map<string, CalendarSlot[]>();
  for (const s of cal.data?.slots ?? []) byDay.set(s.day, [...(byDay.get(s.day) ?? []), s]);

  return (
    <div className="space-y-4">
      <PageHead crumbs={[{ label: "2-day plan", href: "/ops/two-day" }]} title="2-day slots" sub={<>The coming days per godown: each slot&apos;s orders, capacity used and riders rostered. Roster riders on <Link className="font-bold text-primary-ink" href="/riders/roster">Roster (2 day)</Link>;
          a slot&apos;s plan is on <Link className="font-bold text-primary-ink" href="/ops/two-day">2-day plan</Link>.</>} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-64">
          <Select label="Godown" value={storeId} onChange={(e) => setPicked(e.target.value)}>
            {godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </Select>
        </div>
        <div className="w-40">
          <Select label="Days" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
            {[7, 14, 21].map((n) => <option key={n} value={n}>{n} days</option>)}
          </Select>
        </div>
      </div>
      {isLoading || cal.isLoading ? <Spinner /> : !godowns.length ? <EmptyState title="No godowns you work at" hint="An admin adds you to a godown on Stores, under Staff." /> : null}
      {cal.error ? <p className="text-sm text-danger-ink">{describeError(cal.error)}</p> : null}
      {cal.data && !cal.data.slots_from_roster ? <p className="text-sm text-muted">This godown&apos;s slots do not follow the roster: capacity is each slot&apos;s own number of orders.</p> : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {[...byDay.entries()].map(([day, slots]) => (
          <Card key={day} title={dayLabel(day)}>
            <div className="space-y-2">{slots.map((s) => <SlotCell key={s.slot_start} s={s} />)}</div>
          </Card>
        ))}
      </div>
      {cal.data && !cal.data.slots.length ? <EmptyState title="No slots in these days" hint="Add slot windows to the godown on Stores, then they show here." action={<LinkButton href="/stores" variant="secondary">Stores</LinkButton>} /> : null}
    </div>
  );
}
