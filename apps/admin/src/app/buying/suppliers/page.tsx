"use client";

import type { SupplierProductRow, SupplierRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ProductPicker } from "@/components/product-picker";
import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead } from "@/components/page-head";
import { Button, Card, Checkbox, Field, Spinner, Table, rupees, toPaise } from "@/components/ui";
import { describeBuyingError, purchasing } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function SupplierForm({ initial, onDone }: { initial: Partial<SupplierRow>; onDone: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ ...initial, min_order: initial.min_order_value ? rupees(initial.min_order_value) : "" });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      if (!f.name || f.name.trim().length < 2) throw new Error("Enter the supplier's name");
      const gstin = (f.gstin ?? "").trim().toUpperCase();
      if (gstin && !GSTIN.test(gstin)) throw new Error("Enter a valid 15-character GSTIN, or leave it empty");
      const { min_order, ...row } = f;
      return purchasing.suppliers.save({ ...row, name: f.name.trim(), gstin: gstin || null, min_order_value: min_order ? toPaise(min_order) : 0, lead_time_days: Number(f.lead_time_days ?? 2), payment_terms_days: Number(f.payment_terms_days ?? 0) });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["suppliers"] }); onDone(); },
    onError: (e) => setError(describeBuyingError(e)),
  });
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  return (
    <form className="grid gap-3 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Name" value={f.name ?? ""} onChange={(e) => set("name", e.target.value)} required />
      <Field label="Contact person" value={f.contact_name ?? ""} onChange={(e) => set("contact_name", e.target.value)} />
      <Field label="Phone" value={f.phone ?? ""} onChange={(e) => set("phone", e.target.value)} inputMode="tel" />
      <Field label="Email" value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} type="email" />
      <Field label="GSTIN" value={f.gstin ?? ""} onChange={(e) => set("gstin", e.target.value.toUpperCase())} maxLength={15} />
      <Field label="Address" value={f.address ?? ""} onChange={(e) => set("address", e.target.value)} />
      <Field label="Lead time (days from order to delivery)" value={String(f.lead_time_days ?? 2)} onChange={(e) => set("lead_time_days", e.target.value.replace(/\D/g, ""))} inputMode="numeric" />
      <Field label="Payment terms (days)" value={String(f.payment_terms_days ?? 0)} onChange={(e) => set("payment_terms_days", e.target.value.replace(/\D/g, ""))} inputMode="numeric" />
      <Field label="Minimum order value (₹)" value={f.min_order} onChange={(e) => set("min_order", e.target.value)} inputMode="decimal" />
      <Field label="Notes" value={f.notes ?? ""} onChange={(e) => set("notes", e.target.value)} className="md:col-span-2" />
      <div className="self-end pb-2"><Checkbox label="Active" checked={f.is_active ?? true} onChange={(e) => set("is_active", e.target.checked)} /></div>
      {error ? <p className="text-sm text-danger-ink md:col-span-3">{error}</p> : null}
      <div className="flex gap-2 md:col-span-3"><Button type="submit" loading={save.isPending}>Save supplier</Button><Button type="button" variant="ghost" onClick={onDone}>Cancel</Button></div>
    </form>
  );
}

