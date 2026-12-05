"use client";

import { AI_PROVIDER_LABEL, describeAiError, type AiResult, type BillReading, type PurchaseOrderRow, type PurchaseOrderStatus, type ReceiveLineInput } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { AiSuggestion, fileToAiImage, useAiFeature } from "@/components/ai";
import { ProductPicker } from "@/components/product-picker";
import { useDialog } from "@/components/dialog";
import { FilterNote } from "@/components/filter-note";
import { EmptyState, NotForRole, PageHead, StatGrid } from "@/components/page-head";
import { Badge, Button, Card, Field, Select, Spinner, Stat, Table, fmtDate, rupees, toPaise } from "@/components/ui";
import { admin, ai, describeBuyingError, purchasing, qk } from "@/lib/api";
import { productsCold } from "@/lib/store-ops";
import { useUrlParams } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr, indiaDay } from "@ration/shared";

const STATUS: Record<PurchaseOrderStatus, [string, string]> = {
  draft: ["Draft", "pending"],
  sent: ["Sent to supplier", "open"],
  partly_received: ["Partly received", "open"],
  received: ["Received", "resolved"],
  cancelled: ["Cancelled", "closed"],
};

type Line = { product_id: string; name: string; unit_label: string; item_code: string | null; quantity: string; price: string };

const orderValue = (po: PurchaseOrderRow) => (po.purchase_order_lines ?? []).reduce((n, l) => n + (l.unit_price ?? 0) * l.quantity_ordered, 0);

