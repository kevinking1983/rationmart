"use client";

import { PACKED_BY_LABEL, missingLegalDetails, type PackedBy } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

import { EmptyNote, PageHead } from "@/components/page-head";
import { Badge, Button, Card, Checkbox, Field, Select, Spinner, Table, rupees, toPaise } from "@/components/ui";
import { admin, describeError, qk, usp } from "@/lib/api";
import { brandByName, listBrands, listProducts, productShelves, saveProduct, type ConsoleProduct } from "@/lib/console-a";
import { LegalDetailsPanel, MarkNote, markFor, useProductLegal } from "@/components/product-details";
import { downloadCsv } from "@/lib/csv";
import { indiaDay } from "@ration/shared";

type ProductRow = ConsoleProduct;
const PRODUCTS_KEY = [...qk.products, "full"] as const;
/** The GST rates since 22 Sep 2025 (12% and 28% are gone; the database refuses any other rate). */
const GST_RATES = [0, 5, 18, 40];

/** Errors from the product form: the database's checks in plain words. */
const productError = (e: unknown): string => {
  const m = describeError(e);
  if (/products_hsn_code_check/.test(m)) return "The HSN code is 4 to 8 digits.";
  if (/products_tax_rate_gst/.test(m)) return "GST is 0, 5, 18 or 40 %.";
  if (/products_weight_g|weight_g/.test(m)) return "The weight is in whole grams, more than 0.";
  if (/products_slug_key/.test(m)) return "Another product already uses this slug. Change the slug.";
  if (/brands_name_key|brands_slug_key/.test(m)) return "That brand already exists. Pick it from the list.";
  return m;
};

const yesNo = (v: boolean | null | undefined) => (v === null || v === undefined ? "" : v ? "yes" : "no");

/**
 * The catalogue as a CSV with the import's columns (edit it and import it again), plus the item ID,
 * barcode and weight for reference. RATION's own products only: shops' items and loose basins stay out.
 */
const exportProducts = async (products: ProductRow[], categories: { id: string; slug: string }[]) => {
  const [brands, shelves] = await Promise.all([listBrands(), productShelves()]);
  const brandName = new Map(brands.map((b) => [b.id, b.name]));
  const slug = new Map(categories.map((c) => [c.id, c.slug]));
  const rupee = (p: number) => (p / 100).toFixed(2);
  const rows = products
    .filter((p) => !p.owner_store_id && !p.is_basin)
    .map((p) => [
      p.slug, p.name, p.brand_id ? brandName.get(p.brand_id) ?? "" : "",
      (shelves.get(p.id) ?? [p.category_id]).map((id) => slug.get(id)).filter(Boolean).join("|"),
      p.unit_label, rupee(p.mrp), rupee(p.price), p.tax_rate, p.hsn_code, p.description, p.images[0] ?? "", p.image_credit,
      p.is_veg === null ? "" : p.is_veg ? "veg" : "non-veg", p.tags.join("|"), yesNo(p.orderable), yesNo(p.is_active), "",
      p.packed_by, p.manufacturer, p.manufacturer_address, p.country_of_origin, p.best_before, p.customer_care,
      p.item_code, p.barcode, p.weight_g, p.cold_chain ?? "",
    ]);
  downloadCsv(`products-${indiaDay()}.csv`, [
    ["slug", "name", "brand", "subcategories", "unit_label", "mrp", "price", "tax_rate", "hsn_code", "description", "image_url", "image_credit", "is_veg", "tags", "orderable", "active", "stock",
      "packed_by", "manufacturer", "manufacturer_address", "country_of_origin", "best_before", "customer_care", "item_code", "barcode", "weight_g", "cold_chain"],
    ...rows,
  ]);
};

const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

const empty = (categoryId: string): Partial<ProductRow> => ({ name: "", slug: "", category_id: categoryId, unit_label: "", mrp: 0, price: 0, tax_rate: 0, images: [], tags: [], is_veg: null, is_active: true, orderable: true, description: "", brand_id: null, hsn_code: null, image_credit: null, weight_g: null, cold_chain: null });

