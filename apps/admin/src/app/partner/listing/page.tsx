"use client";

import type { BulkAction, CategoryRow, ListingImportRow, ListingRow, ProductRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";

import { useListing } from "@/components/listing";
import { Badge, Button, Card, Checkbox, Field, Select, Spinner, rupees, toPaise } from "@/components/ui";
import { admin, describeWorkError, partner, qk } from "@/lib/api";
import { downloadCsv, parseCsv } from "@/lib/csv";
import { useMyShops } from "@/lib/shop";
import { isAdmin, useAuth } from "@/stores/auth";

const GST_RATES = [0, 5, 12, 18, 28];

/** Stock and price as typed; price "" = RATION's price. Throws a readable error when invalid. */
const parseListing = (qty: string, price: string, mrp: number): { quantity: number; price: number | null } => {
  if (!/^\d+$/.test(qty.trim())) throw new Error("Enter the stock as a whole number, 0 or more");
  if (price.trim() === "") return { quantity: Number(qty), price: null };
  const paise = toPaise(price);
  if (!(paise > 0)) throw new Error("Enter a price in rupees, or leave it empty for RATION's price");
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
      <td colSpan={9} className="px-3 py-3">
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

/** One product in the shop: picked for bulk edits, offered or not, its price and its stock. */
function ListingLine({ storeId, row, keepsStock, selected, onSelect, adminUser, onSaved }: { storeId: string; row: ListingRow; keepsStock: boolean; selected: boolean; onSelect: (on: boolean) => void; adminUser: boolean; onSaved: () => void }) {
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
  const hide = useMutation({
    mutationFn: () => admin.retailers.hideShopItem(row.product_id, !p?.admin_hidden),
    onSuccess: onSaved,
    onError: (e) => setError(describeWorkError(e)),
  });
  const dirty = qty !== String(row.quantity) || (price.trim() === "" ? row.price_override !== null : toPaise(price) !== row.price_override);
  const available = row.quantity - row.reserved;
  const offered = row.listed && p?.is_active !== false;
  return (
    <>
      <tr className={selected ? "bg-primary-tint/60" : !offered ? "opacity-60" : keepsStock && available <= 0 ? "bg-danger-tint/40" : ""}>
        <td className="px-3 py-2"><input type="checkbox" className="h-4 w-4 accent-primary" checked={selected} onChange={(e) => onSelect(e.target.checked)} aria-label={`Select ${p?.name}`} /></td>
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
        <td className="whitespace-nowrap px-3 py-2">
          <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(row.listed)}>Save</Button>
          {own ? <Button size="sm" variant="ghost" className="ml-1" onClick={() => setEditing(!editing)}>Edit item</Button> : null}
          {own && adminUser ? <Button size="sm" variant="ghost" className="ml-1" loading={hide.isPending} onClick={() => hide.mutate()}>{p?.admin_hidden ? "Show (admin)" : "Hide (admin)"}</Button> : null}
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
        <Field label="Your price (₹)" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder={product ? rupees(product.price) : "RATION price"} />
        <Button disabled={!product} loading={add.isPending} onClick={() => add.mutate()}>Add</Button>
      </div>
      {product ? <p className="mt-2 text-xs text-muted">MRP ₹{rupees(product.mrp)} · RATION price ₹{rupees(product.price)}. Leave your price empty to sell at RATION&apos;s price.</p> : null}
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

type Show = "all" | "offered" | "not_offered" | "out" | "own_price" | "ration_price" | "own_items";
const SHOW_LABEL: Record<Show, string> = {
  all: "All",
  offered: "Offered",
  not_offered: "Not offered",
  out: "Offered, out of stock",
  own_price: "Your price",
  ration_price: "RATION price",
  own_items: "Your own items",
};
const PAGE_SIZES = [50, 100, 200];

const yes = (v: string) => /^(yes|y|true|1)$/i.test(v.trim());
const no = (v: string) => /^(no|n|false|0)$/i.test(v.trim());
const IMPORT_ERROR: Record<string, string> = {
  UNKNOWN_PRODUCT: "product not found (keep the product_id column as downloaded)",
  PRICE_ABOVE_MRP: "price above the MRP",
  INVALID_QUANTITY: "stock must be a whole number, 0 or more",
};

/** Select many products and change them together. */
function BulkBar({ storeId, ids, keepsStock, onDone, onClear }: { storeId: string; ids: string[]; keepsStock: boolean; onDone: (message: string) => void; onClear: () => void }) {
  const [priceMode, setPriceMode] = useState<"price_off_mrp" | "price_vs_ration" | "price_ration">("price_off_mrp");
  const [percent, setPercent] = useState("");
  const [stock, setStock] = useState("");
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: ({ action, value }: { action: BulkAction; value?: number }) => partner.bulkUpdate(storeId, ids, action, value),
    onSuccess: (r, { action }) => {
      setError(null);
      const why = action === "remove" ? " (open orders hold them)" : action.startsWith("price") ? " (your own items have no RATION price)" : "";
      onDone(`${r.changed} product${r.changed === 1 ? "" : "s"} ${action === "remove" ? "removed" : "updated"}${r.skipped ? `; ${r.skipped} left as they were${why}` : ""}.`);
    },
    onError: (e) => setError(describeWorkError(e)),
  });
  const applyPrice = () => {
    if (priceMode === "price_ration") return run.mutate({ action: "price_ration" });
    const v = Number(percent.trim());
    if (percent.trim() === "" || Number.isNaN(v)) return setError("Enter a percentage");
    if (priceMode === "price_off_mrp" && (v < 0 || v >= 100)) return setError("Enter a discount from 0 to 99 %");
    if (priceMode === "price_vs_ration" && (v <= -100 || v > 1000)) return setError("Enter a percentage above -100");
    run.mutate({ action: priceMode, value: v });
  };
  const n = ids.length;
  return (
    <div className="sticky top-0 z-20 space-y-2 rounded-card border border-primary bg-primary-tint p-3 text-sm shadow">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{n} selected</span>
        <button type="button" className="text-xs text-primary underline" onClick={onClear}>Clear</button>
        <span className="mx-1 h-5 w-px bg-border" />
        <Button size="sm" variant="secondary" loading={run.isPending && run.variables?.action === "offer"} onClick={() => run.mutate({ action: "offer" })}>Offer</Button>
        <Button size="sm" variant="secondary" loading={run.isPending && run.variables?.action === "stop"} onClick={() => run.mutate({ action: "stop" })}>Stop offering</Button>
        <Button size="sm" variant="danger" loading={run.isPending && run.variables?.action === "remove"} onClick={() => confirm(`Remove ${n} product${n === 1 ? "" : "s"} from your shop? Their stock here is written off and they disappear from your listing. You can add catalogue products back later.`) && run.mutate({ action: "remove" })}>Remove from shop</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">Price</span>
        <select value={priceMode} onChange={(e) => setPriceMode(e.target.value as typeof priceMode)} className="h-8 rounded border border-border bg-surface px-2">
          <option value="price_off_mrp">% below MRP</option>
          <option value="price_vs_ration">% above RATION price (minus for below)</option>
          <option value="price_ration">Back to RATION price</option>
        </select>
        {priceMode !== "price_ration" ? <input value={percent} onChange={(e) => setPercent(e.target.value.replace(/[^\d.-]/g, ""))} placeholder="%" className="h-8 w-20 rounded border border-border bg-surface px-2" inputMode="decimal" aria-label="Percentage" /> : null}
        <Button size="sm" loading={run.isPending && run.variables?.action.startsWith("price")} onClick={applyPrice}>Apply price</Button>
        <span className="mx-1 h-5 w-px bg-border" />
        <span className="text-muted">Stock</span>
        <input value={stock} onChange={(e) => setStock(e.target.value.replace(/\D/g, ""))} placeholder={keepsStock ? "e.g. 20" : "optional"} className="h-8 w-20 rounded border border-border bg-surface px-2" inputMode="numeric" aria-label="Stock for every selected product" />
        <Button size="sm" loading={run.isPending && run.variables?.action === "stock"} onClick={() => (stock.trim() === "" ? setError("Enter the stock") : run.mutate({ action: "stock", value: Number(stock) }))}>Set stock</Button>
      </div>
      <p className="text-xs text-muted">Prices are rounded to whole rupees and never go above the MRP.</p>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </div>
  );
}

export default function PartnerListingPage() {
  const qc = useQueryClient();
  const { shop } = useMyShops();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const storeId = shop?.id ?? "";
  const listing = useListing(storeId);
  const products = useQuery({ queryKey: qk.products, queryFn: admin.products.list });
  const categories = useQuery({ queryKey: qk.categories, queryFn: admin.categories.list, staleTime: 10 * 60_000 });
  const [search, setSearch] = useState("");
  const [dept, setDept] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<"" | "catalogue" | "own">("");
  const [message, setMessage] = useState<{ text: string; errors?: string[]; tone: "success" | "danger" } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.listing(storeId) });
    void qc.invalidateQueries({ queryKey: qk.products });
    void qc.invalidateQueries({ queryKey: qk.stockMovements(storeId) });
  };

  // Department (top-level category) of every shelf, for the filter and the spreadsheet.
  const deptOf = useMemo(() => {
    const byId = new Map((categories.data ?? []).map((c) => [c.id, c]));
    const root = (id: string): CategoryRow | undefined => {
      let c = byId.get(id);
      for (let i = 0; c?.parent_id && i < 10; i++) c = byId.get(c.parent_id) ?? c;
      return c;
    };
    return (id: string | undefined) => (id ? root(id) : undefined);
  }, [categories.data]);
  const all = useMemo(() => (listing.data ?? []).filter((r) => r.products).sort((a, b) => a.products!.name.localeCompare(b.products!.name)), [listing.data]);
  const departments = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of all) {
      const d = deptOf(r.products!.category_id);
      if (d) seen.set(d.id, d.name);
    }
    return [...seen].sort((a, b) => a[1].localeCompare(b[1]));
  }, [all, deptOf]);
  const keepsStock = shop?.order_mode === "auto";
  const matches = (r: ListingRow, s: Show) => {
    const p = r.products!;
    const own = p.owner_store_id === storeId;
    switch (s) {
      case "offered": return r.listed && p.is_active;
      case "not_offered": return !r.listed || !p.is_active;
      case "out": return r.listed && p.is_active && r.quantity - r.reserved <= 0;
      case "own_price": return !own && r.price_override !== null;
      case "ration_price": return !own && r.price_override === null;
      case "own_items": return own;
      default: return true;
    }
  };
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((r) => (!q || r.products!.name.toLowerCase().includes(q)) && (!dept || deptOf(r.products!.category_id)?.id === dept) && matches(r, show));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, search, dept, show, deptOf, storeId]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const pageRows = filtered.slice(current * pageSize, (current + 1) * pageSize);
  const listed = useMemo(() => new Set(all.map((r) => r.product_id)), [all]);
  const missing = useMemo(() => (products.data ?? []).filter((p) => p.is_active && !p.owner_store_id && !listed.has(p.id)).length, [products.data, listed]);
  const selectedIds = [...selected].filter((id) => listed.has(id));
  const pageAllSelected = pageRows.length > 0 && pageRows.every((r) => selected.has(r.product_id));
  const resetView = () => { setPage(0); };

  const fill = useMutation({
    mutationFn: () => partner.fillCatalogue(storeId),
    onSuccess: (n) => { setMessage({ text: `${n} RATION product${n === 1 ? "" : "s"} added, offered at RATION's price. Remove what you do not sell.`, tone: "success" }); refresh(); },
    onError: (e) => setMessage({ text: describeWorkError(e), tone: "danger" }),
  });
  const download = () => {
    downloadCsv(`${shop?.code ?? "shop"}-listing.csv`, [
      ["product_id", "name", "unit", "department", "mrp", "ration_price", "your_price", "stock", "held_for_orders", "offered", "own_item"],
      ...all.map((r) => {
        const p = r.products!;
        const own = p.owner_store_id === storeId;
        return [r.product_id, p.name, p.unit_label, deptOf(p.category_id)?.name ?? "", rupees(p.mrp), own ? "" : rupees(p.price), own ? rupees(p.price) : r.price_override === null ? "" : rupees(r.price_override), r.quantity, r.reserved, r.listed ? "yes" : "no", own ? "yes" : "no"];
      }),
    ]);
  };
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const table = parseCsv(await file.text());
      const head = (table[0] ?? []).map((h) => h.trim().toLowerCase());
      const col = (name: string) => head.indexOf(name);
      if (col("product_id") < 0) throw new Error("The file needs a product_id column. Download the listing first, edit it, and upload it back.");
      const local: string[] = [];
      const rows: ListingImportRow[] = [];
      table.slice(1).forEach((cells, i) => {
        const line = i + 2;
        const get = (name: string) => (col(name) >= 0 ? (cells[col(name)] ?? "").trim() : "");
        const id = get("product_id");
        const priceText = get("your_price").replace(/[₹,\s]/g, "");
        const stockText = get("stock");
        const offeredText = get("offered");
        if (!/^[0-9a-f-]{36}$/i.test(id)) return void local.push(`Line ${line}: product_id missing or changed`);
        if (priceText && !(Number(priceText) > 0)) return void local.push(`Line ${line}: your_price must be a number in rupees, or empty for RATION's price`);
        if (stockText && !/^\d+$/.test(stockText)) return void local.push(`Line ${line}: stock must be a whole number`);
        if (offeredText && !yes(offeredText) && !no(offeredText)) return void local.push(`Line ${line}: offered must be yes or no`);
        rows.push({ line, product_id: id, price: priceText ? toPaise(priceText) : null, stock: stockText ? Number(stockText) : null, offered: offeredText ? yes(offeredText) : null });
      });
      if (!rows.length) return { added: 0, updated: 0, errors: local };
      const r = await partner.importListing(storeId, rows);
      return { added: r.added, updated: r.updated, errors: [...local, ...r.errors.map((e) => `Line ${e.line}: ${IMPORT_ERROR[e.error] ?? "could not be read; check the row"}`)] };
    },
    onSuccess: (r) => {
      setMessage({ text: `Uploaded: ${r.updated} updated, ${r.added} added${r.errors.length ? `, ${r.errors.length} row${r.errors.length === 1 ? "" : "s"} skipped` : ""}.`, errors: r.errors, tone: r.errors.length ? "danger" : "success" });
      refresh();
    },
    onError: (e) => setMessage({ text: describeWorkError(e), tone: "danger" }),
  });

  if (!shop || listing.isLoading) return <Spinner />;
  const countOf = (s: Show) => all.filter((r) => matches(r, s)).length;
  const shows: Show[] = keepsStock ? ["all", "offered", "not_offered", "out", "own_price", "ration_price", "own_items"] : ["all", "offered", "not_offered", "own_price", "ration_price", "own_items"];
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Listing</h1>
        <p className="text-sm text-muted">
          What {shop.name} sells on RATION B2B. It starts with the RATION catalogue at RATION&apos;s prices: remove what you do not sell, stop offering what you are out of
          for now, and set your own prices (up to the MRP). Tick products to change many at once.
        </p>
        <p className="mt-1 text-sm">
          {keepsStock
            ? "Your shop keeps its stock up to date here: customers see only what is in stock, and orders for in-stock items are accepted at once."
            : `You check every order: customers see your offered products without quantities, and you confirm each order within ${Math.round((shop.confirm_minutes / 60) * 10) / 10} hours. Keeping stock here is optional.`}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={adding === "catalogue" ? "primary" : "secondary"} onClick={() => setAdding(adding === "catalogue" ? "" : "catalogue")}>+ Add a RATION product</Button>
        <Button size="sm" variant={adding === "own" ? "primary" : "secondary"} onClick={() => setAdding(adding === "own" ? "" : "own")}>+ Add your own item</Button>
        {missing > 0 ? (
          <Button size="sm" variant="secondary" loading={fill.isPending} onClick={() => confirm(`Add the ${missing} RATION catalogue product${missing === 1 ? "" : "s"} you do not have (including any you removed)? They are offered at RATION's price with no stock.`) && fill.mutate()}>
            + Add all {missing} RATION products you don&apos;t have
          </Button>
        ) : null}
        <span className="ml-auto" />
        <Button size="sm" variant="secondary" onClick={download}>Download spreadsheet (CSV)</Button>
        <Button size="sm" variant="secondary" loading={upload.isPending} onClick={() => fileRef.current?.click()}>Upload spreadsheet</Button>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload.mutate(f); }} />
      </div>
      <p className="-mt-2 text-xs text-muted">Spreadsheet: download, change your_price (empty = RATION&apos;s price), stock and offered (yes/no) in Excel or Google Sheets, save as CSV and upload it back. Keep the product_id column.</p>

      {adding === "catalogue" ? <AddProduct storeId={storeId} listed={listed} onSaved={refresh} /> : null}
      {adding === "own" ? <AddOwnItem storeId={storeId} keepsStock={keepsStock} onSaved={refresh} /> : null}

      {message ? (
        <div className={`rounded-card border p-3 text-sm ${message.tone === "success" ? "border-success bg-success-tint" : "border-danger bg-danger-tint"}`}>
          <div className="flex items-start gap-2">
            <p className="flex-1">{message.text}</p>
            <button type="button" className="text-xs underline" onClick={() => setMessage(null)}>Dismiss</button>
          </div>
          {message.errors?.length ? (
            <ul className="mt-2 max-h-40 list-disc overflow-y-auto pl-5 text-xs">
              {message.errors.slice(0, 50).map((e) => <li key={e}>{e}</li>)}
              {message.errors.length > 50 ? <li>…and {message.errors.length - 50} more</li> : null}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-1 text-sm">
        {shows.map((s) => (
          <button key={s} type="button" onClick={() => { setShow(s); resetView(); }} className={`rounded-full border px-3 py-1 ${show === s ? "border-primary bg-primary text-white" : "border-border bg-surface"}`}>
            {SHOW_LABEL[s]} ({countOf(s)})
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1"><Field label="Search" value={search} onChange={(e) => { setSearch(e.target.value); resetView(); }} placeholder="Product name" /></div>
        <Select label="Department" value={dept} onChange={(e) => { setDept(e.target.value); resetView(); }}>
          <option value="">All departments</option>
          {departments.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </Select>
        <Select label="Per page" value={String(pageSize)} onChange={(e) => { setPageSize(Number(e.target.value)); resetView(); }}>
          {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
        </Select>
      </div>

      {selectedIds.length ? <BulkBar storeId={storeId} ids={selectedIds} keepsStock={keepsStock} onClear={() => setSelected(new Set())} onDone={(text) => { setMessage({ text, tone: "success" }); setSelected(new Set()); refresh(); }} /> : null}
      {pageAllSelected && filtered.length > pageRows.length && selectedIds.length < filtered.length ? (
        <p className="text-sm">All {pageRows.length} on this page are selected. <button type="button" className="font-semibold text-primary underline" onClick={() => setSelected(new Set(filtered.map((r) => r.product_id)))}>Select all {filtered.length} that match</button></p>
      ) : null}

      {listing.error ? <p className="text-sm text-danger">{describeWorkError(listing.error)}</p> : null}
      <div className="overflow-x-auto rounded-card border border-border bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-surface-muted text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">
                <input type="checkbox" className="h-4 w-4 accent-primary" checked={pageAllSelected} aria-label="Select every product on this page"
                  onChange={(e) => setSelected((prev) => { const next = new Set(prev); for (const r of pageRows) { if (e.target.checked) next.add(r.product_id); else next.delete(r.product_id); } return next; })} />
              </th>
              {["Product", "", "MRP", "RATION price", "Your price (₹)", keepsStock ? "Stock" : "Stock (optional)", "Held for orders", ""].map((h, i) => <th key={i} className="px-3 py-2 font-semibold">{h}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-divider">
            {pageRows.map((r) => (
              <ListingLine
                key={`${r.product_id}-${r.quantity}-${r.price_override}-${r.listed}-${r.products?.price}-${r.products?.admin_hidden}`}
                storeId={storeId}
                row={r}
                keepsStock={keepsStock}
                selected={selected.has(r.product_id)}
                onSelect={(on) => setSelected((prev) => { const next = new Set(prev); if (on) next.add(r.product_id); else next.delete(r.product_id); return next; })}
                adminUser={adminUser}
                onSaved={refresh}
              />
            ))}
          </tbody>
        </table>
      </div>
      {!filtered.length ? <p className="text-sm text-muted">{all.length ? "No products match." : "Nothing in your shop yet. Add the RATION catalogue or your own items above."}</p> : null}
      {pages > 1 ? (
        <div className="flex items-center justify-center gap-3 text-sm">
          <Button size="sm" variant="secondary" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</Button>
          <span>Page {current + 1} of {pages} · {filtered.length} products</span>
          <Button size="sm" variant="secondary" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</Button>
        </div>
      ) : null}
    </div>
  );
}
