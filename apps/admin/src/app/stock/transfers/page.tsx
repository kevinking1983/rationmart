"use client";

import type { ProductRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { EmptyState, NotForRole, PageHead, Tabs, Tag, Toolbar } from "@/components/page-head";
import { Button, Card, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { KIND_LABEL, admin, qk } from "@/lib/api";
import { useWorkLocations } from "@/lib/shop";
import { OUTCOME_HINT, OUTCOME_LABEL, describeTransferError, transfers, type GapOutcome, type TransferLine, type TransferSheet, type TransferView } from "@/lib/transfers";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, isStaff, useAuth } from "@/stores/auth";

// transfer build (0172, review point 129): Stock > Transfers. One sheet per trip, many products, sent as
// one from a godown or dark store to another of RATION's places. On the way the units are at neither
// place (nobody can order them); the receiving store's staff confirm each line, and only what they
// counted comes in. A shortfall is a gap an admin settles with a reason. Fixed rules, no AI.

const VIEWS: { value: TransferView; label: string }[] = [
  { value: "on_the_way", label: "On the way" },
  { value: "gaps", label: "With gaps" },
  { value: "received", label: "Received" },
  { value: "all", label: "All" },
];
const isView = (v: string): v is TransferView => VIEWS.some((x) => x.value === v);
const KEY = ["transfers"] as const;

const sinceText = (iso: string) => {
  const h = Math.floor((Date.now() - Date.parse(iso)) / 3_600_000);
  return h < 1 ? "under an hour" : h < 48 ? `${h} h` : `${Math.floor(h / 24)} days`;
};

/** Admins: a new sheet (from, to, the lines, a note). */
function SendSheet({ locations, onSent }: { locations: { id: string; name: string; kind: "dark_store" | "godown" | "retailer" }[]; onSent: (msg: string) => void }) {
  const qc = useQueryClient();
  const products = useQuery({ queryKey: qk.products, queryFn: admin.products.list });
  const [from, setFrom] = useState(locations.find((l) => l.kind === "godown")?.id ?? locations[0]?.id ?? "");
  const [to, setTo] = useState("");
  const toStore = to && to !== from ? to : locations.find((l) => l.id !== from)?.id ?? "";
  const stock = useQuery({ queryKey: qk.inventory(from), queryFn: () => admin.inventory.forStore(from), enabled: !!from });
  const [lines, setLines] = useState<{ product: ProductRow; quantity: string }[]>([]);
  const [search, setSearch] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const atFrom = useMemo(() => new Map((stock.data ?? []).map((i) => [i.product_id, i])), [stock.data]);
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    // Only what the sending place has; a scanned barcode or item ID first.
    return (products.data ?? [])
      .filter((p) => (atFrom.get(p.id)?.quantity ?? 0) > 0 && !lines.some((l) => l.product.id === p.id)
        && (p.barcode === q || (p.item_code ?? "").toLowerCase() === q || p.name.toLowerCase().includes(q) || (p.item_code ?? "").toLowerCase().includes(q)))
      .sort((a, b) => Number(b.barcode === q) - Number(a.barcode === q)).slice(0, 15);
  }, [products.data, atFrom, search, lines]);
  const send = useMutation({
    mutationFn: () => {
      if (!lines.length) throw new Error("Add at least one product to the sheet.");
      const out = lines.map((l) => ({ product_id: l.product.id, quantity: Number(l.quantity) }));
      const bad = lines.find((l, i) => !Number.isInteger(out[i].quantity) || out[i].quantity < 1);
      if (bad) throw new Error(`Enter a quantity of 1 or more for ${bad.product.name}.`);
      return transfers.send(from, toStore, out, note);
    },
    onSuccess: () => {
      const name = locations.find((l) => l.id === toStore)?.name ?? "the other place";
      setError(null);
      setLines([]);
      setNote("");
      void qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: qk.inventory(from) });
      onSent(`Sent. The stock is on the way to ${name}: it is in no store's stock until ${name}'s staff confirm what arrived.`);
    },
    onError: (e) => setError(describeTransferError(e)),
  });
  if (locations.length < 2) return <Card title="Send a transfer sheet"><p className="text-sm text-muted">There is no other dark store or godown to send to.</p></Card>;
  return (
    <Card title="Send a transfer sheet" sub="One sheet per trip. The stock leaves the sending place now and is at neither place until the receiving store confirms it.">
      <div className="space-y-3 text-sm">
        <div className="grid gap-3 md:grid-cols-2">
          <Select label="From" value={from} onChange={(e) => { setFrom(e.target.value); setLines([]); }}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({KIND_LABEL[l.kind]})</option>)}
          </Select>
          <Select label="To" value={toStore} onChange={(e) => setTo(e.target.value)}>
            {locations.filter((l) => l.id !== from).map((l) => <option key={l.id} value={l.id}>{l.name} ({KIND_LABEL[l.kind]})</option>)}
          </Select>
        </div>
        <div className="relative">
          <Field label="Add a product" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, item ID or scan a barcode"
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (matches.length === 1) { setLines((x) => [...x, { product: matches[0], quantity: "" }]); setSearch(""); } } }} />
          {matches.length ? (
            <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-line bg-card shadow-lg">
              {matches.map((p) => {
                const i = atFrom.get(p.id);
                return (
                  <li key={p.id}>
                    <button type="button" onClick={() => { setLines((x) => [...x, { product: p, quantity: "" }]); setSearch(""); }} className="block w-full px-3 py-2 text-left hover:bg-mint">
                      <span className="mr-2 font-mono text-xs text-muted">{p.item_code}</span>{p.name} <span className="text-muted">· {p.unit_label} · {i?.quantity ?? 0} here{i?.reserved ? `, ${i.reserved} held for orders` : ""}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : search.trim() && !stock.isLoading ? <p className="mt-1 text-xs text-muted">Nothing in stock at the sending place matches.</p> : null}
        </div>
        {lines.length ? (
          <Table head={["Product", "Here now", "Send", ""]}>
            {lines.map((l, k) => {
              const i = atFrom.get(l.product.id);
              const n = Number(l.quantity);
              return (
                <tr key={l.product.id}>
                  <td className="px-3 py-2"><span className="font-bold">{l.product.name}</span><span className="block text-xs text-muted">{l.product.item_code} · {l.product.unit_label}</span></td>
                  <td className="px-3 py-2">{i?.quantity ?? 0}{i?.reserved ? <span className="block text-xs text-muted">{i.reserved} held for orders</span> : null}</td>
                  <td className="px-3 py-2">
                    <input value={l.quantity} onChange={(e) => { const v = e.target.value.replace(/\D/g, ""); setLines((x) => x.map((y, j) => (j === k ? { ...y, quantity: v } : y))); }}
                      inputMode="numeric" aria-label={`Quantity of ${l.product.name}`} className="h-8 w-20 rounded border border-line px-2" />
                    {i && n > i.quantity - i.reserved && n <= i.quantity ? <span className="block text-xs text-gold-ink">Takes stock held for open orders</span> : null}
                  </td>
                  <td className="px-3 py-2 text-right"><Button size="sm" variant="ghost" onClick={() => setLines((x) => x.filter((_, j) => j !== k))}>Remove</Button></td>
                </tr>
              );
            })}
          </Table>
        ) : <EmptyState compact title="No products on the sheet yet" hint="Search above for each product the trip carries." />}
        <Field label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Vehicle, driver, anything the store should know" maxLength={500} />
        {error ? <p className="text-danger-ink">{error}</p> : null}
        <div><Button loading={send.isPending} disabled={!lines.length || !toStore} onClick={() => send.mutate()}>Send sheet ({lines.length} {lines.length === 1 ? "product" : "products"})</Button></div>
      </div>
    </Card>
  );
}

/** The receiving store: what arrived, line by line (all of it by default; change a line that is short). */
function ConfirmLines({ sheet, onDone }: { sheet: TransferSheet; onDone: (msg: string) => void }) {
  const qc = useQueryClient();
  const open = sheet.lines.filter((l) => l.received === null);
  const [counts, setCounts] = useState<Record<string, string>>(() => Object.fromEntries(open.map((l) => [l.id, ""])));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const typed = open.filter((l) => counts[l.id] !== "");
  const save = useMutation({
    mutationFn: () => {
      if (!typed.length) throw new Error("Type what you counted for at least one line.");
      return transfers.confirm(sheet.id, typed.map((l) => ({ line_id: l.id, received: Number(counts[l.id]) })), note);
    },
    onSuccess: (r) => {
      setError(null);
      void qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: qk.inventory(sheet.to.id) });
      onDone(r.gaps ? `Confirmed. ${r.gaps === 1 ? "One line was" : `${r.gaps} lines were`} short: an admin has been told and settles the gap.` : "Confirmed. What you counted is now in stock and can be ordered.");
    },
    onError: (e) => setError(describeTransferError(e)),
  });
  return (
    <div className="space-y-2 rounded-lg bg-mint/40 p-3">
      <p className="font-bold">Confirm what arrived</p>
      <p className="text-xs text-muted">Count each line and type what you received. Only that comes into your stock. If a line is short, type what is really there: it shows as a gap for an admin.</p>
      <Table head={["Product", "Sent", "Received", ""]}>
        {open.map((l) => (
          <tr key={l.id}>
            <td className="px-3 py-2"><span className="font-bold">{l.name}</span><span className="block text-xs text-muted">{l.item_code} · {l.unit_label}</span></td>
            <td className="px-3 py-2">{l.sent}</td>
            <td className="px-3 py-2">
              <input value={counts[l.id] ?? ""} onChange={(e) => setCounts((c) => ({ ...c, [l.id]: e.target.value.replace(/\D/g, "") }))} inputMode="numeric"
                aria-label={`Received of ${l.name}`} className="h-8 w-20 rounded border border-line px-2" />
              {counts[l.id] !== "" && Number(counts[l.id]) < l.sent ? <span className="block text-xs text-gold-ink">{l.sent - Number(counts[l.id])} short</span> : null}
            </td>
            <td className="px-3 py-2 text-right"><Button size="sm" variant="ghost" onClick={() => setCounts((c) => ({ ...c, [l.id]: String(l.sent) }))}>All {l.sent} arrived</Button></td>
          </tr>
        ))}
      </Table>
      <div className="flex flex-wrap items-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => setCounts(Object.fromEntries(open.map((l) => [l.id, String(l.sent)])))}>Everything arrived</Button>
        <Field label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} className="min-w-56 flex-1" maxLength={500} />
        <Button loading={save.isPending} disabled={!typed.length} onClick={() => save.mutate()}>Confirm {typed.length || ""} {typed.length === 1 ? "line" : "lines"}</Button>
      </div>
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
    </div>
  );
}

