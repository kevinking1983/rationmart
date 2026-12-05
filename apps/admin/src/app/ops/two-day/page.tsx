"use client";

import { SLOT_REASON_LABEL, VEHICLE_TYPE_LABEL, createTwoDayApi, describeTwoDayError, formatSlot, formatTimeIst, type TwoDayPlanView } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";

import { ROUTE_COLOURS } from "@/components/route-colours";
import { EmptyState, LinkButton, PageHead } from "@/components/page-head";
import { Button, Card, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { describeError } from "@/lib/api";
import { useWorkLocations } from "@/lib/shop";
import { supabase } from "@/lib/supabase";

const PlanMap = dynamic(() => import("@/components/plan-map").then((m) => m.PlanMap), { ssr: false, loading: () => <Spinner /> });

const twoDay = createTwoDayApi(supabase);
const planError = (e: unknown) => describeTwoDayError(e) ?? describeError(e);
const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const km = (m: number) => `${(m / 1000).toFixed(1)} km`;

/** "Move to rider" for one order: the slot's rostered riders other than its own. */
function MoveTo({ view, orderId, from, onMoved }: { view: TwoDayPlanView; orderId: string; from: string | null; onMoved: (msg: string, error?: boolean) => void }) {
  const move = useMutation({
    mutationFn: (riderId: string) => twoDay.moveOrder(view.store.id, view.slot_start, orderId, riderId),
    onSuccess: () => onMoved("Order moved; both routes were put in order again."),
    onError: (e) => onMoved(planError(e), true),
  });
  const riders = view.riders.filter((r) => r.rider_id !== from);
  if (!view.plan || !riders.length) return null;
  return (
    <select aria-label="Move to rider" className="h-8 rounded-lg border border-line bg-card px-1 text-xs" value="" disabled={move.isPending}
            onChange={(e) => e.target.value && move.mutate(e.target.value)}>
      <option value="">Move to rider…</option>
      {riders.map((r) => <option key={r.rider_id} value={r.rider_id}>{r.name ?? "Rider"} · {VEHICLE_TYPE_LABEL[r.vehicle_type]}</option>)}
    </select>
  );
}

export default function TwoDayPlanPage() {
  const qc = useQueryClient();
  const { locations, isLoading } = useWorkLocations();
  const godowns = locations.filter((l) => l.kind === "godown");
  const [picked, setPicked] = useState<string | null>(null);
  const storeId = picked ?? godowns[0]?.id ?? "";
  // Today and the next 3 days.
  const [now] = useState(() => Date.now());
  const today = istDay(new Date(now));
  const roster = useQuery({ queryKey: ["roster", storeId, today, 4], queryFn: () => twoDay.roster(storeId, today, 4), enabled: !!storeId });
  const slots = (roster.data?.slots ?? []).filter((s) => new Date(s.slot_end).getTime() > now);
  const [slotPicked, setSlotPicked] = useState<string | null>(null);
  const slotStart = slots.find((s) => s.slot_start === slotPicked)?.slot_start ?? slots.find((s) => s.used > 0)?.slot_start ?? slots[0]?.slot_start ?? "";
  const key = ["two-day-plan", storeId, slotStart];
  const view = useQuery({ queryKey: key, queryFn: () => twoDay.plan(storeId, slotStart), enabled: !!storeId && !!slotStart });
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: key });
  const make = useMutation({
    mutationFn: () => twoDay.makePlan(storeId, slotStart),
    onSuccess: (r) => {
      setMessage({ text: `Plan made with road travel times.${r.unplanned ? ` ${r.unplanned} order(s) did not fit any rider.` : ""}` });
      refresh();
    },
    onError: (e) => setMessage({ text: planError(e), error: true }),
  });
  const release = useMutation({
    mutationFn: (planId: string) => twoDay.release(planId),
    onSuccess: (n) => { setMessage({ text: `Released: ${n} order(s) went to their riders.` }); refresh(); },
    onError: (e) => setMessage({ text: planError(e), error: true }),
  });
  const v = view.data;
  const onMoved = (text: string, error?: boolean) => { setMessage({ text, error }); if (!error) refresh(); };

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Ops"]} title="2-day plan" sub={<>Each slot&apos;s orders grouped by area and given to the rostered riders within their drops, weight and the slot&apos;s hours, with the order of stops
          and arrival times. The plan is made when bookings close and goes to the riders at the release time, unless you release it earlier.
          Riders are rostered on <Link className="font-bold text-primary-ink" href="/riders/roster">Roster (2 day)</Link>; the coming days at a glance are on <Link className="font-bold text-primary-ink" href="/ops/two-day/calendar">2-day slots</Link>.
          Plans use the road map only: when it is off or down, the plan is not released and the admins are alerted.</>} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-64">
          <Select label="Godown" value={storeId} onChange={(e) => { setPicked(e.target.value); setSlotPicked(null); setMessage(null); }}>
            {godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </Select>
        </div>
        <div className="w-80">
          <Select label="Slot" value={slotStart} onChange={(e) => { setSlotPicked(e.target.value); setMessage(null); }}>
            {slots.map((s) => (
              <option key={s.slot_start} value={s.slot_start}>
                {formatSlot(s)} · {s.booked} order{s.booked === 1 ? "" : "s"} · {s.riders} rider{s.riders === 1 ? "" : "s"}{s.reason && s.reason !== "full" ? ` · ${SLOT_REASON_LABEL[s.reason]}` : ""}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {isLoading || roster.isLoading ? <Spinner /> : !godowns.length ? <EmptyState title="No godowns you work at" hint="The 2-day plan is per godown. An admin adds you to a godown on Stores, under Staff." /> : null}
      {roster.error ? <p className="text-sm text-danger-ink">{planError(roster.error)}</p> : null}
      {view.isLoading && slotStart ? <Spinner /> : view.error ? <p className="text-sm text-danger-ink">{planError(view.error)}</p> : v ? (
        <>
          <Card>
            <div className="flex flex-wrap items-center gap-3">
              <p className="flex-1 text-sm">
                {v.plan ? (
                  v.plan.status === "released"
                    ? <>Released to the riders {v.plan.released_at ? fmtDate(v.plan.released_at) : ""}{v.plan.released_by_name ? ` by ${v.plan.released_by_name}` : " automatically"}. Moving an order now changes the riders&apos; stops at once.</>
                    : <>Draft made {fmtDate(v.plan.made_at)}{v.plan.made_by_name ? ` by ${v.plan.made_by_name}` : " at the cut-off"}. Goes to the riders at {fmtDate(v.plan.release_at)}.</>
                ) : <>No plan yet. It is made when bookings close, or make it now.</>}
                {v.plan ? <span className="block text-xs text-muted">Riders leave the godown at {formatTimeIst(v.plan.depart_at)}. Travel times: {v.plan.travel === "osrm" ? "road map" : "straight line"}.</span> : null}
                {/* No silent straight-line backup (decided 23 Nov 2026): such a plan never goes to the riders. */}
                {v.plan && v.plan.travel !== "osrm" && v.plan.status === "draft" ? <span className="block font-semibold text-danger-ink">Road map engine is off: plan not released. Start the road map on the PC, then make the plan again.</span> : null}
                {v.plan?.note ? <span className="block text-xs text-danger-ink">{v.plan.note}</span> : null}
              </p>
              {v.plan?.status !== "released" ? <Button variant="secondary" loading={make.isPending} onClick={() => make.mutate()}>{v.plan ? "Make the plan again" : "Make the plan now"}</Button> : null}
              {v.plan?.status === "draft" && v.plan.travel === "osrm" ? <Button loading={release.isPending} onClick={() => release.mutate(v.plan!.id)}>Release to riders now</Button> : null}
            </div>
            {/* opsreports build (0179, point 142): once the plan is made, its three print sheets (as the morning pick list). */}
            {v.plan && v.routes.length ? (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
                <span className="text-sm font-semibold">Print:</span>
                {(["pick", "labels", "load"] as const).map((sheet) => {
                  const query = new URLSearchParams({ store: storeId, slot: v.slot_start, sheet }).toString();
                  return (
                    <LinkButton key={sheet} size="sm" variant="secondary" href={`/ops/two-day/print?${query}`}>
                      {sheet === "pick" ? "Pick list" : sheet === "labels" ? "Bag labels" : "Load sheets"}
                    </LinkButton>
                  );
                })}
              </div>
            ) : null}
          </Card>
          {message ? <p className={`text-sm ${message.error ? "text-danger-ink" : "text-mint-ink"}`}>{message.text}</p> : null}
          {v.routes.length || v.unplanned.length ? <PlanMap plan={v} /> : null}
          {/* Mockup: the route cards and the orders on no route two across under the map. */}
          {v.routes.length || v.unplanned.length ? <div className="grid items-start gap-4 xl:grid-cols-2">
          {v.routes.map((r, k) => (
            <Card key={r.rider_id} title={`${r.name ?? "Rider"} · ${VEHICLE_TYPE_LABEL[r.vehicle_type]}`}
                  actions={<span className="inline-block h-3 w-8 rounded" style={{ background: ROUTE_COLOURS[k % ROUTE_COLOURS.length] }} aria-hidden />}>
              <p className="mb-2 text-sm text-muted">
                {r.stops.length} stops · {r.drops} of {r.max_drops} drops · {Number(r.kg).toFixed(1)} of {r.max_kg} kg · {km(r.distance_m)} · last stop {formatTimeIst(r.finish_at)}
              </p>
              <Table head={["Stop", "Arrives", "Order", "Area", "Weight", ""]}>
                {r.stops.map((s) => (
                  <tr key={s.order_id}>
                    <td className="px-3 py-2 font-semibold">{s.seq}</td>
                    <td className="px-3 py-2">{formatTimeIst(s.eta)}</td>
                    <td className="px-3 py-2"><Link className="font-bold text-primary-ink" href={`/orders/${s.order_id}`}>#{s.order_number}</Link></td>
                    <td className="px-3 py-2 text-sm">{s.area || `${s.lat.toFixed(4)}, ${s.lng.toFixed(4)}`}</td>
                    <td className="px-3 py-2 text-sm">{Number(s.kg).toFixed(1)} kg{s.drops > 1 ? ` · counts as ${s.drops}` : ""}</td>
                    <td className="px-3 py-2 text-right"><MoveTo view={v} orderId={s.order_id} from={r.rider_id} onMoved={onMoved} /></td>
                  </tr>
                ))}
              </Table>
            </Card>
          ))}
          {v.unplanned.length ? (
            <Card title="On no route">
              <p className="mb-2 text-sm text-muted">{v.plan ? "These orders did not fit any rostered rider. Move one to a rider, roster another rider and make the plan again, or assign a rider on the order." : "Orders booked in this slot."}</p>
              <Table head={["Order", "Area", "Weight", ""]}>
                {v.unplanned.map((o) => (
                  <tr key={o.order_id}>
                    <td className="px-3 py-2"><Link className="font-bold text-primary-ink" href={`/orders/${o.order_id}`}>#{o.order_number}</Link></td>
                    <td className="px-3 py-2 text-sm">{o.area || (Number.isFinite(o.lat) ? `${o.lat.toFixed(4)}, ${o.lng.toFixed(4)}` : "")}</td>
                    <td className="px-3 py-2 text-sm">{Number(o.kg).toFixed(1)} kg{o.drops > 1 ? ` · counts as ${o.drops}` : ""}</td>
                    <td className="px-3 py-2 text-right"><MoveTo view={v} orderId={o.order_id} from={null} onMoved={onMoved} /></td>
                  </tr>
                ))}
              </Table>
            </Card>
          ) : null}
          </div> : null}
          {!v.routes.length && !v.unplanned.length ? <EmptyState compact title="No orders in this slot" hint="Orders booked for this slot show here, grouped by area, with the riders' routes." /> : null}
          {!v.riders.length ? <p className="text-sm text-danger-ink">Nobody is rostered for this slot.</p> : null}
        </>
      ) : null}
    </div>
  );
}
