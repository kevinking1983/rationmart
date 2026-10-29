"use client";

import { NEXT_STATUS, STATUS_LABEL } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { Fragment, useState } from "react";

import { EditOrderPanel, OrderAdminLog, VoidOrderButton } from "@/components/order-admin";
import { SimulationProgress } from "@/components/simulation";
import { SubstitutePanel, prefText } from "@/components/substitute";
import { Badge, Button, Card, Spinner, fmtDate } from "@/components/ui";
import { admin, describeError, qk } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { isAdmin, isStaff, useAuth } from "@/stores/auth";
import { formatInr, type OrderStatus } from "@ration/shared";

export default function AdminOrderPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  // Support agents read orders here; they act on an order only through its ticket.
  const profile = useAuth((s) => s.profile);
  const canAct = isStaff(profile);
  const adminUser = isAdmin(profile);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const order = useQuery({
    queryKey: qk.order(id),
    queryFn: async () => {
      const { data, error: e } = await supabase.from("orders").select("*, order_items(*), order_events(*), payments(status, provider), profiles!orders_user_id_fkey(full_name, phone)").eq("id", id).maybeSingle();
      if (e) throw e;
      return data;
    },
  });
  const riders = useQuery({ queryKey: qk.riders, queryFn: admin.people.riders, enabled: canAct });
  // Ticket changes: the order as the customer placed it (what they still see) and what each ticket changed.
  const copy = useQuery({
    queryKey: ["order-customer-copy", id],
    queryFn: async () => {
      const { data } = await supabase.from("order_customer_copies").select("snapshot, edits").eq("order_id", id).maybeSingle();
      return data as { snapshot: { order: { subtotal: number; total: number }; items: { id: string; name: string; unit_label: string; quantity: number; line_total: number }[] }; edits: { ticket_number: string; at: string; lines: { item_id: string; from: number; to: number }[] }[] } | null;
    },
  });
  const [showOriginal, setShowOriginal] = useState(false);
  // Packing: each item's rack, and "can't find" reports from the picker.
  const packing = !!order.data && ["placed", "accepted", "packing"].includes(order.data.status as string);
  const bins = useQuery({
    queryKey: ["order-bins", id, order.data?.store_id],
    queryFn: async () => {
      const ids = ((order.data?.order_items ?? []) as { product_id: string }[]).map((i) => i.product_id);
      const { data } = await supabase.from("inventory").select("product_id, bin").eq("store_id", order.data!.store_id as string).in("product_id", ids);
      return new Map((data ?? []).map((r) => [r.product_id, r.bin as string | null]));
    },
    enabled: canAct && packing,
  });
  const [reported, setReported] = useState<Record<string, boolean>>({});
  const [replacing, setReplacing] = useState<string | null>(null);
  const cantFind = useMutation({
    mutationFn: (itemId: string) => admin.stockChecks.reportCantFind(itemId),
    onSuccess: (_, itemId) => setReported((r) => ({ ...r, [itemId]: true })),
    onError: (e) => setError(describeError(e)),
  });
  // A ride simulation playing (or played) this order.
  const simulation = useQuery({
    queryKey: ["order-simulation", id],
    queryFn: async () => {
      const { data } = await supabase.from("admin_simulations").select("id, status").eq("order_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      return data;
    },
    enabled: adminUser,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.order(id) });
    void qc.invalidateQueries({ queryKey: ["admin-orders"] });
  };
  const advance = useMutation({ mutationFn: (s: OrderStatus) => admin.orders.advance(id, s), onSuccess: refresh, onError: (e) => setError(describeError(e)) });
  const assign = useMutation({ mutationFn: (r: string | null) => admin.orders.assignRider(id, r), onSuccess: refresh, onError: (e) => setError(describeError(e)) });
  const cancel = useMutation({ mutationFn: () => admin.orders.cancel(id, "Cancelled by store"), onSuccess: refresh, onError: (e) => setError(describeError(e)) });

  const o = order.data;
  if (order.isLoading) return <Spinner />;
  if (!o) return <p className="text-muted">Order not found.</p>;
  const next = NEXT_STATUS[o.status as OrderStatus];
  const addr = o.address_snapshot as { line1: string; line2: string | null; landmark: string | null; city: string; pincode: string; recipient_name?: string | null; recipient_phone?: string | null };
  const customer = o.profiles as { full_name: string | null; phone: string | null } | null;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <div className="space-y-4">
        {editing ? <EditOrderPanel key={o.updated_at} order={o as never} onDone={() => setEditing(false)} /> : null}
        <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">Order #{o.order_number}</h1><Badge value={o.status} label={STATUS_LABEL[o.status as OrderStatus]} /><span className="text-sm text-muted">{fmtDate(o.created_at)}</span></div>
        <Card title="Items">
          <ul className="divide-y divide-divider text-sm">
            {(o.order_items as { id: string; product_id: string; name: string; unit_label: string; quantity: number; line_total: number }[])
              .slice().sort((a, b) => (bins.data?.get(a.product_id) ?? "~").localeCompare(bins.data?.get(b.product_id) ?? "~"))
              .map((i) => {
              // Pointers to ticket changes: which ticket changed this line, from what.
              const changes = (copy.data?.edits ?? []).flatMap((e) => e.lines.filter((l) => l.item_id === i.id).map((l) => ({ ...l, ticket: e.ticket_number })));
              return (
                <Fragment key={i.id}>
                <li className="flex justify-between gap-3 py-2">
                  <span className={i.quantity === 0 ? "text-muted line-through" : ""}>
                    {packing && bins.data?.get(i.product_id) ? <span className="mr-2 rounded bg-surface-muted px-1.5 font-mono text-xs">{bins.data.get(i.product_id)}</span> : null}
                    {i.name} <span className="text-muted">· {i.unit_label} × {i.quantity}</span>
                  </span>
                  {packing && canAct && i.quantity > 0 ? (
                    <span className="flex gap-2">
                      {reported[i.id] ? <span className="text-xs text-muted">Reported</span>
                        : <button className="text-xs text-danger underline" onClick={() => confirm(`Report that ${i.name} cannot be found on the rack? Stock does not change; it goes to Stock checks to be counted.`) && cantFind.mutate(i.id)}>Can&apos;t find</button>}
                      {(i as { change?: string | null }).change !== "substitute" ? <button className="text-xs text-primary underline" onClick={() => setReplacing(replacing === i.id ? null : i.id)}>Out of stock?</button> : null}
                    </span>
                  ) : null}
                  {changes.length ? <span className="ml-auto rounded-full bg-accent-tint px-2 py-0.5 text-xs text-gold-text">{changes.map((c) => `${c.from} → ${c.to} · ticket ${c.ticket}`).join("; ")}</span> : null}
                  <span>{formatInr(i.line_total)}</span>
                </li>
                {replacing === i.id ? <li><SubstitutePanel orderId={id} itemId={i.id} name={i.name} pref={o.substitution_pref as never} onClose={() => setReplacing(null)} /></li> : null}
                </Fragment>
              );
            })}
          </ul>
          {copy.data ? (
            <div className="mt-2 rounded-lg border border-border p-2 text-sm">
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted">Changed through a customer service ticket. The customer still sees the order as they placed it ({formatInr(copy.data.snapshot.order.total)}).</span>
                <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setShowOriginal(!showOriginal)}>{showOriginal ? "Hide" : "Original order"}</Button>
              </div>
              {showOriginal ? (
                <ul className="mt-1 divide-y divide-divider">
                  {copy.data.snapshot.items.map((i) => <li key={i.id} className="flex justify-between py-1.5"><span>{i.name} <span className="text-muted">· {i.unit_label} × {i.quantity}</span></span><span>{formatInr(i.line_total)}</span></li>)}
                  <li className="flex justify-between py-1.5 font-semibold"><span>Total as placed</span><span>{formatInr(copy.data.snapshot.order.total)}</span></li>
                </ul>
              ) : null}
            </div>
          ) : null}
          {packing ? <p className="mt-2 text-xs text-muted">If an item is out of stock, the customer chose: <b>{prefText(o.substitution_pref as never)}</b>.</p> : null}
          <div className="mt-2 space-y-1 border-t border-divider pt-2 text-sm">
            <p className="flex justify-between text-muted"><span>Subtotal</span><span>{formatInr(o.subtotal)}</span></p>
            {o.discount > 0 ? <p className="flex justify-between text-muted"><span>Discount {o.coupon_code ?? ""}</span><span>-{formatInr(o.discount)}</span></p> : null}
            <p className="flex justify-between text-muted"><span>Delivery + handling</span><span>{formatInr(o.delivery_fee + o.handling_fee)}</span></p>
            {o.tip > 0 ? <p className="flex justify-between text-muted"><span>Tip</span><span>{formatInr(o.tip)}</span></p> : null}
            <p className="flex justify-between font-bold"><span>Total ({o.payment_method})</span><span>{formatInr(o.total)}</span></p>
          </div>
        </Card>
        <Card title="Timeline">
          <ol className="space-y-1 text-sm">
            {(o.order_events as { id: string; status: string; note: string | null; created_at: string }[]).sort((a, b) => a.created_at.localeCompare(b.created_at)).map((e) => (
              <li key={e.id} className="flex gap-3"><span className="w-32 shrink-0 text-muted">{fmtDate(e.created_at)}</span><span><b>{STATUS_LABEL[e.status as OrderStatus]}</b>{e.note ? ` · ${e.note}` : ""}</span></li>
            ))}
          </ol>
        </Card>
      </div>
      <div className="space-y-4">
        <Card title="Customer">
          <p className="text-sm font-semibold">{addr.recipient_name || customer?.full_name || "Customer"}</p>
          <p className="text-sm text-muted">{addr.recipient_phone || customer?.phone}</p>
          <p className="mt-2 text-sm">{[addr.line1, addr.line2, addr.landmark, addr.city, addr.pincode].filter(Boolean).join(", ")}</p>
          {o.customer_note ? <p className="mt-2 rounded bg-accent-tint p-2 text-xs">Note: {o.customer_note}</p> : null}
        </Card>
        {canAct ? (
          <Card title="Actions">
            <div className="space-y-2">
              <select value={o.rider_id ?? ""} onChange={(e) => assign.mutate(e.target.value || null)} className="h-10 w-full rounded-lg border border-border bg-surface px-2 text-sm">
                <option value="">No rider assigned</option>
                {(riders.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.full_name ?? r.phone}</option>)}
              </select>
              {next ? <Button className="w-full" loading={advance.isPending} onClick={() => advance.mutate(next)}>Mark {STATUS_LABEL[next]}</Button> : null}
              {!["delivered", "cancelled", "refunded"].includes(o.status) ? <Button className="w-full" variant="danger" loading={cancel.isPending} onClick={() => confirm("Cancel this order and refund the customer?") && cancel.mutate()}>Cancel order</Button> : null}
              {error ? <p className="text-xs text-danger">{error}</p> : null}
            </div>
          </Card>
        ) : null}
        {adminUser ? (
          <Card title="Admin">
            <div className="space-y-2">
              <Button className="w-full" variant="secondary" onClick={() => setEditing((v) => !v)}>{editing ? "Close the editor" : "Edit anything on this order"}</Button>
              <VoidOrderButton orderId={o.id} orderNumber={o.order_number} delivered={o.status === "delivered"} />
            </div>
          </Card>
        ) : null}
        {adminUser && simulation.data ? (
          <Card title="Ride simulation"><SimulationProgress id={simulation.data.id} compact={false} /></Card>
        ) : null}
        {adminUser ? <OrderAdminLog orderId={o.id} /> : null}
      </div>
    </div>
  );
}
