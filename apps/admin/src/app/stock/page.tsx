"use client";

import type { ProductRow, StockKind, StoreRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { Badge, Button, Card, Field, Select, Spinner, Table, fmtDate, rupees, toPaise } from "@/components/ui";
import { KIND_LABEL, admin, describeError, qk } from "@/lib/api";
import { useAuth } from "@/stores/auth";

const RECORD_KINDS: { kind: StockKind; label: string }[] = [
  { kind: "intake", label: "Intake (goods received)" },
  { kind: "return", label: "Return (back into stock)" },
  { kind: "outtake", label: "Outtake (goods sent out)" },
  { kind: "damage", label: "Damage (written off)" },
];

const KIND_TEXT: Record<string, string> = {
  opening: "Opening",
  intake: "Intake",
  outtake: "Outtake",
  sale: "Sale",
  return: "Return",
  damage: "Damage",
  transfer_in: "Transfer in",
  transfer_out: "Transfer out",
  count: "Count",
  adjustment: "Adjustment",
};

const wholeNumber = (v: string, min: number) => (/^\d+$/.test(v.trim()) && Number(v) >= min ? Number(v) : null);
const belowReserved = (e: unknown) => /^STOCK_BELOW_RESERVED/.test(e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? ""));

/** Shown when a change would leave less stock than open orders hold: the admin may go ahead. */
function ForceButton({ onClick, loading }: { onClick: () => void; loading: boolean }) {
  return (
    <div className="rounded-lg border border-danger p-2 text-sm">
      <p>Some open orders then cannot be filled. Check them on Orders first.</p>
      <Button type="button" size="sm" variant="danger" className="mt-2" loading={loading} onClick={onClick}>Change anyway</Button>
    </div>
  );
}

/** Every action on the register changes stock and history at one or two locations. */
const useRefresh = () => {
  const qc = useQueryClient();
  return (...storeIds: string[]) => {
    for (const id of storeIds) {
      void qc.invalidateQueries({ queryKey: qk.inventory(id) });
      void qc.invalidateQueries({ queryKey: qk.stockMovements(id) });
    }
  };
};

function RecordForm({ storeId, product }: { storeId: string; product: ProductRow }) {
  const refresh = useRefresh();
  const [f, setF] = useState({ kind: "intake" as StockKind, quantity: "", reference: "", cost: "", note: "" });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [canForce, setCanForce] = useState(false);
  const save = useMutation({
    mutationFn: (force: boolean) => {
      const qty = wholeNumber(f.quantity, 1);
      if (qty === null) throw new Error("Enter a quantity of 1 or more");
      return admin.stock.record(storeId, product.id, f.kind, qty, f.note.trim(), f.reference.trim(), f.kind === "intake" && f.cost.trim() ? toPaise(f.cost) : null, force);
    },
    onSuccess: (after) => { setError(null); setCanForce(false); setDone(`Recorded. Stock is now ${after}.`); setF({ ...f, quantity: "", reference: "", cost: "", note: "" }); refresh(storeId); },
    onError: (e) => { setDone(null); setCanForce(belowReserved(e)); setError(describeError(e)); },
  });
  return (
    <Card title="Record goods in or out">
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(false); }}>
        <Select label="What happened" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as StockKind })}>
          {RECORD_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
        </Select>
        <Field label={`Quantity (${product.unit_label})`} value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value.replace(/\D/g, "") })} inputMode="numeric" required />
        <Field label="Reference (e.g. supplier bill no.)" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
        {f.kind === "intake" ? <Field label="Unit cost (₹, optional)" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} inputMode="decimal" /> : null}
        <Field label="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        {error ? <p className="text-sm text-danger">{error}</p> : done ? <p className="text-sm text-success">{done}</p> : null}
        {canForce ? <ForceButton loading={save.isPending} onClick={() => save.mutate(true)} /> : null}
        <div><Button type="submit" loading={save.isPending}>Record</Button></div>
      </form>
    </Card>
  );
}

