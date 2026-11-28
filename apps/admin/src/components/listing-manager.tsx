"use client";

import type { BulkAction, ListingImportRow, ListingRow, PriceSuggestionHere, ProductPlacement, ProductRow, ShopCategory } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState } from "react";

import { PhotoPicker } from "@/components/browse";
import { CategoryPathPicker, emptyPath, pathProblem, resolvePath, type CategoryNode, type PathChoice } from "@/components/category-path";
import { DefaultListPanel } from "@/components/default-list-panel";
import { useDialog } from "@/components/dialog";
import { ListFollowing, followingKey, listChangesKey } from "@/components/list-following";
import { useListing } from "@/components/listing";
import { EmptyState, StatGrid, Tabs } from "@/components/page-head";
import { InlineSuggestion, RecommendedPrice, useStoreSuggestions } from "@/components/prices";
import { Badge, Button, Card, Checkbox, Field, Select, Spinner, Stat, Table, rupees, toPaise } from "@/components/ui";
import { KIND_LABEL, admin, browse, defaultLists, describeWorkError, partner, qk } from "@/lib/api";
import { downloadCsv, parseCsv } from "@/lib/csv";
import { isAdmin, useAuth } from "@/stores/auth";

// The GST rates since 22 Sep 2025 (12% and 28% are gone; the database refuses any other rate).
const GST_RATES = [0, 5, 18, 40];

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
function ItemEditor({ row, shelves, onDone }: { row: ListingRow; shelves: Shelf[]; onDone: () => void }) {
  const p = row.products!;
  const [f, setF] = useState({ name: p.name, unit: p.unit_label, mrp: rupees(p.mrp), price: rupees(p.price), gst: String(Number(p.tax_rate)), description: p.description ?? "", active: p.is_active, shelf: p.category_id });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      if (!f.name.trim() || !f.unit.trim()) throw new Error("Enter the name and the unit (e.g. 1 kg)");
      const prices = parsePrices(f.mrp, f.price);
      if (f.shelf !== p.category_id) await partner.moveItem(row.product_id, f.shelf);
      return partner.updateItem(row.product_id, { name: f.name.trim(), unit_label: f.unit.trim(), ...prices, tax_rate: Number(f.gst), description: f.description.trim() }, f.active);
    },
    onSuccess: () => { setError(null); onDone(); },
    onError: (e) => setError(describeWorkError(e)),
  });
  return (
    <tr className="bg-surface-muted/50">
      <td colSpan={11} className="px-3 py-3">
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
          <div className="md:col-span-4">
            <Select label="Category › sub category" value={f.shelf} onChange={(e) => setF({ ...f, shelf: e.target.value })}>
              {shelves.some((x) => x.id === f.shelf) ? null : <option value={f.shelf}>(current)</option>}
              {shelves.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </Select>
          </div>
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
function ListingLine({ storeId, row, category, subCategory, shelves, keepsStock, selected, onSelect, adminUser, onSaved, suggestion }: { storeId: string; row: ListingRow; category: string; subCategory: string; shelves: Shelf[]; keepsStock: boolean; selected: boolean; onSelect: (on: boolean) => void; adminUser: boolean; onSaved: () => void; suggestion?: PriceSuggestionHere }) {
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
          {row.waiting_for_stock ? <span className="mt-0.5 block" title="Not offered until its first stock comes in (an intake, opening stock or transfer, or stock entered here). Tick Offered to offer it now."><Badge value="placed" label="Waiting for first stock" /></span> : null}
        </td>
        <td className="px-3 py-2 text-xs text-muted">{category}</td>
        <td className="px-3 py-2 text-xs text-muted">{subCategory}</td>
        <td className="px-3 py-2"><Checkbox label="Offered" checked={row.listed} disabled={save.isPending} onChange={(e) => save.mutate(e.target.checked)} /></td>
        <td className="px-3 py-2 text-muted">₹{rupees(p?.mrp)}</td>
        <td className="px-3 py-2 text-muted">{own ? "—" : `₹${rupees(p?.price)}`}</td>
        <td className="px-3 py-2">
          {own ? <span className="text-muted">₹{rupees(p?.price)}</span> : <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder={rupees(p?.price)} className="h-8 w-24 rounded border border-border px-2 text-sm" inputMode="decimal" aria-label={`Your price for ${p?.name}`} />}
          {adminUser && suggestion ? <InlineSuggestion s={suggestion} storeId={storeId} onDone={onSaved} /> : null}
        </td>
        <td className="px-3 py-2"><input value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} className="h-8 w-20 rounded border border-border px-2 text-sm" inputMode="numeric" aria-label={`Stock of ${p?.name}`} /></td>
        <td className="px-3 py-2 text-muted">{keepsStock ? row.reserved : "—"}</td>
        <td className="whitespace-nowrap px-3 py-2">
          <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(row.listed)}>Save</Button>
          {own ? <Button size="sm" variant="ghost" className="ml-1" onClick={() => setEditing(!editing)}>Edit item</Button> : null}
          {own && adminUser ? <Button size="sm" variant="ghost" className="ml-1" loading={hide.isPending} onClick={() => hide.mutate()}>{p?.admin_hidden ? "Show (admin)" : "Hide (admin)"}</Button> : null}
          {error ? <span className="ml-2 text-xs text-danger">{error}</span> : null}
        </td>
      </tr>
      {editing ? <ItemEditor row={row} shelves={shelves} onDone={() => { setEditing(false); onSaved(); }} /> : null}
    </>
  );
}

