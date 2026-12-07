"use client";

// recall build (0195, next-level review point 221): a recall in one step, customers told. Pick the product and the
// delivery (its Influx ID) or a range of delivery dates; see the stock at every store, on the way and sold; block it
// everywhere (each batch through the batch block, logged under you); tell every customer once (Account > Messages,
// a notification and the SMS); open one help request per order so support refunds it on the usual path. No AI.
// Console 1 and Console 2 are the same page (the owner extension adds nothing here). Phones show here only.

import {
  createRecallApi, describeRecallError, recallEventWords, recallStock,
  type ProductRow, type RecallDetail, type RecallPick, type RecallView,
} from "@ration/api";
import { formatInr, indiaDay, indiaDaysAgo } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead } from "@/components/page-head";
import { ProductPicker } from "@/components/product-picker";
import { Badge, Button, Card, Field, Spinner, Stat, Table, fmtDate } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

const api = createRecallApi(supabase);

const STATUS_WORD: Record<string, string> = { active: "In sale", blocked: "Blocked", written_off: "Written off" };

/** The stock, the transfers and the orders the pick reaches (the preview and the recall's own page). */
function Reach({ v }: { v: RecallView }) {
  const s = recallStock(v);
  return (
    <div className="space-y-4 text-sm">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Deliveries" value={v.totals.deliveries} />
        <Stat label="Stores" value={v.totals.stores} />
        <Stat label="Still in sale" value={s.inSale} tone={s.inSale ? "danger" : "card"} />
        <Stat label="Held out of sale" value={s.held} />
        <Stat label="On the way" value={s.onTheWay} tone={s.onTheWay ? "cream" : "card"} sub="by transfer" />
        <Stat label="Orders" value={v.totals.orders} sub={`${v.totals.customers} customer(s)`} />
      </div>
      <div>
        <h3 className="mb-1 font-bold">Stock at every store ({v.batches.length})</h3>
        {v.batches.length ? (
          <Table head={["Store", "Came", "Delivery", "Received", "Left", "Status"]}>
            {v.batches.map((b) => (
              <tr key={b.batch_id}>
                <td className="px-3 py-2">{b.store} <span className="text-muted">{b.store_code}</span></td>
                <td className="px-3 py-2 text-muted">{b.sent_on ? "By transfer" : "Delivered here"} · {fmtDate(b.received_at)}</td>
                <td className="px-3 py-2 font-mono">{b.influx_id ?? "—"}</td>
                <td className="px-3 py-2">{b.quantity_received}</td>
                <td className="px-3 py-2">{b.status === "blocked" ? <>{b.held} held</> : b.quantity_left}</td>
                <td className="px-3 py-2">{STATUS_WORD[b.status] ?? b.status}{b.status_by_name && b.status !== "active" ? <span className="text-muted"> · {b.status_by_name}</span> : null}</td>
              </tr>
            ))}
          </Table>
        ) : <p className="text-muted">No stock of this delivery is left in any store.</p>}
      </div>
      {v.on_the_way.length ? (
        <div>
          <h3 className="mb-1 font-bold">On the way ({s.onTheWay} units)</h3>
          <ul className="space-y-0.5">{v.on_the_way.map((t) => <li key={t.transfer_id}>Transfer <Link className="font-bold text-primary-ink underline" href="/stock/transfers">{t.transfer_number}</Link> · {t.from} to {t.to} · {t.units} unit(s){t.sent_at ? ` · sent ${fmtDate(t.sent_at)}` : ""}</li>)}</ul>
          <p className="text-xs text-muted">Not blocked yet: when the store confirms it, use Block the rest on the recall.</p>
        </div>
      ) : null}
      {v.mixed.length ? (
        <div className="rounded-lg border border-line bg-cream p-3">
          <h3 className="font-bold">Sent on before batches went with transfers ({s.mixed} units)</h3>
          <ul className="space-y-0.5">{v.mixed.map((t) => <li key={t.transfer_id}>Transfer {t.transfer_number} to {t.to} · {t.units} unit(s){t.arrived_at ? ` · arrived ${fmtDate(t.arrived_at)}` : ""}</li>)}</ul>
          <p className="text-xs text-muted">These units are in the store&apos;s stock without a batch and cannot be blocked from here: check that store&apos;s shelf by hand (Stock register, a damaged or write-off line).</p>
        </div>
      ) : null}
      {/* rv-orders3 (0199): orders packed but not delivered yet: their bags may carry it. */}
      {v.not_delivered?.length ? (
        <div className="rounded-lg border border-line bg-cream p-3">
          <h3 className="font-bold">Packed, not delivered yet ({v.not_delivered.length})</h3>
          <ul className="space-y-0.5">{v.not_delivered.map((o) => <li key={o.order_id}><Link href={`/orders/${o.order_id}`} className="font-bold text-primary-ink underline">#{o.order_number}</Link>{o.channel === "b2b" ? <span className="ml-1"><Badge value="b2b" label="B2B" /></span> : null} · {o.status.replace(/_/g, " ")} · {o.item} × {o.quantity} · {o.store_code}</li>)}</ul>
          <p className="text-xs text-muted">Their bags may carry it: take it out before the order goes, or call the rider if it is already on its way.</p>
        </div>
      ) : null}
      <div>
        <h3 className="mb-1 font-bold">Orders that got it ({v.orders.length})</h3>
        {v.orders.length ? (
          <Table head={["Order", "Item", "Customer", "Phone", "Units", "Store", "Told", "Help request"]}>
            {v.orders.map((o) => (
              <tr key={o.order_id}>
                <td className="px-3 py-2"><Link href={`/orders/${o.order_id}`} className="font-bold text-primary-ink underline">#{o.order_number}</Link>{o.channel === "b2b" ? <span className="ml-1"><Badge value="b2b" label="B2B" /></span> : null}<div className="text-xs text-muted">{o.delivered_at ? `delivered ${fmtDate(o.delivered_at)}` : o.status}</div></td>
                <td className="px-3 py-2">{o.item}</td>
                <td className="px-3 py-2">{o.customer ?? "—"}</td>
                <td className="px-3 py-2">{o.phone ?? "—"}</td>
                <td className="px-3 py-2">{o.units}</td>
                <td className="px-3 py-2 text-muted">{o.store_code}</td>
                <td className="px-3 py-2">{o.told_at ? <>{fmtDate(o.told_at)}<div className="text-xs text-muted">{o.message_status ?? "queued"}{o.sms ? ` · SMS ${o.sms}` : ""}</div></> : <span className="text-muted">Not yet</span>}</td>
                <td className="px-3 py-2">{o.ticket_id ? <><Link href={`/support/${o.ticket_id}`} className="font-bold text-primary-ink underline">#{o.ticket_number}</Link><div className="text-xs text-muted">{o.ticket_status}{o.refunded ? ` · refunded ${formatInr(o.refunded)}` : ""}</div></> : <span className="text-muted">—</span>}</td>
              </tr>
            ))}
          </Table>
        ) : <p className="text-muted">No customer order has received units of it.</p>}
        <p className="mt-1 text-xs text-muted">Phone numbers are shown here for calling only; the message and the SMS never carry them.</p>
      </div>
    </div>
  );
}

/** One recall: its reach now, the message, and its steps. */
function RecallPage({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const r = useQuery({ queryKey: ["recall", id], queryFn: () => api.get(id) });
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const done = (text: string) => { setError(null); setNote(text); void qc.invalidateQueries({ queryKey: ["recall", id] }); void qc.invalidateQueries({ queryKey: ["recalls"] }); };
  const rest = useMutation({ mutationFn: () => api.blockRest(id), onSuccess: () => done("Blocked what arrived since."), onError: (e) => setError(describeRecallError(e)) });
  const send = useMutation({ mutationFn: () => api.send(id), onSuccess: (x) => done(`Told ${x.sent} order(s).`), onError: (e) => setError(describeRecallError(e)) });
  const tickets = useMutation({ mutationFn: () => api.tickets(id), onSuccess: (x) => done(`Help requests: ${x.opened} opened, ${x.existing} already open.`), onError: (e) => setError(describeRecallError(e)) });
  const d: RecallDetail | undefined = r.data;
  if (r.isLoading) return <Spinner />;
  if (!d) return <Card title="Recall"><p className="text-danger-ink">{describeRecallError(r.error)}</p></Card>;
  const toTicket = d.orders.filter((o) => !o.ticket_id).length;
  const what = d.recall.influx_id ? `delivery ${d.recall.influx_id}` : `delivered ${d.recall.delivered_from} to ${d.recall.delivered_to}`;
  return (
    <Card title={`Recall ${d.recall.recall_number} · ${d.product?.name ?? ""}${d.product?.unit_label ? ` (${d.product.unit_label})` : ""}`} sub={`${what} · by ${d.recall.created_by_name}, ${fmtDate(d.recall.created_at)} · Reason: ${d.recall.reason}`}
      actions={<Button size="sm" variant="ghost" onClick={onClose}>Close</Button>}>
      <div className="space-y-5">
        <Reach v={d} />
        {error ? <p className="text-danger-ink">{error}</p> : null}
        {note ? <p className="text-success">{note}</p> : null}
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-2 rounded-lg border border-line p-3 text-sm">
            <h3 className="font-bold">1. Blocked everywhere</h3>
            <p className="text-muted">{d.recall.units_blocked} unit(s) taken out of sale when the recall was made. Units that arrive later by transfer: block them here.</p>
            <Button variant="danger" size="sm" disabled={!recallStock(d).inSale} loading={rest.isPending}
              onClick={async () => { if (await ask.confirm({ title: `Block the ${recallStock(d).inSale} unit(s) still in sale?`, body: "Each batch is blocked through the batch block, under your name.", confirmLabel: "Block the rest", danger: true })) rest.mutate(); }}>Block the rest</Button>
          </div>
          <div className="space-y-2 rounded-lg border border-line p-3 text-sm">
            <h3 className="font-bold">2. Tell the customers</h3>
            {d.message ? (
              <>
                <div className="rounded-md bg-cream p-2"><b>{d.message.title}</b><p>{d.message.body}</p></div>
                <p className="text-xs text-muted">Kept in Account &gt; Messages, sent as a notification{d.message.sms_ready ? " and an SMS" : "; the SMS goes once \"Recall safety notice\" has its DLT template ID (Settings > SMS messages)"}. Each order is told once.</p>
                <Button size="sm" disabled={!d.message.to_tell} loading={send.isPending}
                  onClick={async () => { if (await ask.confirm({ title: `Tell ${d.message!.to_tell} order(s)?`, body: "Each customer gets this message for each order that got the item.", confirmLabel: "Send" })) send.mutate(); }}>{d.message.to_tell ? `Send to ${d.message.to_tell} order(s)` : "Everyone told"}</Button>
              </>
            ) : <p className="text-muted">No orders to tell.</p>}
          </div>
          <div className="space-y-2 rounded-lg border border-line p-3 text-sm">
            <h3 className="font-bold">3. Refunds</h3>
            <p className="text-muted">One quality help request per order (or its open one), with the item on it. Support refunds it there as any other quality refund: its limits and approvals apply.</p>
            <Button size="sm" variant="secondary" disabled={!toTicket} loading={tickets.isPending}
              onClick={async () => { if (await ask.confirm({ title: `Open help requests for ${toTicket} order(s)?`, body: "The customer sees the request in the app with a line that it will be refunded.", confirmLabel: "Open help requests" })) tickets.mutate(); }}>{toTicket ? `Open help requests (${toTicket})` : "All open"}</Button>
            <p><Link href="/support" className="text-primary-ink underline">Help desk</Link></p>
          </div>
        </div>
        <div>
          <h3 className="mb-1 font-bold">What was done</h3>
          <ul className="space-y-0.5 text-sm">{d.events.map((e, i) => <li key={i}>{fmtDate(e.at)} · {recallEventWords(e)} · {e.by}</li>)}</ul>
        </div>
      </div>
    </Card>
  );
}

export default function RecallStockPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const qc = useQueryClient();
  const ask = useDialog();
  const [product, setProduct] = useState<ProductRow | null>(null);
  const [by, setBy] = useState<"delivery" | "dates">("delivery");
  const [influx, setInflux] = useState("");
  const [from, setFrom] = useState(indiaDaysAgo(30));
  const [to, setTo] = useState(indiaDay());
  const [pick, setPick] = useState<RecallPick | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const recalls = useQuery({ queryKey: ["recalls"], queryFn: () => api.list(), enabled: adminUser });
  const deliveries = useQuery({ queryKey: ["recall-deliveries", product?.id], queryFn: () => api.deliveries(product!.id), enabled: !!product && adminUser });
  const found = useQuery({ queryKey: ["recall-find", pick], queryFn: () => api.find(pick!), enabled: !!pick, retry: false });
  const block = useMutation({
    mutationFn: () => api.block(pick!, reason.trim()),
    onSuccess: (id) => { setError(null); setPick(null); setReason(""); setOpen(id); void qc.invalidateQueries({ queryKey: ["recalls"] }); void qc.invalidateQueries({ queryKey: ["batches"] }); },
    onError: (e) => setError(describeRecallError(e)),
  });
  if (!adminUser) return <NotForRole crumbs={["Main"]} title="Recall" />;

  const find = (p: RecallPick) => { setError(null); setPick(p); };
  const v = found.data;
  const inSale = v ? recallStock(v).inSale + recallStock(v).onTheWay : 0;

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main", { label: "Stock register", href: "/stock" }, { label: "Batches and expiry", href: "/stock/batches" }]} title="Recall"
        sub="A recall in one step: pick the product and the delivery, see the stock at every store, block it everywhere, tell every customer who got it, and open help requests so support refunds them on the usual path." />
      {open ? <RecallPage id={open} onClose={() => setOpen(null)} /> : null}
      <Card title="New recall" sub="By the delivery's Influx ID (on the Stock register line and the batch), or by delivery dates when the supplier's notice gives no batch.">
        <div className="space-y-3 text-sm">
          {product ? (
            <p>Product <b>{product.name}</b> {product.unit_label ? <span className="text-muted">({product.unit_label})</span> : null} <Button size="sm" variant="ghost" onClick={() => { setProduct(null); setPick(null); setInflux(""); }}>Change</Button></p>
          ) : <div className="max-w-md"><ProductPicker label="The product" onPick={(p) => { setProduct(p); setPick(null); setInflux(""); }} /></div>}
          {product ? (
            <>
              <div className="flex gap-2">
                <Button size="sm" variant={by === "delivery" ? "primary" : "secondary"} onClick={() => setBy("delivery")}>One delivery</Button>
                <Button size="sm" variant={by === "dates" ? "primary" : "secondary"} onClick={() => setBy("dates")}>Delivery dates</Button>
              </div>
              {by === "delivery" ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="w-72"><Field label="Influx ID" value={influx} onChange={(e) => setInflux(e.target.value)} placeholder="e.g. IN-RC01-2611-0012" /></div>
                    <Button size="sm" disabled={!influx.trim()} onClick={() => find({ productId: product.id, influxId: influx })}>Find</Button>
                  </div>
                  {deliveries.data?.length ? (
                    <Table head={["Delivery", "Store", "Received", "Units", "Bill", ""]}>
                      {deliveries.data.map((x, i) => (
                        <tr key={`${x.influx_id}-${i}`}>
                          <td className="px-3 py-2 font-mono">{x.influx_id ?? "—"}</td>
                          <td className="px-3 py-2">{x.store} <span className="text-muted">{x.store_code}</span></td>
                          <td className="px-3 py-2">{fmtDate(x.received_at)}</td>
                          <td className="px-3 py-2">{x.quantity}</td>
                          <td className="px-3 py-2 text-muted">{x.reference ?? "—"}</td>
                          <td className="px-3 py-2">{x.influx_id ? <Button size="sm" variant="secondary" onClick={() => { setInflux(x.influx_id!); find({ productId: product.id, influxId: x.influx_id! }); }}>Pick</Button> : null}</td>
                        </tr>
                      ))}
                    </Table>
                  ) : deliveries.isLoading ? <Spinner /> : <p className="text-muted">No deliveries of this product in the last 120 days.</p>}
                </div>
              ) : (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="w-40"><Field label="Delivered from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
                  <div className="w-40"><Field label="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
                  <Button size="sm" disabled={!from || !to} onClick={() => find({ productId: product.id, from, to })}>Find</Button>
                  <p className="w-full text-xs text-muted">India days, at most 92. Every delivery of this product in those days is recalled.</p>
                </div>
              )}
            </>
          ) : null}
          {pick && found.isLoading ? <Spinner /> : null}
          {pick && found.error ? <p className="text-danger-ink">{describeRecallError(found.error)}</p> : null}
          {pick && v ? (
            <div className="space-y-3 border-t border-line-soft pt-3">
              <Reach v={v} />
              <Field label="Reason (on every batch, in the log and on the help requests)" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Supplier recall notice of 5 Dec: foreign matter" />
              {error ? <p className="text-danger-ink">{error}</p> : null}
              <Button variant="danger" disabled={!v.batches.length || reason.trim().length < 3} loading={block.isPending}
                onClick={async () => { if (await ask.confirm({ title: `Recall ${v.product?.name ?? "this product"}: block it everywhere?`, body: `${inSale} unit(s) in sale or on the way at ${v.totals.stores} store(s) are taken out of sale, each batch with an outtake line under your name. Open orders that hold them may then be short. Then tell the customers and open help requests on the recall.`, confirmLabel: "Block everywhere", danger: true })) block.mutate(); }}>Block everywhere</Button>
            </div>
          ) : null}
        </div>
      </Card>
      <Card title="Recalls">
        {recalls.isLoading ? <Spinner /> : recalls.data?.length ? (
          <Table head={["Recall", "Product", "Delivery", "Blocked", "Told", "Help requests", "By", ""]}>
            {recalls.data.map((x) => (
              <tr key={x.id}>
                <td className="px-3 py-2 font-mono">{x.recall_number}</td>
                <td className="px-3 py-2">{x.product}{x.unit_label ? <span className="text-muted"> ({x.unit_label})</span> : null}<div className="text-xs text-muted">{x.reason}</div></td>
                <td className="px-3 py-2 font-mono">{x.influx_id ?? `${x.from} to ${x.to}`}</td>
                <td className="px-3 py-2">{x.units_blocked}</td>
                <td className="px-3 py-2">{x.told}</td>
                <td className="px-3 py-2">{x.tickets}</td>
                <td className="px-3 py-2 text-muted">{x.created_by_name} · {fmtDate(x.created_at)}</td>
                <td className="px-3 py-2"><Button size="sm" variant="secondary" onClick={() => setOpen(x.id)}>Open</Button></td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState title="No recalls yet" hint="A recall blocks a delivery everywhere and tells the customers who got it." />}
      </Card>
    </div>
  );
}
