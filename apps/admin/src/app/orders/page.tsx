"use client";

import { NEXT_STATUS, STATUS_LABEL, type Order } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { useDialog } from "@/components/dialog";
import { ReceiverLine, useOrderedBy } from "@/components/order-receiver";
import { EmptyState, LinkButton, PageHead, Tabs, Toolbar } from "@/components/page-head";
import { Badge, Button, Spinner, fmtTime } from "@/components/ui";
import { admin, describeError, qk } from "@/lib/api";
import { useAlertSound } from "@/lib/live";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";
// b2border build (0151): the Standing tag, the chosen delivery time and the receiving hours.
import { B2bOrderTimes } from "@/components/b2b-orders";
import { formatInr, type OrderStatus } from "@ration/shared";

const COLUMNS: { title: string; statuses: OrderStatus[] }[] = [
  { title: "New", statuses: ["placed"] },
  { title: "Preparing", statuses: ["accepted", "packing"] },
  { title: "Ready", statuses: ["ready", "picked_up"] },
  { title: "Out for delivery", statuses: ["out_for_delivery"] },
];

/** What an empty column means, so nobody wonders whether the board is stuck. */
const EMPTY_HINT: Record<string, string> = {
  New: "New orders land here and ring until someone acknowledges them.",
  Preparing: "Accepted orders wait here while they are packed.",
  Ready: "Packed orders wait here for a rider.",
  "Out for delivery": "Orders on the road show here until they are delivered.",
};

function OrderCard({ order, riders, now, orderedBy }: { order: Order; riders: { id: string; full_name: string | null; phone: string | null }[]; now: number; orderedBy: string | null }) {
  const qc = useQueryClient();
  const storeId = useAuth((s) => s.storeId);
  const [error, setError] = useState<string | null>(null);
  const ask = useDialog();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: qk.orders(storeId, true) });
    void qc.invalidateQueries({ queryKey: qk.dashboard(storeId) });
  };
  const advance = useMutation({ mutationFn: (s: OrderStatus) => admin.orders.advance(order.id, s), onSuccess: invalidate, onError: (e) => setError(describeError(e)) });
  const assign = useMutation({ mutationFn: (r: string | null) => admin.orders.assignRider(order.id, r), onSuccess: invalidate, onError: (e) => setError(describeError(e)) });
  const cancel = useMutation({ mutationFn: () => admin.orders.cancel(order.id, "Cancelled by store"), onSuccess: invalidate, onError: (e) => setError(describeError(e)) });
  const next = NEXT_STATUS[order.status];
  const late = order.promised_at ? new Date(order.promised_at).getTime() < now : false;
  return (
    <div className={`rounded-card border bg-card p-3 text-sm ${late ? "border-danger-ink" : "border-line"}`}>
      <div className="flex items-center justify-between">
        <Link href={`/orders/${order.id}`} className="font-bold text-primary-ink">#{order.order_number}</Link>
        <span className={late ? "font-semibold text-danger-ink" : "text-muted"}>{order.promised_at ? `by ${fmtTime(order.promised_at)}` : fmtTime(order.created_at)}</span>
      </div>
      <p className="mt-1 line-clamp-2 text-muted">{order.order_items.map((i) => `${i.name} ×${i.quantity}`).join(", ")}</p>
      <p className="mt-1 truncate text-xs text-muted">{order.address_snapshot.line1}, {order.address_snapshot.line2}</p>
      {/* console-a: orders for family or someone else name who receives them and who ordered. */}
      <ReceiverLine order={order} orderedBy={orderedBy} compact />
      <B2bOrderTimes order={order} compact />
      <div className="mt-2 flex items-center justify-between"><Badge value={order.status} label={STATUS_LABEL[order.status]} /><span className="font-semibold">{formatInr(order.total)} · {order.payment_method === "cod" ? "COD" : "paid"}</span></div>
      {["ready", "picked_up", "out_for_delivery"].includes(order.status) || order.rider_id ? (
        <select value={order.rider_id ?? ""} onChange={(e) => assign.mutate(e.target.value || null)} className="mt-2 h-8 w-full rounded-lg border border-line bg-card px-2 text-xs">
          <option value="">Assign rider…</option>
          {riders.map((r) => <option key={r.id} value={r.id}>{r.full_name ?? r.phone}</option>)}
        </select>
      ) : null}
      <div className="mt-2 flex gap-2">
        {next ? <Button size="sm" className="flex-1" loading={advance.isPending} onClick={() => advance.mutate(next)}>→ {STATUS_LABEL[next]}</Button> : null}
        {["placed", "accepted", "packing"].includes(order.status) ? <Button size="sm" variant="ghost" loading={cancel.isPending} onClick={async () => { if (await ask.confirm({ title: `Cancel order #${order.order_number}?`, body: "A prepaid order is refunded to the customer.", confirmLabel: "Cancel order", danger: true })) cancel.mutate(); }}>Cancel</Button> : null}
      </div>
      {error ? <p className="mt-1 text-xs text-danger-ink">{error}</p> : null}
    </div>
  );
}

