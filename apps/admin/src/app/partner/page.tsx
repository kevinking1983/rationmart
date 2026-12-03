"use client";

import { NEXT_STATUS, STATUS_LABEL, orderWindowWords, type ListingRow, type Order, type PartnerStore } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { CheckItemsCard, LOCKED_BY_CHECK, useOrderCheck } from "@/components/check-items";
import { ListingSearch, availableQty, stockText } from "@/components/listing";
import { ReceiverLine, receiverOf, useOrderedBy } from "@/components/order-receiver";
import { useDialog } from "@/components/dialog";
import { EmptyState, PageHead, Tabs } from "@/components/page-head";
import { Badge, Button, Card, Spinner, fmtDate, fmtTime } from "@/components/ui";
import { PAYMENT_LABEL, describeWorkError, partner, qk } from "@/lib/api";
import { countdown, useAlertSound, useNow } from "@/lib/live";
import { useMyShops } from "@/lib/shop";
import { shops as shopOps } from "@/lib/store-ops";
import { useUrlParams } from "@/lib/url-filters";
// b2border build (0151): the Standing tag, the chosen delivery time and the receiving hours.
import { B2bOrderTimes, StandingTag } from "@/components/b2b-orders";
import { formatInr, type OrderStatus } from "@ration/shared";

type Tab = "new" | "waiting" | "active" | "done";

const TABS: { key: Tab; label: string; statuses: OrderStatus[] }[] = [
  { key: "new", label: "New", statuses: ["awaiting_confirmation"] },
  // Confirmed online orders wait here for payment too: the shop cannot move them on until paid.
  { key: "waiting", label: "Waiting for customer", statuses: ["awaiting_customer", "pending_payment"] },
  { key: "active", label: "To pack/deliver", statuses: ["placed", "accepted", "packing", "ready", "picked_up", "out_for_delivery"] },
  { key: "done", label: "Done", statuses: ["delivered", "cancelled"] },
];
/** partner build (p30): the tab in the address (?tab=waiting), so the dashboard's tiles open their own tab. */
const tabFrom = (t: string | null): Tab => (TABS.some((x) => x.key === t) ? (t as Tab) : "new");
const OPEN_STATUSES = TABS.filter((t) => t.key !== "done").flatMap((t) => t.statuses);
const WITH_RIDER: OrderStatus[] = ["ready", "picked_up", "out_for_delivery"];

/** STATUS_LABEL speaks to the customer; these speak to the shop. */
const LABEL: Record<OrderStatus, string> = {
  ...STATUS_LABEL,
  awaiting_confirmation: "New · confirm stock",
  awaiting_customer: "Waiting for customer",
  pending_payment: "Waiting for online payment",
  placed: "Confirmed",
  accepted: "Accepted",
  packing: "Packing",
  ready: "Ready",
  picked_up: "Picked up",
};

const STEP_ACTION: Partial<Record<OrderStatus, string>> = {
  accepted: "Accept order",
  packing: "Start packing",
  ready: "Mark ready",
  picked_up: "Picked up for delivery",
  out_for_delivery: "Out for delivery",
};

/** Profiles store 91XXXXXXXXXX; an address may hold a bare 10-digit number. */
const phoneDigits = (phone: string) => {
  const d = phone.replace(/\D/g, "");
  return d.length === 10 ? `91${d}` : d;
};

const textarea = "w-full rounded-lg border border-line bg-card p-2 text-sm";
const qtyInput = "h-8 w-16 rounded-lg border border-line px-2 text-sm";

function Totals({ order }: { order: Order }) {
  return (
    <div className="mt-2 space-y-1 border-t border-line-soft pt-2 text-sm">
      <p className="flex justify-between text-muted"><span>Items</span><span>{formatInr(order.subtotal)}</span></p>
      {order.discount > 0 ? <p className="flex justify-between text-muted"><span>Discount</span><span>-{formatInr(order.discount)}</span></p> : null}
      <p className="flex justify-between text-muted"><span>Delivery + handling</span><span>{formatInr(order.delivery_fee + order.handling_fee)}</span></p>
      <p className="flex justify-between font-bold"><span>Total</span><span>{formatInr(order.total)}</span></p>
    </div>
  );
}

