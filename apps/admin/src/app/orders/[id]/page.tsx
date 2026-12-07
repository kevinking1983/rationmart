"use client";

import { FAILED_GOODS_LABEL, FAILED_REASON_LABEL, NEXT_STATUS, STATUS_LABEL, type FailedGoods, type FailedReason } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Fragment, useState } from "react";

import { useAiFeature } from "@/components/ai";
import { useDialog } from "@/components/dialog";
import { CheckItemsCard, LOCKED_BY_CHECK, useOrderCheck } from "@/components/check-items";
import { OrderDoorCard } from "@/components/door";
import { OrderRetripCard } from "@/components/riders-app";
import { TwoDayOrderCard } from "@/components/two-day-order";
import { OrderBillCard } from "@/components/order-bill";
import { TaxInvoiceCard } from "@/components/tax-invoice";
import { OrderProfitCard } from "@/components/order-profit";
import { OrderNotesCard } from "@/components/order-notes";
// discover build (0118): the customer's one-tap or star rating of the order and of the delivery.
import { OrderFeedbackCard } from "@/components/home-rows";
import { PackerAssistant } from "@/components/packer-assistant";
import { ReceiverLine, receiverOf } from "@/components/order-receiver";
import { EmptyState, LinkButton, PageHead, Tag } from "@/components/page-head";
import { SubstitutePanel } from "@/components/substitute";
import { Badge, Button, Card, Spinner, fmtDate } from "@/components/ui";
import { ExtensionOrderPanel } from "@/extension";
import { admin, describeError, qk } from "@/lib/api";
import { COLD_LABEL, productsCold } from "@/lib/store-ops";
import { supabase } from "@/lib/supabase";
// b2border build (0151): the Standing tag, the chosen delivery time and the receiving hours.
import { B2bOrderTimes, type B2bOrderBits } from "@/components/b2b-orders";
import { isAdmin, isStaff, isSupport, useAuth } from "@/stores/auth";
import { formatInr, type OrderStatus } from "@ration/shared";

