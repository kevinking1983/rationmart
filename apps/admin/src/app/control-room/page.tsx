"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { Card, Spinner, fmtDate } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { describeError, reports } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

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
  if (!adminUser) return <p className="text-muted">Only admins see the control room.</p>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-2xl font-bold">Control room</h1>
          <p className="text-sm text-muted">Only what needs a person, across 10-minute, 2-day and B2B. Everything else runs on its own.</p>
        </div>
        <ExtensionStatsFilter report="controlRoom" />
        {room.data ? <span className="ml-auto text-xs text-muted">Updated {fmtDate(room.data.at)} · refreshes every 30 s</span> : null}
      </div>
      {room.error ? <p className="text-sm text-danger">{describeError(room.error)}</p> : null}
      {room.isLoading ? <Spinner /> : !room.data?.items.length ? (
        <Card><p className="text-lg font-semibold text-success">All clear.</p><p className="text-sm text-muted">No late orders, waiting approvals, expiring batches or other problems right now.</p></Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {room.data.items.map((i) => (
            <Card key={i.kind}>
              <div className="flex items-baseline gap-2"><span className="text-3xl font-bold text-danger">{i.count}</span><span className="font-semibold">{i.title}</span></div>
              <ul className="mt-2 space-y-1 text-sm">
                {i.examples.map((e, n) => <li key={n}><Link href={e.href} className="text-primary hover:underline">{e.label}</Link></li>)}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
