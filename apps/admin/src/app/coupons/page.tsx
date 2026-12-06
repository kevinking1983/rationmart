"use client";

import type { CouponRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { PromoTargeting, promoDates, promoReachText, type PromoReach } from "@/components/promo-targeting";
import { useDialog } from "@/components/dialog";
import { EmptyState, PageHead, Tag } from "@/components/page-head";
import { Button, Card, Checkbox, Field, Select, Spinner, Table, rupees, toPaise } from "@/components/ui";
import { WelcomeRefusalsCard } from "@/components/welcome-home";
import { admin, describeError, qk } from "@/lib/api";

const reachOf = (c: Partial<CouponRow>): PromoReach => ({
  starts_at: c.starts_at ?? null, ends_at: c.ends_at ?? null, store_ids: c.store_ids ?? [], pincodes: c.pincodes ?? [],
  sections: c.sections ?? [], new_customers: c.first_order_only ?? false, inactive_days: c.inactive_days ?? null,
});

function CouponForm({ initial, onDone }: { initial: Partial<CouponRow>; onDone: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState(initial);
  const [reach, setReach] = useState<PromoReach>(() => reachOf(initial));
  const [value, setValue] = useState(initial.discount_type === "percent" ? String(initial.discount_value ?? 0) : rupees(initial.discount_value));
  const [max, setMax] = useState(initial.max_discount === null || initial.max_discount === undefined ? "" : rupees(initial.max_discount));
  const [min, setMin] = useState(rupees(initial.min_order_amount));
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      if (reach.starts_at && reach.ends_at && reach.ends_at <= reach.starts_at) throw new Error("The end must be after the start.");
      return admin.coupons.upsert({
        ...(f.id ? { id: f.id } : {}),
        code: (f.code ?? "").toUpperCase().trim(),
        title: f.title ?? "",
        description: f.description ?? null,
        discount_type: f.discount_type ?? "flat",
        discount_value: f.discount_type === "percent" ? Number(value) || 0 : toPaise(value),
        max_discount: max.trim() === "" ? null : toPaise(max),
        min_order_amount: toPaise(min),
        per_user_limit: f.per_user_limit ?? 1,
        total_limit: f.total_limit ?? null,
        is_active: f.is_active ?? true,
        listed: f.listed ?? true,
        starts_at: reach.starts_at,
        ends_at: reach.ends_at,
        store_ids: reach.store_ids,
        pincodes: reach.pincodes,
        sections: reach.sections,
        first_order_only: reach.new_customers,
        inactive_days: reach.inactive_days,
      });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: qk.coupons }); onDone(); },
    onError: (e) => setError(e instanceof Error && !("code" in e) ? e.message : describeError(e)),
  });
  return (
    <form className="grid gap-3 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Code" value={f.code ?? ""} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} required />
      <Field label="Title" value={f.title ?? ""} onChange={(e) => setF({ ...f, title: e.target.value })} required />
      <Select label="Type" value={f.discount_type ?? "flat"} onChange={(e) => setF({ ...f, discount_type: e.target.value as CouponRow["discount_type"] })}><option value="flat">Flat amount</option><option value="percent">Percentage</option><option value="free_delivery">Free delivery</option></Select>
      <Field label={f.discount_type === "percent" ? "Discount (%)" : "Discount (₹)"} value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" disabled={f.discount_type === "free_delivery"} />
      <Field label="Max discount (₹, optional)" value={max} onChange={(e) => setMax(e.target.value)} inputMode="decimal" />
      <Field label="Minimum order (₹)" value={min} onChange={(e) => setMin(e.target.value)} inputMode="decimal" />
      <Field label="Uses per customer" value={String(f.per_user_limit ?? 1)} onChange={(e) => setF({ ...f, per_user_limit: Number(e.target.value) || 1 })} inputMode="numeric" />
      <Field label="Total uses (blank = unlimited)" value={f.total_limit === null || f.total_limit === undefined ? "" : String(f.total_limit)} onChange={(e) => setF({ ...f, total_limit: e.target.value === "" ? null : Number(e.target.value) })} inputMode="numeric" />
      <Field label="Description" value={f.description ?? ""} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <PromoTargeting value={reach} onChange={setReach} newLabel="New customers only (first order)" />
      <div className="flex flex-wrap items-center gap-4 md:col-span-3">
        <Checkbox label="Active" checked={f.is_active ?? true} onChange={(e) => setF({ ...f, is_active: e.target.checked })} />
        <Checkbox label="Show in the coupon list at checkout" checked={f.listed ?? true} onChange={(e) => setF({ ...f, listed: e.target.checked })} />
        <span className="text-xs text-muted">Unticked: a private code. Customers who know it can type it at checkout; it is never listed.</span>
      </div>
      {error ? <p className="text-sm text-danger-ink md:col-span-3">{error}</p> : null}
      <div className="flex gap-2 md:col-span-3"><Button type="submit" loading={save.isPending}>Save coupon</Button><Button type="button" variant="ghost" onClick={onDone}>Cancel</Button></div>
    </form>
  );
}

