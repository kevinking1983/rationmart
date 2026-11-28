"use client";

import { STOCK_KIND_LABEL, takenFrom, type StockKind, type StockMovementRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { admin, describeError, qk } from "@/lib/api";
import { COLD_LABEL, productsCold, recordColdIntake } from "@/lib/store-ops";

import { EmptyState } from "./page-head";
import { Badge, Button, Card, Field, Select, Spinner, Table, fmtDate, rupees, toPaise } from "./ui";

/** The product a stock form works on. */
export type StockProduct = { id: string; name: string; unit_label: string };

const RECORD_KINDS: { kind: StockKind; label: string }[] = [
  { kind: "intake", label: "Intake (goods received)" },
  { kind: "return", label: "Return (back into stock)" },
  { kind: "outtake", label: "Outtake (goods sent out)" },
  { kind: "damage", label: "Damage (written off)" },
];

/** Every kind of stock line in plain words (the registers use the same). */
export const KIND_TEXT: Record<string, string> = STOCK_KIND_LABEL;

export const wholeNumber = (v: string, min: number) => (/^\d+$/.test(v.trim()) && Number(v) >= min ? Number(v) : null);

// Stock changes always apply (never below 0); say so when open orders now hold more than is left.
const heldNote = (after: number, reserved: number) =>
  after < reserved ? ` Open orders hold ${reserved}, so some of them cannot be filled. Check them on Orders.` : "";

/** Every action on the register changes stock and history at one or two locations (and a shop's listing). */
export const useRefreshStock = () => {
  const qc = useQueryClient();
  return (...storeIds: string[]) => {
    for (const id of storeIds) {
      void qc.invalidateQueries({ queryKey: qk.inventory(id) });
      void qc.invalidateQueries({ queryKey: qk.stockMovements(id) });
      void qc.invalidateQueries({ queryKey: qk.listing(id) });
    }
  };
};

export function RecordForm({ storeId, product, reserved }: { storeId: string; product: StockProduct; reserved: number }) {
  const refresh = useRefreshStock();
  const [f, setF] = useState({ kind: "intake" as StockKind, quantity: "", reference: "", cost: "", note: "", batch: "", expiry: "", cold: "" });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Cold chain (0088): a cold item's intake asks "arrived cold?"; refused stock does not enter.
  const coldOf = useQuery({ queryKey: ["product-cold", product.id], queryFn: () => productsCold([product.id]) });
  const cold = coldOf.data?.get(product.id) ?? null;
  const save = useMutation({
    mutationFn: async () => {
      const qty = wholeNumber(f.quantity, 1);
      if (qty === null) throw new Error("Enter a quantity of 1 or more");
      const intake = f.kind === "intake";
      if (intake && cold) {
        if (!f.cold) throw new Error("Say whether it arrived cold.");
        const after = await recordColdIntake({ storeId, productId: product.id, quantity: qty, arrivedCold: f.cold === "yes", note: f.note.trim(), reference: f.reference.trim(),
          unitCost: f.cost.trim() ? toPaise(f.cost) : null, batchCode: f.batch.trim() || null, expiry: f.expiry || null });
        return f.cold === "yes" ? after : -1 - after;
      }
      return admin.stock.record(storeId, product.id, f.kind, qty, f.note.trim(), f.reference.trim(), intake && f.cost.trim() ? toPaise(f.cost) : null,
        intake ? { code: f.batch.trim() || null, expiry: f.expiry || null } : undefined);
    },
    onSuccess: (after) => {
      setError(null);
      // A refused cold delivery comes back as -1 - stock: nothing entered.
      setDone(after < 0 ? `Refused: it did not arrive cold, so nothing entered stock (still ${-1 - after}). Ask the supplier to replace it.` : `Recorded. Stock is now ${after}.${heldNote(after, reserved)}`);
      setF({ ...f, quantity: "", reference: "", cost: "", note: "", batch: "", expiry: "", cold: "" });
      refresh(storeId);
    },
    onError: (e) => { setDone(null); setError(describeError(e)); },
  });
  return (
    <Card title="Record goods in or out">
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Select label="What happened" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as StockKind })}>
          {RECORD_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
        </Select>
        <Field label={`Quantity (${product.unit_label})`} value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value.replace(/\D/g, "") })} inputMode="numeric" required />
        <Field label="Reference (e.g. supplier bill no.)" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
        {f.kind === "intake" ? (
          <>
            <Field label="Unit cost (₹; needed for profit per order)" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} inputMode="decimal" />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Batch / lot no. (optional)" value={f.batch} onChange={(e) => setF({ ...f, batch: e.target.value })} maxLength={40} />
              <Field label="Expiry date (optional)" type="date" value={f.expiry} onChange={(e) => setF({ ...f, expiry: e.target.value })} />
            </div>
            <p className="text-xs text-muted">With an expiry, this stock goes out before later-expiring stock, and shows in Batches and expiry.</p>
            {cold ? (
              <Select label={`Arrived cold? (${COLD_LABEL[cold]})`} value={f.cold} onChange={(e) => setF({ ...f, cold: e.target.value })} required>
                <option value="">Choose…</option>
                <option value="yes">Yes, it arrived cold</option>
                <option value="no">No: refuse it (nothing enters stock)</option>
              </Select>
            ) : null}
          </>
        ) : null}
        <Field label="Note (optional)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        {error ? <p className="text-sm text-danger">{error}</p> : done ? <p className="text-sm text-success">{done}</p> : null}
        <div><Button type="submit" loading={save.isPending}>Record</Button></div>
      </form>
    </Card>
  );
}