/**
 * Items as they stand, with any changes waiting for the customer. After confirming (until it is
 * ready) a line the shop cannot send is marked not available: the line comes down and a prepaid
 * order gets the difference back at once.
 */
function Items({ order, onDone }: { order: Order; onDone?: (message: string) => void }) {
  const names = new Map(order.order_items.map((i) => [i.id, i.name]));
  const [error, setError] = useState<string | null>(null);
  const unavailable = useMutation({
    mutationFn: ({ id, found }: { id: string; found: number }) => shopOps.itemUnavailable(id, found),
    onSuccess: (r, v) => {
      setError(null);
      const name = names.get(v.id) ?? "The item";
      onDone?.(`${name}: ${v.found === 0 ? "removed" : `reduced to ${v.found}`}. New total ${formatInr(r.total)}${r.refunded ? `; ${formatInr(r.refunded)} goes back to the customer` : ""}.`);
    },
    onError: (e) => setError(describeWorkError(e)),
  });
  const canMark = !!onDone && ["placed", "accepted", "packing"].includes(order.status);
  const dialog = useDialog();
  // The Console's own dialog (it was the browser's prompt): the count is needed before anything is sent.
  const ask = async (id: string, name: string, quantity: number) => {
    const v = await dialog.prompt({
      title: `How many of ${name} can you send?`,
      body: `0 to ${quantity - 1}; 0 removes it. A prepaid order gets the difference back at once.`,
      label: "How many",
      inputType: "number",
      initial: "0",
      confirmLabel: "OK",
    });
    if (v === null) return;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n >= quantity) return setError(`Enter 0 to ${quantity - 1} for ${name}.`);
    unavailable.mutate({ id, found: n });
  };
  return (
    <ul className="divide-y divide-line-soft text-sm">
      {order.order_items.map((i) => (
        <li key={i.id} className="flex justify-between gap-3 py-2">
          <span className={i.change === "removed" ? "text-muted line-through" : ""}>
            {i.name} <span className="text-muted">· {i.unit_label} × {i.quantity}</span>
            {i.change === "reduced" || i.change === "removed" ? <span className="ml-2 text-xs text-gold-ink">ordered {i.original_quantity}</span> : null}
            {i.change === "substitute" ? <span className="ml-2 text-xs text-gold-ink">substitute for {names.get(i.substitute_for ?? "") ?? "an item"}</span> : null}
          </span>
          {canMark && i.quantity > 0 ? <Button size="sm" variant="secondary" loading={unavailable.isPending && unavailable.variables?.id === i.id} onClick={() => void ask(i.id, i.name, i.quantity)}>Not available</Button> : null}
          <span>{formatInr(i.line_total)}</span>
        </li>
      ))}
      {error ? <li className="py-2 text-danger-ink">{error}</li> : null}
    </ul>
  );
}

/**
 * Confirm the order as it is, or propose changes: reduce or remove lines and suggest substitutes
 * from the listing (at listed prices). Changes go to the customer to accept. Or reject it.
 */
