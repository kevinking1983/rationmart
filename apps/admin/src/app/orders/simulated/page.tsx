"use client";

import { STATUS_LABEL, describeAdminToolsError } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { SimulationProgress } from "@/components/simulation";
import { Badge, Button, Card, Checkbox, Spinner, Table, fmtDate } from "@/components/ui";
import { qk, tools } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr, type OrderStatus } from "@ration/shared";

const CHANNEL: Record<string, string> = { ten_min: "10 min", two_day: "2 day", b2b: "B2B" };

export default function SimulationsPage() {
  const qc = useQueryClient();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const settings = useQuery({ queryKey: qk.adminSettings, queryFn: tools.settings.get, enabled: adminUser });
  const sims = useQuery({ queryKey: qk.simulations, queryFn: () => tools.simulations.list(30), enabled: adminUser, refetchInterval: 3000 });
  const copies = useQuery({ queryKey: qk.simulatedOrders, queryFn: tools.orders.simulated, enabled: adminUser });
  const voided = useQuery({ queryKey: qk.voidedOrders, queryFn: tools.orders.voided, enabled: adminUser });
  const [stock, setStock] = useState<boolean | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const removeAll = useMutation({
    mutationFn: () => tools.orders.voidSimulated(stock ?? settings.data?.void_update_stock ?? false),
    onSuccess: (n) => {
      setMessage(`${n} simulated ${n === 1 ? "order" : "orders"} voided. Their copies stay below; voided orders can be brought back.`);
      void qc.invalidateQueries({ queryKey: qk.simulatedOrders });
      void qc.invalidateQueries({ queryKey: qk.voidedOrders });
      void qc.invalidateQueries({ queryKey: qk.adminLog() });
    },
    onError: (e) => setMessage(describeAdminToolsError(e)),
  });
  if (!adminUser) return <p className="text-muted">Only admins see simulations.</p>;
  const voidedIds = new Set((voided.data ?? []).map((v) => v.order_id));
  const live = (copies.data ?? []).filter((c) => !voidedIds.has(c.order_id));
  const running = (sims.data ?? []).filter((s) => s.status === "queued" || s.status === "running");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Simulations</h1>
        <Link href="/orders/new" className="ml-auto"><Button variant="accent">Simulate an order</Button></Link>
      </div>
      <p className="text-sm text-muted">
        Simulated orders are real orders in every screen and report. This page keeps a copy of each, so they can all be removed at once and your figures stay clean.
        {settings.data && !settings.data.simulator_online ? " The ride simulator is not running here (it runs with the test environment)." : ""}
      </p>

      {running.length ? (
        <Card title={`Running now (${running.length})`}>
          <div className="space-y-6">{running.map((s) => <SimulationProgress key={s.id} id={s.id} />)}</div>
        </Card>
      ) : null}

      <Card title="Remove simulated orders">
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span>{live.length} simulated {live.length === 1 ? "order is" : "orders are"} still in the live data.</span>
          <Checkbox label="Put delivered items back in the stock register" checked={stock ?? settings.data?.void_update_stock ?? false} onChange={(e) => setStock(e.target.checked)} />
          <Button variant="danger" disabled={!live.length || running.length > 0} loading={removeAll.isPending} onClick={() => confirm(`Void all ${live.length} simulated orders?`) && removeAll.mutate()}>Void all simulated orders</Button>
        </div>
        {running.length ? <p className="mt-2 text-xs text-muted">Wait for running simulations to finish first.</p> : null}
        {message ? <p className="mt-2 text-sm">{message}</p> : null}
      </Card>

      <h2 className="text-lg font-semibold">Simulated orders</h2>
      {copies.isLoading ? <Spinner /> : (
        <Table head={["Order", "Section", "Status", "Total", "Simulated", ""]}>
          {(copies.data ?? []).map((c) => {
            const o = c.snapshot?.order;
            const isVoided = voidedIds.has(c.order_id);
            return (
              <tr key={c.order_id}>
                <td className="px-3 py-2 font-semibold">{isVoided ? `#${c.order_number}` : <Link href={`/orders/${c.order_id}`} className="text-primary">#{c.order_number}</Link>}</td>
                <td className="px-3 py-2">{CHANNEL[o?.channel ?? ""] ?? "—"}</td>
                <td className="px-3 py-2">{o?.status ? <Badge value={o.status} label={STATUS_LABEL[o.status as OrderStatus]} /> : "—"}</td>
                <td className="px-3 py-2">{formatInr(o?.total ?? 0)}</td>
                <td className="px-3 py-2 text-muted">{fmtDate(c.created_at)}</td>
                <td className="px-3 py-2 text-xs text-muted">{isVoided ? "voided" : ""}</td>
              </tr>
            );
          })}
          {copies.data?.length === 0 ? <tr><td colSpan={6} className="px-3 py-6 text-center text-muted">No simulated orders yet.</td></tr> : null}
        </Table>
      )}
    </div>
  );
}