/** Add a catalogue product to the shop's listing with its stock and price. */
function AddProduct({ storeId, listed, onSaved, adminUser }: { storeId: string; listed: Set<string>; onSaved: () => void; adminUser: boolean }) {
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
        <div>
          <Field label="Your price (₹)" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder={product ? rupees(product.price) : "RATION price"} />
          {adminUser && product ? <RecommendedPrice key={product.id} storeId={storeId} productId={product.id} onDone={() => { setProduct(null); onSaved(); }} /> : null}
        </div>
        <Button disabled={!product} loading={add.isPending} onClick={() => add.mutate()}>Add</Button>
      </div>
      {product ? <p className="mt-2 text-xs text-muted">MRP ₹{rupees(product.mrp)} · RATION price ₹{rupees(product.price)}. Leave your price empty to sell at RATION&apos;s price.</p> : null}
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : done ? <p className="mt-2 text-sm text-success">{done}</p> : null}
    </Card>
  );
}

type Shelf = { id: string; label: string };

/** "Fruits & Vegetables › Fresh Vegetables" for every shelf (a category with no children) in the location's tree. */
const shelfOptions = (categories: ShopCategory[]): Shelf[] => {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const parents = new Set(categories.map((c) => c.parent_id).filter(Boolean));
  const path = (c: ShopCategory): string => (c.parent_id && byId.get(c.parent_id) ? `${path(byId.get(c.parent_id)!)} › ${c.name}` : c.name);
  return categories.filter((c) => !c.hidden && !parents.has(c.id)).map((c) => ({ id: c.id, label: path(c) })).sort((a, b) => a.label.localeCompare(b.label));
};

/**
 * A new item for this location: a shop's own item (sold only there, live at once), or for a dark
 * store or godown a brand-new RATION product (joins the catalogue) placed at this store only, at
 * the stores ticked, or everywhere (on the default list, so every store following it gets it).
 * Either way it goes on a department › category › sub category, and any of them can be new.
 */
