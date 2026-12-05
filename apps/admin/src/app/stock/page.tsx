"use client";

import type { ProductRow, StoreRow } from "@ration/api";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { CountForm, RecordForm, StockHistory, useRefreshStock, wholeNumber } from "@/components/stock";
import { EmptyState, LinkButton, PageHead } from "@/components/page-head";
import { Button, Card, Field, Select, Spinner, Table } from "@/components/ui";
import { KIND_LABEL, admin, describeError, qk } from "@/lib/api";
import { describeTransferError } from "@/lib/transfers";
import { useAuth } from "@/stores/auth";

// transfer build (0172): a one-line transfer sheet. The units leave here now and are on the way (in no
// store's stock) until the receiving store's staff confirm them on Stock > Transfers.
function TransferForm({ storeId, product, locations }: { storeId: string; product: ProductRow; locations: StoreRow[] }) {
  const refresh = useRefreshStock();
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
    onSuccess: () => { setError(null); setDone(`Sent ${quantity} to ${targets.find((t) => t.id === toStore)?.name}. It is on the way until their staff confirm it.`); setQuantity(""); setNote(""); refresh(storeId, toStore); },
    onError: (e) => { setDone(null); setError(describeTransferError(e)); },
  });
  return (
    <Card title="Send to another location">
      {!targets.length ? <p className="text-sm text-muted">There is no other dark store or godown to send to.</p> : (
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <p className="text-xs text-muted">Goes on a transfer sheet: it leaves here now and nobody can order it until the receiving store confirms it. For many products on one trip, use <Link href="/stock/transfers" className="font-semibold text-primary-ink">Transfers</Link>.</p>
          <Select label="To" value={toStore} onChange={(e) => setTo(e.target.value)}>
            {targets.map((t) => <option key={t.id} value={t.id}>{t.name} ({KIND_LABEL[t.kind]})</option>)}
          </Select>
          <Field label={`Quantity (${product.unit_label})`} value={quantity} onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))} inputMode="numeric" required />
          <Field label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          {error ? <p className="text-sm text-danger-ink">{error}</p> : done ? <p className="text-sm text-mint-ink">{done} <Link href="/stock/transfers" className="font-semibold text-primary-ink">Transfers</Link></p> : null}
          <div><Button type="submit" loading={save.isPending}>Send</Button></div>
        </form>
      )}
    </Card>
  );
}

/** Where the item sits at this location (shown to pickers). */
function BinField({ storeId, productId, bin }: { storeId: string; productId: string; bin: string }) {
  const refresh = useRefreshStock();
  const [value, setValue] = useState(bin);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({ mutationFn: () => admin.stockChecks.setBin(storeId, productId, value), onSuccess: () => { setError(null); refresh(storeId); }, onError: (e) => setError(describeError(e)) });
  return (
    <span className="flex items-center gap-1">
      Rack
      <input value={value} onChange={(e) => setValue(e.target.value.toUpperCase())} onBlur={() => value !== bin && save.mutate()} maxLength={20} placeholder="e.g. A3-2" className="h-7 w-20 rounded border border-line px-1 font-mono text-xs" aria-label="Rack position" />
      {error ? <span className="text-xs text-danger-ink">{error}</span> : null}
    </span>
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
    // A barcode scanner types the code and Enter: an exact barcode or item ID match comes first.
    return q ? (products.data ?? []).filter((p) => p.barcode === q || (p.item_code ?? "").toLowerCase() === q || p.name.toLowerCase().includes(q) || (p.item_code ?? "").toLowerCase().includes(q))
      .sort((a, b) => Number(b.barcode === q) - Number(a.barcode === q)).slice(0, 20) : [];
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
  if (!storeId) return <EmptyState title="No dark store or godown yet" hint="Add one on the Stores page first; its stock is recorded here." />;

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main"]} title="Stock register" sub="Every change to stock at a dark store or godown is recorded here: goods received, sent out, transferred, sold and counted."
        actions={<LinkButton href="/stock/transfers" variant="secondary">Transfers</LinkButton>} />

      <Card>
        <div className="grid gap-3 md:grid-cols-2">
          <Select label="Location" value={storeId} onChange={(e) => setPicked(e.target.value)}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({KIND_LABEL[l.kind]})</option>)}
          </Select>
          <div className="relative">
            <Field label="Product" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={product ? "Search for another product" : "Name, item ID or scan a barcode"} onKeyDown={(e) => { if (e.key === "Enter" && matches.length === 1) { setProductId(matches[0].id); setSearch(""); } }} />
            {matches.length ? (
              <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-line bg-card shadow-lg">
                {matches.map((p) => (
                  <li key={p.id}><button type="button" onClick={() => { setProductId(p.id); setSearch(""); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-mint"><span className="mr-2 font-mono text-xs text-muted">{p.item_code}</span>{p.name} <span className="text-muted">· {p.unit_label}{p.is_active ? "" : " · inactive"}</span></button></li>
                ))}
              </ul>
            ) : search.trim() ? <p className="mt-1 text-xs text-muted">No products match.</p> : null}
          </div>
        </div>
        {product ? (
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg bg-sunken px-4 py-3 text-sm">
            <span><span className="font-bold">{product.name}</span> <span className="text-muted">· {product.unit_label}</span></span>
            {inventory.isLoading ? <Spinner /> : (
              <>
                <span>Stock <b>{stock?.quantity ?? 0}</b></span>
                <span>Reserved <b>{stock?.reserved ?? 0}</b></span>
                <span>Available <b>{(stock?.quantity ?? 0) - (stock?.reserved ?? 0)}</b></span>
                <BinField key={`${storeId}-${product.id}`} storeId={storeId} productId={product.id} bin={stock?.bin ?? ""} />
              </>
            )}
            <Button size="sm" variant="ghost" className="ml-auto font-bold text-primary-ink" onClick={() => setProductId("")}>Show all products</Button>
          </div>
        ) : null}
      </Card>

      {product ? (
        <div className="grid items-start gap-4 lg:grid-cols-3">
          <RecordForm key={`r-${storeId}-${product.id}`} storeId={storeId} product={product} reserved={stock?.reserved ?? 0} />
          <TransferForm key={`t-${storeId}-${product.id}`} storeId={storeId} product={product} locations={locations} />
          <CountForm key={`c-${storeId}-${product.id}`} storeId={storeId} product={product} current={stock?.quantity ?? 0} reserved={stock?.reserved ?? 0} />
        </div>
      ) : (
        <Card title={`In stock here (${stocked.length})`}>
          <p className="mb-3 text-sm text-muted">Click <b>Change stock</b> on a product to record goods in or out, send it to another location or a physical count. For a product not stocked here yet, search for it above.</p>
          {inventory.isLoading ? <Spinner /> : !stocked.length ? (search.trim() ? <EmptyState compact title="Nothing stocked here matches" hint="Pick it from the list under Product to record its first goods." /> : <EmptyState title="Nothing is stocked at this location yet" hint="Search for a product above to record goods received." />) : (
            <Table head={["Product", "Rack", "Stock", "Held for orders", "Available", ""]}>
              {stocked.slice(0, 200).map((r) => (
                <tr key={r.product_id}>
                  <td className="px-3 py-2"><span className="font-bold">{r.product!.name}</span><span className="block text-xs text-muted">{r.product!.item_code} · {r.product!.unit_label}</span></td>
                  <td className="px-3 py-2 font-mono text-xs">{r.bin ?? "—"}</td>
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

      <StockHistory title={`History${product ? ` · ${product.name}` : ""}`} movements={movements.data} loading={movements.isLoading} />
    </div>
  );
}
