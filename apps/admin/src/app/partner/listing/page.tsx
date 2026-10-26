"use client";

import type { CategoryRow, ListingRow, ProductRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { useListing } from "@/components/listing";
import { Badge, Button, Card, Checkbox, Field, Select, Spinner, Table, rupees, toPaise } from "@/components/ui";
import { admin, describeWorkError, partner, qk } from "@/lib/api";
import { useMyShops } from "@/lib/shop";

const GST_RATES = [0, 5, 12, 18, 28];

/** Stock and price as typed; price "" = the suggested price. Throws a readable error when invalid. */
const parseListing = (qty: string, price: string, mrp: number): { quantity: number; price: number | null } => {
  if (!/^\d+$/.test(qty.trim())) throw new Error("Enter the stock as a whole number, 0 or more");
  if (price.trim() === "") return { quantity: Number(qty), price: null };
  const paise = toPaise(price);
  if (!(paise > 0)) throw new Error("Enter a price in rupees, or leave it empty for the suggested price");
  if (paise > mrp) throw new Error(`The price cannot be above the MRP (₹${rupees(mrp)})`);
  return { quantity: Number(qty), price: paise };
};

/** MRP and selling price in rupees as typed; both needed, selling price not above MRP. */
const parsePrices = (mrp: string, price: string): { mrp: number; price: number } => {
  const m = toPaise(mrp);
  const p = toPaise(price);
  if (!(m > 0)) throw new Error("Enter the MRP in rupees");
  if (!(p > 0)) throw new Error("Enter your selling price in rupees");
  if (p > m) throw new Error("The selling price cannot be above the MRP");
  return { mrp: m, price: p };
};

/** The shop's own item: edit its details, or take it off the shop. */
function ItemEditor({ row, onDone }: { row: ListingRow; onDone: () => void }) {
  const p = row.products!;
  const [f, setF] = useState({ name: p.name, unit: p.unit_label, mrp: rupees(p.mrp), price: rupees(p.price), gst: String(Number(p.tax_rate)), description: p.description ?? "", active: p.is_active });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      if (!f.name.trim() || !f.unit.trim()) throw new Error("Enter the name and the unit (e.g. 1 kg)");
      const prices = parsePrices(f.mrp, f.price);
      return partner.updateItem(row.product_id, { name: f.name.trim(), unit_label: f.unit.trim(), ...prices, tax_rate: Number(f.gst), description: f.description.trim() }, f.active);
    },
    onSuccess: () => { setError(null); onDone(); },
    onError: (e) => setError(describeWorkError(e)),
  });
  return (
    <tr className="bg-surface-muted/50">
      <td colSpan={8} className="px-3 py-3">
        <div className="grid gap-3 md:grid-cols-4">
          <Field label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Field label="Unit" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="1 kg, 500 ml, 12 pcs" />
          <Field label="MRP (₹)" value={f.mrp} onChange={(e) => setF({ ...f, mrp: e.target.value })} inputMode="decimal" />
          <Field label="Selling price (₹)" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} inputMode="decimal" />
          <Select label="GST" value={f.gst} onChange={(e) => setF({ ...f, gst: e.target.value })}>
            {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
          </Select>
          <div className="md:col-span-2"><Field label="Description (optional)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
          <div className="flex items-end"><Checkbox label="On sale" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /></div>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save item</Button>
          <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
          {error ? <span className="text-xs text-danger">{error}</span> : null}
        </div>
      </td>
    </tr>
  );
}