export default function CouponsPage() {
  const qc = useQueryClient();
  const ask = useDialog();
  const coupons = useQuery({ queryKey: qk.coupons, queryFn: admin.coupons.list });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const [editing, setEditing] = useState<Partial<CouponRow> | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: admin.coupons.remove,
    onSuccess: (r) => { setNote(r === "archived" ? "The coupon was used, so it is switched off and kept for its orders; it no longer shows here." : "Deleted."); void qc.invalidateQueries({ queryKey: qk.coupons }); },
    onError: (e) => setNote(describeError(e)),
  });
  const storeName = (id: string) => stores.data?.find((s) => s.id === id)?.code ?? "a store";
  // Refund coupons (one customer's own) are made by support; they are listed after the others.
  const list = [...(coupons.data ?? [])].sort((a, b) => Number(!!a.user_id) - Number(!!b.user_id) || a.code.localeCompare(b.code));
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main"]} title="Coupons" sub="Codes customers type or pick at checkout, with who can use them and when."
        actions={<Button onClick={() => setEditing({ code: "", title: "", discount_type: "flat", discount_value: 0, min_order_amount: 0, per_user_limit: 1, is_active: true, listed: true })}>+ New coupon</Button>} />
      {editing ? <Card title={editing.id ? "Edit coupon" : "New coupon"}><CouponForm key={editing.id ?? "new"} initial={editing} onDone={() => setEditing(null)} /></Card> : null}
      {note ? <p className={`rounded-box border px-4 py-3 text-sm ${remove.isError ? "border-danger bg-danger-tint text-danger-ink" : "border-mint-ink bg-mint"}`}>{note}</p> : null}
      {coupons.isLoading ? <Spinner /> : !list.length ? <EmptyState title="No coupons yet" hint={<>Add one with + New coupon. Refund coupons made for a customer show here too.</>} /> : (
        <Card><Table head={["Code", "Title", "Discount", "Min order", "Dates", "Who", "Used", "Active", ""]}>
          {list.map((c) => (
            <tr key={c.id}>
              <td className="px-3 py-2 font-mono font-bold">{c.code}{c.listed === false ? <span className="block font-sans text-xs font-normal text-muted">private</span> : null}{c.user_id ? <span className="block font-sans text-xs font-normal text-muted">refund coupon</span> : null}</td>
              <td className="px-3 py-2">{c.title}</td>
              <td className="px-3 py-2">{c.discount_type === "percent" ? `${c.discount_value}%` : c.discount_type === "free_delivery" ? "Free delivery" : `₹${rupees(c.discount_value)}`}{c.max_discount ? ` (max ₹${rupees(c.max_discount)})` : ""}</td>
              <td className="px-3 py-2">₹{rupees(c.min_order_amount)}</td>
              <td className="px-3 py-2 text-xs">{promoDates(c.starts_at, c.ends_at)}</td>
              <td className="px-3 py-2 text-xs">{c.user_id ? "One customer" : promoReachText({ store_ids: c.store_ids ?? [], pincodes: c.pincodes ?? [], sections: c.sections ?? [], new_customers: c.first_order_only, inactive_days: c.inactive_days ?? null }, storeName, "first order")}</td>
              <td className="px-3 py-2">{c.used_count}{c.total_limit ? ` / ${c.total_limit}` : ""}</td>
              <td className="px-3 py-2">{c.is_active ? <Tag tone="mint">Yes</Tag> : <Tag tone="grey">No</Tag>}</td>
              <td className="px-3 py-2 text-right"><span className="flex flex-col items-end gap-1"><Button size="sm" variant="secondary" onClick={() => { setEditing(c); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</Button><Button size="sm" variant="ghost" className="font-bold text-primary-ink" loading={remove.isPending && remove.variables === c.id} onClick={async () => { if (await ask.confirm({ title: `Delete coupon ${c.code}?`, body: "A coupon that was used is switched off and kept for its orders.", confirmLabel: "Delete", danger: true })) remove.mutate(c.id); }}>Delete</Button></span></td>
            </tr>
          ))}
        </Table></Card>
      )}
      {/* sources build (0190): welcome offers refused at the same home (review point 152), shown once the switch was On. */}
      <WelcomeRefusalsCard />
    </div>
  );
}
