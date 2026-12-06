"use client";

import { STATUS_LABEL } from "@ration/api";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { EmptyState, LinkButton, PageHead } from "@/components/page-head";
import { Badge, Button, Card, Checkbox, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { CHANNEL_LABEL, PAYMENT_LABEL, admin, describeError, qk } from "@/lib/api";
import { allOrders, searchOrders, type OrderFilters, type OrderSearchRow } from "@/lib/console-a";
// b2border build (0151): the Standing tag and the chosen delivery time on B2B rows.
import { B2bOrderTimes, fetchB2bOrderBits, useB2bOrderBits, type B2bOrderBits } from "@/components/b2b-orders";
import { recordedCsv } from "@/lib/export-log";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr, indiaDay, type OrderStatus, type PaymentMethod } from "@ration/shared";
import { useUrlFilters } from "@/lib/url-filters";

const PAGE = 50;
const OPEN: OrderStatus[] = ["awaiting_confirmation", "awaiting_customer", "pending_payment", "placed", "accepted", "packing", "ready", "picked_up", "out_for_delivery"];
const STATUS_CHOICES: { value: string; label: string; statuses: string[] }[] = [
  { value: "", label: "Any status", statuses: [] },
  { value: "open", label: "Open (not finished)", statuses: OPEN },
  ...(Object.keys(STATUS_LABEL) as OrderStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s], statuses: [s] })),
];

/** "2026-11-23 14:05" in India time, for the export. */
const istDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
const rupees = (paise: number) => (paise / 100).toFixed(2);

// leftovers build: B2B orders' Standing tag and chosen delivery time as the list shows them (the last three columns).
const exportRows = (rows: OrderSearchRow[], b2b: Record<string, B2bOrderBits> = {}) => [
  ["Order", "Placed (India time)", "Location", "Location code", "Section", "Status", "Failed delivery", "Payment", "Customer", "Customer phone", "Lines", "Units",
    "Items (₹)", "Discount (₹)", "Delivery fee (₹)", "Handling fee (₹)", "Tip (₹)", "Total (₹)", "Coupon", "Rider", "Delivered (India time)", "Cancelled (India time)", "Cancel reason",
    "Standing order", "Deliver from (India time)", "Deliver to (India time)"],
  ...rows.map((o) => [
    o.order_number, istDateTime(o.created_at), o.store_name, o.store_code, CHANNEL_LABEL[o.channel] ?? o.channel, STATUS_LABEL[o.status as OrderStatus] ?? o.status,
    o.failed ? "Yes" : "", PAYMENT_LABEL[o.payment_method as PaymentMethod] ?? o.payment_method, o.customer_name, o.customer_phone, o.items, o.units,
    rupees(o.subtotal), rupees(o.discount), rupees(o.delivery_fee), rupees(o.handling_fee), rupees(o.tip), rupees(o.total), o.coupon_code, o.rider_name,
    istDateTime(o.delivered_at), istDateTime(o.cancelled_at), o.cancel_reason,
    b2b[o.id]?.standing_order_id ? "Yes" : "", istDateTime(b2b[o.id]?.deliver_from ?? null), istDateTime(b2b[o.id]?.deliver_to ?? null),
  ]),
];

/**
 * Every order, searched and filtered in the database page by page (store staff see their locations'
 * orders, support and admins all), and the CSV export of everything that matches.
 */