/** Admins: settle a line's gap with a reason. */
function SettleGap({ sheet, line, onDone }: { sheet: TransferSheet; line: TransferLine; onDone: (msg: string) => void }) {
  const qc = useQueryClient();
  const [outcome, setOutcome] = useState<GapOutcome>("lost");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => transfers.settle(line.id, outcome, reason),
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: qk.inventory(sheet.to.id) });
      void qc.invalidateQueries({ queryKey: qk.inventory(sheet.from.id) });
      onDone(`Gap on ${line.name} settled.`);
    },
    onError: (e) => setError(describeTransferError(e)),
  });
  return (
    <div className="mt-2 grid gap-2 rounded-lg border border-line p-2 md:grid-cols-[auto_1fr_auto] md:items-end">
      <Select label={`Settle the gap of ${line.gap}`} value={outcome} onChange={(e) => setOutcome(e.target.value as GapOutcome)}>
        {(Object.keys(OUTCOME_LABEL) as GapOutcome[]).map((o) => <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>)}
      </Select>
      <Field label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What happened" maxLength={500} />
      <Button size="sm" loading={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate()}>Settle</Button>
      <p className="text-xs text-muted md:col-span-3">{OUTCOME_HINT[outcome]}</p>
      {error ? <p className="text-xs text-danger-ink md:col-span-3">{error}</p> : null}
    </div>
  );
}

