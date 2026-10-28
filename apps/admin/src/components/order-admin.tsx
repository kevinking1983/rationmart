"use client";

import { STATUS_LABEL, describeAdminToolsError, type AdminLogRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { OptionList, OptionRow } from "@/components/option-row";
import { Button, Card, Field, Select, fmtDate, rupees, toPaise } from "@/components/ui";
import { admin, qk, tools } from "@/lib/api";
import { formatInr, type OrderStatus } from "@ration/shared";

const STATUSES: OrderStatus[] = ["awaiting_confirmation", "awaiting_customer", "pending_payment", "placed", "accepted", "packing", "ready", "picked_up", "out_for_delivery", "delivered", "cancelled", "refunded"];

/** ISO -> the value a datetime-local input shows (this computer's time zone), and back. */
const toLocal = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : "");

type OrderDoc = {
  id: string;
  order_number: string;
  user_id: string;
  store_id: string;
  status: OrderStatus;
  rider_id: string | null;
  payment_method: string;
  delivery_fee: number;
  handling_fee: number;
  tip: number;
  discount: number;
  total: number;
  customer_note: string | null;
  cancel_reason: string | null;
  created_at: string;
  promised_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  slot_start: string | null;
  slot_end: string | null;
  order_items: { id: string; product_id: string; name: string; unit_label: string; quantity: number; unit_price: number; mrp: number; line_total: number }[];
  order_events: { id: string; status: string; note: string | null; created_at: string }[];
  payments?: { status: string; provider: string }[];
};

type ItemDraft = { id?: string; product_id: string; item_code?: string; name: string; unit_label: string; quantity: number; unitPrice: string; mrp: number };