export function CountForm({ storeId, product, current, reserved }: { storeId: string; product: StockProduct; current: number; reserved: number }) {
  const refresh = useRefreshStock();
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const qty = wholeNumber(counted, 0);
      if (qty === null) throw new Error("Enter a whole number, 0 or more");
      return admin.stock.count(storeId, product.id, qty, note.trim());
    },
    onSuccess: (after) => { setError(null); setDone(`${after === current ? "Count matches the register." : `Register corrected by ${after > current ? "+" : "−"}${Math.abs(after - current)}. Stock is now ${after}.`}${heldNote(after, reserved)}`); setCounted(""); setNote(""); refresh(storeId); },
    onError: (e) => { setDone(null); setError(describeError(e)); },
  });
  return (
    <Card title="Physical count">
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <p className="text-sm text-muted">The register shows {current} {product.unit_label}. Enter what is on the shelf; the difference is recorded.</p>
        <Field label={`Counted (${product.unit_label})`} value={counted} onChange={(e) => setCounted(e.target.value.replace(/\D/g, ""))} inputMode="numeric" required />
        <Field label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Stock count" />
        {error ? <p className="text-sm text-danger">{error}</p> : done ? <p className="text-sm text-success">{done}</p> : null}
        <div><Button type="submit" loading={save.isPending}>Save count</Button></div>
      </form>
    </Card>
  );
}

/** The register's entries, newest first. */
export function StockHistory({ title, movements, loading }: { title: string; movements: StockMovementRow[] | undefined; loading: boolean }) {
  // console2 build (p30): the history in a card, as the Stock register mockup draws it.
  return (
    <Card title={title}>
      {loading ? <Spinner /> : movements && !movements.length ? <EmptyState compact title="Nothing recorded yet" hint="Goods in or out, transfers, sales and counts show here as they happen." /> : (
        <Table head={["Date", "Product", "Kind", "Change", "Stock after", "Reference", "Note"]}>
          {(movements ?? []).map((m) => (
            <tr key={m.id}>
              <td className="whitespace-nowrap px-3 py-2 text-muted">{fmtDate(m.created_at)}</td>
              <td className="px-3 py-2"><span className="font-bold">{m.products?.name ?? "—"}</span><span className="block text-xs text-muted">{m.products?.unit_label}</span></td>
              <td className="px-3 py-2"><Badge value={m.kind} label={KIND_TEXT[m.kind] ?? m.kind} /></td>
              <td className={`px-3 py-2 font-semibold ${m.quantity > 0 ? "text-success" : "text-danger"}`}>{m.quantity > 0 ? `+${m.quantity}` : `−${Math.abs(m.quantity)}`}</td>
              <td className="px-3 py-2">{m.quantity_after}</td>
              <td className="max-w-56 px-3 py-2 text-muted">
                {m.influx_id ? <span className="block font-mono text-xs font-semibold text-ink">{m.influx_id}</span> : null}
                <span className="block truncate" title={m.reference ?? undefined}>{m.reference ?? "—"}</span>
                {m.unit_cost !== null ? <span className="block text-xs">₹{rupees(m.unit_cost)} each</span> : null}
                {takenFrom(m).length ? <span className="block font-mono text-xs">taken from {takenFrom(m).join(", ")}</span> : null}
              </td>
              <td className="px-3 py-2 text-muted">{m.note ?? "—"}</td>
            </tr>
          ))}
        </Table>
      )}
      {movements?.length === 200 ? <p className="mt-2 text-xs text-muted">Showing the latest 200 entries.</p> : null}
    </Card>
  );
}