function ProductForm({ initial, onDone }: { initial: Partial<ProductRow>; onDone: () => void }) {
  const qc = useQueryClient();
  const categories = useQuery({ queryKey: qk.categories, queryFn: admin.categories.list });
  const [f, setF] = useState(initial);
  const [mrp, setMrp] = useState(rupees(initial.mrp));
  const [price, setPrice] = useState(rupees(initial.price));
  const [tags, setTags] = useState((initial.tags ?? []).join(", "));
  const brands = useQuery({ queryKey: ["admin-brands"], queryFn: listBrands });
  const [brand, setBrand] = useState<string | null>(null);
  const brandText = brand ?? brands.data?.find((b) => b.id === initial.brand_id)?.name ?? "";
  const [weight, setWeight] = useState(initial.weight_g ? String(initial.weight_g) : "");
  const [shelfLife, setShelfLife] = useState(initial.shelf_life_days ? String(initial.shelf_life_days) : "");
  // "Researched, to review" marks next to the researched values (0109).
  const legal = useProductLegal(initial.id);
  const mark = (field: Parameters<typeof markFor>[1]) => <MarkNote mark={(legal.data?.marks ?? []).find((m) => m.field === field && m.target === "product")} className="mt-1" />;
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const set = <K extends keyof ProductRow>(k: K, v: ProductRow[K]) => setF((x) => ({ ...x, [k]: v }));

  const save = useMutation({
    mutationFn: async () => {
      if (!f.name || !f.category_id || !f.unit_label) throw new Error("Name, category and unit are required");
      const m = toPaise(mrp), p = toPaise(price);
      if (p <= 0 || p > m) throw new Error("Price must be positive and not above MRP");
      const hsn = (f.hsn_code ?? "").replace(/\s/g, "");
      if (hsn && !/^\d{4,8}$/.test(hsn)) throw new Error("The HSN code is 4 to 8 digits.");
      const grams = weight.trim() ? Number(weight) : null;
      if (grams !== null && (!Number.isInteger(grams) || grams <= 0)) throw new Error("The weight is in whole grams, more than 0.");
      const days = shelfLife.trim() ? Number(shelfLife) : null;
      if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) throw new Error("The shelf life is a whole number of days, from 1 to 3650.");
      const brandId = brandText.trim() ? await brandByName(brandText, brands.data ?? []) : null;
      return saveProduct({ ...f, name: f.name, slug: f.slug || slugify(f.name), category_id: f.category_id, unit_label: f.unit_label, mrp: m, price: p, tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        brand_id: brandId, hsn_code: hsn || null, image_credit: f.image_credit?.trim() || null, weight_g: grams, shelf_life_days: days, orderable: f.orderable ?? true });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: qk.products }); void qc.invalidateQueries({ queryKey: ["admin-brands"] }); void qc.invalidateQueries({ queryKey: ["product-legal"] }); void qc.invalidateQueries({ queryKey: ["details-to-review"] }); onDone(); },
    onError: (e) => setError(productError(e)),
  });

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const url = await admin.uploadImage("product-images", file, `${f.slug || slugify(f.name || "product")}-${Date.now()}.${file.name.split(".").pop()}`);
      set("images", [...(f.images ?? []), url]);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setUploading(false);
    }
  };

  return (
    <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Name" value={f.name ?? ""} onChange={(e) => { set("name", e.target.value); if (!initial.id) set("slug", slugify(e.target.value)); }} required />
      <Field label="Slug" value={f.slug ?? ""} onChange={(e) => set("slug", e.target.value)} />
      <Select label="Category" value={f.category_id ?? ""} onChange={(e) => set("category_id", e.target.value)}>
        <option value="">Choose…</option>
        {(categories.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.parent_id ? "— " : ""}{c.name}</option>)}
      </Select>
      <Field label="Unit label (e.g. 500 g, 1 L, 6 pcs)" value={f.unit_label ?? ""} onChange={(e) => set("unit_label", e.target.value)} required />
      <Field label="Barcode (EAN / UPC, optional)" value={f.barcode ?? ""} onChange={(e) => set("barcode", e.target.value.replace(/\D/g, "") || null)} inputMode="numeric" maxLength={14} placeholder="Scan or type the 8 to 14 digits" />
      <div>
        <Field label="Brand (optional)" value={brandText} onChange={(e) => setBrand(e.target.value)} list="product-brands" placeholder="Type or pick; a new name adds the brand" maxLength={80} />
        <datalist id="product-brands">{(brands.data ?? []).map((b) => <option key={b.id} value={b.name} />)}</datalist>
      </div>
      <Field label="HSN code (4 to 8 digits, for GST bills)" value={f.hsn_code ?? ""} onChange={(e) => set("hsn_code", e.target.value.replace(/\D/g, "") || null)} inputMode="numeric" maxLength={8} />
      <div className="space-y-1">
        <Checkbox label="Cold chain (kept cold from intake to the door)" checked={!!f.cold_chain} onChange={(e) => set("cold_chain", e.target.checked ? "chilled" : null)} />
        {f.cold_chain ? (
          <Select aria-label="Cold chain" value={f.cold_chain} onChange={(e) => set("cold_chain", e.target.value as "chilled" | "frozen")}>
            <option value="chilled">Chilled (2 to 8 °C)</option>
            <option value="frozen">Frozen (−18 °C)</option>
          </Select>
        ) : null}
        <p className="text-xs text-muted">Cold items are picked last, packed in the insulated bag, delivered first, and asked &quot;arrived cold?&quot; at intake.</p>
      </div>
      <Field label="Weight in grams (packed, for the rider's bag)" value={weight} onChange={(e) => setWeight(e.target.value.replace(/\D/g, ""))} inputMode="numeric" maxLength={6} placeholder="e.g. 520" />
      <Field label="MRP (₹)" value={mrp} onChange={(e) => setMrp(e.target.value)} inputMode="decimal" />
      <div><Field label="Selling price (₹)" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />{mark("price")}</div>
      <div>
        <Select label="GST rate" value={String(Number(f.tax_rate ?? 0))} onChange={(e) => set("tax_rate", Number(e.target.value))}>
          {GST_RATES.includes(Number(f.tax_rate ?? 0)) ? null : <option value={String(Number(f.tax_rate))}>{Number(f.tax_rate)}% (no longer a GST rate)</option>}
          {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
        </Select>
        {mark("tax_rate")}
      </div>
      <Field label="Tags (comma separated)" value={tags} onChange={(e) => setTags(e.target.value)} />
      <label className="block space-y-1 text-sm md:col-span-2"><span className="font-medium">Description</span><textarea value={f.description ?? ""} onChange={(e) => set("description", e.target.value)} rows={3} className="w-full rounded-lg border border-line bg-card p-2 text-sm" /></label>
      <div className="flex flex-wrap items-center gap-4 md:col-span-2">
        <Select label="Diet" value={f.is_veg === null || f.is_veg === undefined ? "" : f.is_veg ? "veg" : "nonveg"} onChange={(e) => set("is_veg", e.target.value === "" ? null : e.target.value === "veg")}><option value="">Not applicable</option><option value="veg">Vegetarian</option><option value="nonveg">Non-vegetarian</option></Select>
        <Checkbox label="Active (visible to customers)" checked={!!f.is_active} onChange={(e) => set("is_active", e.target.checked)} disabled={!!f.is_basin} />
        <Checkbox label="Orderable (unticked: shown as Coming soon)" checked={f.orderable ?? true} onChange={(e) => set("orderable", e.target.checked)} disabled={!!f.is_basin} />
      </div>
      <fieldset className="grid gap-3 rounded-lg border border-line p-3 md:col-span-2 md:grid-cols-2">
        <legend className="px-1 text-sm font-medium">Product details (shown on the product page, as printed on the pack)</legend>
        <Select label="Who packs it" value={f.packed_by ?? ""} onChange={(e) => set("packed_by", (e.target.value || null) as PackedBy | null)}>
          <option value="">{f.brand_id ? "The brand (not set yet)" : "Not set"}</option>
          {(Object.keys(PACKED_BY_LABEL) as PackedBy[]).map((k) => <option key={k} value={k}>{PACKED_BY_LABEL[k]}</option>)}
        </Select>
        <div><Field label="Manufacturer or packer" value={f.manufacturer ?? ""} onChange={(e) => set("manufacturer", e.target.value || null)} maxLength={200} placeholder={legal.data?.brand?.manufacturer ? `From the brand: ${legal.data.brand.manufacturer}` : undefined} />{mark("manufacturer")}</div>
        <div className="md:col-span-2"><Field label="Their address" value={f.manufacturer_address ?? ""} onChange={(e) => set("manufacturer_address", e.target.value || null)} maxLength={500} placeholder={legal.data?.brand?.manufacturer_address && !f.manufacturer ? `From the brand: ${legal.data.brand.manufacturer_address}` : undefined} />{mark("manufacturer_address")}</div>
        <div><Field label="Country of origin" value={f.country_of_origin ?? ""} onChange={(e) => set("country_of_origin", e.target.value || null)} maxLength={80} placeholder={legal.data?.brand?.country_of_origin ? `From the brand: ${legal.data.brand.country_of_origin}` : undefined} />{mark("country_of_origin")}</div>
        <Field label="Best before (e.g. 6 months from packing)" value={f.best_before ?? ""} onChange={(e) => set("best_before", e.target.value || null)} maxLength={120} />
        <div><Field label="Shelf life in days (when the pack's best before is not typed in)" value={shelfLife} onChange={(e) => setShelfLife(e.target.value.replace(/\D/g, ""))} inputMode="numeric" maxLength={4} placeholder="Empty: the kind's shelf life (Settings)" />{mark("shelf_life_days")}</div>
        <div className="md:col-span-2"><Field label="Customer care (phone, email)" value={f.customer_care ?? ""} onChange={(e) => set("customer_care", e.target.value || null)} maxLength={300} placeholder={legal.data?.brand?.customer_care ? `From the brand: ${legal.data.brand.customer_care}` : undefined} />{mark("customer_care")}</div>
        <p className="text-xs text-muted md:col-span-2">Net quantity is the unit label. Empty fields take the brand&apos;s details (below, once saved). Loose and unbranded items show &ldquo;Packed by RationMart&rdquo; with the store&apos;s address and FSSAI number instead.</p>
      </fieldset>
      <div className="md:col-span-2">
        <p className="text-sm font-medium">Photos</p>
        <p className="text-xs text-muted">Front, back with the label details, size in hand: customers swipe through them in this order. The first is the main photo.</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {(f.images ?? []).map((u, i) => (
            <span key={u} className="relative flex flex-col items-center gap-0.5">
              <Image src={u} alt={`Photo ${i + 1}`} width={64} height={64} className={`h-16 w-16 rounded-lg object-cover ${i === 0 ? "ring-2 ring-primary-ink" : ""}`} unoptimized />
              <button type="button" onClick={() => set("images", (f.images ?? []).filter((x) => x !== u))} className="absolute -right-1 -top-1 rounded-full bg-danger px-1 text-xs text-on-primary" aria-label={`Remove photo ${i + 1}`}>✕</button>
              {i === 0 ? <span className="text-[10px] text-muted">Main</span> : <button type="button" className="text-[10px] text-primary-ink" onClick={() => set("images", [u, ...(f.images ?? []).filter((x) => x !== u)])}>Make main</button>}
            </span>
          ))}
          <label className="cursor-pointer rounded-lg border border-dashed border-line px-3 py-2 text-sm text-muted hover:border-primary-ink">{uploading ? "Uploading…" : "+ Upload"}<input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>
        </div>
        <div className="mt-2"><Field label="Photo credit (for openly licensed photos, optional)" value={f.image_credit ?? ""} onChange={(e) => set("image_credit", e.target.value || null)} maxLength={300} placeholder="e.g. Photo: Jane Doe, CC BY-SA 4.0, Wikimedia Commons" /></div>
      </div>
      {error ? <p className="text-sm text-danger-ink md:col-span-2">{error}</p> : null}
      <div className="flex gap-2 md:col-span-2"><Button type="submit" loading={save.isPending}>Save product</Button><Button type="button" variant="ghost" onClick={onDone}>Cancel</Button></div>
    </form>
  );
}