/** New order or a draft being changed. */
function OrderEditor({ po, onDone }: { po: PurchaseOrderRow | null; onDone: (id?: string) => void }) {
  const qc = useQueryClient();
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: purchasing.suppliers.list });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const locations = (stores.data ?? []).filter((s) => s.kind === "dark_store" || s.kind === "godown");
  const [supplierId, setSupplierId] = useState(po?.supplier_id ?? "");
  const [storeId, setStoreId] = useState(po?.store_id ?? "");
  const [expected, setExpected] = useState(po?.expected_at ?? "");
  const [notes, setNotes] = useState(po?.notes ?? "");
  const [lines, setLines] = useState<Line[]>(() => (po?.purchase_order_lines ?? []).map((l) => ({ product_id: l.product_id, name: l.products?.name ?? "", unit_label: l.products?.unit_label ?? "", item_code: l.products?.item_code ?? null, quantity: String(l.quantity_ordered), price: l.unit_price ? rupees(l.unit_price) : "" })));
  const supplierItems = useQuery({ queryKey: ["supplier-products", supplierId], queryFn: () => purchasing.suppliers.products(supplierId), enabled: !!supplierId });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async (send: boolean) => {
      if (!supplierId || !storeId) throw new Error("Choose the supplier and the location");
      if (!lines.length) throw new Error("Add at least one item");
      if (lines.some((l) => !(Number(l.quantity) > 0))) throw new Error("Every quantity must be 1 or more");
      const id = await purchasing.orders.save(po?.id ?? null, supplierId, storeId, lines.map((l) => ({ product_id: l.product_id, quantity: Number(l.quantity), unit_price: l.price.trim() ? toPaise(l.price) : null })), expected || null, notes || null);
      if (send) await purchasing.orders.setStatus(id, "sent");
      return id;
    },
    onSuccess: (id) => { void qc.invalidateQueries({ queryKey: ["purchase-orders"] }); onDone(id); },
    onError: (e) => setError(describeBuyingError(e)),
  });
  const add = (p: { id: string; name: string; unit_label: string; item_code?: string | null }) => {
    const sp = supplierItems.data?.find((i) => i.product_id === p.id);
    setLines((ls) => [...ls, { product_id: p.id, name: p.name, unit_label: p.unit_label, item_code: p.item_code ?? null, quantity: String(sp?.min_order_qty ?? 1), price: sp?.last_price ? rupees(sp.last_price) : "" }]);
  };
  const total = lines.reduce((n, l) => n + (l.price.trim() ? toPaise(l.price) : 0) * (Number(l.quantity) || 0), 0);
  return (
    <Card title={po ? `Draft ${po.po_number}` : "New purchase order"} actions={<Button size="sm" variant="ghost" onClick={() => onDone()}>Close</Button>}>
      <div className="space-y-3 text-sm">
        <div className="grid gap-3 md:grid-cols-4">
          <Select label="Supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">Choose…</option>
            {(suppliers.data ?? []).filter((s) => s.is_active || s.id === supplierId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
          <Select label="Deliver to" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
            <option value="">Choose…</option>
            {locations.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
          </Select>
          <Field label="Expected on (empty: lead time)" type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
          <Field label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {supplierId && supplierItems.data?.length ? (
          <div className="flex flex-wrap gap-1">
            <span className="text-xs text-muted">This supplier&apos;s items:</span>
            {supplierItems.data.filter((i) => !lines.some((l) => l.product_id === i.product_id)).slice(0, 30).map((i) => (
              <button key={i.product_id} type="button" onClick={() => add({ id: i.product_id, name: i.products?.name ?? "", unit_label: i.products?.unit_label ?? "", item_code: i.products?.item_code })} className="rounded-full border border-line px-2 py-0.5 text-xs text-primary-ink hover:bg-mint">+ {i.products?.name}</button>
            ))}
          </div>
        ) : null}
        <ProductPicker exclude={lines.map((l) => l.product_id)} onPick={add} />
        {lines.length ? (
          <table className="w-full">
            <thead className="text-left text-[11px] font-bold text-muted"><tr><th className="py-1">Item</th><th>Quantity</th><th>Price (₹ / unit)</th><th className="text-right">Line</th><th /></tr></thead>
            <tbody className="divide-y divide-line-soft">
              {lines.map((l, i) => (
                <tr key={l.product_id}>
                  <td className="py-1.5">{l.name} <span className="text-xs text-muted">{l.item_code} · {l.unit_label}</span></td>
                  <td><input value={l.quantity} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, quantity: e.target.value.replace(/\D/g, "") } : x)))} className="h-8 w-20 rounded border border-line px-2" inputMode="numeric" aria-label={`Quantity of ${l.name}`} /></td>
                  <td><input value={l.price} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} className="h-8 w-24 rounded border border-line px-2" inputMode="decimal" aria-label={`Price of ${l.name}`} /></td>
                  <td className="text-right">{l.price.trim() ? formatInr(toPaise(l.price) * (Number(l.quantity) || 0)) : "—"}</td>
                  <td className="text-right"><button type="button" className="text-xs text-danger-ink" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {lines.length ? <p className="text-right font-semibold">Order value {formatInr(total)}</p> : null}
        {error ? <p className="text-danger-ink">{error}</p> : null}
        <div className="flex gap-2">
          <Button loading={save.isPending && !save.variables} onClick={() => { setError(null); save.mutate(false); }}>Save draft</Button>
          <Button variant="accent" loading={save.isPending && save.variables} onClick={() => { setError(null); save.mutate(true); }}>Save and mark sent</Button>
        </div>
        <p className="text-xs text-muted">Send the order to the supplier your usual way (phone, WhatsApp, email), then mark it sent. Received goods are recorded from the order.</p>
      </div>
    </Card>
  );
}

/** Each delivery received on the order, with its Influx ID per item (IN<store><YYMM><n>, e.g. INRC0126110012). */
function Receipts({ poId }: { poId: string }) {
  const receipts = useQuery({ queryKey: ["po-receipts", poId], queryFn: () => purchasing.orders.receipts(poId) });
  if (!receipts.data?.length) return null;
  return (
    <div className="space-y-2">
      <p className="font-medium">Deliveries received</p>
      {receipts.data.map((r) => (
        <div key={r.id} className="rounded-lg border border-line p-2">
          <p className="text-xs text-muted">{fmtDate(r.received_at)}{r.bill_reference ? ` · bill ${r.bill_reference}` : ""}{r.received_by ? ` · by ${r.received_by}` : ""}{r.days_late && r.days_late > 0 ? ` · ${r.days_late} day(s) late` : ""}</p>
          <ul className="mt-1 space-y-0.5">
            {r.lines.map((l) => (
              <li key={l.line_id} className="flex flex-wrap gap-x-3">
                <span className="font-mono text-xs font-semibold">{l.influx_id ?? "—"}</span>
                <span>{l.name} <span className="text-muted">· {l.unit_label}</span></span>
                <span>{l.received} received{l.rejected ? `, ${l.rejected} rejected` : ""}</span>
                {l.batch_code ? <span className="text-muted">batch {l.batch_code}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** The supplier bill photos kept with this order. */
function BillPhotos({ poId }: { poId: string }) {
  const photos = useQuery({ queryKey: ["bill-photos", poId], queryFn: () => purchasing.billPhotos.list(poId) });
  if (!photos.data?.length) return null;
  const open = async (path: string) => window.open(await purchasing.billPhotos.url(path), "_blank", "noopener");
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium">Bill photos:</span>
      {photos.data.map((p, i) => (
        <button key={p.id} type="button" className="text-primary-ink hover:underline" onClick={() => void open(p.path)}>
          {i + 1}. {fmtDate(p.created_at)}{p.receipt_id ? " (received)" : ""}
        </button>
      ))}
    </p>
  );
}

/** Goods arrived: what came, what was rejected, the batch and expiry. */
function Receive({ po, onDone }: { po: PurchaseOrderRow; onDone: () => void }) {
  const qc = useQueryClient();
  const open = (po.purchase_order_lines ?? []).filter((l) => l.quantity_received + l.quantity_rejected < l.quantity_ordered);
  // console build (R8): the boxes start empty (what is due is in its own column), so nothing is recorded as arrived unless it is typed.
  const [rows, setRows] = useState(() => open.map((l) => ({ line_id: l.id, product_id: l.product_id, name: l.products?.name ?? "", unit: l.products?.unit_label ?? "", due: l.quantity_ordered - l.quantity_received - l.quantity_rejected, received: "", rejected: "", price: l.unit_price ? rupees(l.unit_price) : "", batch: "", expiry: "", cold: "" })));
  // Cold chain (0088): each cold line says whether it arrived cold; refused units are rejected.
  const coldOf = useQuery({ queryKey: ["po-cold", po.id], queryFn: () => productsCold(open.map((l) => l.product_id)) });
  const [bill, setBill] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // AI bill reader: a suggestion that fills the form; the admin checks every line and records it.
  const aiOn = useAiFeature("bill_reader");
  const [reading, setReading] = useState<{ id: string; output: BillReading; provider: AiResult<BillReading>["provider"] } | null>(null);
  const [aiFilled, setAiFilled] = useState<{ id: string; snapshot: string } | null>(null);
  // The bill photo is always kept with the order; the AI may read it, but only the admin records it.
  const [photo, setPhoto] = useState<File | null>(null);
  const savePhoto = useMutation({
    mutationFn: (file: File) => purchasing.billPhotos.add(po.id, file, file.type || "image/jpeg"),
    onSuccess: (_path, file) => { setPhoto(file); void qc.invalidateQueries({ queryKey: ["bill-photos", po.id] }); },
    onError: (e) => setError(describeBuyingError(e)),
  });
  const readBill = useMutation({
    mutationFn: async (file: File) => ai.readBill(po.id, await fileToAiImage(file)),
    onSuccess: (r) => setReading({ id: r.recommendation_id ?? "", output: r.output, provider: r.provider }),
    onError: (e) => setError(describeAiError(e)),
  });
  const nameOf = (lineId: string | null) => rows.find((r) => r.line_id === lineId)?.name ?? null;
  const fillFromBill = () => {
    if (!reading) return;
    const next = rows.map((r) => {
      const l = reading.output.lines.find((x) => x.line_id === r.line_id);
      if (!l) return r;
      return {
        ...r,
        received: l.quantity !== null ? String(l.quantity) : r.received,
        price: l.unit_price_paise !== null ? rupees(l.unit_price_paise) : r.price,
        batch: l.batch_code ?? r.batch,
        expiry: l.expiry ?? r.expiry,
      };
    });
    setRows(next);
    if (reading.output.bill_number && !bill.trim()) setBill(reading.output.bill_number);
    setAiFilled({ id: reading.id, snapshot: JSON.stringify(next) });
    setReading(null);
  };
  const rejectReading = () => {
    if (reading?.id) void ai.decide(reading.id, "rejected").catch(() => {});
    setReading(null);
  };
  const receive = useMutation({
    mutationFn: () => {
      const missingCold = rows.find((r) => coldOf.data?.has(r.product_id) && (Number(r.received) || 0) > 0 && !r.cold);
      if (missingCold) throw new Error(`${missingCold.name} is a cold item: say whether it arrived cold.`);
      if (!rows.some((r) => (Number(r.received) || 0) > 0 || (Number(r.rejected) || 0) > 0)) throw new Error("Type what arrived (or was rejected) on at least one line.");
      const lines: (ReceiveLineInput & { arrived_cold?: boolean | null })[] = rows.map((r) => ({ line_id: r.line_id, received: Number(r.received) || 0, rejected: Number(r.rejected) || 0, unit_price: r.price.trim() ? toPaise(r.price) : null, batch_code: r.batch.trim() || null, expiry: r.expiry || null,
        arrived_cold: r.cold ? r.cold === "yes" : null }));
      return purchasing.orders.receive(po.id, lines, bill);
    },
    onSuccess: (res) => {
      if (aiFilled?.id) void ai.decide(aiFilled.id, JSON.stringify(rows) === aiFilled.snapshot ? "accepted" : "edited").catch(() => {});
      setAiFilled(null);
      setError(null);
      setMessage(`Recorded in the stock register${res.influx?.length ? ` as ${res.influx.map((x) => x.influx_id).join(", ")}` : ""}.${res.claims ? ` ${res.claims} claim(s) opened for rejected goods.` : ""}${res.price_alerts.length ? ` ${res.price_alerts.length} price(s) moved more than 5 %: see the supplier scorecard.` : ""}`);
      void qc.invalidateQueries({ queryKey: ["purchase-orders"] });
      void qc.invalidateQueries({ queryKey: ["purchase-order", po.id] });
      void qc.invalidateQueries({ queryKey: ["po-receipts", po.id] });
    },
    onError: (e) => setError(describeBuyingError(e)),
  });
  const set = (i: number, k: string, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <Card title={`Receive ${po.po_number}`} actions={<Button size="sm" variant="ghost" onClick={onDone}>Close</Button>}>
      <div className="space-y-3 text-sm">
        <Field label="Supplier's bill / invoice no." value={bill} onChange={(e) => setBill(e.target.value)} />
        {!message ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex flex-wrap items-center gap-2">
              <span className="font-medium">Photo of the supplier&apos;s bill</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                capture="environment"
                disabled={savePhoto.isPending}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { setError(null); savePhoto.mutate(f); } }}
                className="text-sm file:mr-3 file:rounded-lg file:border file:border-primary-ink file:bg-card file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-primary-ink"
              />
            </label>
            {savePhoto.isPending ? <Spinner /> : photo ? <span className="text-xs text-mint-ink">Saved with this order</span> : null}
            {aiOn && photo && photo.type.startsWith("image/") ? (
              <Button size="sm" variant="secondary" loading={readBill.isPending} onClick={() => { setError(null); readBill.mutate(photo); }}>Read it with AI</Button>
            ) : null}
          </div>
        ) : null}
        {reading ? (
          <AiSuggestion
            title={`AI reading of the bill · ${AI_PROVIDER_LABEL[reading.provider]}`}
            actions={
              <>
                <Button size="sm" onClick={fillFromBill}>Fill the form with this</Button>
                <Button size="sm" variant="ghost" onClick={rejectReading}>Reject</Button>
              </>
            }
          >
            <p>Bill {reading.output.bill_number ?? "number not read"}{reading.output.bill_date ? ` · ${reading.output.bill_date}` : ""}</p>
            <ul className="space-y-1">
              {reading.output.lines.map((l, i) => (
                <li key={i} className={l.line_id ? "" : "text-gold-ink"}>
                  <span className="font-medium">{nameOf(l.line_id) ?? `Not on this order: ${l.as_printed}`}</span>
                  {" · "}qty {l.quantity ?? "?"} · {l.unit_price_paise !== null ? `₹${rupees(l.unit_price_paise)}` : "price ?"}
                  {l.batch_code ? ` · batch ${l.batch_code}` : ""}{l.expiry ? ` · exp ${l.expiry}` : ""}
                  {l.notes ? <span className="text-muted"> — {l.notes}</span> : null}
                </li>
              ))}
            </ul>
            {reading.output.notes ? <p className="text-muted">{reading.output.notes}</p> : null}
            <p className="text-xs text-muted">Filling only changes the form. Check each line against the goods before you record them.</p>
          </AiSuggestion>
        ) : null}
        {aiFilled ? <p className="text-xs text-gold-ink">Filled from the AI reading of the bill. Check every line before recording.</p> : null}
        <table className="w-full">
          <thead className="text-left text-[11px] font-bold text-muted"><tr><th className="py-1">Item</th><th>Due</th><th>Received</th><th>Rejected</th><th>Price (₹)</th><th>Batch / lot</th><th>Expiry</th>{coldOf.data?.size ? <th>Arrived cold?</th> : null}</tr></thead>
          <tbody className="divide-y divide-line-soft">
            {rows.map((r, i) => (
              <tr key={r.line_id}>
                <td className="py-1.5">{r.name} <span className="text-xs text-muted">· {r.unit}</span></td>
                <td>{r.due}</td>
                <td><input value={r.received} onChange={(e) => set(i, "received", e.target.value.replace(/\D/g, ""))} placeholder="0" className="h-8 w-16 rounded border border-line px-2" inputMode="numeric" aria-label={`Received ${r.name}`} /></td>
                <td><input value={r.rejected} onChange={(e) => set(i, "rejected", e.target.value.replace(/\D/g, ""))} className="h-8 w-16 rounded border border-line px-2" inputMode="numeric" aria-label={`Rejected ${r.name}`} /></td>
                <td><input value={r.price} onChange={(e) => set(i, "price", e.target.value)} className="h-8 w-20 rounded border border-line px-2" inputMode="decimal" aria-label={`Price of ${r.name}`} /></td>
                <td><input value={r.batch} onChange={(e) => set(i, "batch", e.target.value)} className="h-8 w-24 rounded border border-line px-2" aria-label={`Batch of ${r.name}`} /></td>
                <td><input type="date" value={r.expiry} onChange={(e) => set(i, "expiry", e.target.value)} className="h-8 rounded border border-line px-2" aria-label={`Expiry of ${r.name}`} /></td>
                {coldOf.data?.size ? (
                  <td>
                    {coldOf.data.has(r.product_id) ? (
                      <select value={r.cold} onChange={(e) => set(i, "cold", e.target.value)} className="h-8 rounded border border-line px-1 text-xs" aria-label={`Did ${r.name} arrive cold?`}>
                        <option value="">Choose…</option>
                        <option value="yes">Yes</option>
                        <option value="no">No: refuse</option>
                      </select>
                    ) : null}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
        {error ? <p className="text-danger-ink">{error}</p> : message ? <p className="text-mint-ink">{message}</p> : null}
        {!message ? <Button loading={receive.isPending} onClick={() => { setError(null); receive.mutate(); }}>Record goods received</Button> : null}
        <p className="text-xs text-muted">Received units go into the stock register with this order&apos;s number, batch and expiry. Rejected units open a supplier claim. Anything not yet delivered stays due. A cold item that did not arrive cold is refused: it does not enter stock and counts as rejected.</p>
      </div>
    </Card>
  );
}

/** What is still to come on an order: units not yet received or rejected, at the order's prices. */
const valueDue = (po: PurchaseOrderRow) => (po.purchase_order_lines ?? []).reduce((n, l) => n + (l.unit_price ?? 0) * Math.max(0, l.quantity_ordered - (l.quantity_received ?? 0) - (l.quantity_rejected ?? 0)), 0);

/** console2 build (p30): the mockup's number row over the open orders (only while Show is Open). */
function OpenNumbers({ orders }: { orders: PurchaseOrderRow[] }) {
  const today = indiaDay();
  const coming = orders.filter((o) => o.status === "sent" || o.status === "partly_received");
  const n = (s: PurchaseOrderStatus) => orders.filter((o) => o.status === s).length;
  const expectedToday = coming.filter((o) => o.expected_at === today);
  const late = coming.filter((o) => o.expected_at && o.expected_at < today).length;
  const parts = [n("draft") ? `${n("draft")} draft${n("draft") === 1 ? "" : "s"}` : null, n("sent") ? `${n("sent")} sent` : null, n("partly_received") ? `${n("partly_received")} partly received` : null].filter(Boolean);
  return (
    <StatGrid cols={4}>
      <Stat label="Open orders" value={orders.length} sub={parts.join(" · ")} />
      <Stat label="Value on order" value={formatInr(coming.reduce((t, o) => t + valueDue(o), 0))} sub="sent and not yet received" tone="mint" />
      <Stat label="Expected today" value={expectedToday.length} sub={expectedToday.length ? [...new Set(expectedToday.map((o) => o.stores?.name ?? ""))].filter(Boolean).join(", ") : "nothing due today"} />
      <Stat label="Late" value={late} sub="past the expected day" tone={late ? "danger" : "card"} />
    </StatGrid>
  );
}

export default function PurchaseOrdersPage() {
  const qc = useQueryClient();
  const ask = useDialog();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [filter, setFilter] = useState<PurchaseOrderStatus | "open" | "">("open");
  const orders = useQuery({ queryKey: ["purchase-orders", filter], queryFn: () => purchasing.orders.list(filter || undefined), enabled: adminUser });
  // needs build (0178): "Needs you today" opens this with only the orders due and not received (and one store).
  const [due, setDue] = useState<{ store: string | null } | null>(null);
  useUrlParams((q) => {
    if (q.get("view") !== "due") return;
    const store = q.get("store");
    setFilter("open");
    setDue({ store: store && /^[0-9a-f-]{36}$/i.test(store) ? store : null });
  });
  const today = indiaDay();
  const shown = (orders.data ?? []).filter((o) => !due || ((o.status === "sent" || o.status === "partly_received") && !!o.expected_at && o.expected_at <= today && (!due.store || o.store_id === due.store)));
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<"edit" | "receive" | "new" | null>(null);
  const po = useQuery({ queryKey: ["purchase-order", selected], queryFn: () => purchasing.orders.get(selected!), enabled: !!selected });
  const [error, setError] = useState<string | null>(null);
  const status = useMutation({
    mutationFn: ({ id, s }: { id: string; s: "sent" | "cancelled" | "received" }) => purchasing.orders.setStatus(id, s),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["purchase-orders"] }); void qc.invalidateQueries({ queryKey: ["purchase-order", selected] }); },
    onError: (e) => setError(describeBuyingError(e)),
  });
  if (!adminUser) return <NotForRole crumbs={["Buying"]} title="Purchase orders" />;
  // The list comes first (as the mockup draws it); the order in hand opens under it.
  const toWork = () => window.setTimeout(() => document.getElementById("po-work")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  const open = (id: string, m: "edit" | "receive" | null) => { setSelected(id); setMode(m); toWork(); };

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Buying"]} title="Purchase orders" sub="What we order from suppliers: draft, send, then receive it into stock." actions={<>
        <div className="w-52"><Select label="Show" value={filter} onChange={(e) => setFilter(e.target.value as PurchaseOrderStatus | "open" | "")}>
          <option value="open">Open (draft, sent, partly received)</option>
          <option value="received">Received</option>
          <option value="cancelled">Cancelled</option>
          <option value="">All</option>
        </Select></div>
        <Button onClick={() => { setSelected(null); setMode("new"); toWork(); }}>+ New order</Button>
      </>} />
      {filter === "open" && orders.data?.length ? <OpenNumbers orders={orders.data} /> : null}
      {due ? <FilterNote onClear={() => setDue(null)}>supplier orders due (expected today or before) and not received{due.store ? `, at ${shown[0]?.stores?.name ?? "one store"}` : ""}.</FilterNote> : null}
      {orders.isLoading ? <Spinner /> : orders.isSuccess && !shown.length ? (
        <EmptyState title="No purchase orders here" hint="Start from Reorder suggestions or + New order." />
      ) : (
        <Card title="Purchase orders"><Table head={["Order", "Supplier", "Deliver to", "Status", "Value", "Expected", ""]}>
          {shown.map((o) => (
            <tr key={o.id} className={o.id === selected ? "bg-mint/60" : ""}>
              <td className="px-3 py-2 font-bold">{o.po_number}<span className="block text-xs font-normal text-muted">{fmtDate(o.created_at)}</span></td>
              <td className="px-3 py-2">{o.suppliers?.name}</td>
              <td className="px-3 py-2">{o.stores?.name}</td>
              <td className="px-3 py-2"><Badge value={STATUS[o.status][1]} label={STATUS[o.status][0]} /></td>
              <td className="px-3 py-2">{formatInr(orderValue(o))}</td>
              <td className="px-3 py-2 text-muted">{o.expected_at ?? "—"}</td>
              <td className="px-3 py-2 text-right"><Button size="sm" variant="secondary" onClick={() => open(o.id, null)}>Open</Button></td>
            </tr>
          ))}
        </Table></Card>
      )}
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      <div id="po-work" className="scroll-mt-4 space-y-4">
      {mode === "new" ? <OrderEditor po={null} onDone={(id) => { setMode(null); if (id) open(id, null); }} /> : null}
      {selected && po.data && mode === "edit" ? <OrderEditor key={po.data.id} po={po.data} onDone={() => setMode(null)} /> : null}
      {selected && po.data && mode === "receive" ? <Receive key={po.data.id} po={po.data} onDone={() => setMode(null)} /> : null}
      {selected && po.data && !mode ? (
        <Card title={`${po.data.po_number} · ${po.data.suppliers?.name ?? ""} → ${po.data.stores?.name ?? ""}`} actions={<Button size="sm" variant="ghost" onClick={() => setSelected(null)}>Close</Button>}>
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <Badge value={STATUS[po.data.status][1]} label={STATUS[po.data.status][0]} />
              <span className="text-muted">Created {fmtDate(po.data.created_at)}{po.data.expected_at ? ` · expected ${po.data.expected_at}` : ""}</span>
            </div>
            <Table head={["Item", "Ordered", "Received", "Rejected", "Price", "Line"]}>
              {(po.data.purchase_order_lines ?? []).map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2">{l.products?.name} <span className="block text-xs text-muted">{l.products?.item_code} · {l.products?.unit_label}</span></td>
                  <td className="px-3 py-2">{l.quantity_ordered}</td>
                  <td className="px-3 py-2">{l.quantity_received}</td>
                  <td className="px-3 py-2">{l.quantity_rejected || "—"}</td>
                  <td className="px-3 py-2">{l.unit_price ? formatInr(l.unit_price) : "—"}</td>
                  <td className="px-3 py-2">{l.unit_price ? formatInr(l.unit_price * l.quantity_ordered) : "—"}</td>
                </tr>
              ))}
            </Table>
            <Receipts poId={po.data.id} />
            <BillPhotos poId={po.data.id} />
            <div className="flex flex-wrap gap-2">
              {po.data.status === "draft" ? <><Button onClick={() => setMode("edit")}>Edit draft</Button><Button variant="accent" loading={status.isPending} onClick={() => status.mutate({ id: po.data!.id, s: "sent" })}>Mark sent</Button></> : null}
              {po.data.status === "sent" || po.data.status === "partly_received" ? <Button onClick={() => setMode("receive")}>Receive goods</Button> : null}
              {po.data.status === "partly_received" ? <Button variant="secondary" loading={status.isPending} onClick={async () => { if (await ask.confirm({ title: `Close ${po.data!.po_number}?`, body: "Nothing more is expected from the supplier on this order.", confirmLabel: "Close the order" })) status.mutate({ id: po.data!.id, s: "received" }); }}>Close (nothing more coming)</Button> : null}
              {po.data.status === "draft" || po.data.status === "sent" ? <Button variant="ghost" loading={status.isPending} onClick={async () => { if (await ask.confirm({ title: `Cancel ${po.data!.po_number}?`, body: po.data!.status === "sent" ? "Tell the supplier too: the order was already sent." : "The draft is kept, marked cancelled.", confirmLabel: "Cancel order", danger: true })) status.mutate({ id: po.data!.id, s: "cancelled" }); }}>Cancel order</Button> : null}
            </div>
          </div>
        </Card>
      ) : null}
      </div>
    </div>
  );
}
