"use client";

import type { ListingRow, ProductRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { useListing } from "@/components/listing";
import { Button, Card, Field, Spinner, Table, rupees, toPaise } from "@/components/ui";
import { admin, describeWorkError, partner, qk } from "@/lib/api";
import { useMyShops } from "@/lib/shop";

/** Stock and price as typed; price "" = the suggested price. Throws a readable error when invalid. */
const parseListing = (qty: string, price: string, mrp: number): { quantity: number; price: number | null } => {
  if (!/^\d+$/.test(qty.trim())) throw new Error("Enter the stock as a whole number, 0 or more");
  if (price.trim() === "") return { quantity: Number(qty), price: null };
  const paise = toPaise(price);
  if (!(paise > 0)) throw new Error("Enter a price in rupees, or leave it empty for the suggested price");
  if (paise > mrp) throw new Error(`The price cannot be above the MRP (₹${rupees(mrp)})`);
  return { quantity: Number(qty), price: paise };
};

/** One listed product, edited in place like an inventory row. */
function ListingLine({ storeId, row, onSaved }: { storeId: string; row: ListingRow; onSaved: () => void }) {
  const p = row.products;
  const [qty, setQty] = useState(String(row.quantity));
  const [price, setPrice] = useState(row.price_override === null ? "" : rupees(row.price_override));
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const v = parseListing(qty, price, p?.mrp ?? 0);
      return partner.setListing(storeId, row.product_id, v.quantity, v.price);
    },
    onSuccess: () => { setError(null); onSaved(); },
    onError: (e) => setError(describeWorkError(e)),
  });
  const dirty = qty !== String(row.quantity) || (price.trim() === "" ? row.price_override !== null : toPaise(price) !== row.price_override);
  const available = row.quantity - row.reserved;
  return (
    <tr className={available <= 0 ? "bg-danger-tint/40" : ""}>
      <td className="px-3 py-2"><span className="font-medium">{p?.name}</span><span className="block text-xs text-muted">{p?.unit_label}</span></td>
      <td className="px-3 py-2 text-muted">₹{rupees(p?.mrp)}</td>
      <td className="px-3 py-2 text-muted">₹{rupees(p?.price)}</td>
      <td className="px-3 py-2"><input value={price} onChange={(e) => setPrice(e.target.value)} placeholder={rupees(p?.price)} className="h-8 w-24 rounded border border-border px-2 text-sm" inputMode="decimal" aria-label={`Your price for ${p?.name}`} /></td>
      <td className="px-3 py-2"><input value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} className="h-8 w-20 rounded border border-border px-2 text-sm" inputMode="numeric" aria-label={`Stock of ${p?.name}`} /></td>
      <td className="px-3 py-2 text-muted">{row.reserved}</td>
      <td className="px-3 py-2"><Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>{error ? <span className="ml-2 text-xs text-danger">{error}</span> : null}</td>
    </tr>
  );
}

/** Add a catalogue product to the shop's listing with its stock and price. */
function AddProduct({ storeId, listed, onSaved }: { storeId: string; listed: Set<string>; onSaved: () => void }) {
  const products = useQuery({ queryKey: qk.products, queryFn: admin.products.list });
  const [search, setSearch] = useState("");
  const [product, setProduct] = useState<ProductRow | null>(null);
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? (products.data ?? []).filter((p) => p.is_active && !listed.has(p.id) && p.name.toLowerCase().includes(q)).slice(0, 20) : [];
  }, [products.data, search, listed]);
  const add = useMutation({
    mutationFn: () => {
      if (!product) throw new Error("Choose a product");
      const v = parseListing(qty, price, product.mrp);
      return partner.setListing(storeId, product.id, v.quantity, v.price);
    },
    onSuccess: () => { setDone(`${product?.name} added to your listing.`); setError(null); setProduct(null); setQty(""); setPrice(""); onSaved(); },
    onError: (e) => { setDone(null); setError(describeWorkError(e)); },
  });
  return (
    <Card title="Add a product">
      <div className="grid gap-3 md:grid-cols-[2fr_1fr_1fr_auto] md:items-end">
        <div className="relative">
          <Field label="Product" value={product && !search ? product.name : search} onChange={(e) => { setSearch(e.target.value); setProduct(null); setDone(null); }} placeholder={products.isLoading ? "Loading the catalogue…" : "Search the RATION catalogue by name"} />
          {matches.length ? (
            <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-surface shadow-lg">
              {matches.map((p) => (
                <li key={p.id}><button type="button" onClick={() => { setProduct(p); setSearch(""); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-primary-tint">{p.name} <span className="text-muted">· {p.unit_label} · MRP ₹{rupees(p.mrp)}</span></button></li>
              ))}
            </ul>
          ) : search.trim() && !products.isLoading ? <p className="mt-1 text-xs text-muted">No products match, or they are already listed.</p> : null}
        </div>
        <Field label="Stock" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="0" />
        <Field label="Your price (₹)" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder={product ? rupees(product.price) : "suggested"} />
        <Button disabled={!product} loading={add.isPending} onClick={() => add.mutate()}>Add</Button>
      </div>
      {product ? <p className="mt-2 text-xs text-muted">MRP ₹{rupees(product.mrp)} · suggested price ₹{rupees(product.price)}. Leave your price empty to sell at the suggested price.</p> : null}
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : done ? <p className="mt-2 text-sm text-success">{done}</p> : null}
    </Card>
  );
}

export default function PartnerListingPage() {
  const qc = useQueryClient();
  const { shop } = useMyShops();
  const storeId = shop?.id ?? "";
  const listing = useListing(storeId);
  const [filter, setFilter] = useState("");
  const refresh = () => void qc.invalidateQueries({ queryKey: qk.listing(storeId) });
  const listed = useMemo(() => new Set((listing.data ?? []).map((r) => r.product_id)), [listing.data]);
  const rows = useMemo(
    () => (listing.data ?? []).filter((r) => r.products && r.products.name.toLowerCase().includes(filter.trim().toLowerCase())).sort((a, b) => (a.products?.name ?? "").localeCompare(b.products?.name ?? "")),
    [listing.data, filter],
  );

  if (!shop || listing.isLoading) return <Spinner />;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Listing</h1>
        <p className="text-sm text-muted">What {shop.name} sells on RATION B2B. Keep stock up to date so customers can only order what you have. Your price can be anything up to the MRP; leave it empty to use the suggested price.</p>
      </div>
      <AddProduct storeId={storeId} listed={listed} onSaved={refresh} />
      <div className="flex items-center gap-3">
        <h2 className="font-semibold">Your products ({listing.data?.length ?? 0})</h2>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter products" className="ml-auto h-9 rounded-lg border border-border bg-surface px-3 text-sm" />
      </div>
      {listing.error ? <p className="text-sm text-danger">{describeWorkError(listing.error)}</p> : null}
      <Table head={["Product", "MRP", "Suggested", "Your price (₹)", "Stock", "Held for orders", ""]}>
        {rows.map((r) => <ListingLine key={`${r.product_id}-${r.quantity}-${r.price_override}`} storeId={storeId} row={r} onSaved={refresh} />)}
      </Table>
      {listing.data && !rows.length ? <p className="text-sm text-muted">{filter ? "No listed products match." : "Nothing listed yet. Add your first product above."}</p> : null}
    </div>
  );
}
