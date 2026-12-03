"use client";

import { VEHICLE_TYPE_LABEL, createTwoDayApi, describeTwoDayError, type RiderWork, type VehicleType } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { describeError } from "@/lib/api";
import { supabase } from "@/lib/supabase";

import { EmptyState } from "./page-head";
import { Card, Spinner, Table } from "./ui";

const twoDay = createTwoDayApi(supabase);
const workError = (e: unknown) => describeTwoDayError(e) ?? describeError(e);

/** Each rider's vehicle and work: 10-minute, 2-day, or both, on a bike, an auto or a van. */
export function RiderWorkCard() {
  const qc = useQueryClient();
  const riders = useQuery({ queryKey: ["rider-work"], queryFn: twoDay.riders });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (r: Pick<RiderWork, "rider_id" | "vehicle_type" | "ten_min" | "two_day">) => twoDay.setRiderWork(r.rider_id, r.vehicle_type, r.ten_min, r.two_day),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["rider-work"] }); },
    onError: (e) => setError(workError(e)),
  });
  const change = (r: RiderWork, patch: Partial<Pick<RiderWork, "vehicle_type" | "ten_min" | "two_day">>) => {
    const next = { ...r, ...patch };
    // heavy build (0150): any vehicle may do 10-minute work (a heavy order goes to an auto or a van first).
    if (!next.ten_min && !next.two_day) next.two_day = true;
    save.mutate(next);
  };
  return (
    <Card title="Vehicles and work">
      <p className="mb-3 text-sm text-muted">
        Each rider does 10-minute orders, 2-day orders, or both, on a bike, an auto or a van. A heavy order goes first to a free rider with an auto or a van
        (tick 10 min for the autos and vans that take heavy 10-minute orders). Weight and drops per slot for each vehicle, and the heavy weight, are
        on <Link className="underline" href="/riders/rules">Delivery rules</Link>; who works which 2-day slot is on the <Link className="underline" href="/riders/roster">Roster</Link>.
      </p>
      {riders.isLoading ? <Spinner /> : riders.error ? <p className="text-sm text-danger-ink">{workError(riders.error)}</p> : (
        <Table head={["Rider", "Vehicle", "10 min", "2 day", "Per trip", "Drops per 3 hours"]}>
          {(riders.data ?? []).map((r) => (
            <tr key={r.rider_id}>
              <td className="px-3 py-2"><span className="font-medium">{r.name ?? "Rider"}</span><span className="block text-xs text-muted">{r.phone ?? ""}</span></td>
              <td className="px-3 py-2">
                <select aria-label={`Vehicle for ${r.name ?? "rider"}`} className="h-9 rounded-lg border border-line bg-card px-2 text-sm" value={r.vehicle_type}
                        disabled={save.isPending} onChange={(e) => change(r, { vehicle_type: e.target.value as VehicleType })}>
                  {(Object.keys(VEHICLE_TYPE_LABEL) as VehicleType[]).map((v) => <option key={v} value={v}>{VEHICLE_TYPE_LABEL[v]}</option>)}
                </select>
              </td>
              <td className="px-3 py-2">
                <input type="checkbox" aria-label={`${r.name ?? "Rider"} does 10-minute orders`} checked={r.ten_min} disabled={save.isPending}
                       onChange={(e) => change(r, { ten_min: e.target.checked })} />
              </td>
              <td className="px-3 py-2">
                <input type="checkbox" aria-label={`${r.name ?? "Rider"} does 2-day orders`} checked={r.two_day} disabled={save.isPending}
                       onChange={(e) => change(r, { two_day: e.target.checked })} />
              </td>
              <td className="px-3 py-2 text-sm">{r.max_kg} kg</td>
              <td className="px-3 py-2 text-sm">{r.drops_per_slot}</td>
            </tr>
          ))}
        </Table>
      )}
      {riders.data && !riders.data.length ? <EmptyState title="No RATION riders yet" hint="Give someone the rider role on the People page; they show here." /> : null}
      {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
    </Card>
  );
}