/** The item's own Telugu and Hindi names (otherwise customers see the everyday word for what it is). */
function LocalNames({ productId }: { productId: string }) {
  const names = useQuery({ queryKey: ["product-names", productId], queryFn: () => usp.admin.productNames(productId) });
  const [te, setTe] = useState<string | null>(null);
  const [hi, setHi] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: async () => {
      if (te !== null) await usp.admin.setProductName(productId, "te", te);
      if (hi !== null) await usp.admin.setProductName(productId, "hi", hi);
    },
    onSuccess: () => setSaved(true),
  });
  return (
    <div className="mt-4 grid gap-3 border-t border-line-soft pt-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
      <Field label="Telugu name (optional)" lang="te" value={te ?? names.data?.te ?? ""} onChange={(e) => { setTe(e.target.value); setSaved(false); }} placeholder="e.g. కందిపప్పు" />
      <Field label="Hindi name (optional)" lang="hi" value={hi ?? names.data?.hi ?? ""} onChange={(e) => { setHi(e.target.value); setSaved(false); }} placeholder="e.g. अरहर दाल" />
      <Button type="button" variant="secondary" loading={save.isPending} onClick={() => save.mutate()}>{saved ? "Saved" : "Save names"}</Button>
      <p className="text-xs text-muted md:col-span-3">Used by search only (customers do not see them for now). Left empty, search uses the everyday word for the item (Admin &gt; Words, plan and freshness).</p>
    </div>
  );
}