export default function OrdersBoardPage() {
  const qc = useQueryClient();
  const storeId = useAuth((s) => s.storeId);
  // Polled in the background too, so the new-order sound still plays when the tab is not in front.
  const orders = useQuery({ queryKey: qk.orders(storeId, true), queryFn: () => admin.orders.list({ storeId: storeId ?? undefined, active: true }), refetchInterval: 20_000, refetchIntervalInBackground: true });
  const riders = useQuery({ queryKey: qk.riders, queryFn: admin.people.riders });
  const orderedBy = useOrderedBy(orders.data);
  // Only 10-minute orders: 2-day orders wait for their slot, and B2B shops ring on their own page.
  const fresh = useMemo(() => (orders.data ?? []).filter((o) => o.status === "placed" && o.channel === "ten_min"), [orders.data]);
  // New orders ring until someone acknowledges them. riders build (0163, R16): kept on the server under
  // the person, so a reload or a second screen does not ring again; this tab's own presses count at once.
  const freshIds = useMemo(() => fresh.map((o) => o.id).sort(), [fresh]);
  const ackedOnServer = useQuery({ queryKey: ["admin-order-acks", freshIds], queryFn: () => admin.orders.acknowledged(freshIds), enabled: freshIds.length > 0, refetchInterval: 20_000, refetchIntervalInBackground: true });
  const [ackedHere, setAckedHere] = useState<ReadonlySet<string>>(new Set());
  const acked = new Set([...ackedHere, ...(ackedOnServer.data ?? [])]);
  // Until the server has answered, nothing rings (an order acknowledged elsewhere would ring for a moment).
  const unacked = freshIds.length && !ackedOnServer.isSuccess && !ackedOnServer.isError ? [] : fresh.filter((o) => !acked.has(o.id));
  const acknowledge = useMutation({
    mutationFn: (ids: string[]) => admin.orders.acknowledge(ids),
    onMutate: (ids) => setAckedHere(new Set([...ackedHere, ...ids])),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["admin-order-acks"] }),
  });
  useAlertSound(unacked.length > 0);
  useEffect(() => {
    if (!fresh.length) return;
    const before = document.title;
    document.title = `(${fresh.length}) New order${fresh.length === 1 ? "" : "s"} · ${before}`;
    return () => {
      document.title = before;
    };
  }, [fresh.length]);

  // ConsoleOrders mockup: a section switch and a search over the board (on this page only; the
  // sound and the red strip still count every new order).
  const [section, setSection] = useState<"all" | "ten_min" | "two_day" | "b2b">("all");
  const [find, setFind] = useState("");
  const needle = find.trim().toLowerCase();
  const shown = (orders.data ?? []).filter((o) => (section === "all" || o.channel === section) && (!needle || [o.order_number, o.address_snapshot.line1, o.address_snapshot.recipient_name, o.address_snapshot.recipient_phone].some((v) => v?.toLowerCase().includes(needle))));

  // "Late" is judged against the last refetch time (every 20 s), which keeps render pure.
  const now = orders.dataUpdatedAt;

  useEffect(() => {
    const ch = supabase
      .channel("admin-orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => void qc.invalidateQueries({ queryKey: ["admin-orders"] }))
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [qc]);

  return (
    <div className="space-y-4">
      <PageHead
        crumbs={["Orders"]}
        title="Orders board"
        sub="Live orders at this location, from new to out for delivery. The board refreshes by itself."
        actions={<LinkButton href="/orders/history" variant="secondary">All orders: search and export</LinkButton>}
      />
      {unacked.length ? (
        <div className="flex flex-wrap items-center gap-3 rounded-box border border-danger-ink bg-danger-tint px-4 py-3">
          <span className="font-semibold text-danger-ink">{unacked.length} new order{unacked.length === 1 ? "" : "s"} to accept</span>
          <span className="text-xs text-ink">No sound? Press <b>Turn on sounds</b> at the top; browsers only play sound after a click.</span>
          <Button size="sm" variant="danger" className="ml-auto" onClick={() => acknowledge.mutate(unacked.map((o) => o.id))}>Acknowledge</Button>
        </div>
      ) : null}
      <Toolbar right={<input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search an order, name or phone" aria-label="Search the board" className="h-10 w-64 rounded-lg border border-line bg-card px-3 text-sm outline-none focus:border-primary-ink focus:ring-1 focus:ring-primary-ink" />}>
        <Tabs label="Section" value={section} onChange={setSection} tabs={[{ value: "all", label: "All" }, { value: "ten_min", label: "10 min" }, { value: "two_day", label: "2-day" }, { value: "b2b", label: "Business" }]} />
      </Toolbar>
      {orders.isLoading ? <Spinner /> : (
        <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const items = shown.filter((o) => col.statuses.includes(o.status));
            // The mockup's column: a sunken lane with the title and its count, the order cards on it.
            return (
              <section key={col.title} className="flex flex-col gap-2.5 rounded-box bg-line-soft p-2.5">
                {/* The name screen readers (and the tests) hear is "New (2)": the chip's hidden brackets inside a flex
                    heading were read as "New ( 2 )". */}
                <h2 aria-label={`${col.title} (${items.length})`} className="flex items-center justify-between px-1 pt-0.5 text-[13px] font-extrabold">{col.title} <span aria-hidden className="rounded-tag bg-card px-1.5 py-0.5 text-[11px] text-primary-ink">{items.length}</span></h2>
                {items.map((o) => <OrderCard key={o.id} order={o} riders={riders.data ?? []} now={now} orderedBy={orderedBy(o.user_id)} />)}
                {items.length === 0 ? <EmptyState compact title="Nothing here" hint={EMPTY_HINT[col.title]} /> : null}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