function AddNewItem({ store, mode, keepsStock, tree, onSaved }: { store: ListingStore; mode: "shop" | "ration"; keepsStock: boolean; tree: CategoryNode[]; onSaved: () => void }) {
  const storeId = store.id;
  const empty = { name: "", unit: "", mrp: "", price: "", gst: "0", qty: "", description: "" };
  const [f, setF] = useState(empty);
  const [path, setPath] = useState<PathChoice>(emptyPath);
  const [placement, setPlacement] = useState<ProductPlacement["placement"]>("store");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [photos, setPhotos] = useState<string[]>([]);
  const [lists, setLists] = useState<Set<"dark_store" | "godown">>(new Set(store.kind === "retailer" ? [] : [store.kind]));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: mode === "ration" });
  const others = (stores.data ?? []).filter((s) => s.kind !== "retailer" && s.id !== storeId);
  const add = useMutation({
    mutationFn: async () => {
      if (!f.name.trim() || !f.unit.trim()) throw new Error("Enter the name and the unit (e.g. 1 kg)");
      const problem = pathProblem(path);
      if (problem) throw new Error(problem);
      const prices = parsePrices(f.mrp, f.price);
      if (mode === "ration" && placement === "stores" && !picked.size) throw new Error("Tick at least one other store, or choose This store only");
      if (mode === "ration" && placement === "everywhere" && !lists.size) throw new Error("Tick the dark stores, the godowns or both");
      const create = mode === "shop" ? (parentId: string | null, name: string) => partner.addCategory(storeId, parentId, name) : (parentId: string | null, name: string) => admin.categories.add(parentId, name);
      const category_id = await resolvePath(path, create);
      const item = { name: f.name.trim(), unit_label: f.unit.trim(), category_id, ...prices, tax_rate: Number(f.gst), quantity: Number(f.qty || 0), description: f.description.trim() };
      if (mode === "shop") return partner.addItem(storeId, item);
      const place: ProductPlacement = placement === "stores" ? { placement, storeIds: [...picked] } : placement === "everywhere" ? { placement, lists: [...lists] } : { placement: "store" };
      const id = await admin.addProductAt(storeId, item, place);
      // The optional photos, in order (the first is the main one).
      if (photos.length) await browse.admin.setPhotos(id, photos);
      // No photo, no active list: "Everywhere" waits on the backup lists until its photo is saved,
      // then joins the active lists.
      if (place.placement === "everywhere" && photos.length) for (const list of place.lists) await defaultLists.moveBackProducts(list, [id]);
      return id;
    },
    onSuccess: () => {
      const name = f.name.trim();
      const here = Number(f.qty || 0) > 0 ? "offered here with its opening stock" : "waits here, not offered, until its first stock comes in";
      setDone(
        mode === "shop"
          ? `${name} is now on sale in your shop.`
          : placement === "everywhere"
            ? photos.length
              ? `${name} is in the RATION catalogue and on the ${[...lists].map((l) => (l === "dark_store" ? "10-minute" : "2-day")).join(" and ")} default list: every store following it has it, waiting for its first stock. It ${here}.`
              : `${name} is in the RATION catalogue. With no photo it cannot go on an active default list, so it waits on the ${[...lists].map((l) => (l === "dark_store" ? "10-minute" : "2-day")).join(" and ")} backup list: add a photo on the Products page, then move it back to active on the Default lists page. It ${here}.`
            : placement === "stores"
              ? `${name} is in the RATION catalogue, at this store and ${picked.size} other${picked.size === 1 ? "" : "s"} (waiting for their first stock). It ${here}.`
              : `${name} is in the RATION catalogue and at this store only. It ${here}.`,
      );
      setError(null);
      setF(empty);
      setPath(emptyPath);
      setPicked(new Set());
      setPhotos([]);
      onSaved();
    },
    onError: (e) => { setDone(null); setError(e instanceof Error && !/^[A-Z_]+/.test(e.message) ? e.message : describeWorkError(e)); },
  });
  const radio = (value: ProductPlacement["placement"], label: string, help: string) => (
    <label className="flex items-start gap-2 text-sm">
      <input type="radio" name="placement" className="mt-1 accent-primary" checked={placement === value} onChange={() => setPlacement(value)} />
      <span><span className="font-semibold">{label}</span><span className="block text-xs text-muted">{help}</span></span>
    </label>
  );
  return (
    <Card title={mode === "shop" ? "Add your own item" : "Add a new product"}>
      <p className="mb-3 text-sm text-muted">
        {mode === "shop"
          ? "For products that are not in the RATION catalogue. Your own items are sold only in your shop and go on sale straight away."
          : "For a product that is not in the RATION catalogue yet: it joins the catalogue and goes where you choose below."}{" "}
        Every item sits on a department › category › sub category; choose them, or add a new one with &ldquo;+ New&rdquo;.
      </p>
      <div className="space-y-3">
        <div className="grid gap-3 md:grid-cols-4">
          <Field label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Fresh paneer" />
          <Field label="Unit" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="1 kg, 500 ml, 12 pcs" />
          <Field label="MRP (₹)" value={f.mrp} onChange={(e) => setF({ ...f, mrp: e.target.value })} inputMode="decimal" />
          <Field label="Selling price (₹)" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} inputMode="decimal" />
        </div>
        <CategoryPathPicker tree={tree} value={path} onChange={setPath} />
        <div className="grid gap-3 md:grid-cols-4">
          <Select label="GST" value={f.gst} onChange={(e) => setF({ ...f, gst: e.target.value })}>
            {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
          </Select>
          {keepsStock ? <Field label="Opening stock (this store)" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/\D/g, "") })} inputMode="numeric" placeholder="0" /> : <div />}
          <div className="md:col-span-2"><Field label="Description (optional)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
        </div>
        {mode === "ration" ? <PhotoPicker photos={photos} onChange={setPhotos} slug={f.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")} /> : null}
        {mode === "ration" ? (
          <fieldset className="space-y-2 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-semibold">Where it goes</legend>
            {radio("store", "This store only", `${store.name} only. This store becomes Customised: it stops taking default-list changes by itself.`)}
            {radio("stores", "Selected stores", "This store and the stores you tick. Each of them becomes Customised.")}
            {placement === "stores" ? (
              <div className="ml-6 grid gap-1 sm:grid-cols-2">
                {stores.isLoading ? <Spinner /> : !others.length ? <p className="text-xs text-muted">There are no other dark stores or godowns.</p> : others.map((s) => (
                  <Checkbox key={s.id} label={`${s.name} (${s.code}) · ${KIND_LABEL[s.kind]}`} checked={picked.has(s.id)}
                    onChange={(e) => setPicked((prev) => { const next = new Set(prev); if (e.target.checked) next.add(s.id); else next.delete(s.id); return next; })} />
                ))}
              </div>
            ) : null}
            {radio("everywhere", "Everywhere", "Adds it to the default list, offered at RATION's price. Every store following that list gets it; customised stores see it as a new change to review. It needs a photo: without one it waits on the backup list.")}
            {placement === "everywhere" ? (
              <div className="ml-6 flex flex-wrap gap-4">
                {(["dark_store", "godown"] as const).map((k) => (
                  <Checkbox key={k} label={k === "dark_store" ? "Every 10-minute dark store" : "Every 2-day godown"} checked={lists.has(k)}
                    onChange={(e) => setLists((prev) => { const next = new Set(prev); if (e.target.checked) next.add(k); else next.delete(k); return next; })} />
                ))}
              </div>
            ) : null}
            <p className="text-xs text-muted">Wherever it goes, it waits, not offered, until its first stock comes in. The opening stock goes in at this store.</p>
          </fieldset>
        ) : null}
      </div>
      <div className="mt-3"><Button loading={add.isPending} onClick={() => add.mutate()}>Add item</Button></div>
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : done ? <p className="mt-2 text-sm text-success">{done}</p> : null}
    </Card>
  );
}

type Show = "all" | "offered" | "not_offered" | "waiting" | "out" | "own_price" | "ration_price" | "own_items";
const SHOW_LABEL: Record<Show, string> = {
  all: "All",
  offered: "Offered",
  not_offered: "Not offered",
  waiting: "Waiting for first stock",
  out: "Offered, out of stock",
  own_price: "Your price",
  ration_price: "RATION price",
  own_items: "Your own items",
};
const PAGE_SIZES = [50, 100, 200];

