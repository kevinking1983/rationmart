"use client";

import { SLOT_REASON_LABEL, VEHICLE_TYPE_LABEL, createTwoDayApi, describeTwoDayError, type Roster, type SlotCapacity } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { EmptyState, PageHead } from "@/components/page-head";
import { Button, Card, Checkbox, Field, Select, Spinner } from "@/components/ui";
import { describeError } from "@/lib/api";
import { useWorkLocations } from "@/lib/shop";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

const twoDay = createTwoDayApi(supabase);
const rosterError = (e: unknown) => describeTwoDayError(e) ?? describeError(e);

/** YYYY-MM-DD in India time. */
const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const addDays = (day: string, n: number) => istDay(new Date(new Date(`${day}T12:00:00+05:30`).getTime() + n * 86_400_000));
/** The Monday of the week holding a day. */
const mondayOf = (day: string) => {
  const dow = new Date(`${day}T12:00:00+05:30`).getUTCDay(); // 0 Sunday
  return addDays(day, dow === 0 ? -6 : 1 - dow);
};
const dayLabel = (day: string) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const hhmm = (t: string) => t.slice(0, 5);

function SlotLine({ slot }: { slot: SlotCapacity | undefined }) {
  if (!slot) return null;
  if (!slot.from_roster) return <p className="text-xs text-muted">Cap {slot.capacity} · booked {slot.used}</p>;
  return (
    <p className="text-xs text-muted" title={`Riders' drops ${slot.rider_drops}, packing ${slot.pack_capacity} (${slot.packers} packers), slot cap ${slot.window_capacity}`}>
      Takes {slot.capacity} drops · booked {slot.used}
      {slot.reason && slot.reason !== "full" ? <span className="block text-danger-ink">{SLOT_REASON_LABEL[slot.reason]}</span> : slot.reason === "full" ? <span className="block font-semibold">Full</span> : null}
    </p>
  );
}

