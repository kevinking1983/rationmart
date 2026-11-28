"use client";

import type { ClaimReason, ClaimStatus } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ProductPicker } from "@/components/product-picker";
import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead } from "@/components/page-head";
import { Badge, Button, Card, Field, Select, Spinner, Stat, Table, fmtDate, toPaise } from "@/components/ui";
import { admin, describeBuyingError, purchasing, qk } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

const REASON: Record<ClaimReason, string> = { rejected_delivery: "Rejected at delivery", damaged: "Damaged", expired: "Expired", short: "Short delivered", quality: "Quality problem", price: "Charged above agreed price" };
const STATUS: Record<ClaimStatus, [string, string]> = { open: ["Open", "pending"], claimed: ["Claimed from supplier", "open"], credited: ["Credited", "resolved"], written_off: ["Written off", "closed"] };

/** Money to recover from suppliers: rejected, damaged, expired or short goods. */
export default function SupplierClaimsPage() {
  const qc = useQueryClient();
  const ask = useDialog();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [openOnly, setOpenOnly] = useState(true);
  const claims = useQuery({ queryKey: ["supplier-claims", openOnly], queryFn: () => purchasing.claims.list(openOnly), enabled: adminUser });
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: purchasing.suppliers.list, enabled: adminUser });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ supplier_id: "", store_id: "", product: null as null | { id: string; name: string }, reason: "damaged" as ClaimReason, quantity: "", amount: "", notes: "" });
  const [credit, setCredit] = useState<Record<string, { amount: string; reference: string }>>({});
  const [error, setError] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["supplier-claims"] });
  const create = useMutation({
    mutationFn: () => {
      if (!f.supplier_id) throw new Error("Choose the supplier");
      if (!f.amount.trim()) throw new Error("Enter the amount to claim");
      return purchasing.claims.create({ supplier_id: f.supplier_id, store_id: f.store_id || null, product_id: f.product?.id ?? null, reason: f.reason, quantity: Number(f.quantity) || null, amount: toPaise(f.amount), notes: f.notes || null });
    },
    onSuccess: () => { setError(null); setAdding(false); setF({ ...f, product: null, quantity: "", amount: "", notes: "" }); refresh(); },
    onError: (e) => setError(describeBuyingError(e)),
  });
  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: Exclude<ClaimStatus, "open"> }) => purchasing.claims.setStatus(id, status, credit[id]?.amount ? toPaise(credit[id].amount) : null, credit[id]?.reference),
    onSuccess: () => { setError(null); refresh(); },
    onError: (e) => setError(describeBuyingError(e)),
  });
  if (!adminUser) return <NotForRole crumbs={["Buying"]} title="Supplier claims" />;
  const openTotal = (claims.data ?? []).filter((c) => c.status === "open" || c.status === "claimed").reduce((n, c) => n + c.amount, 0);
  const shownCount = claims.data?.length ?? 0;
  const nOpen = (claims.data ?? []).filter((c) => c.status === "open").length;
  const nClaimed = (claims.data ?? []).filter((c) => c.status === "claimed").length;

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Buying"]} title="Supplier claims" sub="Money to recover from suppliers. Rejected goods at delivery open a claim automatically."
        actions={<>
          <div className="w-48"><Select label="Show" value={openOnly ? "open" : "all"} onChange={(e) => setOpenOnly(e.target.value === "open")}><option value="open">Open and claimed</option><option value="all">All</option></Select></div>
          <Button onClick={() => setAdding(true)}>+ New claim</Button>
        </>} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Open now" value={formatInr(openTotal)} sub="Open and claimed, still to come back" tone={openTotal ? "cream" : "card"} />
        {/* console2 build (p30): the mockup's second number, from the same list. */}
        {shownCount ? <Stat label="Claims shown" value={shownCount} sub={`${nOpen} open · ${nClaimed} claimed from the supplier`} /> : null}
      </div>
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      {adding ? (
        <Card title="New claim" actions={<Button size="sm" variant="ghost" onClick={() => setAdding(false)}>Close</Button>}>
          <div className="grid gap-3 md:grid-cols-3">
            <Select label="Supplier" value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })}><option value="">Choose…</option>{(suppliers.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
            <Select label="Location" value={f.store_id} onChange={(e) => setF({ ...f, store_id: e.target.value })}><option value="">—</option>{(stores.data ?? []).filter((s) => s.kind !== "retailer").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
            <Select label="Reason" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value as ClaimReason })}>{(Object.keys(REASON) as ClaimReason[]).map((r) => <option key={r} value={r}>{REASON[r]}</option>)}</Select>
            {f.product ? <p className="self-end pb-2 text-sm">Item: <b>{f.product.name}</b> <button className="text-xs font-bold text-primary-ink underline" onClick={() => setF({ ...f, product: null })}>change</button></p> : <ProductPicker label="Item (optional)" onPick={(p) => setF({ ...f, product: { id: p.id, name: p.name } })} />}
            <Field label="Units" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value.replace(/\D/g, "") })} inputMode="numeric" />
            <Field label="Amount to claim (₹)" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" required />
            <Field label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className="md:col-span-2" />
            <div className="self-end"><Button loading={create.isPending} onClick={() => create.mutate()}>Save claim</Button></div>
          </div>
        </Card>
      ) : null}
      {claims.isLoading ? <Spinner /> : claims.isSuccess && !claims.data.length ? (
        <EmptyState title={openOnly ? "No open claims" : "No claims yet"} hint="Rejected goods at delivery open one; + New claim adds one by hand." />
      ) : (
        <Card><Table head={["Supplier", "Reason", "Item", "Amount", "Status", "Opened", ""]}>
          {(claims.data ?? []).map((c) => (
            <tr key={c.id}>
              <td className="px-3 py-2 font-bold">{c.suppliers?.name}{c.purchase_orders ? <span className="block text-xs text-muted">{c.purchase_orders.po_number}</span> : null}</td>
              <td className="px-3 py-2">{REASON[c.reason]}{c.notes ? <span className="block text-xs text-muted">{c.notes}</span> : null}</td>
              <td className="px-3 py-2">{c.products ? `${c.products.name}${c.quantity ? ` × ${c.quantity}` : ""}` : "—"}</td>
              <td className="px-3 py-2">{formatInr(c.amount)}{c.credited_amount !== null ? <span className="block text-xs text-mint-ink">credited {formatInr(c.credited_amount)}{c.reference ? ` · ${c.reference}` : ""}</span> : null}</td>
              <td className="px-3 py-2"><Badge value={STATUS[c.status][1]} label={STATUS[c.status][0]} /></td>
              <td className="px-3 py-2 text-muted">{fmtDate(c.created_at)}</td>
              <td className="px-3 py-2">
                {c.status === "open" || c.status === "claimed" ? (
                  <div className="flex flex-wrap items-center justify-end gap-1">
                    {c.status === "open" ? <Button size="sm" variant="secondary" onClick={() => setStatus.mutate({ id: c.id, status: "claimed" })}>Claimed</Button> : null}
                    <input placeholder="₹ credited" value={credit[c.id]?.amount ?? ""} onChange={(e) => setCredit({ ...credit, [c.id]: { amount: e.target.value, reference: credit[c.id]?.reference ?? "" } })} className="h-8 w-20 rounded border border-line px-2 text-xs" inputMode="decimal" aria-label="Amount credited" />
                    <input placeholder="Credit note no." value={credit[c.id]?.reference ?? ""} onChange={(e) => setCredit({ ...credit, [c.id]: { amount: credit[c.id]?.amount ?? "", reference: e.target.value } })} className="h-8 w-28 rounded border border-line px-2 text-xs" aria-label="Credit note number" />
                    <Button size="sm" onClick={() => setStatus.mutate({ id: c.id, status: "credited" })}>Credited</Button>
                    <Button size="sm" variant="ghost" onClick={async () => { if (await ask.confirm({ title: `Write off this claim of ${formatInr(c.amount)}?`, body: `Nothing more is expected back from ${c.suppliers?.name ?? "the supplier"} for it.`, confirmLabel: "Write off", danger: true })) setStatus.mutate({ id: c.id, status: "written_off" }); }}>Write off</Button>
                  </div>
                ) : null}
              </td>
            </tr>
          ))}
        </Table></Card>
      )}
    </div>
  );
}