const LOG_TEXT = (e: TransferSheet["log"][number]) => {
  const d = e.details as { lines?: number; units?: number; sent?: number; received?: number; note?: string; outcome?: GapOutcome; gap?: number; reason?: string };
  if (e.kind === "sent") return `Sent ${d.lines ?? "?"} ${d.lines === 1 ? "line" : "lines"}, ${d.units ?? "?"} units`;
  if (e.kind === "received") return `${e.item}: received ${d.received} of ${d.sent}${d.note ? ` (${d.note})` : ""}`;
  return `${e.item}: gap of ${d.gap} settled, ${d.outcome ? OUTCOME_LABEL[d.outcome].toLowerCase() : ""}: ${d.reason ?? ""}`;
};

function SheetCard({ sheet, onMessage }: { sheet: TransferSheet; onMessage: (msg: string) => void }) {
  const [open, setOpen] = useState(sheet.status === "on_the_way" || sheet.open_gaps > 0);
  const tags = (
    <>
      {sheet.status === "on_the_way" ? <Tag tone="cream">On the way {sinceText(sheet.sent_at)}</Tag> : <Tag tone="mint">Received</Tag>}
      {sheet.open_gaps ? <Tag tone="danger">{sheet.open_gaps === 1 ? "1 gap" : `${sheet.open_gaps} gaps`}</Tag> : null}
    </>
  );
  return (
    <Card
      title={<span>Sheet <span className="font-mono">{sheet.transfer_number}</span> · {sheet.from.name} → {sheet.to.name}</span>}
      sub={<>Sent {fmtDate(sheet.sent_at)}{sheet.sent_by ? ` by ${sheet.sent_by}` : ""} · {sheet.lines.length} {sheet.lines.length === 1 ? "product" : "products"}, {sheet.units_sent} units
        {sheet.received_at ? ` · received ${fmtDate(sheet.received_at)}${sheet.received_by ? ` by ${sheet.received_by}` : ""}` : ""}
        {sheet.ticket_number ? ` · ticket ${sheet.ticket_number}` : ""}{sheet.note ? ` · ${sheet.note}` : ""}</>}
      actions={<span className="flex flex-wrap items-center gap-2">{tags}<Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>{open ? "Hide" : "Show"}</Button></span>}
    >
      {open ? (
        <div className="space-y-3 text-sm">
          <Table head={["Product", "Batches", "Sent", "Received", "Gap"]}>
            {sheet.lines.map((l) => (
              <tr key={l.id}>
                <td className="px-3 py-2 align-top"><span className="font-bold">{l.name}</span><span className="block text-xs text-muted">{l.item_code} · {l.unit_label}</span></td>
                <td className="px-3 py-2 align-top text-xs text-muted">
                  {l.batches.filter((b) => b.batch_code || b.expiry_date).map((b, i) => <span key={i} className="block">{b.batch_code ?? "No batch no."}{b.expiry_date ? `, expires ${b.expiry_date}` : ""} · {b.quantity}</span>)}
                  {!l.batches.some((b) => b.batch_code || b.expiry_date) ? "—" : null}
                </td>
                <td className="px-3 py-2 align-top">{l.sent}</td>
                <td className="px-3 py-2 align-top">{l.received === null ? <span className="text-muted">not yet</span> : <>{l.received}<span className="block text-xs text-muted">{l.received_by ?? ""}{l.received_at ? `, ${fmtDate(l.received_at)}` : ""}</span></>}</td>
                <td className="px-3 py-2 align-top">
                  {!l.gap ? (l.received === null ? "" : <span className="text-mint-ink">None</span>) : l.gap_settled_at ? (
                    <span>{l.gap} · settled: {l.gap_outcome ? OUTCOME_LABEL[l.gap_outcome].toLowerCase() : ""}<span className="block text-xs text-muted">{l.gap_reason} · {l.gap_settled_by ?? ""}, {fmtDate(l.gap_settled_at)}</span></span>
                  ) : (
                    <span><b className="text-danger-ink">{l.gap} short</b>{sheet.can_settle ? <SettleGap sheet={sheet} line={l} onDone={onMessage} /> : <span className="block text-xs text-muted">An admin settles it.</span>}</span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
          {sheet.can_confirm ? <ConfirmLines key={sheet.lines.filter((l) => l.received === null).length} sheet={sheet} onDone={onMessage} />
            : sheet.status === "on_the_way" ? <p className="text-xs text-muted">Waiting for {sheet.to.name}&apos;s staff to confirm what arrived. Until then nobody can order this stock.</p> : null}
          <details>
            <summary className="cursor-pointer text-xs font-bold text-muted">Log ({sheet.log.length})</summary>
            <ul className="mt-1 space-y-0.5 text-xs text-muted">
              {sheet.log.map((e, i) => <li key={i}>{fmtDate(e.at)} · {e.by ?? "—"} · {LOG_TEXT(e)}</li>)}
            </ul>
          </details>
        </div>
      ) : null}
    </Card>
  );
}

export default function TransfersPage() {
  const profile = useAuth((s) => s.profile);
  const adminUser = isAdmin(profile);
  const { locations, isLoading } = useWorkLocations();
  const [view, setView] = useState<TransferView>("on_the_way");
  const [store, setStore] = useState("");
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useUrlFilters({ view: (v) => { if (isView(v)) setView(v); }, store: setStore });
  const storeId = locations.some((l) => l.id === store) ? store : "";
  const list = useQuery({ queryKey: [...KEY, view, storeId], queryFn: () => transfers.list(view, storeId || null), enabled: isStaff(profile) });
  const gaps = useQuery({ queryKey: [...KEY, "gaps", storeId], queryFn: () => transfers.list("gaps", storeId || null), enabled: isStaff(profile) });

  if (!isStaff(profile)) return <NotForRole title="Transfers" who="admins and store staff" crumbs={["Stock"]} />;
  if (isLoading) return <Spinner />;

  return (
    <div className="space-y-4">
      <PageHead
        crumbs={[{ label: "Stock register", href: "/stock" }]}
        title="Transfers"
        sub="Stock sent between RATION's godowns and dark stores, one sheet per trip. On the way it is at neither place, so nobody can order it, until the receiving store confirms each line. A line received short is a gap an admin settles."
        actions={adminUser ? <Button onClick={() => { setSending(!sending); setMessage(null); }}>{sending ? "Close" : "Send a sheet"}</Button> : null}
      />
      {sending && adminUser ? <SendSheet locations={locations} onSent={(m) => { setSending(false); setMessage(m); setView("on_the_way"); }} /> : null}
      {message ? <p className="rounded-lg bg-mint px-3 py-2 text-sm text-primary-ink">{message}</p> : null}
      <Toolbar right={<Link href="/stock" className="text-sm font-semibold text-primary-ink">Stock register</Link>}>
        <Tabs label="Transfers" value={view} onChange={setView} tabs={VIEWS.map((v) => ({ value: v.value, label: v.label, count: v.value === "gaps" ? gaps.data?.length ?? null : v.value === view ? list.data?.length ?? null : undefined }))} />
        <Select label="Place" value={storeId} onChange={(e) => setStore(e.target.value)}>
          <option value="">{adminUser ? "Every place" : "All my places"}</option>
          {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </Select>
      </Toolbar>
      {list.isLoading ? <Spinner /> : list.error ? <p className="text-sm text-danger-ink">{describeTransferError(list.error)}</p> : !list.data?.length ? (
        <EmptyState
          title={view === "on_the_way" ? "Nothing on the way" : view === "gaps" ? "No gaps to settle" : view === "received" ? "No sheets received yet" : "No transfer sheets yet"}
          hint={view === "on_the_way" ? "Sheets sent and not yet confirmed by the receiving store show here, oldest first." : view === "gaps" ? "Lines received short show here until an admin settles them." : undefined}
        />
      ) : (
        <div className="space-y-3">
          {list.data.length >= 200 ? <p className="text-xs text-muted">Showing the latest 200. Pick a place to narrow the list.</p> : null}
          {list.data.map((s) => <SheetCard key={s.id} sheet={s} onMessage={setMessage} />)}
        </div>
      )}
    </div>
  );
}