function ReviewForm({ order, storeId, onDone }: { order: Order; storeId: string; onDone: (message: string) => void }) {
  const items = order.order_items;
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.id, String(i.quantity)])));
  const [subs, setSubs] = useState<{ forId: string; row: ListingRow; qty: string }[]>([]);
  const [subFor, setSubFor] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inOrder = useMemo(() => new Set([...items.map((i) => i.product_id), ...subs.map((s) => s.row.product_id)]), [items, subs]);
  const changed = items.some((i) => qty[i.id] !== String(i.quantity)) || subs.length > 0;

  const confirmed = (status: OrderStatus) =>
    onDone(
      status === "awaiting_customer" ? `Order #${order.order_number}: changes sent to the customer.`
        : status === "cancelled" ? `Order #${order.order_number} was cancelled: every item was removed.`
          : status === "pending_payment" ? `Order #${order.order_number} confirmed. It moves to To pack/deliver once the customer pays online.`
            : `Order #${order.order_number} confirmed. Find it under To pack/deliver.`,
    );
  const fail = (e: unknown) => setError(describeWorkError(e));
  const confirmAll = useMutation({ mutationFn: () => partner.review(order.id, [], [], note.trim()), onSuccess: confirmed, onError: fail });
  const sendChanges = useMutation({
    mutationFn: () => {
      const reductions: { item_id: string; quantity: number }[] = [];
      for (const i of items) {
        const v = qty[i.id] ?? "";
        const n = Number(v);
        if (v === "" || !Number.isInteger(n) || n < 0 || n > i.quantity) throw new Error(`Enter 0 to ${i.quantity} for ${i.name}`);
        if (n < i.quantity) reductions.push({ item_id: i.id, quantity: n });
      }
      for (const s of subs) {
        const n = Number(s.qty);
        if (!Number.isInteger(n) || n < 1) throw new Error(`Enter a quantity of 1 or more for ${s.row.products?.name}`);
        if (n > availableQty(s.row)) throw new Error(`Only ${availableQty(s.row)} of ${s.row.products?.name} in stock`);
      }
      if (!reductions.length && !subs.length) throw new Error("Nothing has changed. Use Confirm all to confirm as ordered.");
      return partner.review(order.id, reductions, subs.map((s) => ({ substitute_for: s.forId, product_id: s.row.product_id, quantity: Number(s.qty) })), note.trim());
    },
    onSuccess: confirmed,
    onError: fail,
  });
  const reject = useMutation({
    mutationFn: () => {
      if (!reason.trim()) throw new Error("Tell the customer why you cannot take this order");
      return partner.reject(order.id, reason.trim());
    },
    onSuccess: () => onDone(`Order #${order.order_number} rejected. The customer has been told.`),
    onError: fail,
  });

  // A substitute usually replaces the line, so an untouched line is set to remove (it can be changed back).
  const addSub = (forId: string, row: ListingRow) => {
    const line = items.find((i) => i.id === forId);
    setSubs([...subs, { forId, row, qty: String(Math.min(line?.quantity ?? 1, Math.max(1, availableQty(row)))) }]);
    if (line && qty[forId] === String(line.quantity)) setQty({ ...qty, [forId]: "0" });
    setSubFor(null);
  };
  const busy = confirmAll.isPending || sendChanges.isPending || reject.isPending;

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line-soft text-sm">
        {items.map((i) => {
          const n = Number(qty[i.id]);
          const lineSubs = subs.filter((s) => s.forId === i.id);
          return (
            <li key={i.id} className="space-y-2 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`min-w-0 flex-1 ${qty[i.id] === "0" ? "text-muted line-through" : ""}`}>{i.name} <span className="text-muted">· {i.unit_label} · {formatInr(i.unit_price)} · ordered {i.quantity}</span></span>
                <label className="flex items-center gap-1 text-xs text-muted">Send<input type="number" min={0} max={i.quantity} value={qty[i.id] ?? ""} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value.replace(/\D/g, "") })} className={qtyInput} aria-label={`Quantity of ${i.name} to send`} /></label>
                {qty[i.id] !== "0" ? <Button size="sm" variant="ghost" onClick={() => setQty({ ...qty, [i.id]: "0" })}>Remove</Button> : <Button size="sm" variant="ghost" onClick={() => setQty({ ...qty, [i.id]: String(i.quantity) })}>Undo</Button>}
                <Button size="sm" variant="secondary" onClick={() => setSubFor(subFor === i.id ? null : i.id)}>Suggest substitute</Button>
              </div>
              {qty[i.id] !== String(i.quantity) && qty[i.id] !== "" ? <p className="text-xs text-gold-ink">{n === 0 ? "Removed" : `Reduced from ${i.quantity} to ${n}`}</p> : null}
              {lineSubs.map((s) => (
                <div key={s.row.product_id} className="ml-4 flex flex-wrap items-center gap-2 rounded-btn bg-cream px-3 py-1.5">
                  <span className="min-w-0 flex-1">Substitute: {s.row.products?.name} <span className="text-muted">· {s.row.products?.unit_label} · {stockText(s.row)}</span></span>
                  <input value={s.qty} onChange={(e) => setSubs(subs.map((x) => (x === s ? { ...x, qty: e.target.value.replace(/\D/g, "") } : x)))} className={qtyInput} inputMode="numeric" aria-label={`Quantity of ${s.row.products?.name}`} />
                  <Button size="sm" variant="ghost" onClick={() => setSubs(subs.filter((x) => x !== s))}>Remove</Button>
                </div>
              ))}
              {subFor === i.id ? (
                <div className="ml-4">
                  <ListingSearch storeId={storeId} label={`Substitute for ${i.name}`} exclude={inOrder} onPick={(row) => addSub(i.id, row)} />
                  <p className="mt-1 text-xs text-muted">The substitute is charged at your listed price. Pick it, then set the quantity.</p>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <label className="block space-y-1 text-sm"><span className="font-medium">Note to the customer (optional)</span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={textarea} placeholder="e.g. Only 2 packs of atta left; added a similar brand" /></label>
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="accent" disabled={changed || busy} loading={confirmAll.isPending} title={changed ? "Undo your changes to confirm as ordered" : undefined} onClick={() => { setError(null); confirmAll.mutate(); }}>Confirm all</Button>
        <Button disabled={!changed || busy} loading={sendChanges.isPending} onClick={() => { setError(null); sendChanges.mutate(); }}>Send changes</Button>
        <Button variant="ghost" className="ml-auto" disabled={busy} onClick={() => setRejecting(!rejecting)}>Reject</Button>
      </div>
      {rejecting ? (
        <div className="space-y-2 rounded-lg border border-danger-ink p-3">
          <label className="block space-y-1 text-sm"><span className="font-medium">Reason for rejecting</span><textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className={textarea} placeholder="e.g. Shop closing early today" /></label>
          <Button variant="danger" size="sm" loading={reject.isPending} onClick={() => { setError(null); reject.mutate(); }}>Reject order</Button>
        </div>
      ) : null}
    </div>
  );
}

/** Next step for a confirmed order. Delivering a pay-on-delivery order records cash or UPI. */
function NextStep({ order, shop, onDone }: { order: Order; shop: PartnerStore; onDone: (message: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const advance = useMutation({
    mutationFn: ({ status, via }: { status: OrderStatus; via?: "cash" | "upi" }) => partner.advance(order.id, status, via),
    onSuccess: (_, { status }) => { setError(null); onDone(`Order #${order.order_number}: ${LABEL[status]}.`); },
    onError: (e) => setError(describeWorkError(e)),
  });
  const next = NEXT_STATUS[order.status];
  // The shop chose to check items (Shop settings): the order cannot leave until every line matches.
  const check = useOrderCheck(order.id, ["placed", "accepted", "packing", "ready"].includes(order.status));
  const locked = !!next && LOCKED_BY_CHECK.includes(next) && !!check.data?.required && !check.data.complete;
  if (shop.delivery_mode === "ration" && WITH_RIDER.includes(order.status)) {
    return <p className="rounded-btn bg-mint p-3 text-sm text-primary-ink">{order.status === "ready" ? "Ready. A RATION rider collects this order from your shop." : "With the RATION rider."}</p>;
  }
  if (!next) return null;
  return (
    <div className="space-y-2">
      {next === "delivered" ? (
        order.payment_method === "cod" ? (
          <>
            <p className="text-sm font-medium">Collect {formatInr(order.total)}. How did the customer pay?</p>
            <div className="flex gap-2">
              <Button loading={advance.isPending && advance.variables?.via === "cash"} disabled={advance.isPending} onClick={() => advance.mutate({ status: "delivered", via: "cash" })}>Delivered · cash</Button>
              <Button loading={advance.isPending && advance.variables?.via === "upi"} disabled={advance.isPending} onClick={() => advance.mutate({ status: "delivered", via: "upi" })}>Delivered · UPI</Button>
            </div>
          </>
        ) : <Button loading={advance.isPending} onClick={() => advance.mutate({ status: "delivered" })}>Delivered (paid online)</Button>
      ) : <Button loading={advance.isPending} disabled={locked} onClick={() => advance.mutate({ status: next })}>{STEP_ACTION[next] ?? LABEL[next]}</Button>}
      {locked ? <p className="text-xs text-danger-ink">Check items first: every line must match before the order goes out.</p> : null}
      {shop.delivery_mode === "ration" ? <p className="text-xs text-muted">When it is ready, a RATION rider collects it from your shop.</p> : null}
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
    </div>
  );
}

/** The Check items step, when the shop chose it (Shop settings > Check items before delivery). */
function ShopCheck({ order }: { order: Order }) {
  const qc = useQueryClient();
  const check = useOrderCheck(order.id, ["placed", "accepted", "packing", "ready"].includes(order.status));
  if (!check.data?.required) return null;
  return <CheckItemsCard check={check.data} shop onChanged={() => void qc.invalidateQueries({ queryKey: ["location-orders"] })} />;
}

function OrderPanel({ order, shop, now, onDone }: { order: Order; shop: PartnerStore; now: number; onDone: (message: string) => void }) {
  const contact = useQuery({ queryKey: qk.orderContact(order.id), queryFn: () => partner.contact(order.id), staleTime: 5 * 60_000 });
  // console-a: an order for family or someone else (0120): who receives it and who ordered it.
  const orderedBy = useOrderedBy([order]);
  const business = contact.data?.business ?? order.business_snapshot ?? null;
  const a = order.address_snapshot;
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-black">Order #{order.order_number}</h2>
          <Badge value={order.status} label={LABEL[order.status]} />
          <span className="text-sm text-muted">{fmtDate(order.created_at)}</span>
        </div>
        {receiverOf(order) ? <div className="mt-3"><ReceiverLine order={order} orderedBy={orderedBy(order.user_id)} /></div> : null}
        {order.status === "awaiting_confirmation" && order.respond_by ? <p className="mt-2 text-sm">Respond by <b>{fmtTime(order.respond_by)}</b> · <span className="font-semibold text-danger-ink">{countdown(order.respond_by, now)}</span>. If you do not respond, the order is cancelled.</p> : null}
        <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted">{receiverOf(order) ? "Hand it to" : "Customer"}</p>
            {contact.isLoading ? <Spinner /> : (
              <>
                <p className="font-semibold">{contact.data?.name ?? "Customer"}</p>
                {contact.data?.phone ? <a href={`tel:+${phoneDigits(contact.data.phone)}`} className="text-primary-ink">+{phoneDigits(contact.data.phone).replace(/^91(?=\d{10}$)/, "91 ")}</a> : null}
              </>
            )}
            {business ? <p className="mt-1">{business.business_name}{business.gstin ? <span className="block text-xs text-muted">GSTIN {business.gstin}</span> : null}</p> : null}
            <div className="mt-2"><B2bOrderTimes order={order} /></div>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted">Deliver to</p>
            <p>{[a.line1, a.line2, a.landmark, a.city, a.pincode].filter(Boolean).join(", ")}</p>
            <p className="mt-1"><span className="text-muted">Payment </span>{PAYMENT_LABEL[order.payment_method]}</p>
          </div>
        </div>
        {order.customer_note ? <p className="mt-3 rounded-btn bg-cream p-2 text-xs">Customer note: {order.customer_note}</p> : null}
      </Card>
      <Card title="Items">
        {order.status === "awaiting_confirmation" ? <ReviewForm key={order.id} order={order} storeId={shop.id} onDone={onDone} /> : <><Items order={order} onDone={onDone} /><Totals order={order} /></>}
      </Card>
      <ShopCheck order={order} />
      {order.status === "awaiting_customer" ? <p className="text-sm text-muted">Sent to the customer{order.respond_by ? `; they have until ${fmtTime(order.respond_by)} to accept or decline` : ""}. If they accept, it moves to To pack/deliver.</p> : null}
      {order.status === "pending_payment" ? <p className="text-sm text-muted">Confirmed. Waiting for the customer to pay online; it moves to To pack/deliver once paid.</p> : null}
      {order.status === "cancelled" ? <p className="text-sm text-muted">Cancelled{order.cancel_reason ? `: ${order.cancel_reason}` : ""}.</p> : null}
      {order.status === "delivered" && order.delivered_at ? <p className="text-sm text-muted">Delivered {fmtDate(order.delivered_at)}.</p> : null}
      {TABS[2].statuses.includes(order.status) ? <Card title="Next step"><NextStep key={order.status} order={order} shop={shop} onDone={onDone} /></Card> : null}
    </div>
  );
}

export default function PartnerOrdersPage() {
  const qc = useQueryClient();
  const { shop } = useMyShops();
  const storeId = shop?.id ?? "";
  const now = useNow();
  const [tab, setTabState] = useState<Tab>("new");
  // hunt-console: read once the page is on screen; a dashboard tile is a link, and during its first
  // render the address is still the dashboard's (it always opened New).
  useUrlParams((q) => setTabState(tabFrom(q.get("tab"))));
  const setTab = (t: Tab) => {
    setTabState(t);
    // Kept in the address so a refresh (or a link from the dashboard) stays on the same tab.
    window.history.replaceState(null, "", t === "new" ? "/partner" : `/partner?tab=${t}`);
  };
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [acked, setAcked] = useState<ReadonlySet<string>>(new Set());
  const [flash, setFlash] = useState<string | null>(null);
  // Polled in the background too, so the alert still sounds when the tab is not in front.
  const open = useQuery({ queryKey: qk.locationOrders(storeId, "open"), queryFn: () => partner.orders(storeId, OPEN_STATUSES, 200), enabled: !!storeId, refetchInterval: 15_000, refetchIntervalInBackground: true });
  const done = useQuery({ queryKey: qk.locationOrders(storeId, "done"), queryFn: () => partner.orders(storeId, TABS[3].statuses, 50), enabled: !!storeId && tab === "done" });

  const awaiting = useMemo(() => (open.data ?? []).filter((o) => o.status === "awaiting_confirmation").sort((x, y) => (x.respond_by ?? x.created_at).localeCompare(y.respond_by ?? y.created_at)), [open.data]);
  const unacked = awaiting.filter((o) => !acked.has(o.id));
  const acknowledge = (orders: Order[]) => setAcked(new Set([...acked, ...orders.map((o) => o.id)]));
  useAlertSound(unacked.length > 0);

  useEffect(() => {
    if (!awaiting.length) return;
    const before = document.title;
    document.title = `(${awaiting.length}) New order${awaiting.length === 1 ? "" : "s"} · ${before}`;
    return () => {
      document.title = before;
    };
  }, [awaiting.length]);

  const rows = tab === "new" ? awaiting : tab === "done" ? done.data ?? [] : (open.data ?? []).filter((o) => TABS.find((t) => t.key === tab)?.statuses.includes(o.status));
  const count = (t: Tab) => (t === "new" ? awaiting.length : t === "done" ? null : (open.data ?? []).filter((o) => TABS.find((x) => x.key === t)?.statuses.includes(o.status)).length);
  const selected = [...(open.data ?? []), ...(done.data ?? [])].find((o) => o.id === selectedId) ?? null;
  const select = (o: Order) => {
    setSelectedId(o.id);
    setFlash(null);
    if (o.status === "awaiting_confirmation") acknowledge([o]);
  };
  const finished = (message: string) => {
    setFlash(message);
    void qc.invalidateQueries({ queryKey: qk.locationOrders(storeId) });
  };

  if (!shop) return <Spinner />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Shop"]} title="Orders" sub={<>{shop.delivery_mode === "self" ? "Your shop delivers its orders." : "RATION riders collect your orders once they are ready."} New orders must be confirmed within {shop.confirm_minutes} minutes.</>} />
      {unacked.length ? (
        <div className="flex flex-wrap items-center gap-3 rounded-box border border-danger-ink bg-danger-tint px-4 py-3">
          <span className="font-semibold text-danger-ink">{unacked.length} new order{unacked.length === 1 ? "" : "s"} to confirm</span>
          <span className="text-xs text-ink">No sound? Press <b>Turn on sounds</b> at the top; browsers only play sound after a click.</span>
          <Button size="sm" variant="danger" className="ml-auto" onClick={() => { acknowledge(unacked); setTab("new"); }}>Acknowledge</Button>
        </div>
      ) : null}
      {flash ? <p className="rounded-btn bg-mint px-3 py-2 text-sm text-mint-ink">{flash}</p> : null}
      <Tabs label="Orders" value={tab} onChange={setTab} tabs={TABS.map((t) => ({ value: t.key, label: t.label, count: count(t.key) || null }))} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card>
          {open.isLoading || (tab === "done" && done.isLoading) ? <Spinner /> : open.error ? <p className="text-sm text-danger-ink">{describeWorkError(open.error)}</p> : rows.length ? (
            <ul className="-my-2 divide-y divide-line-soft">
              {rows.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => select(o)} className={`block w-full rounded-btn border-l-[3px] px-2 py-2 text-left text-sm ${selected?.id === o.id ? "border-primary-ink bg-mint" : "border-transparent hover:bg-sunken"}`}>
                    <span className="flex items-center gap-2">
                      <span className="font-bold text-primary-ink">#{o.order_number}</span>
                      {tab === "new" ? null : <Badge value={o.status} label={LABEL[o.status]} />}
                      <StandingTag order={o} />
                      {!acked.has(o.id) && o.status === "awaiting_confirmation" ? <span className="h-2 w-2 rounded-full bg-danger" aria-label="New" /> : null}
                      <span className="ml-auto font-semibold">{formatInr(o.total)}</span>
                    </span>
                    {receiverOf(o) ? <span className="mt-1 inline-block rounded-tag bg-cream px-1.5 py-0.5 text-[11px] font-extrabold text-gold-ink">{receiverOf(o)!.label}{receiverOf(o)!.name ? `: ${receiverOf(o)!.name}` : ""}</span> : null}
                    <span className="mt-0.5 flex gap-2 text-xs text-muted">
                      <span className="truncate">{o.business_snapshot?.business_name ? `${o.business_snapshot.business_name} · ` : ""}{o.order_items.length} item{o.order_items.length === 1 ? "" : "s"} · {o.payment_method === "cod" ? "pay on delivery" : "online"} · {fmtTime(o.created_at)}</span>
                      {o.status === "awaiting_confirmation" && o.respond_by ? <span className="ml-auto shrink-0 font-semibold text-danger-ink">{countdown(o.respond_by, now)}</span> : null}
                    </span>
                    {o.deliver_from ? <span className="mt-0.5 block text-xs font-semibold text-ink">Deliver {orderWindowWords(o)}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : <EmptyState compact title={tab === "new" ? "No new orders" : "Nothing here"} hint={tab === "new" ? "This page checks every 15 seconds and plays a sound when one arrives." : "Orders move here as they go through their steps."} />}
          {tab === "done" && done.data?.length === 50 ? <p className="mt-2 text-xs text-muted">Showing the latest 50.</p> : null}
        </Card>
        {selected ? <OrderPanel key={selected.id} order={selected} shop={shop} now={now} onDone={finished} /> : <EmptyState title="Choose an order" hint="Its items, the customer and the next step show here." />}
      </div>
    </div>
  );
}
