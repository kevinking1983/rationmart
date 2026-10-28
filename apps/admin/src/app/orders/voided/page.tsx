"use client";

import { STATUS_LABEL, describeAdminToolsError } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Button, Spinner, Table, fmtDate } from "@/components/ui";
import { qk, tools } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr, type OrderStatus } from "@ration/shared";

export default function VoidedOrdersPage() {
  const qc = useQueryClient();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const voided = useQuery({ queryKey: qk.voidedOrders, queryFn: tools.orders.voided, enabled: adminUser });
  const [error, setError] = useState<string | null>(null);
  const [list, setList] = useState<"real" | "simulated">("real");
  const unvoid = useMutation({
    mutationFn: tools.orders.unvoid,
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: qk.voidedOrders });
      void qc.invalidateQueries({ queryKey: qk.adminLog() });
      void qc.invalidateQueries({ queryKey: ["admin-orders"] });
    },
    onError: (e) => setError(describeAdminToolsError(e)),
  });
  if (!adminUser) return <p className="text-muted">Only admins see voided orders.</p>;
  const rows = (voided.data ?? []).filter((v) => v.simulated === (list === "simulated"));
  const count = (sim: boolean) => (voided.data ?? []).filter((v) => v.simulated === sim).length;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Voided orders</h1>
        <p className="text-sm text-muted">Kept apart from the live orders, with everything they had. Bring one back and it returns to every screen exactly as it was.</p>
      </div>
      <div className="inline-flex rounded-lg border border-border p-1 text-sm" role="tablist">
        {(["real", "simulated"] as const).map((k) => (
          <button key={k} role="tab" aria-selected={list === k} onClick={() => setList(k)} className={`rounded-md px-3 py-1.5 font-semibold ${list === k ? "bg-primary text-white" : "text-primary"}`}>
            {k === "real" ? `Real orders removed (${count(false)})` : `Simulated orders removed (${count(true)})`}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted">
        {list === "real"
          ? "Orders that went through a real delivery. Their sale lines stay in the stock register unless the items came back."
          : "Simulated orders. Their stock lines were removed with them; bringing one back puts them back."}
      </p>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {voided.isLoading ? <Spinner /> : (
        <Table head={["Order", "Status then", "Total", "Placed", "Voided", "By", "Reason", ""]}>
          {rows.map((v) => (
            <tr key={v.id}>
              <td className="px-3 py-2 font-semibold">#{v.order_number}</td>
              <td className="px-3 py-2">{v.status ? STATUS_LABEL[v.status as OrderStatus] ?? v.status : "—"}</td>
              <td className="px-3 py-2">{formatInr(v.total ?? 0)}</td>
              <td className="px-3 py-2 text-muted">{v.order_created_at ? fmtDate(v.order_created_at) : "—"}</td>
              <td className="px-3 py-2 text-muted">{fmtDate(v.voided_at)}{v.stock_returned ? " · items back in stock" : ""}</td>
              <td className="px-3 py-2">{v.profiles?.full_name ?? v.profiles?.phone ?? "—"}</td>
              <td className="px-3 py-2 text-muted">{v.reason ?? "—"}</td>
              <td className="px-3 py-2 text-right">
                <Button size="sm" variant="secondary" loading={unvoid.isPending && unvoid.variables === v.id} onClick={() => confirm(`Bring order #${v.order_number} back?`) && unvoid.mutate(v.id)}>Bring back</Button>
              </td>
            </tr>
          ))}
          {voided.isSuccess && rows.length === 0 ? <tr><td colSpan={8} className="px-3 py-6 text-center text-muted">{list === "real" ? "No real orders voided." : "No simulated orders voided."}</td></tr> : null}
        </Table>
      )}
      <p className="text-xs text-muted">Every void and restore is in the <Link href="/admin-log" className="text-primary">admin log</Link>.</p>
    </div>
  );
}