function Grid({ roster, admin, storeId }: { roster: Roster; admin: boolean; storeId: string }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const shift = useMutation({
    mutationFn: (a: { windowId: string; day: string; riderId: string; on: boolean }) => twoDay.setShift(a.windowId, a.day, a.riderId, a.on),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["roster", storeId] }); },
    onError: (e) => setError(rosterError(e)),
  });
  const days = Array.from({ length: roster.days }, (_, i) => addDays(roster.from, i));
  const today = istDay(new Date());
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-box border border-line bg-card">
        <table className="w-full text-sm">
          <thead className="bg-sunken text-left text-[11px] font-bold text-muted">
            <tr>
              <th className="px-3 py-2">Slot</th>
              {days.map((d) => <th key={d} className="px-3 py-2">{dayLabel(d)}</th>)}
            </tr>
          </thead>
          <tbody>
            {roster.windows.filter((w) => w.is_active).map((w) => (
              <tr key={w.id} className="border-t border-line align-top">
                <td className="px-3 py-2 font-medium">{hhmm(w.start_time)}–{hhmm(w.end_time)}<span className="block text-xs text-muted">cap {w.capacity}</span></td>
                {days.map((d) => {
                  const here = roster.shifts.filter((s) => s.window_id === w.id && s.day === d);
                  const slot = roster.slots.find((s) => s.window_id === w.id && s.day === d);
                  const free = roster.riders.filter((r) => !here.some((s) => s.rider_id === r.id));
                  return (
                    <td key={d} className="min-w-40 px-3 py-2">
                      <ul className="space-y-1">
                        {here.map((s) => (
                          <li key={s.id} className="flex items-center justify-between gap-1 rounded-tag bg-cream/40 px-2 py-1">
                            <span>{s.name ?? "Rider"} <span className="text-xs text-muted">{VEHICLE_TYPE_LABEL[s.vehicle_type]}{s.two_day ? "" : " · not 2-day"}</span></span>
                            {admin && d >= today ? (
                              <button type="button" className="text-xs text-danger-ink" aria-label={`Take ${s.name ?? "rider"} off ${dayLabel(d)} ${hhmm(w.start_time)}`}
                                      disabled={shift.isPending} onClick={() => shift.mutate({ windowId: w.id, day: d, riderId: s.rider_id, on: false })}>×</button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                      {admin && d >= today && free.length ? (
                        <select aria-label={`Add a rider to ${dayLabel(d)} ${hhmm(w.start_time)}`} className="mt-1 h-8 w-full rounded-lg border border-line bg-card px-1 text-xs" value=""
                                disabled={shift.isPending} onChange={(e) => e.target.value && shift.mutate({ windowId: w.id, day: d, riderId: e.target.value, on: true })}>
                          <option value="">Add rider…</option>
                          {free.map((r) => <option key={r.id} value={r.id}>{r.name ?? r.phone ?? "Rider"} · {VEHICLE_TYPE_LABEL[r.vehicle_type]}</option>)}
                        </select>
                      ) : null}
                      <SlotLine slot={slot} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
    </div>
  );
}

export default function RosterPage() {
  const qc = useQueryClient();
  const admin = isAdmin(useAuth((s) => s.profile));
  const { locations, isLoading } = useWorkLocations();
  const godowns = locations.filter((l) => l.kind === "godown");
  const [picked, setPicked] = useState<string | null>(null);
  const storeId = picked ?? godowns[0]?.id ?? "";
  const [week, setWeek] = useState(() => mondayOf(istDay(new Date())));
  const [weeks, setWeeks] = useState("4");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const roster = useQuery({ queryKey: ["roster", storeId, week], queryFn: () => twoDay.roster(storeId, week, 7), enabled: !!storeId });
  const copy = useMutation({
    mutationFn: () => twoDay.copyWeek(storeId, week, Number(weeks)),
    onSuccess: (n) => { setError(null); setMessage(`Copied: ${n} shifts added over the next ${weeks} weeks.`); void qc.invalidateQueries({ queryKey: ["roster", storeId] }); },
    onError: (e) => { setMessage(null); setError(rosterError(e)); },
  });
  const mode = useMutation({
    mutationFn: (on: boolean) => twoDay.setSlotsFromRoster(storeId, on),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["roster", storeId] }),
    onError: (e) => setError(rosterError(e)),
  });

  return (
    <div className="space-y-4">
      <PageHead crumbs={[{ label: "Riders", href: "/riders" }]} title="Roster (2 day)" sub={<>Who works each 2-day slot at a godown. Rostered riders get 2-day work even when offline. Customers can book a slot only when someone is rostered,
          up to what the riders, the packers and the slot&apos;s cap allow. Vehicles and work are set on <Link className="underline" href="/riders">Riders and tabs</Link>.</>} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-64">
          <Select label="Godown" value={storeId} onChange={(e) => setPicked(e.target.value)}>
            {godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </Select>
        </div>
        <Button variant="secondary" onClick={() => setWeek(addDays(week, -7))}>Previous week</Button>
        <Button variant="secondary" onClick={() => setWeek(mondayOf(istDay(new Date())))}>This week</Button>
        <Button variant="secondary" onClick={() => setWeek(addDays(week, 7))}>Next week</Button>
      </div>
      {isLoading ? <Spinner /> : !godowns.length ? <EmptyState title="No godowns you work at" hint="The roster is per godown. An admin adds you to a godown on Stores, under Staff." /> : null}
      {roster.isLoading && storeId ? <Spinner /> : roster.error ? <p className="text-sm text-danger-ink">{rosterError(roster.error)}</p> : roster.data ? (
        <>
          <Card>
            <Checkbox label="Slots at this godown follow the roster" checked={roster.data.slots_from_roster} disabled={!admin || mode.isPending}
                      onChange={(e) => mode.mutate(e.target.checked)} />
            <p className="mt-1 text-xs text-muted">Unticked: each slot takes its own cap, whoever is rostered (for a godown without riders on the roster yet).</p>
          </Card>
          <Grid roster={roster.data} admin={admin} storeId={storeId} />
          {admin ? (
            <Card title="Weekly pattern">
              <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); copy.mutate(); }}>
                <p className="w-full text-sm text-muted">Copies this week ({dayLabel(week)} to {dayLabel(addDays(week, 6))}) to the following weeks. Their shifts are replaced, except past days and slots whose plan is already with the riders.</p>
                <div className="w-32"><Field label="Weeks" type="number" min={1} max={12} value={weeks} onChange={(e) => setWeeks(e.target.value)} /></div>
                <Button type="submit" loading={copy.isPending}>Copy this week forward</Button>
              </form>
            </Card>
          ) : null}
        </>
      ) : null}
      {message ? <p className="text-sm text-mint-ink">{message}</p> : null}
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
    </div>
  );
}