/** One product in the shop: offered or not, its price and (for shops that keep stock here) its stock. */
function ListingLine({ storeId, row, keepsStock, onSaved }: { storeId: string; row: ListingRow; keepsStock: boolean; onSaved: () => void }) {
  const p = row.products;
  const own = p?.owner_store_id === storeId;
  const [qty, setQty] = useState(String(row.quantity));
  const [price, setPrice] = useState(row.price_override === null ? "" : rupees(row.price_override));
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (listed: boolean) => {
      const v = parseListing(qty, price, p?.mrp ?? 0);
      return partner.setListing(storeId, row.product_id, v.quantity, v.price, listed);
    },
    onSuccess: () => { setError(null); onSaved(); },
    onError: (e) => setError(describeWorkError(e)),
  });
  const dirty = qty !== String(row.quantity) || (price.trim() === "" ? row.price_override !== null : toPaise(price) !== row.price_override);
  const available = row.quantity - row.reserved;
  const offered = row.listed && p?.is_active !== false;
  return (
    <>
      <tr className={!offered ? "opacity-60" : keepsStock && available <= 0 ? "bg-danger-tint/40" : ""}>
        <td className="px-3 py-2">
          <span className="font-medium">{p?.name}</span>
          <span className="block text-xs text-muted">{p?.unit_label}</span>
          {own ? <span className="mt-0.5 block"><Badge value="approved" label={p?.admin_hidden ? "Your item · hidden by RATION" : "Your item"} /></span> : null}
        </td>
        <td className="px-3 py-2"><Checkbox label="Offered" checked={row.listed} disabled={save.isPending} onChange={(e) => save.mutate(e.target.checked)} /></td>
        <td className="px-3 py-2 text-muted">₹{rupees(p?.mrp)}</td>
        <td className="px-3 py-2 text-muted">{own ? "—" : `₹${rupees(p?.price)}`}</td>
        <td className="px-3 py-2">{own ? <span className="text-muted">₹{rupees(p?.price)}</span> : <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder={rupees(p?.price)} className="h-8 w-24 rounded border border-border px-2 text-sm" inputMode="decimal" aria-label={`Your price for ${p?.name}`} />}</td>
        <td className="px-3 py-2"><input value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} className="h-8 w-20 rounded border border-border px-2 text-sm" inputMode="numeric" aria-label={`Stock of ${p?.name}`} /></td>
        <td className="px-3 py-2 text-muted">{keepsStock ? row.reserved : "—"}</td>
        <td className="px-3 py-2 whitespace-nowrap">
          <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(row.listed)}>Save</Button>
          {own ? <Button size="sm" variant="ghost" className="ml-1" onClick={() => setEditing(!editing)}>Edit item</Button> : null}
          {error ? <span className="ml-2 text-xs text-danger">{error}</span> : null}
        </td>
      </tr>
      {editing ? <ItemEditor row={row} onDone={() => { setEditing(false); onSaved(); }} /> : null}
    </>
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
    // RATION's catalogue only: other shops' own items are theirs.
    return q ? (products.data ?? []).filter((p) => p.is_active && !p.owner_store_id && !listed.has(p.id) && p.name.toLowerCase().includes(q)).slice(0, 20) : [];
  }, [products.data, search, listed]);
  const add = useMutation({
    mutationFn: () => {
      if (!product) throw new Error("Choose a product");
      const v = parseListing(qty || "0", price, product.mrp);
      return partner.setListing(storeId, product.id, v.quantity, v.price);
    },
    onSuccess: () => { setDone(`${product?.name} added to your shop.`); setError(null); setProduct(null); setQty(""); setPrice(""); onSaved(); },
    onError: (e) => { setDone(null); setError(describeWorkError(e)); },
  });
  return (
    <Card title="Add a product from the RATION catalogue">
      <div className="grid gap-3 md:grid-cols-[2fr_1fr_1fr_auto] md:items-end">
        <div className="relative">
          <Field label="Product" value={product && !search ? product.name : search} onChange={(e) => { setSearch(e.target.value); setProduct(null); setDone(null); }} placeholder={products.isLoading ? "Loading the catalogue…" : "Search the RATION catalogue by name"} />
          {matches.length ? (
            <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-surface shadow-lg">
              {matches.map((p) => (
                <li key={p.id}><button type="button" onClick={() => { setProduct(p); setSearch(""); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-primary-tint">{p.name} <span className="text-muted">· {p.unit_label} · MRP ₹{rupees(p.mrp)}</span></button></li>
              ))}
            </ul>
          ) : search.trim() && !products.isLoading ? <p className="mt-1 text-xs text-muted">No products match, or they are already in your shop. Not in the catalogue? Add it as your own item below.</p> : null}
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

/** "Fruits & Vegetables › Fresh Vegetables" for every shelf (a category with no children). */
const shelfOptions = (categories: CategoryRow[]) => {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const parents = new Set(categories.map((c) => c.parent_id).filter(Boolean));
  const path = (c: CategoryRow): string => (c.parent_id && byId.get(c.parent_id) ? `${path(byId.get(c.parent_id)!)} › ${c.name}` : c.name);
  return categories.filter((c) => c.is_active && !parents.has(c.id)).map((c) => ({ id: c.id, label: path(c) })).sort((a, b) => a.label.localeCompare(b.label));
};

/** The shop's own item: not in the RATION catalogue, sold only in this shop, live at once. */
function AddOwnItem({ storeId, keepsStock, onSaved }: { storeId: string; keepsStock: boolean; onSaved: () => void }) {
  const categories = useQuery({ queryKey: qk.categories, queryFn: admin.categories.list, staleTime: 10 * 60_000 });
  const shelves = useMemo(() => shelfOptions(categories.data ?? []), [categories.data]);
  const empty = { name: "", unit: "", shelf: "", mrp: "", price: "", gst: "0", qty: "", description: "" };
  const [f, setF] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => {
      if (!f.name.trim() || !f.unit.trim()) throw new Error("Enter the name and the unit (e.g. 1 kg)");
      if (!f.shelf) throw new Error("Choose the shelf it belongs on");
      const prices = parsePrices(f.mrp, f.price);
      return partner.addItem(storeId, { name: f.name.trim(), unit_label: f.unit.trim(), category_id: f.shelf, ...prices, tax_rate: Number(f.gst), quantity: Number(f.qty || 0), description: f.description.trim() });
    },
    onSuccess: () => { setDone(`${f.name.trim()} is now on sale in your shop.`); setError(null); setF(empty); onSaved(); },
    onError: (e) => { setDone(null); setError(describeWorkError(e)); },
  });
  return (
    <Card title="Add your own item">
      <p className="mb-3 text-sm text-muted">For products that are not in the RATION catalogue. Your own items are sold only in your shop and go on sale straight away.</p>
      <div className="grid gap-3 md:grid-cols-4">
        <Field label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Fresh paneer" />
        <Field label="Unit" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="1 kg, 500 ml, 12 pcs" />
        <div className="md:col-span-2">
          <Select label="Shelf" value={f.shelf} onChange={(e) => setF({ ...f, shelf: e.target.value })}>
            <option value="">{categories.isLoading ? "Loading…" : "Choose the shelf…"}</option>
            {shelves.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
        </div>
        <Field label="MRP (₹)" value={f.mrp} onChange={(e) => setF({ ...f, mrp: e.target.value })} inputMode="decimal" />
        <Field label="Selling price (₹)" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} inputMode="decimal" />
        <Select label="GST" value={f.gst} onChange={(e) => setF({ ...f, gst: e.target.value })}>
          {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
        </Select>
        {keepsStock ? <Field label="Opening stock" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/\D/g, "") })} inputMode="numeric" placeholder="0" /> : <div />}
        <div className="md:col-span-4"><Field label="Description (optional)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
      </div>
      <div className="mt-3"><Button loading={add.isPending} onClick={() => add.mutate()}>Add item</Button></div>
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
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.listing(storeId) });
    void qc.invalidateQueries({ queryKey: qk.products });
  };
  const listed = useMemo(() => new Set((listing.data ?? []).map((r) => r.product_id)), [listing.data]);
  const rows = useMemo(
    () => (listing.data ?? []).filter((r) => r.products && r.products.name.toLowerCase().includes(filter.trim().toLowerCase())).sort((a, b) => (a.products?.name ?? "").localeCompare(b.products?.name ?? "")),
    [listing.data, filter],
  );

  if (!shop || listing.isLoading) return <Spinner />;
  const keepsStock = shop.order_mode === "auto";
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Listing</h1>
        <p className="text-sm text-muted">
          What {shop.name} sells on RATION B2B. Your price can be anything up to the MRP; leave it empty to use the suggested price. Untick <b>Offered</b> to take a product off your shop.
        </p>
        <p className="mt-1 text-sm">
          {keepsStock
            ? "Your shop keeps its stock up to date here: customers see only what is in stock, and orders for in-stock items are accepted at once."
            : `You check every order: customers see your offered products without quantities, and you confirm each order within ${Math.round(shop.confirm_minutes / 60 * 10) / 10} hours. Keeping stock here is optional.`}
        </p>
      </div>
      <AddProduct storeId={storeId} listed={listed} onSaved={refresh} />
      <AddOwnItem storeId={storeId} keepsStock={keepsStock} onSaved={refresh} />
      <div className="flex items-center gap-3">
        <h2 className="font-semibold">Your products ({listing.data?.length ?? 0})</h2>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter products" className="ml-auto h-9 rounded-lg border border-border bg-surface px-3 text-sm" />
      </div>
      {listing.error ? <p className="text-sm text-danger">{describeWorkError(listing.error)}</p> : null}
      <Table head={["Product", "", "MRP", "Suggested", "Your price (₹)", keepsStock ? "Stock" : "Stock (optional)", "Held for orders", ""]}>
        {rows.map((r) => <ListingLine key={`${r.product_id}-${r.quantity}-${r.price_override}-${r.listed}-${r.products?.price}`} storeId={storeId} row={r} keepsStock={keepsStock} onSaved={refresh} />)}
      </Table>
      {listing.data && !rows.length ? <p className="text-sm text-muted">{filter ? "No products match." : "Nothing in your shop yet. Add your first product above."}</p> : null}
    </div>
  );
}