function SupplierItems({ supplier }: { supplier: SupplierRow }) {
  const qc = useQueryClient();
  const items = useQuery({ queryKey: ["supplier-products", supplier.id], queryFn: () => purchasing.suppliers.products(supplier.id) });
  const [error, setError] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["supplier-products", supplier.id] });
  const save = useMutation({ mutationFn: purchasing.suppliers.saveProduct, onSuccess: () => { setError(null); refresh(); }, onError: (e) => setError(describeBuyingError(e)) });
  const remove = useMutation({ mutationFn: (productId: string) => purchasing.suppliers.removeProduct(supplier.id, productId), onSuccess: refresh, onError: (e) => setError(describeBuyingError(e)) });
  const ask = useDialog();
  const update = (r: SupplierProductRow, patch: Partial<SupplierProductRow>) => {
    const next = { ...r, ...patch };
    save.mutate({ supplier_id: next.supplier_id, product_id: next.product_id, supplier_code: next.supplier_code, case_size: next.case_size, min_order_qty: next.min_order_qty, last_price: next.last_price, is_preferred: next.is_preferred });
  };
  return (
    <Card title={`What ${supplier.name} supplies`}>
      <div className="space-y-3">
        <ProductPicker exclude={(items.data ?? []).map((i) => i.product_id)} onPick={(p) => save.mutate({ supplier_id: supplier.id, product_id: p.id, supplier_code: null, case_size: 1, min_order_qty: 1, last_price: null, is_preferred: false })} />
        {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        {items.isLoading ? <Spinner /> : items.isSuccess && !items.data.length ? <EmptyState compact title="No items yet" hint="Add the items this supplier delivers with the search above." /> : (
          <Table head={["Item", "Their code", "Case size", "Min. order", "Price (₹ / unit)", "Preferred", ""]}>
            {(items.data ?? []).map((r) => (
              <tr key={r.product_id}>
                <td className="px-3 py-2"><span className="font-bold">{r.products?.name}</span> <span className="block text-xs text-muted">{r.products?.item_code} · {r.products?.unit_label}</span></td>
                <td className="px-3 py-2"><input defaultValue={r.supplier_code ?? ""} onBlur={(e) => e.target.value !== (r.supplier_code ?? "") && update(r, { supplier_code: e.target.value || null })} className="h-8 w-24 rounded border border-line px-2" aria-label="Supplier's code" /></td>
                <td className="px-3 py-2"><input defaultValue={r.case_size} onBlur={(e) => Number(e.target.value) !== r.case_size && update(r, { case_size: Math.max(1, Number(e.target.value) || 1) })} className="h-8 w-16 rounded border border-line px-2" inputMode="numeric" aria-label="Case size" /></td>
                <td className="px-3 py-2"><input defaultValue={r.min_order_qty} onBlur={(e) => Number(e.target.value) !== r.min_order_qty && update(r, { min_order_qty: Math.max(1, Number(e.target.value) || 1) })} className="h-8 w-16 rounded border border-line px-2" inputMode="numeric" aria-label="Minimum order" /></td>
                <td className="px-3 py-2"><input defaultValue={r.last_price ? rupees(r.last_price) : ""} onBlur={(e) => { const v = e.target.value.trim() ? toPaise(e.target.value) : null; if (v !== r.last_price) update(r, { last_price: v }); }} className="h-8 w-24 rounded border border-line px-2" inputMode="decimal" aria-label="Price per unit" /></td>
                <td className="px-3 py-2"><input type="checkbox" checked={r.is_preferred} onChange={(e) => update(r, { is_preferred: e.target.checked })} className="h-4 w-4 accent-primary" aria-label="Preferred supplier for this item" /></td>
                <td className="px-3 py-2 text-right">{/* console2 build (p30): Remove asks first (it used to go at once). */}
                  <button className="text-xs font-bold text-danger-ink underline" onClick={async () => { if (await ask.confirm({ title: `Remove ${r.products?.name ?? "this item"} from ${supplier.name}?`, body: r.is_preferred ? "It is this item's preferred supplier: reorder suggestions then have no supplier for it until you choose another." : "Its code, case size and last price here are forgotten.", confirmLabel: "Remove", danger: true })) remove.mutate(r.product_id); }}>Remove</button></td>
              </tr>
            ))}
          </Table>
        )}
        <p className="text-xs text-muted">Preferred: the supplier reorder suggestions use for the item (one per item). Prices update automatically when an order is received.</p>
      </div>
    </Card>
  );
}

export default function SuppliersPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: purchasing.suppliers.list, enabled: adminUser });
  const [editing, setEditing] = useState<Partial<SupplierRow> | null>(null);
  const [open, setOpen] = useState<SupplierRow | null>(null);
  if (!adminUser) return <NotForRole crumbs={["Buying"]} title="Suppliers" />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Buying"]} title="Suppliers" sub="Who we buy from: contacts, GSTIN, lead times and minimum orders."
        actions={<Button onClick={() => setEditing({ is_active: true, lead_time_days: 2, payment_terms_days: 0 })}>+ New supplier</Button>} />
      {editing ? <Card title={editing.id ? "Edit supplier" : "New supplier"}><SupplierForm initial={editing} onDone={() => setEditing(null)} /></Card> : null}
      {suppliers.isLoading ? <Spinner /> : suppliers.isSuccess && !suppliers.data.length ? <EmptyState title="No suppliers yet" hint="Add one with + New supplier." /> : (
        <Card><Table head={["Supplier", "Phone", "GSTIN", "Lead time", "Min. order", "", ""]}>
          {(suppliers.data ?? []).map((s) => (
            <tr key={s.id} className={s.is_active ? "" : "text-muted"}>
              <td className="px-3 py-2 font-bold">{s.name}{s.is_active ? "" : " (inactive)"}<span className="block text-xs text-muted">{s.contact_name}</span></td>
              <td className="px-3 py-2">{s.phone ?? "—"}</td>
              <td className="px-3 py-2 font-mono text-xs">{s.gstin ?? "—"}</td>
              <td className="px-3 py-2">{s.lead_time_days} d</td>
              <td className="px-3 py-2">{s.min_order_value ? `₹${rupees(s.min_order_value)}` : "—"}</td>
              <td className="px-3 py-2"><Button size="sm" variant="secondary" onClick={() => { setOpen(s); window.setTimeout(() => document.getElementById("supplier-items")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); }}>Items</Button></td>
              <td className="px-3 py-2 text-right"><Button size="sm" variant="ghost" onClick={() => { setEditing(s); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</Button></td>
            </tr>
          ))}
        </Table></Card>
      )}
      {open ? <div id="supplier-items" className="scroll-mt-4"><SupplierItems key={open.id} supplier={open} /></div> : null}
    </div>
  );
}
