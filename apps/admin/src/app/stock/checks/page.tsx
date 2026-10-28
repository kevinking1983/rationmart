"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { Button, Card, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { KIND_LABEL, admin, describeError, qk } from "@/lib/api";
import { useAuth } from "@/stores/auth";

/** Which items to count first (a fixed score, with its reasons), and "can't find" reports from packing. */
export default function StockChecksPage() {
  const qc = useQueryClient();
  const globalStore = useAuth((s) => s.storeId);
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const locations = useMemo(() => (stores.data ?? []).filter((s) => s.kind !== "retailer"), [stores.data]);
  const [picked, setPicked] = useState("");
  const storeId = [picked, globalStore ?? ""].find((id) => locations.some((l) => l.id === id)) ?? locations[0]?.id ?? "";
  const priorities = useQuery({ queryKey: ["stock-checks", storeId], queryFn: () => admin.stockChecks.priorities(storeId), enabled: !!storeId });
  const reports = useQuery({ queryKey: ["pick-failures", storeId], queryFn: () => admin.stockChecks.openReports(storeId), enabled: !!storeId });
  const [error, setError] = useState<string | null>(null);
  const resolve = useMutation({
    mutationFn: (productId: string) => admin.stockChecks.resolve(storeId, productId, "Checked"),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["stock-checks", storeId] }); void qc.invalidateQueries({ queryKey: ["pick-failures", storeId] }); },
    onError: (e) => setError(describeError(e)),
  });
  if (stores.isLoading) return <Spinner />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-2xl font-bold">Stock checks</h1>
          <p className="text-sm text-muted">Count these first. The order comes from a fixed score: “can&apos;t find” reports, recent corrections, how fast an item moves, days since its last count, and stock about to expire.</p>
        </div>
        <div className="ml-auto w-64"><Select label="Location" value={storeId} onChange={(e) => setPicked(e.target.value)}>
          {locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({KIND_LABEL[l.kind]})</option>)}
        </Select></div>
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}

      <Card title={`"Can't find" reports (${reports.data?.length ?? 0})`}>
        {reports.isLoading ? <Spinner /> : reports.data?.length ? (
          <ul className="divide-y divide-divider text-sm">
            {reports.data.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="font-mono text-xs text-muted">{r.products?.item_code}</span>
                <span className="font-medium">{r.products?.name} <span className="text-muted">· {r.products?.unit_label}</span></span>
                {r.note ? <span className="text-muted">“{r.note}”</span> : null}
                {r.order_id ? <Link href={`/orders/${r.order_id}`} className="text-primary">order</Link> : null}
                <span className="ml-auto text-xs text-muted">{fmtDate(r.created_at)}</span>
                <Button size="sm" variant="secondary" loading={resolve.isPending && resolve.variables === r.product_id} onClick={() => resolve.mutate(r.product_id)}>Checked</Button>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">No open reports. Pickers report an item they cannot find from the order page while packing.</p>}
        <p className="mt-2 text-xs text-muted">Count the item (Stock register &gt; Physical count); the count corrects the register if it really is missing. Then mark it checked.</p>
      </Card>

      <Card title="Count these first">
        {priorities.isLoading ? <Spinner /> : (
          <Table head={["Item", "Rack", "Stock", "Can't find", "Corrections (30 d)", "Moves (7 d)", "Last counted", "Expiring (7 d)"]}>
            {(priorities.data ?? []).map((p) => (
              <tr key={p.product_id}>
                <td className="px-3 py-2">{p.name} <span className="block text-xs text-muted">{p.item_code} · {p.unit_label}</span></td>
                <td className="px-3 py-2 font-mono text-xs">{p.bin ?? "—"}</td>
                <td className="px-3 py-2">{p.quantity}</td>
                <td className={`px-3 py-2 ${p.cant_find ? "font-bold text-danger" : "text-muted"}`}>{p.cant_find}</td>
                <td className="px-3 py-2">{p.corrections}</td>
                <td className="px-3 py-2">{p.moves_7d}</td>
                <td className="px-3 py-2 text-muted">{p.days_since_count === null ? "Never" : `${p.days_since_count} day(s) ago`}</td>
                <td className="px-3 py-2">{p.expiring || "—"}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