export default function AdminOrderPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  // Support agents read orders here; they act on an order only through its ticket.
  const profile = useAuth((s) => s.profile);
  const canAct = isStaff(profile);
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
  // A failed delivery (approved from a ticket): the order stays, cancelled and marked as one.
  const failed = useQuery({
    queryKey: ["order-failed-delivery", id],
    queryFn: async () => {
      const { data } = await supabase.from("failed_deliveries").select("reason, goods, note, order_total, refund_online, refund_wallet, failed_at, ticket_id, approved_by, requested_by").eq("order_id", id).maybeSingle();
      return data as { reason: FailedReason; goods: FailedGoods; note: string | null; order_total: number; refund_online: number; refund_wallet: number; failed_at: string; ticket_id: string | null } | null;
    },
  });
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
  // Check items (0088): while the order is with the store; it must match before the order leaves.
  const checking = !!order.data && ["placed", "accepted", "packing", "ready"].includes(order.data.status as string);
  const check = useOrderCheck(id, canAct && checking);
  // Cold items (0088): picked last, packed in the insulated bag.
  const cold = useQuery({
    queryKey: ["order-cold-products", id],
    queryFn: () => productsCold(((order.data?.order_items ?? []) as { product_id: string }[]).map((i) => i.product_id)),
    enabled: !!order.data,
  });
  // The packer's assistant (AI feature packer_assistant): shown while packing, to staff who can act, when the feature is open to them.
  const packerAssistant = useAiFeature("packer_assistant");
  const [reported, setReported] = useState<Record<string, boolean>>({});
  const [replacing, setReplacing] = useState<string | null>(null);
  const ask = useDialog();
  const cantFind = useMutation({
    mutationFn: (itemId: string) => admin.stockChecks.reportCantFind(itemId),
    onSuccess: (_, itemId) => setReported((r) => ({ ...r, [itemId]: true })),
    onError: (e) => setError(describeError(e)),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.order(id) });
    void qc.invalidateQueries({ queryKey: ["order-check", id] });
    void qc.invalidateQueries({ queryKey: ["admin-orders"] });
  };
  const advance = useMutation({ mutationFn: (s: OrderStatus) => admin.orders.advance(id, s), onSuccess: refresh, onError: (e) => setError(describeError(e)) });
  const assign = useMutation({ mutationFn: (r: string | null) => admin.orders.assignRider(id, r), onSuccess: refresh, onError: (e) => setError(describeError(e)) });
  const cancel = useMutation({ mutationFn: () => admin.orders.cancel(id, "Cancelled by store"), onSuccess: refresh, onError: (e) => setError(describeError(e)) });

  const o = order.data;
  if (order.isLoading) return <Spinner />;
  if (!o) return <EmptyState title="Order not found" hint="It may have been removed, or the link is wrong. Find it on the orders list." action={<LinkButton href="/orders/history">All orders</LinkButton>} />;
  const next = NEXT_STATUS[o.status as OrderStatus];
  const addr = o.address_snapshot as { line1: string; line2: string | null; landmark: string | null; city: string; pincode: string; recipient_name?: string | null; recipient_phone?: string | null };
  const customer = o.profiles as { full_name: string | null; phone: string | null } | null;
  // console-a: an order for family or someone else (0120) goes to the receiver, not the customer.
  const receiver = receiverOf(o as never);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <div className="space-y-4">
        <PageHead
          crumbs={[{ label: "Orders", href: "/orders" }]}
          title={`Order #${o.order_number}`}
          tags={<>
            <Badge value={o.status} label={STATUS_LABEL[o.status as OrderStatus]} />
            {failed.data ? <Badge value="rejected" label="Failed delivery" /> : null}
            {receiver ? <Tag tone="cream">{receiver.label}</Tag> : null}
            <Tag tone="grey">Placed {fmtDate(o.created_at)}</Tag>
          </>}
        />
        {failed.data ? (
          <div className="rounded-card border border-danger-ink bg-danger-tint px-3 py-2 text-sm text-ink">
            <p className="font-semibold text-danger-ink">Failed delivery: {FAILED_REASON_LABEL[failed.data.reason] ?? failed.data.reason} · goods {FAILED_GOODS_LABEL[failed.data.goods]?.toLowerCase() ?? failed.data.goods}</p>
            <p>
              Approved {fmtDate(failed.data.failed_at)} · served, no income ({formatInr(failed.data.order_total)})
              {failed.data.refund_online + failed.data.refund_wallet ? ` · ${formatInr(failed.data.refund_online + failed.data.refund_wallet)} given back` : ""}
              {failed.data.ticket_id ? <> · <Link href={`/support/${failed.data.ticket_id}`} className="font-semibold underline">ticket</Link></> : null}
            </p>
            {failed.data.note ? <p>“{failed.data.note}”</p> : null}
          </div>
        ) : null}
        {packing && canAct && packerAssistant ? <PackerAssistant orderId={id} status={o.status as OrderStatus} onChanged={refresh} /> : null}
        <Card title="Items">
          <ul className="divide-y divide-line-soft text-sm">
            {(o.order_items as { id: string; product_id: string; name: string; unit_label: string; quantity: number; line_total: number }[])
              .slice().sort((a, b) => Number(cold.data?.has(a.product_id) ?? false) - Number(cold.data?.has(b.product_id) ?? false)
                || (bins.data?.get(a.product_id) ?? "~").localeCompare(bins.data?.get(b.product_id) ?? "~"))
              .map((i) => {
              // Pointers to ticket changes: which ticket changed this line, from what.
              const changes = (copy.data?.edits ?? []).flatMap((e) => e.lines.filter((l) => l.item_id === i.id).map((l) => ({ ...l, ticket: e.ticket_number })));
              return (
                <Fragment key={i.id}>
                <li className="flex justify-between gap-3 py-2">
                  <span className={i.quantity === 0 ? "text-muted line-through" : ""}>
                    {packing && bins.data?.get(i.product_id) ? <span className="mr-2 rounded-tag bg-sunken px-1.5 font-mono text-xs">{bins.data.get(i.product_id)}</span> : null}
                    {i.name} <span className="text-muted">· {i.unit_label} × {i.quantity}</span>
                    {cold.data?.get(i.product_id) ? <span className="ml-2 rounded-tag bg-mint px-1.5 text-xs font-semibold text-primary-ink">{COLD_LABEL[cold.data.get(i.product_id)!]}{packing ? ": pick last" : ""}</span> : null}
                    {/* A loose size: packed for this order from the item's one basin. */}
                    {packing && (i as { basin_amount?: number | null }).basin_amount ? <span className="ml-2 rounded-tag bg-cream px-1.5 text-xs font-semibold text-gold-ink">Weigh {i.unit_label} from the basin{i.quantity > 1 ? `, ${i.quantity} packs` : ""}</span> : null}
                  </span>
                  {packing && canAct && i.quantity > 0 ? (
                    <span className="flex gap-2">
                      {reported[i.id] ? <span className="text-xs text-muted">Reported</span>
                        : <button className="text-xs text-danger-ink underline" onClick={async () => { if (await ask.confirm({ title: `Report that ${i.name} cannot be found on the rack?`, body: "Stock does not change; it goes to Stock checks to be counted.", confirmLabel: "Report it" })) cantFind.mutate(i.id); }}>Can&apos;t find</button>}
                      {(i as { change?: string | null }).change !== "substitute" ? <button className="text-xs text-primary-ink underline" onClick={() => setReplacing(replacing === i.id ? null : i.id)}>Out of stock?</button> : null}
                    </span>
                  ) : null}
                  {changes.length ? <span className="ml-auto rounded-full bg-cream px-2 py-0.5 text-xs text-gold-ink">{changes.map((c) => `${c.from} → ${c.to} · ticket ${c.ticket}`).join("; ")}</span> : null}
                  <span>{formatInr(i.line_total)}</span>
                </li>
                {replacing === i.id ? <li><SubstitutePanel orderId={id} itemId={i.id} name={i.name} quantity={i.quantity} phone={customer?.phone ?? null} onClose={() => setReplacing(null)} /></li> : null}
                </Fragment>
              );
            })}
          </ul>
          {copy.data ? (
            <div className="mt-2 rounded-card border border-line p-2 text-sm">
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted">Changed through a customer service ticket. The customer still sees the order as they placed it ({formatInr(copy.data.snapshot.order.total)}).</span>
                <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setShowOriginal(!showOriginal)}>{showOriginal ? "Hide" : "Original order"}</Button>
              </div>
              {showOriginal ? (
                <ul className="mt-1 divide-y divide-line-soft">
                  {copy.data.snapshot.items.map((i) => <li key={i.id} className="flex justify-between py-1.5"><span>{i.name} <span className="text-muted">· {i.unit_label} × {i.quantity}</span></span><span>{formatInr(i.line_total)}</span></li>)}
                  <li className="flex justify-between py-1.5 font-semibold"><span>Total as placed</span><span>{formatInr(copy.data.snapshot.order.total)}</span></li>
                </ul>
              ) : null}
            </div>
          ) : null}
          {/* checkout build (0176, point 135): no customer choice any more; out of stock means a call first. */}
          {packing ? <p className="mt-2 text-xs text-muted">If an item is out of stock: call the customer first, then record what they said (Out of stock?).</p> : null}
        </Card>
        {canAct && check.data && (check.data.required || check.data.channel === "b2b") ? <CheckItemsCard check={check.data} onChanged={refresh} /> : null}
        <OrderBillCard orderId={id} />
        {/* b2bbill build (0155): the GST tax invoice of a B2B order (off until delivered). */}
        <TaxInvoiceCard order={o as { id: string; channel: string; status: string; delivered_at: string | null }} />
        {/* pricing build (0141): true profit, admins only (like costs). */}
        {isAdmin(profile) ? <OrderProfitCard orderId={id} /> : null}
        <Card title="Timeline">
          <ol className="space-y-1 text-sm">
            {(o.order_events as { id: string; status: string; note: string | null; created_at: string }[]).sort((a, b) => a.created_at.localeCompare(b.created_at)).map((e) => (
              <li key={e.id} className="flex gap-3"><span className="w-32 shrink-0 text-muted">{fmtDate(e.created_at)}</span><span><b>{STATUS_LABEL[e.status as OrderStatus]}</b>{e.note ? ` · ${e.note}` : ""}</span></li>
            ))}
          </ol>
        </Card>
      </div>
      <div className="space-y-4">
        {/* Mockup: the most-used controls first, so Actions tops the right column. */}
        {canAct ? (
          <Card title="Actions">
            <div className="space-y-2">
              <select value={o.rider_id ?? ""} onChange={(e) => assign.mutate(e.target.value || null)} className="h-10 w-full rounded-lg border border-line bg-card px-2 text-sm">
                <option value="">No rider assigned</option>
                {(riders.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.full_name ?? r.phone}</option>)}
              </select>
              {next ? (() => {
                // Out for delivery stays locked until every line matches (the database refuses it too).
                const locked = LOCKED_BY_CHECK.includes(next) && !!check.data?.required && !check.data.complete;
                return (
                  <>
                    <Button className="w-full" disabled={locked} loading={advance.isPending} onClick={() => advance.mutate(next)}>Mark {STATUS_LABEL[next]}</Button>
                    {locked ? <p className="text-xs text-danger-ink">Check items first: every line must match before the order is picked up.</p> : null}
                  </>
                );
              })() : null}
              {!["delivered", "cancelled", "refunded"].includes(o.status) ? <Button className="w-full" variant="danger" loading={cancel.isPending} onClick={async () => { if (await ask.confirm({ title: "Cancel this order and refund the customer?", confirmLabel: "Cancel order", danger: true })) cancel.mutate(); }}>Cancel order</Button> : null}
              {error ? <p className="text-xs text-danger-ink">{error}</p> : null}
            </div>
          </Card>
        ) : null}
        <Card title={receiver ? "Who receives it" : "Customer"}>
          {receiver ? (
            <div className="mb-2"><ReceiverLine order={o as never} orderedBy={customer?.full_name ?? null} /></div>
          ) : <p className="text-sm font-semibold">{addr.recipient_name || customer?.full_name || "Customer"}</p>}
          {isAdmin(profile) ? <Link href={`/people/${o.user_id}`} className="text-xs font-semibold text-primary-ink">{receiver ? "Page of the customer who ordered" : "Customer page"}</Link> : null}
          <p className="text-sm text-muted">{receiver && addr.recipient_phone ? `${receiver.name ?? "Receiver"}: ${addr.recipient_phone}` : addr.recipient_phone || customer?.phone}</p>
          {receiver && customer?.phone && customer.phone !== addr.recipient_phone ? <p className="text-xs text-muted">Ordered by: {customer.phone} (call only if the receiver doesn&apos;t pick up)</p> : null}
          <p className="mt-2 text-sm">{[addr.line1, addr.line2, addr.landmark, addr.city, addr.pincode].filter(Boolean).join(", ")}</p>
          {o.customer_note ? <p className="mt-2 rounded-btn bg-cream p-2 text-xs">Note: {o.customer_note}</p> : null}
          <div className="mt-2"><B2bOrderTimes order={o as unknown as B2bOrderBits} /></div>
        </Card>
        {canAct || isSupport(profile) ? <OrderNotesCard orderId={id} /> : null}
        <OrderDoorCard orderId={id} admin={isAdmin(profile)} onChanged={refresh} />
        <OrderRetripCard orderId={id} canAsk={canAct} />
        {/* twoday build (0194): the window, the slot change and the redelivery of a 2-day order. */}
        {o.channel === "two_day" ? <TwoDayOrderCard orderId={id} /> : null}
        {o.status === "delivered" && (canAct || isSupport(profile)) ? <OrderFeedbackCard orderId={id} /> : null}
        <ExtensionOrderPanel order={o} refresh={refresh} />
      </div>
    </div>
  );
}