function TransferForm({ storeId, product, locations }: { storeId: string; product: ProductRow; locations: StoreRow[] }) {
  const refresh = useRefresh();
  const targets = locations.filter((l) => l.id !== storeId);
  const [to, setTo] = useState("");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const toStore = targets.some((t) => t.id === to) ? to : targets[0]?.id ?? "";
  const save = useMutation({
    mutationFn: () => {
      const qty = wholeNumber(quantity, 1);
      if (qty === null) throw new Error("Enter a quantity of 1 or more");
      if (!toStore) throw new Error("Choose where the stock goes");
      return admin.stock.transfer(storeId, toStore, product.id, qty, note.trim());
    },
    onSuccess: () => { setError(null); setDone(`Moved ${quantity} to ${targets.find((t) => t.id === toStore)?.name}.`); setQuantity(""); setNote(""); refresh(storeId, toStore); },
    onError: (e) => { setDone(null); setError(describeError(e)); },
  });
  return (
    <Card title="Transfer to another location">
      {!targets.length ? <p className="text-sm text-muted">There is no other dark store or godown to transfer to.</p> : (
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Select label="To" value={toStore} onChange={(e) => setTo(e.target.value)}>
            {targets.map((t) => <option key={t.id} value={t.id}>{t.name} ({KIND_LABEL[t.kind]})</option>)}
          </Select>
          <Field label={`Quantity (${product.unit_label})`} value={quantity} onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))} inputMode="numeric" required />
          <Field label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
          {error ? <p className="text-sm text-danger">{error}</p> : done ? <p className="text-sm text-success">{done}</p> : null}
          <div><Button type="submit" loading={save.isPending}>Transfer</Button></div>
        </form>
      )}
    </Card>
  );
}

function CountForm({ storeId, product, current }: { storeId: string; product: ProductRow; current: number }) {
  const refresh = useRefresh();
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [canForce, setCanForce] = useState(false);
  const save = useMutation({
    mutationFn: (force: boolean) => {
      const qty = wholeNumber(counted, 0);
      if (qty === null) throw new Error("Enter a whole number, 0 or more");
      return admin.stock.count(storeId, product.id, qty, note.trim(), force);
    },
    onSuccess: (after) => { setError(null); setCanForce(false); setDone(after === current ? "Count matches the register." : `Register corrected by ${after > current ? "+" : "−"}${Math.abs(after - current)}. Stock is now ${after}.`); setCounted(""); setNote(""); refresh(storeId); },
    onError: (e) => { setDone(null); setCanForce(belowReserved(e)); setError(describeError(e)); },
  });
  return (
    <Card title="Physical count">
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(false); }}>
        <p className="text-sm text-muted">The register shows {current} {product.unit_label}. Enter what is on the shelf; the difference is recorded.</p>
        <Field label={`Counted (${product.unit_label})`} value={counted} onChange={(e) => setCounted(e.target.value.replace(/\D/g, ""))} inputMode="numeric" required />
        <Field label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Stock count" />
        {error ? <p className="text-sm text-danger">{error}</p> : done ? <p className="text-sm text-success">{done}</p> : null}
        {canForce ? <ForceButton loading={save.isPending} onClick={() => save.mutate(true)} /> : null}
        <div><Button type="submit" loading={save.isPending}>Save count</Button></div>
      </form>
    </Card>
  );
}