export default function ProductsPage() {
  const products = useQuery({ queryKey: PRODUCTS_KEY, queryFn: listProducts });
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const categories = useQuery({ queryKey: qk.categories, queryFn: admin.categories.list });
  const [chosen, setChosen] = useState<Partial<ProductRow> | null>(null);
  // Products > To review opens a product here (?edit=<product id>), until the form is closed.
  const [linked, setLinked] = useState<string | null>(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("edit")));
  const editing = chosen ?? (linked ? products.data?.find((x) => x.id === linked) ?? null : null);
  const setEditing = (p: Partial<ProductRow> | null) => { setChosen(p); setLinked(null); };
  const [filter, setFilter] = useState("");
  // A warning list, not a block: packed items whose legal details are not complete yet.
  const [noDetails, setNoDetails] = useState(false);
  const catName = (id: string) => categories.data?.find((c) => c.id === id)?.name ?? "";
  const brands = useQuery({ queryKey: ["admin-brands"], queryFn: listBrands });
  const brandOf = (p: ProductRow) => brands.data?.find((b) => b.id === p.brand_id) ?? null;
  const missing = (p: ProductRow) => missingLegalDetails(p, brandOf(p));
  const shown = (products.data ?? []).filter((p) => `${p.name} ${p.item_code ?? ""}`.toLowerCase().includes(filter.toLowerCase()) && (!noDetails || (p.is_active && missing(p).length > 0)));
  return (
    <div className="space-y-4">
      <PageHead crumb="Catalogue" title="Products" sub="Every item customers can buy: its price, photos, legal details and sizes." actions={<>
        <Link href="/products/review" className="inline-flex h-10 items-center rounded-btn border border-line bg-card px-3 text-sm font-bold text-primary-ink hover:bg-mint">To review</Link>
        <Link href="/products/sizes" className="inline-flex h-10 items-center rounded-btn border border-line bg-card px-3 text-sm font-bold text-primary-ink hover:bg-mint">Sizes</Link>
        <Link href="/products/import" className="inline-flex h-10 items-center rounded-btn border border-line bg-card px-3 text-sm font-bold text-primary-ink hover:bg-mint">Import CSV</Link>
        <Link href="/settings#banned-goods" className="inline-flex h-10 items-center rounded-btn border border-line bg-card px-3 text-sm font-bold text-primary-ink hover:bg-mint">Banned goods</Link>
        <Button variant="secondary" loading={exporting} disabled={!products.data?.length} onClick={() => {
          setExporting(true);
          setExportError(null);
          exportProducts(products.data ?? [], categories.data ?? []).catch((e: unknown) => setExportError(describeError(e))).finally(() => setExporting(false));
        }}>Export CSV</Button>
        <Button onClick={() => setEditing(empty(categories.data?.[0]?.id ?? ""))}>+ New product</Button>
      </>} />
      <div className="flex flex-wrap items-center gap-3">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search by name or item ID" aria-label="Search products by name or item ID" className="h-9 w-72 max-w-full rounded-btn border border-line bg-card px-3 text-sm" />
        <Checkbox label={`Packed items without legal details (${(products.data ?? []).filter((p) => p.is_active && missing(p).length).length})`} checked={noDetails} onChange={(e) => setNoDetails(e.target.checked)} />
      </div>
      {exportError ? <p className="text-sm text-danger-ink">{exportError}</p> : null}
      {editing ? (
        <Card title={editing.id ? "Edit product" : "New product"}>
          <ProductForm initial={editing} onDone={() => setEditing(null)} />
          {editing.id ? <LocalNames key={editing.id} productId={editing.id} /> : null}
          {editing.id ? <LegalDetailsPanel key={`legal-${editing.id}`} productId={editing.id} /> : null}
        </Card>
      ) : null}
      {products.isLoading ? <Spinner /> : !shown.length ? (
        products.data?.length ? <EmptyNote title="No product matches">Clear the search or untick the filter to see every product.</EmptyNote>
          : <EmptyNote title="No products yet">Add one with + New product, or many at once with Import CSV.</EmptyNote>
      ) : (
        <Table head={["Item ID", "Product", "Category", "MRP", "Price", "Active", ""]}>
          {shown.map((p) => (
            <tr key={p.id}>
              <td className="px-3 py-2 font-mono text-xs text-muted">{p.item_code}</td>
              <td className="px-3 py-2"><span className="flex items-center gap-2">{p.images[0] ? <Image src={p.images[0]} alt="" width={32} height={32} className="h-8 w-8 rounded object-cover" unoptimized /> : <span className="h-8 w-8 rounded bg-mint" />}<span><span className="font-medium">{p.name}</span><span className="block text-xs text-muted">{p.unit_label}{p.is_basin ? " · loose basin (stock only)" : p.group_id ? " · a size" : ""}</span>{missing(p).length ? <span className="block text-xs text-gold-ink">Missing: {missing(p).join(", ")}</span> : null}</span></span></td>
              <td className="px-3 py-2 text-muted">{catName(p.category_id)}</td>
              <td className="px-3 py-2">₹{rupees(p.mrp)}</td>
              <td className="px-3 py-2 font-semibold">₹{rupees(p.price)}</td>
              <td className="px-3 py-2">{p.is_active ? (p.orderable ? <Badge value="approved" label="Yes" /> : <Badge value="pending" label="Coming soon" />) : <Badge value="closed" label="No" />}</td>
              <td className="px-3 py-2 text-right"><Button size="sm" variant="secondary" onClick={() => setEditing(p)}>Edit</Button></td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
