"use client";

import { STOCK_KIND_LABEL, type ProductRow, type RegisterArgs, type RegisterView, type StockNetLine, type StockRegisterLine } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { ProductPicker } from "@/components/product-picker";
import { EmptyState, NotForRole, PageHead, Tabs } from "@/components/page-head";
import { Badge, Button, Card, Field, Select, Spinner, Table, fmtDate, rupees } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { downloadCsv } from "@/lib/csv";
import { admin, describeError, qk, reports } from "@/lib/api";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";
import { indiaDay, indiaDaysAgo } from "@ration/shared";

const VIEWS: Record<RegisterView, { title: string; text: string }> = {
  inward: { title: "Inward", text: "Goods received (with the delivery's Influx ID, supplier, bill and cost), opening stock, returns from customers, failed deliveries and missing items, transfers in, stock found and other additions." },
  outward: { title: "Outward", text: "Sales (with the order number and the deliveries they were taken from), damage and write-offs, transfers out, goods lost in delivery, stock lost and other removals." },
  net: { title: "Net", text: "Per item and location: opening + in − out = closing. Red where the closing figure does not match the stock held." },
};

/** Who and why, for a line: the order, the ticket and the people on it. */
function LineWhy({ l }: { l: StockRegisterLine }) {
  return (
    <>
      {l.order_id ? <Link href={`/orders/${l.order_id}`} className="block text-primary-ink">#{l.order_number}</Link> : null}
      {l.ticket_id ? <Link href={`/support/${l.ticket_id}`} className="block text-primary-ink">{l.ticket_number}</Link> : null}
      {l.supplier || l.po_number || l.bill ? <span className="block">{[l.supplier, l.po_number, l.bill ? `bill ${l.bill}` : null].filter(Boolean).join(" · ")}</span> : null}
      {!l.order_id && !l.ticket_id && !l.po_number && l.reference ? <span className="block truncate" title={l.reference}>{l.reference}</span> : null}
      {l.raised_by || l.entered_by || l.approved_by ? (
        <span className="block text-xs text-muted">{[l.raised_by ? `raised by ${l.raised_by}` : null, l.entered_by ? `entered by ${l.entered_by}` : null, l.approved_by ? `approved by ${l.approved_by}` : null].filter(Boolean).join(", ")}</span>
      ) : null}
      {l.note ? <span className="block text-xs text-muted">{l.note}</span> : null}
    </>
  );
}

function LinesTable({ view, rows }: { view: "inward" | "outward"; rows: StockRegisterLine[] }) {
  if (!rows.length) return <EmptyState title="Nothing recorded in this period" hint="Try a longer period, another location or all items." />;
  return (
    <Table head={["Date", "Location", "Item", "What", view === "inward" ? "In" : "Out", "Stock after", view === "inward" ? "Influx ID" : "Taken from", "Order / ticket / supplier", "Unit cost", "By"]}>
      {rows.slice(0, 1000).map((l) => (
        <tr key={l.movement_id}>
          <td className="whitespace-nowrap px-3 py-2 text-muted">{fmtDate(l.created_at)}</td>
          <td className="px-3 py-2">{l.store_code}</td>
          <td className="px-3 py-2">{l.product_name}<span className="block text-xs text-muted">{l.item_code} · {l.unit_label}</span></td>
          <td className="px-3 py-2"><Badge value={l.kind} label={STOCK_KIND_LABEL[l.kind] ?? l.kind} /></td>
          <td className={`px-3 py-2 font-semibold ${view === "inward" ? "text-mint-ink" : "text-danger-ink"}`}>{Math.abs(l.quantity)}{l.quantity !== l.recorded_quantity ? <span className="block text-xs font-normal text-muted">recorded {Math.abs(l.recorded_quantity)}</span> : null}</td>
          <td className="px-3 py-2">{l.stock_after}</td>
          <td className="px-3 py-2 font-mono text-xs">{view === "inward" ? (l.influx_id ?? "—") : (l.taken_from?.join(", ") || "—")}{l.batch_codes?.length ? <span className="block font-sans text-muted">batch {l.batch_codes.join(", ")}</span> : null}</td>
          <td className="max-w-64 px-3 py-2"><LineWhy l={l} /></td>
          <td className="px-3 py-2">{l.unit_cost !== null ? `₹${rupees(l.unit_cost)}` : "—"}</td>
          <td className="px-3 py-2 text-muted">{l.recorded_by ?? "—"}</td>
        </tr>
      ))}
    </Table>
  );
}

function NetTable({ rows }: { rows: StockNetLine[] }) {
  if (!rows.length) return <EmptyState title="No stock at this location in this period" hint="Try a longer period, another location or all items." />;
  return (
    <Table head={["Location", "Item", "Opening", "In", "Out", "Closing", "Stock held", ""]}>
      {rows.slice(0, 2000).map((n) => (
        <tr key={`${n.store_id}-${n.product_id}`} className={n.matches ? "" : "bg-danger-tint"}>
          <td className="px-3 py-2">{n.store_code}</td>
          <td className="px-3 py-2">{n.product_name}<span className="block text-xs text-muted">{n.item_code} · {n.unit_label}</span></td>
          <td className="px-3 py-2">{n.opening}</td>
          <td className="px-3 py-2 text-mint-ink">+{n.inward}</td>
          <td className="px-3 py-2 text-danger-ink">−{n.outward}</td>
          <td className="px-3 py-2 font-semibold">{n.closing}</td>
          <td className={`px-3 py-2 ${n.matches ? "" : "font-semibold text-danger-ink"}`}>{n.held}</td>
          <td className="px-3 py-2 text-xs text-danger-ink">{n.matches ? "" : "Does not match"}</td>
        </tr>
      ))}
    </Table>
  );
}

const lineCsv = (view: "inward" | "outward", rows: StockRegisterLine[]) => [
  ["date", "location", "item_code", "item", "unit", "kind", view === "inward" ? "in" : "out", "stock_after", "influx_id", "taken_from", "batch", "order", "ticket", "supplier", "purchase_order", "bill", "unit_cost_rupees", "reference", "note", "recorded_by", "raised_by", "entered_by", "approved_by"],
  ...rows.map((l) => [l.created_at, l.store_code, l.item_code, l.product_name, l.unit_label, STOCK_KIND_LABEL[l.kind] ?? l.kind, Math.abs(l.quantity), l.stock_after, l.influx_id, l.taken_from?.join(" ") ?? "",
    l.batch_codes?.join(" ") ?? "", l.order_number, l.ticket_number, l.supplier, l.po_number, l.bill, l.unit_cost !== null ? rupees(l.unit_cost) : "", l.reference, l.note, l.recorded_by, l.raised_by, l.entered_by, l.approved_by]),
];
/** A register that ran past the database's time limit (statement timeout): too many lines for one request. */
const tooMuchAtOnce = (e: unknown): boolean => {
  const x = (e ?? {}) as { code?: unknown; message?: unknown };
  return x.code === "57014" || /statement timeout|canceling statement|timed out/i.test(typeof x.message === "string" ? x.message : String(e));
};

const netCsv = (rows: StockNetLine[]) => [
  ["location", "item_code", "item", "unit", "opening", "in", "out", "closing", "stock_held", "matches"],
  ...rows.map((n) => [n.store_code, n.item_code, n.product_name, n.unit_label, n.opening, n.inward, n.outward, n.closing, n.held, n.matches ? "yes" : "NO"]),
];

/** The stock registers: every unit in and out of each location, read-only, with a CSV download. */
export default function RegistersPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const globalStore = useAuth((s) => s.storeId);
  const [view, setView] = useState<RegisterView>("inward");
  const [from, setFrom] = useState(() => indiaDaysAgo(6));
  const [to, setTo] = useState(() => indiaDay());
  const [picked, setPicked] = useState<string | null>(null);
  const [product, setProduct] = useState<ProductRow | null>(null);
  useUrlFilters({ from: setFrom, to: setTo, store: setPicked, view: (v) => { if (v === "inward" || v === "outward" || v === "net") setView(v); } });
  const storeId = picked ?? globalStore ?? "";
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  // A built-in extension may serve the registers while its filter is on (src/extension).
  const source = useStatsSource();
  const args: RegisterArgs = { from, to, storeId: storeId || null, productId: product?.id ?? null };
  const lines = useQuery({
    queryKey: ["stock-register", view, from, to, storeId, product?.id ?? "", source?.key ?? ""],
    queryFn: async (): Promise<StockRegisterLine[] | StockNetLine[]> =>
      view === "net" ? (source ? source.load("net", args) : reports.net(args)) : view === "inward" ? (source ? source.load("inward", args) : reports.inward(args)) : source ? source.load("outward", args) : reports.outward(args),
    enabled: adminUser && !!from && !!to && from <= to,
    // Asking again for the same too-big register only makes the wait twice as long.
    retry: (count, e) => count < 1 && !tooMuchAtOnce(e),
  });
  if (!adminUser) return <NotForRole crumbs={["Main"]} title="Stock registers" />;
  const storeCode = (stores.data ?? []).find((s) => s.id === storeId)?.code ?? "all";
  const download = () => {
    if (!lines.data) return;
    const name = `${view}-register-${storeCode}-${from}-to-${to}.csv`;
    downloadCsv(name, view === "net" ? netCsv(lines.data as StockNetLine[]) : lineCsv(view, lines.data as StockRegisterLine[]));
  };
  const mismatches = view === "net" ? (lines.data as StockNetLine[] | undefined)?.filter((n) => !n.matches).length ?? 0 : 0;

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main", { label: "Inventory", href: "/inventory" }]} title="Stock registers" actions={<ExtensionStatsFilter report={view} />} sub="Every unit in and out of each location, read only, with a CSV download." />
      <Card>
        <div className="grid gap-3 md:grid-cols-5">
          <Select label="Location" value={storeId} onChange={(e) => setPicked(e.target.value)}>
            <option value="">All locations</option>
            {(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
          </Select>
          {product ? (
            <div className="space-y-1 text-sm">
              <span className="font-medium">Item</span>
              <p className="flex h-10 items-center gap-2 rounded-lg border border-line px-3"><span className="truncate">{product.name}</span><button type="button" className="ml-auto text-xs font-semibold text-primary-ink" onClick={() => setProduct(null)}>All items</button></p>
            </div>
          ) : <ProductPicker label="Item (all if empty)" onPick={setProduct} />}
          <Field label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          <div className="flex items-end"><Button variant="secondary" disabled={!lines.data?.length} onClick={download}>Download (CSV)</Button></div>
        </div>
      </Card>
      <div className="space-y-1.5">
        <Tabs label="Register" value={view} onChange={setView} tabs={(Object.keys(VIEWS) as RegisterView[]).map((v) => ({ value: v, label: VIEWS[v].title }))} />
        <p className="text-xs text-muted">{VIEWS[view].text}</p>
      </div>
      {from > to ? <p className="text-sm text-danger-ink">The start date is after the end date.</p> : null}
      {lines.error ? <p className="text-sm text-danger-ink">{tooMuchAtOnce(lines.error) ? "This is too much at once: pick one location or a shorter period." : describeError(lines.error)}</p> : null}
      {mismatches ? <p className="rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger-ink">{mismatches} item(s) do not add up: the register does not explain all the stock held. Count them, then check the lines.</p> : null}
      {lines.isLoading ? <Spinner /> : !lines.data ? null : lines.data.length ? <Card>{view === "net" ? <NetTable rows={lines.data as StockNetLine[]} /> : <LinesTable view={view} rows={lines.data as StockRegisterLine[]} />}</Card> : view === "net" ? <NetTable rows={[]} /> : <LinesTable view={view} rows={[]} />}
      {lines.data && lines.data.length > (view === "net" ? 2000 : 1000) ? <p className="text-xs text-muted">Showing the first {view === "net" ? 2000 : 1000}. The CSV has every line; or narrow the dates, location or item.</p> : null}
    </div>
  );
}
