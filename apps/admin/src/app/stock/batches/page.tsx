"use client";

import { STOCK_KIND_LABEL, type StockBatchRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead } from "@/components/page-head";
import { Badge, Button, Card, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { KIND_LABEL, admin, describeError, qk } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const VIEWS = { expiring: "Expiring or expired", blocked: "Blocked (recalls, quality)", all: "All batches in stock" } as const;
type View = keyof typeof VIEWS;

const daysLeft = (expiry: string | null) => (expiry ? Math.ceil((Date.parse(`${expiry}T23:59:59`) - Date.now()) / 86_400_000) : null);

/** A batch's journey: which orders received it (customers to contact in a recall) and every line. */
function Trace({ batch, onClose }: { batch: StockBatchRow; onClose: () => void }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const trace = useQuery({ queryKey: ["batch-trace", batch.id], queryFn: () => admin.batches.trace(batch.id) });
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: (action: "block" | "unblock" | "write_off") => admin.batches.setStatus(batch.id, action, reason.trim()),
    onSuccess: () => {
      setError(null);
      setReason("");
      void qc.invalidateQueries({ queryKey: ["batches"] });
      void qc.invalidateQueries({ queryKey: ["batch-trace", batch.id] });
      void qc.invalidateQueries({ queryKey: qk.inventory(batch.store_id) });
    },
    onError: (e) => setError(describeError(e)),
  });
  const t = trace.data;
  const b = t?.batch ?? batch;
  return (
    <Card title={`Batch ${b.batch_code ?? "(no batch)"} · ${batch.products?.name ?? ""}`} actions={<Button size="sm" variant="ghost" onClick={onClose}>Close</Button>}>
      {!t ? <Spinner /> : (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <span>Status <b>{b.status === "active" ? "In sale" : b.status === "blocked" ? "Blocked" : "Written off"}</b></span>
            <span>Left <b>{b.quantity_left}</b>{b.held ? <> · held out of sale <b>{b.held}</b></> : null}</span>
            <span>Expiry <b>{b.expiry_date ?? "—"}</b></span>
            <span>Received {fmtDate(b.received_at)}{b.reference ? ` · bill ${b.reference}` : ""}</span>
            {t.batch.influx_id ? <span>Delivery <b className="font-mono">{t.batch.influx_id}</b></span> : null}
            {b.status_reason ? <span className="text-muted">Reason: {b.status_reason}</span> : null}
          </div>
          <div>
            <h3 className="mb-1 font-bold">Orders that received this batch ({t.orders.length})</h3>
            {t.orders.length ? (
              <Table head={["Order", "Customer", "Phone", "Units", "Delivered"]}>
                {t.orders.map((o) => (
                  <tr key={o.order_id}>
                    <td className="px-3 py-2"><Link href={`/orders/${o.order_id}`} className="font-bold text-primary-ink underline">#{o.order_number}</Link></td>
                    <td className="px-3 py-2">{o.customer ?? "—"}</td>
                    <td className="px-3 py-2">{o.phone ?? "—"}</td>
                    <td className="px-3 py-2">{o.quantity}</td>
                    <td className="px-3 py-2 text-muted">{o.delivered_at ? fmtDate(o.delivered_at) : o.status}</td>
                  </tr>
                ))}
              </Table>
            ) : <p className="text-muted">No orders have received units of this batch.</p>}
          </div>
          <details>
            <summary className="cursor-pointer font-bold text-primary-ink">Every stock line of this batch ({t.lines.length})</summary>
            <ul className="mt-1 space-y-0.5 text-xs">
              {t.lines.map((l, i) => <li key={i}>{fmtDate(l.at)} · {STOCK_KIND_LABEL[l.kind] ?? l.kind} {l.quantity > 0 ? `+${l.quantity}` : l.quantity}{l.influx_id ? ` · ${l.influx_id}` : ""}{l.reference ? ` · ${l.reference}` : ""}{l.note ? ` · ${l.note}` : ""}</li>)}
            </ul>
          </details>
          {b.status !== "written_off" ? (
            <div className="space-y-2 border-t border-line-soft pt-3">
              <Field label={b.status === "active" ? "Reason (required to block)" : "Note"} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={b.status === "active" ? "e.g. Supplier recall of this lot" : ""} />
              {error ? <p className="text-danger-ink">{error}</p> : null}
              <div className="flex flex-wrap gap-2">
                {b.status === "active" ? <Button variant="danger" loading={act.isPending} onClick={async () => { if (await ask.confirm({ title: `Take all ${b.quantity_left} units of this batch out of sale?`, body: "Open orders that hold them may then be short.", confirmLabel: "Block batch", danger: true })) act.mutate("block"); }}>Block batch</Button> : null}
                {b.status === "blocked" ? <Button loading={act.isPending} onClick={() => act.mutate("unblock")}>Unblock (back in sale)</Button> : null}
                <Button variant="secondary" loading={act.isPending} onClick={async () => { if (await ask.confirm({ title: "Write this batch off?", body: "Its units are recorded as damaged. This cannot be undone.", confirmLabel: "Write off", danger: true })) act.mutate("write_off"); }}>Write off</Button>
              </div>
              <p className="text-xs text-muted">Blocking takes the units out of sale with an outtake line naming the batch; open orders that hold them may then be short. Writing off records the units as damaged (a blocked batch is already out of stock).</p>
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}

export default function BatchesPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  // B2B shops that keep their stock (order mode auto) record goods in with a batch and expiry on their
  // own Stock register, so their batches exist and a recall has to reach them too. Shops that check
  // every order keep no stock here. (Registers list every location; Stock checks only the dark stores
  // and godowns, whose pickers report "can't find".)
  const locations = useMemo(() => (stores.data ?? []).filter((s) => s.kind !== "retailer" || s.order_mode === "auto"), [stores.data]);
  const [picked, setPicked] = useState("");
  const storeId = locations.some((l) => l.id === picked) ? picked : locations[0]?.id ?? "";
  const [view, setView] = useState<View>("expiring");
  const [days, setDays] = useState(14);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<StockBatchRow | null>(null);
  const batches = useQuery({ queryKey: ["batches", storeId, view, days], queryFn: () => admin.batches.list(storeId, { view, days }), enabled: !!storeId });
  const rows = (batches.data ?? []).filter((b) => {
    const q = search.trim().toLowerCase();
    // A stock arrival typed with spaces or hyphens ("IN-RC01-2611-0012") is found too: its ID is letters and digits only.
    const plain = q.replace(/[\s-]/g, "");
    return !q || `${b.products?.name ?? ""} ${b.products?.item_code ?? ""} ${b.batch_code ?? ""} ${b.source?.influx_id ?? ""}`.toLowerCase().includes(q)
      || (!!plain && (b.source?.influx_id ?? "").toLowerCase().includes(plain));
  });
  if (!adminUser) return <NotForRole crumbs={["Main"]} title="Batches and expiry" />;
  if (stores.isLoading) return <Spinner />;

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main", { label: "Stock register", href: "/stock" }]} title="Batches and expiry" sub="Stock goes out first-to-expire first. Record a batch / lot and expiry when goods are received (Stock register). Trace a batch to the orders that received it, and block it for a recall." actions={<Link href="/stock/recall" className="font-bold text-primary-ink underline">Recall a delivery everywhere</Link> /* recall build (0195) */} />
      <Card>
        <div className="grid gap-3 md:grid-cols-4">
          <Select label="Location" value={storeId} onChange={(e) => { setPicked(e.target.value); setOpen(null); }}>
            {(["dark_store", "godown", "retailer"] as const).map((kind) => locations.some((l) => l.kind === kind) ? (
              <optgroup key={kind} label={kind === "retailer" ? `${KIND_LABEL[kind]} (keep their stock)` : KIND_LABEL[kind]}>
                {locations.filter((l) => l.kind === kind).map((l) => <option key={l.id} value={l.id}>{l.name} ({KIND_LABEL[l.kind]})</option>)}
              </optgroup>
            ) : null)}
          </Select>
          <Select label="Show" value={view} onChange={(e) => setView(e.target.value as View)}>
            {(Object.keys(VIEWS) as View[]).map((v) => <option key={v} value={v}>{VIEWS[v]}</option>)}
          </Select>
          {view === "expiring" ? (
            <Select label="Expiring within" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
              <option value="3">3 days</option><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option>
            </Select>
          ) : <div />}
          <Field label="Search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Item, item ID, batch or INRC01…" />
        </div>
      </Card>
      {open ? <Trace key={open.id} batch={open} onClose={() => setOpen(null)} /> : null}
      {batches.isLoading ? <Spinner /> : batches.isSuccess && !rows.length ? (
        <EmptyState title={view === "expiring" ? `Nothing expires within ${days} days` : view === "blocked" ? "No blocked batches" : "No batches in stock"} hint={search.trim() ? "Nothing matches your search: clear it to see more." : "Batches appear when goods are received with a batch or an expiry."} />
      ) : (
        <Card><Table head={["Item", "Batch", "Delivery", "Expiry", "Left", "Status", "Received", ""]}>
          {rows.map((b) => {
            const d = daysLeft(b.expiry_date);
            return (
              <tr key={b.id}>
                <td className="px-3 py-2"><span className="font-bold">{b.products?.name}</span> <span className="block text-xs text-muted">{b.products?.item_code} · {b.products?.unit_label}</span></td>
                <td className="px-3 py-2 font-mono text-xs">{b.batch_code ?? <span className="text-muted">{b.source?.influx_id ? "—" : "no batch"}</span>}</td>
                <td className="px-3 py-2 font-mono text-xs">{b.source?.influx_id ?? "—"}</td>
                <td className="px-3 py-2">{b.expiry_date ?? "—"}{d !== null ? <span className={`block text-xs ${d < 0 ? "text-danger-ink" : d <= 3 ? "text-gold-ink" : "text-muted"}`}>{d < 0 ? `expired ${-d} day(s) ago` : d === 0 ? "expires today" : `${d} day(s) left`}</span> : null}</td>
                <td className="px-3 py-2">{b.quantity_left}{b.held ? <span className="block text-xs text-muted">{b.held} held</span> : null}</td>
                <td className="px-3 py-2"><Badge value={b.status === "active" ? "open" : b.status === "blocked" ? "rejected" : "closed"} label={b.status === "active" ? "In sale" : b.status === "blocked" ? "Blocked" : "Written off"} /></td>
                <td className="px-3 py-2 text-muted">{fmtDate(b.received_at)}</td>
                <td className="px-3 py-2 text-right"><Button size="sm" variant="secondary" onClick={() => { setOpen(b); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Trace / act</Button></td>
              </tr>
            );
          })}
        </Table></Card>
      )}
    </div>
  );
}
