"use client";

import type { ReorderSuggestion } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { EmptyState, NotForRole, PageHead, StatGrid } from "@/components/page-head";
import { AiBadge, Button, Card, Field, Select, Spinner, Stat, Table, toPaise } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { admin, describeBuyingError, purchasing, qk } from "@/lib/api";
import { reorderChosen, reorderShown } from "@/lib/reorder-chosen";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

/**
 * What to order, from a fixed formula: the demand forecast (AI, when it is on; lines marked AI) or average daily sales over 28 days counted only on
 * days the item was in stock, lead time, cover days and a safety buffer, rounded to case size and
 * minimum order, optionally within a budget. A person reviews and creates the orders.
 * forecast build (0188, point 144): it also counts the morning deliveries families already booked (plain
 * counting, forecast On or Off), and marks what falls short before the supplier can deliver; "Needs you today"
 * opens it with ?view=short&store=… (only those lines, at that store).
 */
export default function ReorderSuggestionsPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const locations = useMemo(() => (stores.data ?? []).filter((s) => s.kind === "dark_store" || s.kind === "godown"), [stores.data]);
  const [picked, setPicked] = useState("");
  const storeId = locations.some((l) => l.id === picked) ? picked : locations[0]?.id ?? "";
  const [shortOnly, setShortOnly] = useState(false);
  useUrlFilters({ store: setPicked, view: (v) => setShortOnly(v === "short") });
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
  // rv-screens3: the drafts hold the lines on screen only ("Only what falls short" hides the others).
  const chosen = reorderChosen(rows.data ?? [], { shortOnly, skip, budgetSet: budgetPaise !== null });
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
  if (!adminUser) return <NotForRole crumbs={["Buying"]} title="Reorder suggestions" />;
  // console2 build (p30): the mockup's number row, from the same lines.
  const all = rows.data ?? [];
  const noSupplier = all.filter((r) => !r.supplier_id).length;
  const runningOut = all.filter((r) => r.days_left !== null && r.days_left <= r.lead_days).length;
  const short = all.filter((r) => (r.short_by ?? 0) > 0).length;
  const booked = all.filter((r) => (r.booked ?? 0) > 0).length;
  const shown = reorderShown(all, shortOnly);

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Buying"]} title="Reorder suggestions" sub={<p>Suggestions from a fixed formula, not decisions: change quantities, untick lines, then create draft purchase orders (one per supplier) to review and send. Lines marked <AiBadge /> are sized from the demand forecast (Reports &gt; Forecast) when it is on.</p>} actions={<ExtensionStatsFilter report="reorder" />} />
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
      {all.length ? (
        <StatGrid cols={4}>
          <Stat label="Lines suggested" value={all.length} sub={noSupplier ? `${noSupplier} without a supplier` : "every one has a supplier"} />
          <Stat label="Chosen" value={chosen.length} sub="items ticked" />
          <Stat label="Chosen value" value={formatInr(total)} sub="at the last prices" tone="mint" />
          <Stat label="Running out before delivery" value={runningOut} sub="days left ≤ lead time" tone={runningOut ? "danger" : "card"} />
        </StatGrid>
      ) : null}
      {all.length ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className={short ? "font-semibold text-danger-ink" : "text-muted"}>{short} falling short before the supplier can deliver</span>
          <span className="text-muted">· {booked} with morning deliveries already booked (counted)</span>
          <span className="ml-auto" />
          <Button size="sm" variant="secondary" onClick={() => setShortOnly(!shortOnly)}>{shortOnly ? "Show all lines" : "Only what falls short"}</Button>
        </div>
      ) : null}
      {rows.isLoading ? <Spinner /> : rows.isSuccess && !all.length ? (
        <EmptyState title="Nothing needs reordering here" hint="No item that has sold in the last 28 days runs short within its lead time and cover." />
      ) : (
        <Card><Table head={["", "Item", "Supplier", "Available", "On order", "Booked", "Sells / day", "Days left", "Suggested", "Cost", "Why"]}>
          {shown.map((r) => {
            const out = budgetPaise !== null && !r.within_budget;
            return (
              <tr key={r.product_id} className={out || !r.supplier_id ? "text-muted" : ""}>
                <td className="px-3 py-2"><input type="checkbox" checked={!!r.supplier_id && !out && !skip[r.product_id]} disabled={!r.supplier_id || out} onChange={(e) => setSkip({ ...skip, [r.product_id]: !e.target.checked })} className="h-4 w-4 accent-primary" aria-label={`Order ${r.name}`} /></td>
                <td className="px-3 py-2"><span className="font-bold">{r.name}</span> <span className="block text-xs text-muted">{r.item_code} · {r.unit_label}</span></td>
                <td className="px-3 py-2">{r.supplier ?? <span className="text-danger-ink">None set</span>}</td>
                <td className="px-3 py-2">{r.available}</td>
                <td className="px-3 py-2">{r.on_order || "—"}</td>
                <td className="px-3 py-2">{r.booked ? <span title="Morning deliveries booked and paid for, not made into orders yet: plain counting">{r.booked}</span> : "—"}{r.short_by ? <span className="block text-xs font-semibold text-danger-ink">{r.short_by} short</span> : null}</td>
                <td className="px-3 py-2">{r.daily_demand}</td>
                <td className={`px-3 py-2 ${r.days_left !== null && r.days_left <= r.lead_days ? "font-semibold text-danger-ink" : ""}`}>{r.days_left ?? "—"}</td>
                <td className="px-3 py-2"><input value={qty[r.product_id] ?? String(r.suggested)} onChange={(e) => setQty({ ...qty, [r.product_id]: e.target.value.replace(/\D/g, "") })} className="h-8 w-16 rounded border border-line px-2" inputMode="numeric" aria-label={`Quantity of ${r.name}`} /></td>
                <td className="px-3 py-2">{r.unit_price ? formatInr(r.unit_price * qtyOf(r)) : "—"}{out ? <span className="block text-xs">over budget</span> : null}</td>
                <td className="max-w-xs px-3 py-2 text-xs text-muted">{r.basis === "forecast" ? <span className="mr-1" title="Sized from the demand forecast (AI). Check it: you decide."><AiBadge /></span> : null}{r.reason}</td>
              </tr>
            );
          })}
        </Table></Card>
      )}
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-base">Chosen: <b>{chosen.length}</b> item(s), <b>{formatInr(total)}</b></span>
          <span className="ml-auto" />
          <Button disabled={!chosen.length} loading={create.isPending} onClick={() => { setError(null); create.mutate(); }}>Create draft purchase orders</Button>
        </div>
        {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
        <p className="mt-2 text-xs text-muted">Items without a preferred supplier cannot be ordered from here: set one under Suppliers &gt; Items. Creating opens Purchase orders with one draft per supplier, for a person to check and send.</p>
      </Card>
    </div>
  );
}