export default function StockRegisterPage() {
  const globalStore = useAuth((s) => s.storeId);
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const products = useQuery({ queryKey: qk.products, queryFn: admin.products.list });
  const locations = useMemo(() => (stores.data ?? []).filter((s) => s.kind !== "retailer"), [stores.data]);
  const [picked, setPicked] = useState("");
  const storeId = [picked, globalStore ?? ""].find((id) => locations.some((l) => l.id === id)) ?? locations[0]?.id ?? "";
  const [productId, setProductId] = useState("");
  const [search, setSearch] = useState("");
  const product = products.data?.find((p) => p.id === productId) ?? null;
  const inventory = useQuery({ queryKey: qk.inventory(storeId), queryFn: () => admin.inventory.forStore(storeId), enabled: !!storeId });
  const movements = useQuery({ queryKey: qk.stockMovements(storeId, productId || undefined), queryFn: () => admin.stock.movements(storeId, productId || undefined), enabled: !!storeId });
  const stock = inventory.data?.find((i) => i.product_id === productId);
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? (products.data ?? []).filter((p) => p.name.toLowerCase().includes(q)).slice(0, 20) : [];
  }, [products.data, search]);
  // What is stocked at the location, each with a button to change it (the forms need a product).
  const stocked = useMemo(() => {
    const byId = new Map((products.data ?? []).map((p) => [p.id, p]));
    const q = search.trim().toLowerCase();
    return (inventory.data ?? [])
      .map((i) => ({ ...i, product: byId.get(i.product_id) }))
      .filter((r) => r.product && (r.quantity > 0 || r.reserved > 0) && (!q || r.product.name.toLowerCase().includes(q)))
      .sort((a, b) => a.product!.name.localeCompare(b.product!.name));
  }, [inventory.data, products.data, search]);

  if (stores.isLoading || products.isLoading) return <Spinner />;
  if (!storeId) return <p className="text-muted">Create a dark store or godown first.</p>;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Stock register</h1>
        <p className="text-sm text-muted">Every change to stock at a dark store or godown is recorded here: goods received, sent out, transferred, sold and counted.</p>
      </div>

      <Card>
        <div className="grid gap-3 md:grid-cols-2">
          <Select label="Location" value={storeId} onChange={(e) => setPicked(e.target.value)}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({KIND_LABEL[l.kind]})</option>)}
          </Select>
          <div className="relative">
            <Field label="Product" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={product ? "Search for another product" : "Search products by name"} />
            {matches.length ? (
              <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-surface shadow-lg">
                {matches.map((p) => (
                  <li key={p.id}><button type="button" onClick={() => { setProductId(p.id); setSearch(""); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-primary-tint">{p.name} <span className="text-muted">· {p.unit_label}{p.is_active ? "" : " · inactive"}</span></button></li>
                ))}
              </ul>
            ) : search.trim() ? <p className="mt-1 text-xs text-muted">No products match.</p> : null}
          </div>
        </div>
        {product ? (
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg bg-surface-muted px-4 py-3 text-sm">
            <span><span className="font-semibold">{product.name}</span> <span className="text-muted">· {product.unit_label}</span></span>
            {inventory.isLoading ? <Spinner /> : (
              <>
                <span>Stock <b>{stock?.quantity ?? 0}</b></span>
                <span>Reserved <b>{stock?.reserved ?? 0}</b></span>
                <span>Available <b>{(stock?.quantity ?? 0) - (stock?.reserved ?? 0)}</b></span>
              </>
            )}
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setProductId("")}>Show all products</Button>
          </div>
        ) : null}
      </Card>

      {product ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <RecordForm key={`r-${storeId}-${product.id}`} storeId={storeId} product={product} />
          <TransferForm key={`t-${storeId}-${product.id}`} storeId={storeId} product={product} locations={locations} />
          <CountForm key={`c-${storeId}-${product.id}`} storeId={storeId} product={product} current={stock?.quantity ?? 0} />
        </div>
      ) : (
        <Card title={`In stock here (${stocked.length})`}>
          <p className="mb-3 text-sm text-muted">Click <b>Change stock</b> on a product to record goods in or out, a transfer or a physical count. For a product not stocked here yet, search for it above.</p>
          {inventory.isLoading ? <Spinner /> : !stocked.length ? <p className="text-sm text-muted">{search.trim() ? "Nothing stocked here matches." : "Nothing is stocked at this location yet. Search for a product above to record goods received."}</p> : (
            <Table head={["Product", "Stock", "Held for orders", "Available", ""]}>
              {stocked.slice(0, 200).map((r) => (
                <tr key={r.product_id}>
                  <td className="px-3 py-2"><span className="font-medium">{r.product!.name}</span><span className="block text-xs text-muted">{r.product!.unit_label}</span></td>
                  <td className="px-3 py-2">{r.quantity}</td>
                  <td className="px-3 py-2 text-muted">{r.reserved}</td>
                  <td className="px-3 py-2">{r.quantity - r.reserved}</td>
                  <td className="px-3 py-2 text-right"><Button size="sm" onClick={() => { setProductId(r.product_id); setSearch(""); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Change stock</Button></td>
                </tr>
              ))}
            </Table>
          )}
          {stocked.length > 200 ? <p className="mt-2 text-xs text-muted">Showing the first 200. Type in Product above to narrow the list.</p> : null}
        </Card>
      )}

      <div className="space-y-2">
        <h2 className="font-semibold">History{product ? ` · ${product.name}` : ""}</h2>
        {movements.isLoading ? <Spinner /> : (
          <Table head={["Date", "Product", "Kind", "Change", "Stock after", "Reference", "Note"]}>
            {(movements.data ?? []).map((m) => (
              <tr key={m.id}>
                <td className="whitespace-nowrap px-3 py-2 text-muted">{fmtDate(m.created_at)}</td>
                <td className="px-3 py-2">{m.products?.name ?? "—"}<span className="block text-xs text-muted">{m.products?.unit_label}</span></td>
                <td className="px-3 py-2"><Badge value={m.kind} label={KIND_TEXT[m.kind] ?? m.kind} /></td>
                <td className={`px-3 py-2 font-semibold ${m.quantity > 0 ? "text-success" : "text-danger"}`}>{m.quantity > 0 ? `+${m.quantity}` : `−${Math.abs(m.quantity)}`}</td>
                <td className="px-3 py-2">{m.quantity_after}</td>
                <td className="max-w-48 truncate px-3 py-2 text-muted" title={m.reference ?? undefined}>{m.reference ?? "—"}{m.unit_cost !== null ? <span className="block text-xs">₹{rupees(m.unit_cost)} each</span> : null}</td>
                <td className="px-3 py-2 text-muted">{m.note ?? "—"}</td>
              </tr>
            ))}
          </Table>
        )}
        {movements.data && !movements.data.length ? <p className="text-sm text-muted">Nothing recorded yet.</p> : null}
        {movements.data?.length === 200 ? <p className="text-xs text-muted">Showing the latest 200 entries.</p> : null}
      </div>
    </div>
  );
}