const yes = (v: string) => /^(yes|y|true|1)$/i.test(v.trim());
const no = (v: string) => /^(no|n|false|0)$/i.test(v.trim());
/** "waiting" (waiting for first stock, as downloaded): leaves offered as it is. */
const waiting = (v: string) => /^waiting$/i.test(v.trim());
const IMPORT_ERROR: Record<string, string> = {
  UNKNOWN_PRODUCT: "product not found (keep the product_id column as downloaded)",
  PRICE_ABOVE_MRP: "price above the MRP",
  INVALID_QUANTITY: "stock must be a whole number, 0 or more",
  AMBIGUOUS: "more than one product has this name; add the unit, or use product_id",
  NOT_IN_CATALOGUE: "not in the RATION catalogue (shops: give mrp, your_price, category, sub_category and unit to add it as your own item)",
  UNKNOWN_CATEGORY: "category / sub_category not found (use the names shown on Categories)",
  UNIT_REQUIRED: "give the unit (e.g. 1 kg) for a new item",
  BAD_REQUEST: "check the name, unit and prices",
};

/** Select many products and change them together. */
function BulkBar({ storeId, ids, keepsStock, onDone, onClear }: { storeId: string; ids: string[]; keepsStock: boolean; onDone: (message: string) => void; onClear: () => void }) {
  const [priceMode, setPriceMode] = useState<"price_off_mrp" | "price_vs_ration" | "price_ration">("price_off_mrp");
  const [percent, setPercent] = useState("");
  const [stock, setStock] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ask = useDialog();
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
        <Button size="sm" variant="danger" loading={run.isPending && run.variables?.action === "remove"} onClick={async () => { if (await ask.confirm({ title: `Remove ${n} product${n === 1 ? "" : "s"} from your shop?`, body: "Their stock here is written off and they disappear from your listing. You can add catalogue products back later.", confirmLabel: "Remove from shop", danger: true })) run.mutate({ action: "remove" }); }}>Remove from shop</Button>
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

/** The location a listing belongs to: a B2B shop, a dark store or a godown. */
export type ListingStore = { id: string; name: string; code: string; kind: "dark_store" | "godown" | "retailer"; order_mode: "auto" | "review"; confirm_minutes: number };

const SAMPLE_HELP =
  "product_id: keep it for products already listed (from Download), or leave it empty and give the name (and unit) of a catalogue product. your_price: empty = RATION's price. stock: empty = unchanged. offered: yes or no (waiting, as downloaded, leaves it as it is).";

/**
 * A location's inventory and prices: every product it sells, with filters, bulk changes, a
 * spreadsheet download and upload, and (B2B shops) its own items. The database decides who may
 * change it: a shop's owner and staff for their shop, admins anywhere.
 */
/** `inventory`: the Console's Inventory page (number row and its mockup's cards); without it, the shop partner's Listing layout. */
export function ListingManager({ store, inventory }: { store: ListingStore; inventory?: boolean }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const storeId = store.id;
  const shop = store.kind === "retailer";
  const listing = useListing(storeId);
  // The latest AI price suggestion per item, beside its price field (admins; Accept, Edit or Reject).
  const suggestions = useStoreSuggestions(storeId, adminUser);
  const products = useQuery({ queryKey: qk.products, queryFn: admin.products.list });
  const following = useQuery({ queryKey: followingKey(storeId), queryFn: () => defaultLists.following(storeId), enabled: !shop && adminUser });
  const categories = useQuery({ queryKey: ["store-categories", storeId], queryFn: () => partner.categories(storeId), staleTime: 5 * 60_000 });
  const [search, setSearch] = useState("");
  const [dept, setDept] = useState("");
  const [cat, setCat] = useState("");
  const [sub, setSub] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<"" | "catalogue" | "own" | "list">("");
  const [message, setMessage] = useState<{ text: string; errors?: string[]; tone: "success" | "danger" } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.listing(storeId) });
    void qc.invalidateQueries({ queryKey: qk.products });
    void qc.invalidateQueries({ queryKey: qk.stockMovements(storeId) });
    void qc.invalidateQueries({ queryKey: qk.inventory(storeId) });
    void qc.invalidateQueries({ queryKey: ["location-default-list", storeId] });
    void qc.invalidateQueries({ queryKey: followingKey(storeId) });
    void qc.invalidateQueries({ queryKey: listChangesKey(storeId) });
  };

  // Department › category › sub category of every product, in this location's names.
  const paths = useMemo(() => {
    const byId = new Map((categories.data ?? []).map((c) => [c.id, c]));
    const out = new Map<string, ShopCategory[]>();
    for (const c of categories.data ?? []) {
      const path: ShopCategory[] = [];
      for (let x: ShopCategory | undefined = c; x && path.length < 5; x = x.parent_id ? byId.get(x.parent_id) : undefined) path.unshift(x);
      out.set(c.id, path);
    }
    return out;
  }, [categories.data]);
  const pathOf = useCallback((id: string | undefined): ShopCategory[] => (id ? paths.get(id) ?? [] : []), [paths]);
  const all = useMemo(() => (listing.data ?? []).filter((r) => r.products).sort((a, b) => a.products!.name.localeCompare(b.products!.name)), [listing.data]);
  const departments = useMemo(() => (categories.data ?? []).filter((c) => !c.parent_id).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)), [categories.data]);
  const catOptions = useMemo(
    () => (categories.data ?? []).filter((c) => c.parent_id && (dept ? c.parent_id === dept : departments.some((d) => d.id === c.parent_id))).sort((a, b) => a.name.localeCompare(b.name)),
    [categories.data, dept, departments],
  );
  const subOptions = useMemo(
    () => (categories.data ?? []).filter((c) => c.parent_id && (cat ? c.parent_id === cat : catOptions.some((x) => x.id === c.parent_id))).sort((a, b) => a.name.localeCompare(b.name)),
    [categories.data, cat, catOptions],
  );
  const keepsStock = !shop || store.order_mode === "auto";
  const matches = (r: ListingRow, s: Show) => {
    const p = r.products!;
    const own = p.owner_store_id === storeId;
    switch (s) {
      case "offered": return r.listed && p.is_active;
      case "not_offered": return !r.listed || !p.is_active;
      case "waiting": return !!r.waiting_for_stock;
      case "out": return r.listed && p.is_active && r.quantity - r.reserved <= 0;
      case "own_price": return !own && r.price_override !== null;
      case "ration_price": return !own && r.price_override === null;
      case "own_items": return own;
      default: return true;
    }
  };
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((r) => {
      if (q && !r.products!.name.toLowerCase().includes(q)) return false;
      const path = pathOf(r.products!.category_id);
      if (dept && path[0]?.id !== dept) return false;
      if (cat && path[1]?.id !== cat) return false;
      if (sub && path[2]?.id !== sub) return false;
      return matches(r, show);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, search, dept, cat, sub, show, pathOf, storeId]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const pageRows = filtered.slice(current * pageSize, (current + 1) * pageSize);
  const listed = useMemo(() => new Set(all.map((r) => r.product_id)), [all]);
  const missing = useMemo(() => (products.data ?? []).filter((p) => p.is_active && !p.owner_store_id && !listed.has(p.id)).length, [products.data, listed]);
  const selectedIds = [...selected].filter((id) => listed.has(id));
  const pageAllSelected = pageRows.length > 0 && pageRows.every((r) => selected.has(r.product_id));
  const resetView = () => setPage(0);
  const shelves = useMemo(() => shelfOptions(categories.data ?? []), [categories.data]);

  const fill = useMutation({
    mutationFn: () => partner.fillCatalogue(storeId),
    onSuccess: (n) => { setMessage({ text: `${n} RATION product${n === 1 ? "" : "s"} added at RATION's price, with no stock${shop ? "" : ": they wait, not offered, until their first stock comes in"}.`, tone: "success" }); refresh(); },
    onError: (e) => setMessage({ text: describeWorkError(e), tone: "danger" }),
  });
  const clear = useMutation({
    mutationFn: () => partner.clearListing(storeId),
    onSuccess: (r) => { setSelected(new Set()); setMessage({ text: `Cleared: ${r.changed} product${r.changed === 1 ? "" : "s"} removed${r.skipped ? `; ${r.skipped} kept because open orders hold them` : ""}. Add products back from the default list, with Add all RATION products, or by uploading a spreadsheet.`, tone: "success" }); refresh(); },
    onError: (e) => setMessage({ text: describeWorkError(e), tone: "danger" }),
  });
  // partner build (p30): the Console's dialogs in place of the browser's confirm() and prompt(); Clear
  // all still asks for the word CLEAR, and nothing is sent unless it is typed.
  const askClear = async () => {
    const typed = await ask.prompt({
      title: `Clear ${store.name}'s inventory?`,
      body: "This removes every product (stock is written off; products open orders hold stay). Customers will see nothing until you add products again.",
      label: "Type CLEAR to continue",
      placeholder: "CLEAR",
      confirmLabel: "Clear all",
      danger: true,
    });
    if (typed?.trim().toUpperCase() === "CLEAR") clear.mutate();
    // hunt-console: another word typed was dropped without a word on screen.
    else if (typed !== null) setMessage({ text: "Nothing was cleared: type CLEAR to clear the inventory.", tone: "danger" });
  };
  const askFill = async () => {
    const title = `Add the ${missing} RATION catalogue product${missing === 1 ? "" : "s"} not in this inventory?`;
    const body = shop
      ? "Including any removed before. They are offered at RATION's price with no stock."
      : `Including any removed before. They wait, not offered, until their first stock comes in.${following.data?.follows ? " Products not on the default list make this store Customised." : ""}`;
    if (await ask.confirm({ title, body, confirmLabel: `Add ${missing}` })) fill.mutate();
  };
  const HEAD = ["product_id", "name", "unit", "department", "category", "sub_category", "mrp", "ration_price", "your_price", "stock", "held_for_orders", "offered", "own_item"];
  const download = () => {
    downloadCsv(`${store.code}-inventory.csv`, [
      HEAD,
      ...all.map((r) => {
        const p = r.products!;
        const own = p.owner_store_id === storeId;
        const path = pathOf(p.category_id);
        return [r.product_id, p.name, p.unit_label, path[0]?.name ?? "", path[1]?.name ?? "", path[2]?.name ?? "", rupees(p.mrp), own ? "" : rupees(p.price), own ? rupees(p.price) : r.price_override === null ? "" : rupees(r.price_override), r.quantity, r.reserved, r.listed ? "yes" : r.waiting_for_stock ? "waiting" : "no", own ? "yes" : "no"];
      }),
    ]);
  };
  const downloadSample = () => {
    const sample = (products.data ?? []).filter((p) => p.is_active && !p.owner_store_id).slice(0, 2);
    const rows: (string | number)[][] = sample.map((p, i) => {
      const path = pathOf(p.category_id);
      return ["", p.name, p.unit_label, path[0]?.name ?? "", path[1]?.name ?? "", path[2]?.name ?? "", rupees(p.mrp), rupees(p.price), i === 0 ? "" : rupees(Math.max(100, p.price - 100)), 24, "", "yes", "no"];
    });
    if (shop && shelves[0]) {
      const leaf = (categories.data ?? []).find((c) => c.id === shelves[0].id)!;
      const path = pathOf(leaf.id);
      rows.push(["", "Fresh paneer (our own)", "200 g", path[0]?.name ?? "", path[1]?.name ?? "", path[2]?.name ?? "", "90.00", "", "85.00", 10, "", "yes", "yes"]);
    }
    downloadCsv(`inventory-sample.csv`, [HEAD, ...rows]);
  };
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const table = parseCsv(await file.text());
      const head = (table[0] ?? []).map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
      const col = (name: string) => head.indexOf(name);
      if (col("product_id") < 0 && col("name") < 0) throw new Error("The file needs a product_id or a name column. Download the sample to see the format.");
      const local: string[] = [];
      const rows: ListingImportRow[] = [];
      table.slice(1).forEach((cells, i) => {
        const line = i + 2;
        const get = (name: string) => (col(name) >= 0 ? (cells[col(name)] ?? "").trim() : "");
        const id = get("product_id");
        const name = get("name");
        const money = (v: string) => v.replace(/[₹,\s]/g, "");
        const priceText = money(get("your_price"));
        const mrpText = money(get("mrp"));
        const stockText = get("stock");
        const offeredText = get("offered");
        if (id && !/^[0-9a-f-]{36}$/i.test(id)) return void local.push(`Line ${line}: product_id changed; keep it as downloaded or leave it empty and give the name`);
        if (!id && !name) return void local.push(`Line ${line}: give a product_id or a name`);
        if (priceText && !(Number(priceText) > 0)) return void local.push(`Line ${line}: your_price must be a number in rupees, or empty for RATION's price`);
        if (mrpText && !(Number(mrpText) > 0)) return void local.push(`Line ${line}: mrp must be a number in rupees`);
        if (stockText && !/^\d+$/.test(stockText)) return void local.push(`Line ${line}: stock must be a whole number`);
        if (offeredText && !yes(offeredText) && !no(offeredText) && !waiting(offeredText)) return void local.push(`Line ${line}: offered must be yes or no`);
        rows.push({
          line,
          product_id: id || undefined,
          name: id ? undefined : name,
          unit: id ? undefined : get("unit") || undefined,
          category: get("category") || undefined,
          sub_category: get("sub_category") || undefined,
          mrp: mrpText ? toPaise(mrpText) : null,
          price: priceText ? toPaise(priceText) : null,
          stock: stockText ? Number(stockText) : null,
          offered: offeredText && !waiting(offeredText) ? yes(offeredText) : null,
        });
      });
      if (!rows.length) return { added: 0, updated: 0, created: 0, errors: local };
      const r = await partner.importListing(storeId, rows);
      return { ...r, errors: [...local, ...r.errors.map((e) => `Line ${e.line}: ${IMPORT_ERROR[e.error] ?? "could not be read; check the row"}`)] };
    },
    onSuccess: (r) => {
      setMessage({ text: `Uploaded: ${r.updated} updated, ${r.added} added${r.created ? `, ${r.created} new own item${r.created === 1 ? "" : "s"}` : ""}${r.errors.length ? `, ${r.errors.length} row${r.errors.length === 1 ? "" : "s"} skipped` : ""}.`, errors: r.errors, tone: r.errors.length ? "danger" : "success" });
      refresh();
      void qc.invalidateQueries({ queryKey: ["store-categories", storeId] });
    },
    onError: (e) => setMessage({ text: describeWorkError(e), tone: "danger" }),
  });

  if (listing.isLoading || categories.isLoading) return <Spinner />;
  const countOf = (s: Show) => all.filter((r) => matches(r, s)).length;
  const shows: Show[] = (keepsStock ? ["all", "offered", "not_offered", "out", "own_price", "ration_price"] : ["all", "offered", "not_offered", "own_price", "ration_price"]).concat(shop ? ["own_items"] : []) as Show[];
  if (!shop) shows.splice(3, 0, "waiting");
  const priceHead = shop ? "Your price (₹)" : "Store price (₹)";
  // console2 build (p30): the Inventory mockup's number row (value first), from the rows already loaded.
  const outCount = keepsStock ? countOf("out") : 0;
  const waitingCount = shop ? 0 : countOf("waiting");
  const ownPriceCount = countOf("own_price");
  const suggestionCount = adminUser ? all.filter((r) => suggestions.has(r.product_id)).length : 0;
  // Merge of the partner and console2 builds (p30): one set of controls, arranged two ways. The
  // Inventory page (`inventory`) draws its mockup: the number row and one "Add products and
  // spreadsheets" card, then a "Products here" card. The shop partner's Listing draws its own: two
  // labelled rows (ADD, with Clear all on the right; SPREADSHEET), then the list on the page.
  const intro = shop
    ? keepsStock
      ? "Your shop keeps its stock up to date here: customers see only what is in stock (the rest shows as out of stock), and orders for in-stock items are accepted at once."
      : `You check every order: customers see your offered products without quantities, and you confirm each order within ${Math.round((store.confirm_minutes / 60) * 10) / 10} hours. Keeping stock here is optional.`
    : <>Customers of this {store.kind === "godown" ? "godown" : "dark store"} see every offered product here (with no free stock it shows as out of stock, in black and white); products not offered are not shown. Customers see only the departments, categories and sub categories that hold an offered product here. A product that arrives here with no stock waits, not offered, until its first stock comes in (an intake, opening stock or transfer, or stock you enter here). Store price empty = RATION&apos;s price.</>;
  const addButtons = (
    <>
      <Button size="sm" variant={adding === "catalogue" ? "primary" : "secondary"} onClick={() => setAdding(adding === "catalogue" ? "" : "catalogue")}>+ Add a RATION product</Button>
      {shop ? <Button size="sm" variant={adding === "own" ? "primary" : "secondary"} onClick={() => setAdding(adding === "own" ? "" : "own")}>+ Add your own item</Button> : null}
      {!shop && adminUser ? <Button size="sm" variant={adding === "own" ? "primary" : "secondary"} onClick={() => setAdding(adding === "own" ? "" : "own")}>+ Add a new product</Button> : null}
      {missing > 0 ? (
        <Button size="sm" variant="secondary" loading={fill.isPending} onClick={() => void askFill()}>
          + Add all {missing} RATION products not here
        </Button>
      ) : null}
      {shop ? <Button size="sm" variant={adding === "list" ? "primary" : "secondary"} onClick={() => setAdding(adding === "list" ? "" : "list")}>Use the default list</Button> : null}
    </>
  );
  const clearButton = <Button size="sm" variant="danger" loading={clear.isPending} disabled={!all.length} className={inventory ? "" : "ml-auto"} onClick={() => void askClear()}>Clear all</Button>;
  const sheetButtons = (
    <>
      <Button size="sm" variant="secondary" onClick={downloadSample}>Sample CSV</Button>
      <Button size="sm" variant="secondary" onClick={download}>Download (CSV)</Button>
      <Button size="sm" variant="secondary" loading={upload.isPending} onClick={() => fileRef.current?.click()}>Upload CSV</Button>
      <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload.mutate(f); }} />
    </>
  );
  const sheetHelp = (
    <>
      Spreadsheet: edit in Excel or Google Sheets, save as CSV and upload. {SAMPLE_HELP}
      {shop ? " A name that is not in the catalogue, with mrp, your_price, category and sub_category, becomes your own item on that sub category." : ""}
    </>
  );
  const listFollowing = !shop && adminUser ? <ListFollowing storeId={storeId} onFollowAgain={() => setAdding("list")} onDone={(text, tone) => { setMessage({ text, tone }); refresh(); }} /> : null;
  const productList = (
    <div className="space-y-3">
      <Tabs label="Which products" value={show} onChange={(s) => { setShow(s); resetView(); }} className={inventory ? "flex-wrap" : ""}
        tabs={shows.map((s) => ({ value: s, label: s === "own_price" && !shop ? "Store price" : SHOW_LABEL[s], count: countOf(s) }))} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1"><Field label="Search" value={search} onChange={(e) => { setSearch(e.target.value); resetView(); }} placeholder="Product name" /></div>
        <Select label="Department" value={dept} onChange={(e) => { setDept(e.target.value); setCat(""); setSub(""); resetView(); }}>
          <option value="">All departments</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}{d.hidden ? " (hidden)" : ""}</option>)}
        </Select>
        <Select label="Category" value={cat} onChange={(e) => { setCat(e.target.value); setSub(""); resetView(); }}>
          <option value="">All categories</option>
          {catOptions.map((c) => <option key={c.id} value={c.id}>{c.name}{c.hidden ? " (hidden)" : ""}</option>)}
        </Select>
        <Select label="Sub category" value={sub} onChange={(e) => { setSub(e.target.value); resetView(); }}>
          <option value="">All sub categories</option>
          {subOptions.map((c) => <option key={c.id} value={c.id}>{c.name}{c.hidden ? " (hidden)" : ""}</option>)}
        </Select>
        <Select label="Per page" value={String(pageSize)} onChange={(e) => { setPageSize(Number(e.target.value)); resetView(); }}>
          {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
        </Select>
        {search || dept || cat || sub || show !== "all" ? <Button size="sm" variant="ghost" onClick={() => { setSearch(""); setDept(""); setCat(""); setSub(""); setShow("all"); resetView(); }}>Clear filters</Button> : null}
      </div>

      {selectedIds.length ? <BulkBar storeId={storeId} ids={selectedIds} keepsStock={keepsStock} onClear={() => setSelected(new Set())} onDone={(text) => { setMessage({ text, tone: "success" }); setSelected(new Set()); refresh(); }} /> : null}
      {pageAllSelected && filtered.length > pageRows.length && selectedIds.length < filtered.length ? (
        <p className="text-sm">All {pageRows.length} on this page are selected. <button type="button" className="font-semibold text-primary underline" onClick={() => setSelected(new Set(filtered.map((r) => r.product_id)))}>Select all {filtered.length} that match</button></p>
      ) : null}

      {listing.error ? <p className="text-sm text-danger">{describeWorkError(listing.error)}</p> : null}
      {filtered.length ? (
        <Table
          head={[
            <input key="all" type="checkbox" className="h-4 w-4 accent-primary" checked={pageAllSelected} aria-label="Select every product on this page"
              onChange={(e) => setSelected((prev) => { const next = new Set(prev); for (const r of pageRows) { if (e.target.checked) next.add(r.product_id); else next.delete(r.product_id); } return next; })} />,
            "Product", "Category", "Sub category", "", "MRP", "RATION price", priceHead, keepsStock ? "Stock" : "Stock (optional)", "Held for orders", "",
          ]}
        >
          {pageRows.map((r) => {
            const path = pathOf(r.products!.category_id);
            return (
              <ListingLine
                key={`${r.product_id}-${r.quantity}-${r.price_override}-${r.listed}-${r.products?.price}-${r.products?.admin_hidden}-${r.products?.category_id}`}
                storeId={storeId}
                row={r}
                category={path[1]?.name ?? path[0]?.name ?? "—"}
                subCategory={path[2]?.name ?? "—"}
                shelves={shelves}
                keepsStock={keepsStock}
                selected={selected.has(r.product_id)}
                onSelect={(on) => setSelected((prev) => { const next = new Set(prev); if (on) next.add(r.product_id); else next.delete(r.product_id); return next; })}
                adminUser={adminUser}
                onSaved={refresh}
                suggestion={suggestions.get(r.product_id)}
              />
            );
          })}
        </Table>
      ) : all.length ? (
        <EmptyState compact title="No products match" hint="Change the search or the filters, or Clear filters." />
      ) : (
        <EmptyState title="Nothing in this inventory yet" hint="Add the RATION catalogue, or upload a spreadsheet (see Sample CSV)." />
      )}
      {pages > 1 ? (
        <div className="flex items-center justify-center gap-3 text-sm">
          <Button size="sm" variant="secondary" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</Button>
          <span>Page {current + 1} of {pages} · {filtered.length} products</span>
          <Button size="sm" variant="secondary" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</Button>
        </div>
      ) : null}
    </div>
  );
  return (
    <div className="space-y-4">
      {inventory && all.length ? (
        <StatGrid cols={5}>
          <Stat label="Products here" value={all.length.toLocaleString("en-IN")} sub={`${countOf("offered").toLocaleString("en-IN")} offered`} />
          {keepsStock ? <Stat label="Offered, out of stock" value={outCount} sub="shown in black and white" tone={outCount ? "danger" : "card"} /> : null}
          {!shop ? <Stat label="Waiting for first stock" value={waitingCount} sub="not offered until stock comes in" tone={waitingCount ? "cream" : "card"} /> : null}
          <Stat label={shop ? "Your price" : "Store price"} value={ownPriceCount} sub="differ from the RATION price" />
          {adminUser ? <Stat label="AI price suggestions" value={suggestionCount} sub={suggestionCount ? "waiting for you to decide" : "nothing waiting"} tone={suggestionCount ? "cream" : "card"} /> : null}
        </StatGrid>
      ) : null}

      {inventory ? (
        <>
          {listFollowing}
          <Card title="Add products and spreadsheets">
            <p className="mb-3 text-sm">{intro}</p>
            <div className="flex flex-wrap items-center gap-2">
              {addButtons}
              {clearButton}
              <span className="ml-auto" />
              {sheetButtons}
            </div>
            <p className="mt-2 text-xs text-muted">{sheetHelp}</p>
          </Card>
        </>
      ) : (
        <>
          <p className="text-sm">{intro}</p>
          {/* partner build (p30): two labelled rows as the Listing mockup draws them: what adds products, then the spreadsheet. */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-24 text-[11px] font-extrabold uppercase tracking-wide text-muted">Add</span>
            {addButtons}
            {clearButton}
          </div>
          <div className="-mt-2 flex flex-wrap items-center gap-2">
            <span className="w-24 text-[11px] font-extrabold uppercase tracking-wide text-muted">Spreadsheet</span>
            {sheetButtons}
          </div>
          <p className="-mt-2 text-xs text-muted">{sheetHelp}</p>
          {listFollowing}
        </>
      )}

      {adding === "catalogue" ? <AddProduct storeId={storeId} listed={listed} onSaved={refresh} adminUser={adminUser} /> : null}
      {adding === "list" ? <DefaultListPanel storeId={storeId} storeName={store.name} adminUser={adminUser} onDone={(text, tone) => { setMessage({ text, tone }); setSelected(new Set()); refresh(); }} /> : null}
      {adding === "own" && (shop || adminUser) ? (
        <AddNewItem store={store} mode={shop ? "shop" : "ration"} keepsStock={keepsStock} tree={categories.data ?? []} onSaved={() => { refresh(); void qc.invalidateQueries({ queryKey: ["store-categories", storeId] }); }} />
      ) : null}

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

      {inventory ? <Card title="Products here">{productList}</Card> : productList}
    </div>
  );
}