/** Admin: change anything on the order. Only fields that changed are sent. */
export function EditOrderPanel({ order, onDone }: { order: OrderDoc; onDone: () => void }) {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: qk.adminSettings, queryFn: tools.settings.get });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const riders = useQuery({ queryKey: ["pick-riders"], queryFn: tools.pick.riders });
  const shopPeople = useQuery({ queryKey: ["pick-shop-people", order.store_id], queryFn: () => tools.pick.shopPeople(order.store_id) });
  const addresses = useQuery({ queryKey: ["pick-addresses", order.user_id], queryFn: () => tools.pick.addresses(order.user_id) });
  const simulated = useQuery({ queryKey: ["is-simulated", order.id], queryFn: () => tools.orders.isSimulated(order.id) });
  // Edits to a delivered or cancelled order are corrections: they never alert anyone.
  const finished = ["delivered", "cancelled", "refunded"].includes(order.status);
  // Alerts only for real orders still in progress.
  const canNotify = !finished && simulated.data === false;
  const tickets = useQuery({ queryKey: ["order-tickets", order.id], queryFn: () => tools.orders.tickets(order.id) });
  const [fromTicket, setFromTicket] = useState(false);
  const [ticketId, setTicketId] = useState("");

  const [f, setF] = useState(() => ({
    status: order.status,
    store_id: order.store_id,
    rider_id: order.rider_id ?? "",
    payment_method: order.payment_method,
    payment_status: "" as "" | "paid" | "unpaid",
    delivery_fee: rupees(order.delivery_fee),
    handling_fee: rupees(order.handling_fee),
    tip: rupees(order.tip),
    discount: rupees(order.discount),
    total: "",
    customer_note: order.customer_note ?? "",
    cancel_reason: order.cancel_reason ?? "",
    address_id: "",
    created_at: toLocal(order.created_at),
    promised_at: toLocal(order.promised_at),
    delivered_at: toLocal(order.delivered_at),
    cancelled_at: toLocal(order.cancelled_at),
    slot_start: toLocal(order.slot_start),
    slot_end: toLocal(order.slot_end),
  }));
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const [items, setItems] = useState<ItemDraft[]>(() => order.order_items.map((i) => ({ id: i.id, product_id: i.product_id, name: i.name, unit_label: i.unit_label, quantity: i.quantity, unitPrice: rupees(i.unit_price), mrp: i.mrp })));
  const [events, setEvents] = useState(() => [...order.order_events].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((e) => ({ id: e.id, status: e.status, note: e.note ?? "", at: toLocal(e.created_at), origNote: e.note ?? "", origAt: toLocal(e.created_at) })));
  const [productQuery, setProductQuery] = useState("");
  const products = useQuery({ queryKey: ["pick-products", f.store_id, productQuery], queryFn: () => tools.pick.products(f.store_id, productQuery), enabled: productQuery.trim().length > 1 });
  const codes = useQuery({ queryKey: ["pick-products", f.store_id, ""], queryFn: () => tools.pick.products(f.store_id, "") });
  const codeOf = (productId: string) => codes.data?.find((p) => p.product_id === productId)?.item_code ?? "";
  const [notify, setNotify] = useState<boolean | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => {
      const fields: Record<string, unknown> = {};
      const money = (k: "delivery_fee" | "handling_fee" | "tip" | "discount") => toPaise(f[k]) !== order[k] && (fields[k] = toPaise(f[k]));
      if (f.status !== order.status) fields.status = f.status;
      if (f.store_id !== order.store_id) fields.store_id = f.store_id;
      if ((f.rider_id || null) !== order.rider_id) fields.rider_id = f.rider_id;
      if (f.payment_method !== order.payment_method) fields.payment_method = f.payment_method;
      if (f.payment_status) fields.payment_status = f.payment_status;
      money("delivery_fee");
      money("handling_fee");
      money("tip");
      money("discount");
      if (f.total) fields.total = toPaise(f.total);
      if (f.customer_note !== (order.customer_note ?? "")) fields.customer_note = f.customer_note;
      if (f.cancel_reason !== (order.cancel_reason ?? "")) fields.cancel_reason = f.cancel_reason;
      if (f.address_id) fields.address_id = f.address_id;
      for (const k of ["created_at", "promised_at", "delivered_at", "cancelled_at", "slot_start", "slot_end"] as const) {
        if (f[k] !== toLocal(order[k])) fields[k] = fromLocal(f[k]);
      }
      const original = order.order_items.map((i) => `${i.id}:${i.quantity}:${i.unit_price}`).join(",");
      const draft = items.map((i) => `${i.id ?? "new"}:${i.quantity}:${toPaise(i.unitPrice)}`).join(",");
      const changedEvents = events.filter((e) => e.at !== e.origAt || e.note !== e.origNote).map((e) => ({ id: e.id, created_at: fromLocal(e.at), note: e.note }));
      return tools.orders.update(order.id, {
        fields,
        items: draft !== original ? items.map((i) => ({ ...(i.id ? { id: i.id } : {}), product_id: i.product_id, quantity: i.quantity, unit_price: i.unitPrice ? toPaise(i.unitPrice) : null })) : null,
        events: changedEvents.length ? changedEvents : null,
        ticketId: fromTicket && !simulated.data ? ticketId || null : null,
        notify: canNotify && (notify ?? settings.data?.edit_notify ?? false),
        note: note || null,
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.order(order.id) });
      void qc.invalidateQueries({ queryKey: qk.adminLog() });
      void qc.invalidateQueries({ queryKey: ["admin-orders"] });
      onDone();
    },
    onError: (e) => setError(describeAdminToolsError(e)),
  });

  const people = [
    ...(riders.data ?? []).map((r) => ({ id: r.id, label: `${r.full_name ?? r.phone ?? "Rider"} (RATION rider)` })),
    ...(shopPeople.data ?? []).map((p) => ({ id: p.user_id, label: `${p.full_name ?? p.phone ?? "Shop person"} (shop ${p.role})` })),
  ];
  if (order.rider_id && !people.some((p) => p.id === order.rider_id)) people.unshift({ id: order.rider_id, label: "Current rider" });

  return (
    <Card title="Edit order (admin)" actions={<Button size="sm" variant="ghost" onClick={onDone}>Close</Button>}>
      <div className="space-y-5 text-sm">
        <section className="grid gap-3 sm:grid-cols-2">
          <Select label="Status" value={f.status} onChange={(e) => set("status", e.target.value)}>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </Select>
          <Select label="Location" value={f.store_id} onChange={(e) => set("store_id", e.target.value)}>
            {(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
          </Select>
          <Select label="Rider / delivery person" value={f.rider_id} onChange={(e) => set("rider_id", e.target.value)}>
            <option value="">Nobody</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </Select>
          <Select label="Delivery address" value={f.address_id} onChange={(e) => set("address_id", e.target.value)}>
            <option value="">Keep the current address</option>
            {(addresses.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.label}: {[a.line1, a.line2, a.city, a.pincode].filter(Boolean).join(", ")}</option>)}
          </Select>
        </section>

        <section>
          <h3 className="mb-2 font-semibold">Items</h3>
          <table className="w-full">
            <thead className="text-left text-xs text-muted"><tr><th className="py-1">Item ID</th><th>Item</th><th>Qty</th><th>Price (₹)</th><th className="text-right">Line</th><th /></tr></thead>
            <tbody className="divide-y divide-divider">
              {items.map((i, idx) => (
                <tr key={i.id ?? `new-${i.product_id}`}>
                  <td className="py-1.5 font-mono text-xs text-muted">{i.item_code ?? codeOf(i.product_id)}</td>
                  <td>{i.name} <span className="text-muted">· {i.unit_label}</span></td>
                  <td><input type="number" min={1} value={i.quantity} onChange={(e) => setItems((xs) => xs.map((x, j) => (j === idx ? { ...x, quantity: Math.max(1, Number(e.target.value) || 1) } : x)))} className="h-8 w-16 rounded border border-border px-2" aria-label={`Quantity of ${i.name}`} /></td>
                  <td><input type="number" min={0} step="0.01" value={i.unitPrice} placeholder="location's" onChange={(e) => setItems((xs) => xs.map((x, j) => (j === idx ? { ...x, unitPrice: e.target.value } : x)))} className="h-8 w-24 rounded border border-border px-2" aria-label={`Price of ${i.name}`} /> <span className="text-xs text-muted">MRP {rupees(i.mrp)}</span></td>
                  <td className="text-right">{i.unitPrice ? formatInr(toPaise(i.unitPrice) * i.quantity) : "—"}</td>
                  <td className="text-right"><button className="text-xs text-danger" disabled={items.length === 1} onClick={() => setItems((xs) => xs.filter((_, j) => j !== idx))}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-2">
            <Field placeholder="Add an item: type its name or item ID (e.g. GK02-0013)" value={productQuery} onChange={(e) => setProductQuery(e.target.value)} aria-label="Add an item by name or item ID" />
            {products.data?.length ? (
              <ul className="mt-1 max-h-40 divide-y divide-divider overflow-y-auto rounded-lg border border-border">
                {products.data.map((p) => (
                  <li key={p.product_id}><button className="flex w-full items-center gap-3 px-3 py-1.5 text-left hover:bg-surface-muted" onClick={() => { setItems((xs) => [...xs, { product_id: p.product_id, item_code: p.item_code, name: p.name, unit_label: p.unit_label, quantity: 1, unitPrice: rupees(p.price), mrp: p.mrp }]); setProductQuery(""); }}><span className="w-24 shrink-0 font-mono text-xs text-muted">{p.item_code}</span><span className="flex-1">{p.name} · {p.unit_label}</span><span>{formatInr(p.price)}</span></button></li>
                ))}
              </ul>
            ) : null}
          </div>
        </section>

        <section className="grid gap-3 sm:grid-cols-3">
          <Field label="Delivery fee (₹)" type="number" step="0.01" value={f.delivery_fee} onChange={(e) => set("delivery_fee", e.target.value)} />
          <Field label="Handling fee (₹)" type="number" step="0.01" value={f.handling_fee} onChange={(e) => set("handling_fee", e.target.value)} />
          <Field label="Tip (₹)" type="number" step="0.01" value={f.tip} onChange={(e) => set("tip", e.target.value)} />
          <Field label="Discount (₹)" type="number" step="0.01" value={f.discount} onChange={(e) => set("discount", e.target.value)} />
          <Field label={`Total (₹, empty = worked out; now ${rupees(order.total)})`} type="number" step="0.01" value={f.total} onChange={(e) => set("total", e.target.value)} />
          <Select label="Payment method" value={f.payment_method} onChange={(e) => set("payment_method", e.target.value)}>
            <option value="cod">Pay on delivery</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="netbanking">Net banking</option>
          </Select>
          <Select label="Payment status" value={f.payment_status} onChange={(e) => set("payment_status", e.target.value)}>
            <option value="">Leave as it is ({order.payments?.[0]?.status ?? "none"})</option>
            <option value="paid">Mark paid</option>
            <option value="unpaid">Mark unpaid</option>
          </Select>
        </section>

        <section className="grid gap-3 sm:grid-cols-3">
          <Field label="Placed at" type="datetime-local" value={f.created_at} onChange={(e) => set("created_at", e.target.value)} />
          <Field label="Promised by" type="datetime-local" value={f.promised_at} onChange={(e) => set("promised_at", e.target.value)} />
          <Field label="Delivered at" type="datetime-local" value={f.delivered_at} onChange={(e) => set("delivered_at", e.target.value)} />
          <Field label="Cancelled at" type="datetime-local" value={f.cancelled_at} onChange={(e) => set("cancelled_at", e.target.value)} />
          <Field label="Slot starts" type="datetime-local" value={f.slot_start} onChange={(e) => set("slot_start", e.target.value)} />
          <Field label="Slot ends" type="datetime-local" value={f.slot_end} onChange={(e) => set("slot_end", e.target.value)} />
          <Field label="Customer note" value={f.customer_note} onChange={(e) => set("customer_note", e.target.value)} className="sm:col-span-2" />
          <Field label="Cancellation reason" value={f.cancel_reason} onChange={(e) => set("cancel_reason", e.target.value)} />
        </section>

        <section>
          <h3 className="mb-2 font-semibold">Timeline</h3>
          <div className="space-y-1">
            {events.map((e, idx) => (
              <div key={e.id} className="flex flex-wrap items-center gap-2">
                <input type="datetime-local" value={e.at} onChange={(ev) => setEvents((xs) => xs.map((x, j) => (j === idx ? { ...x, at: ev.target.value } : x)))} className="h-8 rounded border border-border px-2" aria-label={`Time of ${e.status}`} />
                <span className="w-36 font-medium">{STATUS_LABEL[e.status as OrderStatus] ?? e.status}</span>
                <input value={e.note} onChange={(ev) => setEvents((xs) => xs.map((x, j) => (j === idx ? { ...x, note: ev.target.value } : x)))} className="h-8 flex-1 rounded border border-border px-2" aria-label={`Note for ${e.status}`} />
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-2 border-t border-divider pt-3">
          {simulated.data === false ? (
            <OptionList>
              {canNotify ? (
                <OptionRow n={1} label="Tell the customer and rider when I change the status or rider" scope="Orders in progress"
                  hint="Ticked: they get the usual phone alert (e.g. a new rider is told the order is theirs). Unticked: the change is silent."
                  checked={notify ?? settings.data?.edit_notify ?? false} onChange={setNotify} />
              ) : null}
              <OptionRow n={canNotify ? 2 : 1} label="This change comes from a customer service ticket"
                hint="Ticked: item changes go into the stock register naming the ticket (e.g. a missing item: one fewer on the order, one back in stock), and the customer keeps seeing the order as they placed it while the ticket shows them the change. Unticked: the stock register stays the same."
                checked={fromTicket} onChange={setFromTicket} />
            </OptionList>
          ) : null}
          {fromTicket && !simulated.data ? (
            tickets.data?.length ? (
              <Select label="Ticket" value={ticketId} onChange={(e) => setTicketId(e.target.value)}>
                <option value="">Choose the ticket…</option>
                {tickets.data.map((t) => <option key={t.id} value={t.id}>{t.ticket_number} · {t.category.replace(/_/g, " ")} · {t.status.replace(/_/g, " ")}</option>)}
              </Select>
            ) : <p className="text-xs text-danger">This order has no customer service ticket. Open one on the Support desk first.</p>
          ) : null}
          {finished || simulated.data ? <p className="text-xs text-muted">{simulated.data ? "Simulated order: edits never alert anyone." : `This order is ${order.status === "delivered" ? "delivered" : "closed"}: edits are corrections, and nobody is alerted.`}</p> : null}
          <p className="text-xs text-muted">Support agents prepare ticket changes on the Support desk; they wait in Approvals for an admin.</p>
          {simulated.data ? <p className="text-xs text-muted">Simulated order: its stock lines follow the change and stay balanced on the latest stock-in line, so the count does not move.</p> : null}
          <Field label="Admin note (admin log only)" value={note} onChange={(e) => setNote(e.target.value)} />
          <p className="text-xs text-muted">No money moves: refunds stay a separate action. Reservations of open orders always follow the items.</p>
          {error ? <p className="text-danger">{error}</p> : null}
          <Button loading={save.isPending} disabled={fromTicket && !simulated.data && !ticketId} onClick={() => { setError(null); save.mutate(); }}>Save changes</Button>
        </section>
      </div>
    </Card>
  );
}

/** Admin: move the order out of every screen and report (it can be brought back). */
export function VoidOrderButton({ orderId, orderNumber, delivered }: { orderId: string; orderNumber: string; delivered: boolean }) {
  const router = useRouter();
  const simulated = useQuery({ queryKey: ["is-simulated", orderId], queryFn: () => tools.orders.isSimulated(orderId) });
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: () => tools.orders.void(orderId, reason || null),
    onSuccess: () => router.push("/orders/voided"),
    onError: (e) => setError(describeAdminToolsError(e)),
  });
  if (!open) return <Button className="w-full" variant="secondary" onClick={() => setOpen(true)}>Void order</Button>;
  return (
    <div className="space-y-2 rounded-lg border border-danger p-3 text-sm">
      <p>Void order #{orderNumber}? It leaves every screen, list and report. Admins can bring it back from Voided orders.</p>
      <Field label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      {simulated.data ? (
        <p className="text-xs text-muted">Simulated order: its stock lines are removed too, as if it never happened. The count does not move.</p>
      ) : delivered ? (
        <p className="text-xs text-muted">The stock register stays the same: the items were really delivered.</p>
      ) : (
        <p className="text-xs text-muted">What the order holds in stock is released.</p>
      )}
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      <div className="flex gap-2">
        <Button variant="danger" loading={run.isPending} onClick={() => run.mutate()}>Void</Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>Keep it</Button>
      </div>
    </div>
  );
}

const ACTION_LABEL: Record<AdminLogRow["action"], string> = {
  create: "Created",
  edit: "Edited",
  void: "Voided",
  unvoid: "Brought back",
  simulate: "Simulation started",
  simulate_stop: "Simulation stopped",
  void_simulated: "Removed simulated orders",
};

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? "changed" : String(v));

/** One admin log entry: who, when, what changed. */
export function LogEntry({ row, showOrder = false }: { row: AdminLogRow; showOrder?: boolean }) {
  const changes = (row.changes ?? {}) as Record<string, unknown>;
  const fieldChanges = Object.entries(changes).filter(([, v]) => v && typeof v === "object" && "from" in (v as object) && "to" in (v as object));
  const flags = Object.entries(changes).filter(([k, v]) => typeof v !== "object" && k !== "simulation_id");
  return (
    <li className="py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{ACTION_LABEL[row.action]}</span>
        {showOrder && row.order_number ? <a href={row.order_id ? `/orders/${row.order_id}` : undefined} className="text-primary">#{row.order_number}</a> : null}
        <span className="text-muted">by {row.profiles?.full_name ?? row.profiles?.phone ?? "an admin"}</span>
        <span className="ml-auto text-xs text-muted">{fmtDate(row.created_at)}</span>
      </div>
      {fieldChanges.length ? (
        <ul className="mt-1 space-y-0.5 text-xs">
          {fieldChanges.map(([k, v]) => {
            const c = v as { from: unknown; to: unknown };
            return <li key={k}><span className="text-muted">{k.replace(/_/g, " ")}:</span> {show(c.from)} → {show(c.to)}</li>;
          })}
        </ul>
      ) : null}
      {flags.length ? <p className="mt-1 text-xs text-muted">{flags.map(([k, v]) => `${k.replace(/_/g, " ")}: ${String(v)}`).join(" · ")}</p> : null}
      {row.note ? <p className="mt-1 text-xs">Note: {row.note}</p> : null}
    </li>
  );
}

/** The admin log for one order. */
export function OrderAdminLog({ orderId }: { orderId: string }) {
  const log = useQuery({ queryKey: qk.adminLog(orderId), queryFn: () => tools.log.list({ orderId }) });
  if (!log.data?.length) return null;
  return (
    <Card title="Admin log">
      <ul className="divide-y divide-divider">{log.data.map((r) => <LogEntry key={r.id} row={r} />)}</ul>
    </Card>
  );
}
