"use client";

import { describeAdminToolsError, type SimulationRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Badge, Button, fmtDate } from "@/components/ui";
import { qk, tools } from "@/lib/api";

const STATUS_LABEL: Record<SimulationRow["status"], string> = { queued: "Waiting to start", running: "Running", done: "Finished", stopped: "Stopped", failed: "Failed" };
const STATUS_TONE: Record<SimulationRow["status"], string> = { queued: "pending", running: "open", done: "resolved", stopped: "closed", failed: "rejected" };

/** Live progress of one simulation: the steps it plays (with their recorded times) and a Stop button. */
export function SimulationProgress({ id, compact = false }: { id: string; compact?: boolean }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const sim = useQuery({
    queryKey: qk.simulation(id),
    queryFn: () => tools.simulations.get(id),
    refetchInterval: (q) => (q.state.data && ["done", "stopped", "failed"].includes(q.state.data.status) ? false : 1500),
  });
  const stop = useMutation({
    mutationFn: () => tools.simulations.stop(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.simulation(id) }),
    onError: (e) => setError(describeAdminToolsError(e)),
  });
  const s = sim.data;
  if (!s) return <p className="text-sm text-muted">Loading the simulation…</p>;
  const steps = (s.plan?.steps ?? []).filter((x) => x.action !== "position" && x.action !== "finish" && x.label);
  const live = s.status === "queued" || s.status === "running";
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge value={STATUS_TONE[s.status]} label={STATUS_LABEL[s.status]} />
        {s.order_number ? <Link href={`/orders/${s.order_id}`} className="font-semibold text-primary">Order #{s.order_number}</Link> : <span className="text-muted">Order not created yet</span>}
        {s.plan?.summary ? (
          <span className="text-xs text-muted">
            {s.plan.summary.route_km} km · recorded as {s.plan.summary.recorded_minutes >= 120 ? `${Math.round(s.plan.summary.recorded_minutes / 60)} h` : `${s.plan.summary.recorded_minutes} min`} · {s.plan.summary.play_seconds}s on screen
          </span>
        ) : null}
        {live ? <Button size="sm" variant="ghost" className="ml-auto" loading={stop.isPending} onClick={() => confirm("Stop this simulation? The order stays as it is now.") && stop.mutate()}>Stop</Button> : null}
      </div>
      {s.status === "queued" ? <p className="text-xs text-muted">The simulator picks it up within a few seconds and finds a road route.</p> : null}
      {s.error ? <p className="text-xs text-danger">{s.error}</p> : null}
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      {!compact && steps.length ? (
        <ol className="space-y-1">
          {steps.map((x) => {
            const done = x.index <= s.step;
            const current = live && !done && steps.find((y) => y.index > s.step) === x;
            return (
              <li key={x.index} className={`flex gap-3 ${done ? "" : "text-muted"}`}>
                <span className="w-4 shrink-0">{done ? "✓" : current ? "…" : ""}</span>
                <span className={`flex-1 ${current ? "font-semibold text-primary" : ""}`}>{x.label}</span>
                <span className="w-32 shrink-0 text-right text-xs">{fmtDate(x.at)}</span>
              </li>
            );
          })}
        </ol>
      ) : null}
      {!compact && steps.length ? <p className="text-xs text-muted">Times on the right are what the order records, as if it really happened then.</p> : null}
    </div>
  );
}