export default function OrderHistoryPage() {
  const globalStore = useAuth((s) => s.storeId);
  const profile = useAuth((s) => s.profile);
  const viewAs = useAuth((s) => s.viewAs);
  const adminUser = isAdmin(profile);
  // Support agents (and admins working as one) cannot open the board: no Live board link for them.
  const supportDesk = profile?.role === "support" || (adminUser && viewAs === "support");
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [channel, setChannel] = useState("");
  const [storeId, setStoreId] = useState<string | null>(null);
  const [payment, setPayment] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  const [applied, setApplied] = useState("");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // b2bbill build (0155): the scorecard's "This shop's orders and log ›" opens this list for the shop's Business orders.
  // needs build (0178): "Needs you today" opens this with the B2B orders waiting for the shop to confirm.
  useUrlFilters({ store: setStoreId, view: (v) => { if (v === "b2b" || v === "b2b_waiting") setChannel("b2b"); if (v === "b2b_waiting") setStatus("awaiting_confirmation"); } });

  const filters: OrderFilters = {
    q: applied,
    statuses: STATUS_CHOICES.find((c) => c.value === status)?.statuses,
    channel,
    store_id: (storeId ?? globalStore) || undefined,
    payment_method: payment,
    from,
    to,
    failed: failed || undefined,
  };
  const orders = useQuery({ queryKey: ["order-search", filters, page], queryFn: () => searchOrders(filters, PAGE, page * PAGE), placeholderData: keepPreviousData });
  const rows = orders.data ?? [];
  const b2bBits = useB2bOrderBits(rows.filter((o) => o.channel === "b2b").map((o) => o.id));
  const total = rows[0]?.total_count ?? 0;
  const change = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(0);
  };

  const exportCsv = async () => {
    setExporting(true);
    setError(null);
    try {
      const all = await allOrders(filters);
      const b2b = await fetchB2bOrderBits(all.filter((o) => o.channel === "b2b").map((o) => o.id));
      await recordedCsv("orders", `orders-${indiaDay()}.csv`, exportRows(all, b2b), filters);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHead
        crumbs={[{ label: "Orders", href: "/orders" }]}
        title="All orders"
        sub="Search every order, filter by status, section, location, payment and day, and export what matches."
        actions={<>
          {supportDesk ? null : <LinkButton href="/orders" variant="secondary">Live board</LinkButton>}
          <Button loading={exporting} disabled={!total} onClick={() => void exportCsv()}>Export {total ? `${total} ` : ""}to CSV</Button>
        </>}
      />
      <form
        className="grid gap-3 rounded-box border border-line bg-card p-4 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(q.trim());
          setPage(0);
        }}
      >
        <div className="flex items-end gap-2 sm:col-span-2">
          <div className="flex-1"><Field label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order number, customer name or phone" /></div>
          <Button type="submit">Search</Button>
        </div>
        <Select label="Status" value={status} onChange={(e) => change(setStatus)(e.target.value)}>
          {STATUS_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </Select>
        <Select label="Section" value={channel} onChange={(e) => change(setChannel)(e.target.value)}>
          <option value="">All sections</option>
          {Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select label="Location" value={storeId ?? globalStore ?? ""} onChange={(e) => change(setStoreId)(e.target.value)}>
          <option value="">{adminUser ? "All locations" : "All my locations"}</option>
          {(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
        </Select>
        <Select label="Payment" value={payment} onChange={(e) => change(setPayment)(e.target.value)}>
          <option value="">Any payment</option>
          {Object.entries(PAYMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Field label="From (day)" type="date" value={from} onChange={(e) => change(setFrom)(e.target.value)} />
        <Field label="To (day)" type="date" value={to} onChange={(e) => change(setTo)(e.target.value)} />
        <div className="flex items-end gap-4 sm:col-span-2 lg:col-span-4">
          <Checkbox label="Failed deliveries only" checked={failed} onChange={(e) => change(setFailed)(e.target.checked)} />
          <button
            type="button"
            className="text-sm text-primary-ink underline"
            onClick={() => {
              setQ("");
              setApplied("");
              setStatus("");
              setChannel("");
              setStoreId("");
              setPayment("");
              setFrom("");
              setTo("");
              setFailed(false);
              setPage(0);
            }}
          >
            Clear filters
          </button>
          <span className="ml-auto text-xs text-muted">Days are in India time. The export has every matching order, not only this page.</span>
        </div>
      </form>
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      {orders.error ? <p className="text-sm text-danger-ink">{describeError(orders.error)}</p> : null}
      {orders.isLoading ? <Spinner /> : (
        !rows.length ? <EmptyState title="No orders match" hint="Try fewer filters, a wider range of days, or Clear filters." /> : (
        <Card>
          <Table head={["Order", "Placed", "Location", "Status", "Customer", "Items", "Payment", "Total"]}>
            {rows.map((o) => (
              <tr key={o.id}>
                <td className="px-3 py-2"><Link href={`/orders/${o.id}`} className="font-semibold text-primary-ink">#{o.order_number}</Link><span className="block text-xs text-muted">{CHANNEL_LABEL[o.channel] ?? o.channel}</span>{b2bBits.data?.[o.id] ? <B2bOrderTimes order={b2bBits.data[o.id]} compact /> : null}</td>
                <td className="px-3 py-2 text-muted">{fmtDate(o.created_at)}</td>
                <td className="px-3 py-2">{o.store_name}</td>
                <td className="px-3 py-2"><Badge value={o.status} label={STATUS_LABEL[o.status as OrderStatus] ?? o.status} />{o.failed ? <span className="ml-1"><Badge value="rejected" label="Failed delivery" /></span> : null}</td>
                <td className="px-3 py-2">
                  {adminUser ? <Link href={`/people/${o.customer_id}`} className="text-primary-ink hover:underline">{o.customer_name || "Customer"}</Link> : <span>{o.customer_name || "Customer"}</span>}
                  <span className="block text-xs text-muted">{o.customer_phone}</span>
                </td>
                <td className="px-3 py-2">{o.units}</td>
                <td className="px-3 py-2">{PAYMENT_LABEL[o.payment_method as PaymentMethod] ?? o.payment_method}</td>
                <td className="px-3 py-2 font-semibold">{formatInr(o.total)}</td>
              </tr>
            ))}
          </Table>
          {total > PAGE ? (
            <div className="mt-2 flex items-center gap-3 text-sm">
              <Button size="sm" variant="ghost" disabled={page === 0 || orders.isFetching} onClick={() => setPage(page - 1)}>Newer</Button>
              <span className="text-muted">{page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} of {total}</span>
              <Button size="sm" variant="ghost" disabled={(page + 1) * PAGE >= total || orders.isFetching} onClick={() => setPage(page + 1)}>Older</Button>
            </div>
          ) : total ? <p className="mt-2 text-xs text-muted">{total} order{total === 1 ? "" : "s"}.</p> : null}
        </Card>
      ))}
    </div>
  );
}
