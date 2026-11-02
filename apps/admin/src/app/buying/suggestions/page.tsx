"use client";

import type { ReorderSuggestion } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { Button, Card, Field, Select, Spinner, Table, toPaise } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { admin, describeBuyingError, purchasing, qk } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

/**
 * What to order, from a fixed formula: the demand forecast (AI, when it is on; lines marked AI) or average daily sales over 28 days counted only on
 * days the item was in stock, lead time, cover days and a safety buffer, rounded to case size and
 * minimum order, optionally within a budget. A person reviews and creates the orders.
 */
export default function ReorderSuggestionsPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const locations = useMemo(() => (stores.data ?? []).filter((s) => s.kind === "dark_store" || s.kind === "godown"), [stores.data]);
  const [picked, setPicked] = useState("");
  const storeId = locations.some((l) => l.id === picked) ? picked : locations[0]?.id ?? "";
  const [budget, setBudget] = useState("");
  const [cover, setCover] = useState(7);
  const [safety, setSafety] = useState(2);
  const budgetPaise = budget.trim() ? toPaise(budget) : null;
  // A built-in extension may serve the numbers while its filter is on (src/extension).
  const source = useStatsSource();
  const rows = useQuery({
    queryKey: ["reorder", storeId, budgetPaise, cover, safety, source?.key ?? ""],
    queryFn: () => (source ? source.load("reorder", { storeId, budget: budgetPaise, coverDays: cover, safetyDays: safety }) : purchasing.suggestions(storeId, budgetPaise, cover, safety)),
    enabled: adminUser && !!storeId,
  });
  const [qty, setQty] = useState<Record<string, string>>({});
  const [skip, setSkip] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const chosen = (rows.data ?? []).filter((r) => r.supplier_id && !skip[r.product_id] && (budgetPaise === null || r.within_budget));
  const qtyOf = (r: ReorderSuggestion) => Number(qty[r.product_id] ?? r.suggested) || 0;
  const total = chosen.reduce((n, r) => n + (r.unit_price ?? 0) * qtyOf(r), 0);
  const create = useMutation({
    mutationFn: async () => {
      const bySupplier = new Map<string, ReorderSuggestion[]>();
      for (const r of chosen) if (qtyOf(r) > 0) bySupplier.set(r.supplier_id!, [...(bySupplier.get(r.supplier_id!) ?? []), r]);
      if (!bySupplier.size) throw new Error("Nothing chosen to order");
      for (const [supplierId, lines] of bySupplier) {
        await purchasing.orders.save(null, supplierId, storeId, lines.map((r) => ({ product_id: r.product_id, quantity: qtyOf(r), unit_price: r.unit_price })));
      }
      return bySupplier.size;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["purchase-orders"] }); router.push("/buying/orders"); },
    onError: (e) => setError(describeBuyingError(e)),
  });
  if (!adminUser) return <p className="text-muted">Only admins see reorder suggestions.</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-2xl font-bold">Reorder suggestions</h1>
          <p className="text-sm text-muted">Suggestions from a fixed formula, not decisions: change quantities, untick lines, then create draft purchase orders (one per supplier) to review and send. Lines marked AI are sized from the demand forecast (Reports &gt; Forecast) when it is on.</p>
        </div>
        <ExtensionStatsFilter report="reorder" />
      </div>
      <Card>
        <div className="grid gap-3 md:grid-cols-4">
          <Select label="Location" value={storeId} onChange={(e) => setPicked(e.target.value)}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.code})</option>)}
          </Select>
          <Field label="Cash available for this order (₹, optional)" value={budget} onChange={(e) => setBudget(e.target.value)} inputMode="decimal" placeholder="No limit" />
          <Field label="Cover (days of stock after delivery)" value={String(cover)} onChange={(e) => setCover(Math.max(1, Math.min(60, Number(e.target.value.replace(/\D/g, "")) || 1)))} inputMode="numeric" />
          <Field label="Safety buffer (days)" value={String(safety)} onChange={(e) => setSafety(Math.max(0, Math.min(30, Number(e.target.value.replace(/\D/g, "")) || 0)))} inputMode="numeric" />
        </div>
        <p className="mt-2 text-xs text-muted">With a budget, the items closest to running out are kept first; the rest are shown as over budget.</p>
      </Card>
      {rows.isLoading ? <Spinner /> : (
        <Table head={["", "Item", "Supplier", "Available", "On order", "Sells / day", "Days left", "Suggested", "Cost", "Why"]}>
          {(rows.data ?? []).map((r) => {
            const out = budgetPaise !== null && !r.within_budget;
            return (
              <tr key={r.product_id} className={out || !r.supplier_id ? "text-muted" : ""}>
                <td className="px-3 py-2"><input type="checkbox" checked={!!r.supplier_id && !out && !skip[r.product_id]} disabled={!r.supplier_id || out} onChange={(e) => setSkip({ ...skip, [r.product_id]: !e.target.checked })} className="h-4 w-4 accent-primary" aria-label={`Order ${r.name}`} /></td>
                <td className="px-3 py-2">{r.name} <span className="block text-xs text-muted">{r.item_code} · {r.unit_label}</span></td>
                <td className="px-3 py-2">{r.supplier ?? <span className="text-danger">None set</span>}</td>
                <td className="px-3 py-2">{r.available}</td>
                <td className="px-3 py-2">{r.on_order || "—"}</td>
                <td className="px-3 py-2">{r.daily_demand}</td>
                <td className={`px-3 py-2 ${r.days_left !== null && r.days_left <= r.lead_days ? "font-semibold text-danger" : ""}`}>{r.days_left ?? "—"}</td>
                <td className="px-3 py-2"><input value={qty[r.product_id] ?? String(r.suggested)} onChange={(e) => setQty({ ...qty, [r.product_id]: e.target.value.replace(/\D/g, "") })} className="h-8 w-16 rounded border border-border px-2" inputMode="numeric" aria-label={`Quantity of ${r.name}`} /></td>
                <td className="px-3 py-2">{r.unit_price ? formatInr(r.unit_price * qtyOf(r)) : "—"}{out ? <span className="block text-xs">over budget</span> : null}</td>
                <td className="max-w-xs px-3 py-2 text-xs text-muted">{r.basis === "forecast" ? <span className="mr-1 rounded bg-accent px-1 font-bold text-ink" title="Sized from the demand forecast (AI). Check it: you decide.">AI</span> : null}{r.reason}</td>
              </tr>
            );
          })}
          {rows.isSuccess && !rows.data.length ? <tr><td colSpan={10} className="px-3 py-6 text-center text-muted">Nothing needs reordering here: no item that has sold in the last 28 days runs short within its lead time and cover.</td></tr> : null}
        </Table>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm">Chosen: <b>{chosen.length}</b> item(s), <b>{formatInr(total)}</b></span>
        <Button disabled={!chosen.length} loading={create.isPending} onClick={() => { setError(null); create.mutate(); }}>Create draft purchase orders</Button>
        {error ? <span className="text-sm text-danger">{error}</span> : null}
      </div>
      <p className="text-xs text-muted">Items without a preferred supplier cannot be ordered from here: set one under Suppliers &gt; Items.</p>
    </div>
  );
}
