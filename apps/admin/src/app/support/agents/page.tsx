"use client";

import { agentIsOnline, type AgentSettings, type TicketKind } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { EmptyState, PageHead } from "@/components/page-head";
import { Button, Card, Checkbox, Spinner, Table, fmtDate } from "@/components/ui";
import { describeDeskError, desk, qk } from "@/lib/api";
import { useNow } from "@/lib/live";

type Draft = Pick<AgentSettings, "handles_customer" | "handles_store" | "customer_limit" | "store_limit" | "first_queue">;

const numberInput = "h-8 w-16 rounded-lg border border-line bg-card px-2 text-sm";

function AgentRow({ agent, now }: { agent: AgentSettings; now: number }) {
  const qc = useQueryClient();
  const [d, setD] = useState<Draft>({
    handles_customer: agent.handles_customer,
    handles_store: agent.handles_store,
    customer_limit: agent.customer_limit,
    store_limit: agent.store_limit,
    first_queue: agent.first_queue,
  });
  const [error, setError] = useState<string | null>(null);
  const changed = (Object.keys(d) as (keyof Draft)[]).some((k) => d[k] !== agent[k]);
  const save = useMutation({
    mutationFn: () => {
      if (!d.handles_customer && !d.handles_store) throw new Error("Choose at least one queue");
      return desk.updateAgent(agent.user_id, d);
    },
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: qk.supportAgentSettings }); },
    onError: (e) => setError(describeDeskError(e)),
  });
  const online = agentIsOnline(agent, now);
  const limit = (v: string) => Math.max(0, Math.min(100, Number(v.replace(/\D/g, "") || 0)));
  return (
    <tr>
      <td className="px-3 py-2">
        <span className="font-medium">{agent.profiles?.full_name ?? agent.profiles?.phone ?? "Agent"}{agent.profiles?.role === "admin" ? <span className="text-xs text-muted"> · admin</span> : null}</span>
        <span className={`mt-0.5 block text-xs ${online ? "font-semibold text-mint-ink" : "text-muted"}`}>
          {online ? "Online" : agent.last_seen_at ? `Offline · last seen ${fmtDate(agent.last_seen_at)}` : "Not logged in yet"}
        </span>
      </td>
      <td className="px-3 py-2">
        <Checkbox label="Customer" checked={d.handles_customer} onChange={(e) => setD({ ...d, handles_customer: e.target.checked })} />
        <input value={d.customer_limit} onChange={(e) => setD({ ...d, customer_limit: limit(e.target.value) })} className={`${numberInput} mt-1`} inputMode="numeric" aria-label="Customer ticket limit" disabled={!d.handles_customer} />
      </td>
      <td className="px-3 py-2">
        <Checkbox label="Store" checked={d.handles_store} onChange={(e) => setD({ ...d, handles_store: e.target.checked })} />
        <input value={d.store_limit} onChange={(e) => setD({ ...d, store_limit: limit(e.target.value) })} className={`${numberInput} mt-1`} inputMode="numeric" aria-label="Store ticket limit" disabled={!d.handles_store} />
      </td>
      <td className="px-3 py-2">
        <select value={d.first_queue} onChange={(e) => setD({ ...d, first_queue: e.target.value as TicketKind })} className="h-8 rounded-lg border border-line bg-card px-2 text-sm" disabled={!(d.handles_customer && d.handles_store)} aria-label="Preferred queue">
          <option value="customer">Customer first</option>
          <option value="store">Store first</option>
        </select>
      </td>
      <td className="px-3 py-2 text-right">
        <Button size="sm" disabled={!changed} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        {error ? <p className="mt-1 text-xs text-danger-ink">{error}</p> : null}
      </td>
    </tr>
  );
}

/** Admins: which queues each support agent works, how many open tickets each may hold, which queue comes first. */
export default function SupportAgentsPage() {
  const agents = useQuery({ queryKey: qk.supportAgentSettings, queryFn: desk.agentSettings, refetchInterval: 30_000 });
  const now = useNow();
  // Admins appear once they have worked as an agent (View as: Support agent).
  const rows = (agents.data ?? []).filter((a) => a.profiles?.role === "support" || a.profiles?.role === "admin");
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Support"]} title="Support agents" sub={<>Agents are online while their console is open. New tickets go to the online agent of that kind with the fewest open tickets, up to their limit; waiting
          tickets are handed out as agents come online or finish one. Tickets an agent has not answered go back to the queue after they have been away for 10 minutes.
          Admins get tickets while they work in View as: Support agent (unless they switch to Appear offline), or anywhere with Receive tickets on.</>} />
      <Card>
        {agents.isLoading ? <Spinner /> : agents.error ? <p className="text-sm text-danger-ink">{describeDeskError(agents.error)}</p> : !rows.length ? (
          <EmptyState title="No support agents yet" hint="People with the Support role appear here. Give the role on the People page." />
        ) : (
          <Table head={["Agent", "Customer tickets (limit)", "Store tickets (limit)", "When both", ""]}>
            {rows.map((a) => <AgentRow key={`${a.user_id}:${a.handles_customer}:${a.handles_store}:${a.customer_limit}:${a.store_limit}:${a.first_queue}`} agent={a} now={now} />)}
          </Table>
        )}
      </Card>
    </div>
  );
}
