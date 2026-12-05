import type { SupabaseClient } from "@supabase/supabase-js";

import type { BrowseOptions, BrowsePage } from "./browse";
import type { Client } from "./client";
import { LIST_AVAILABLE, listSectionOf, type ListSection } from "./explore";

/** Tables and functions newer than the generated database types (0072: sizes, product details). */
const raw = (client: Client) => client as unknown as SupabaseClient;

export interface Category {
  id: string;
  parent_id: string | null;
  name: string;
  slug: string;
  image_url: string | null;
  sort_order: number;
  icon: string | null;
  description: string | null;
}

export interface Banner {
  id: string;
  title: string | null;
  image_url: string;
  target_type: string | null;
  target_id: string | null;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  unit_label: string;
  mrp: number;
  /** Effective selling price for the current store (inventory override applied). */
  price: number;
  images: string[];
  is_veg: boolean | null;
  category_id: string;
  brand_name: string | null;
  /** Units available to sell at the current store (on a default list, without a store: LIST_AVAILABLE). */
  available: number;
  /** Offered at the current store (false: in its inventory but not offered). Absent from search results. */
  listed?: boolean;
  /** false: listed but not yet sold ("Coming soon"); the database refuses orders for it. */
  orderable: boolean;
  /** Attribution required by the image licence, shown on the product page. */
  image_credit?: string | null;
  /**
   * The product this size belongs to, when it has several sizes (a live group: loose items weighed
   * from one basin, or branded pack sizes). Null or absent: a product on its own, as before.
   */
  group?: ProductGroup | null;
  /**
   * Every size the store offers (this one included), smallest first, on a product card or page
   * when there is more than one. "Add" then opens the size picker.
   */
  sizes?: Product[];
  /** The lowest price among the sizes ("from ₹X"). */
  from_price?: number;
  /** Few left of this size (the size picker says so). */
  few_left?: boolean;
  /** Customers' average stars and how many rated it; shown only once ratingShown says so (browse.ts). */
  rating_avg?: number | null;
  rating_count?: number;
}

export interface ProductGroup {
  id: string;
  name: string;
  /** loose: every size is weighed from one basin count; branded: pack sizes, each with its own stock. */
  kind: "loose" | "branded";
  default_product_id: string | null;
}

/** The "Product details" block (point 79; 0109): what the law asks the page to show. */
export interface ProductDetails {
  /** packed: branded or supplier-packed; loose: a loose or unbranded item packed by RationMart; null: nothing to show. */
  kind: "packed" | "loose" | null;
  packed_by: "brand" | "supplier" | "we_pack" | null;
  /** "Manufacturer", "Packer", "Importer", "Marketer", "Manufacturer or packer"; "Packed by" for a loose item (0109). */
  maker_label?: string | null;
  /** The maker (the product's own, else its brand's); "RationMart" for a loose item. */
  manufacturer: string | null;
  /** The maker's address; a loose item: the store's address (the registered office before a location is set). */
  manufacturer_address: string | null;
  country_of_origin: string | null;
  net_quantity: string;
  /** From the pack, else the shelf life ("6 months from packing"). */
  best_before: string | null;
  shelf_life_days?: number | null;
  customer_care: string | null;
  /** A loose item: the best-before date of the basin's batch sold first, when it has one. */
  basin_best_before: string | null;
  store_fssai: string | null;
}

/** "Packed fresh for your order from our loose stock · Net quantity as ordered · FSSAI ..." */
export const looseDetailsLine = (d: Pick<ProductDetails, "store_fssai">): string =>
  `Packed fresh for your order from our loose stock · Net quantity as ordered${d.store_fssai ? ` · FSSAI ${d.store_fssai}` : ""}`;

/**
 * What a product page lists in its details block, in order (empty values left out): the maker with
 * its label (a loose item: "Packed by RationMart"), address, country of origin, net quantity, best
 * before and customer care. A loose item's basin date, when given, is its best before.
 */
export const productDetailRows = (d: ProductDetails, basinBestBefore?: string | null): [string, string][] =>
  (
    [
      [d.maker_label ?? (d.packed_by === "supplier" ? "Packer" : "Manufacturer or packer"), d.manufacturer],
      ["Address", d.manufacturer_address],
      ["Country of origin", d.country_of_origin],
      ["Net quantity", d.net_quantity],
      ["Best before", (d.kind === "loose" && basinBestBefore) || d.best_before],
      ["Customer care", d.customer_care],
    ] as [string, string | null | undefined][]
  ).filter((r): r is [string, string] => !!r[1]);

/** Base amount of a size label (as the database's size_parse, 0072): grams, millilitres or pieces. */
export const sizeAmount = (label: string): { amount: number; unit: "g" | "ml" | "piece" } | null => {
  let v = label.toLowerCase().trim().replace(/\s+/g, " ");
  const times = /^(\d+) ?x ?(\d+(?:\.\d+)?) ?(kg|kgs|g|gm|gms|grams?|l|ltr|litres?|liters?|ml)$/.exec(v);
  if (times) v = `${Number(times[1]) * Number(times[2])} ${times[3]}`;
  const m = /^(\d+(?:\.\d+)?) ?(kg|kgs|kilos?|g|gm|gms|grams?|l|ltr|litres?|liters?|ml)$/.exec(v);
  if (m) {
    const n = Number(m[1]);
    if (/^(kg|kgs|kilos?)$/.test(m[2])) return { amount: Math.round(n * 1000), unit: "g" };
    if (/^(l|ltr|litres?|liters?)$/.test(m[2])) return { amount: Math.round(n * 1000), unit: "ml" };
    return { amount: Math.round(n), unit: m[2] === "ml" ? "ml" : "g" };
  }
  const pieces = /^(\d+) ?(pc|pcs|piece|pieces|nos|no)$/.exec(v) ?? /^pack of (\d+)$/.exec(v);
  if (pieces) return { amount: Number(pieces[1]), unit: "piece" };
  const dozen = /^(\d+)? ?dozens?$/.exec(v);
  if (dozen) return { amount: (dozen[1] ? Number(dozen[1]) : 1) * 12, unit: "piece" };
  return null;
};

/**
 * The unit sale price (Legal Metrology, from memory: the prime review confirms): the price per kg
 * or per litre for a weight or volume, per piece for a pack of several. Null when the size is not a
 * measure (a set, a bunch) or is a single piece. Paise, rounded.
 */
export const unitPrice = (price: number, unitLabel: string): { paise: number; per: "kg" | "litre" | "piece" } | null => {
  const s = sizeAmount(unitLabel);
  if (!s || s.amount <= 0 || !(price > 0)) return null;
  if (s.unit === "piece") return s.amount > 1 ? { paise: Math.round(price / s.amount), per: "piece" } : null;
  return { paise: Math.round((price * 1000) / s.amount), per: s.unit === "g" ? "kg" : "litre" };
};

/** "₹240 per kg", "₹62.50 per litre", "₹5 per piece"; null when there is none (see unitPrice). */
export const unitPriceText = (price: number, unitLabel: string): string | null => {
  const u = unitPrice(price, unitLabel);
  if (!u) return null;
  const rupees = u.paise / 100;
  const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2, maximumFractionDigits: Number.isInteger(rupees) ? 0 : 2 }).format(rupees);
  return `${money} per ${u.per}`;
};

/** A card with several sizes: "Add" opens the size picker. */
export const hasSizes = (p: Pick<Product, "sizes">): boolean => (p.sizes?.length ?? 0) > 1;

// store_stock (0087) is what customers see of a location's inventory: its price, whether it is
// listed, and available = the database's public.available(inventory) up to 50 (free stock, or for a
// B2B shop that reviews every order, any product it lists). The inventory itself is for the store.
/** Products that can be ordered first, out-of-stock ones after, each group in its given order. */
const inStockFirst = (list: Product[]): Product[] => [...list.filter((p) => p.available > 0), ...list.filter((p) => p.available <= 0)];

const GROUP_COLUMNS = "group_id, size_sort, size_amount, product_groups!products_group_id_fkey(id, name, kind, status, default_product_id)";
const PRODUCT_COLUMNS =
  `id, slug, name, description, unit_label, mrp, price, images, is_veg, category_id, orderable, image_credit, rating_avg, rating_count, brands(name), store_stock!inner(store_id, price_override, listed, available), ${GROUP_COLUMNS}`;

type ProductRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  unit_label: string;
  mrp: number;
  price: number;
  images: string[];
  is_veg: boolean | null;
  category_id: string;
  orderable: boolean;
  image_credit: string | null;
  rating_avg?: number | string | null;
  rating_count?: number | null;
  brands: { name: string } | null;
  store_stock: { store_id: string; price_override: number | null; listed: boolean; available: number | null }[];
  group_id?: string | null;
  size_sort?: number | null;
  size_amount?: number | null;
  product_groups?: { id: string; name: string; kind: "loose" | "branded"; status: string; default_product_id: string | null } | null;
};

/** Only live groups reach customers (the database hides proposed ones from them; staff see them). */
const liveGroup = (g: ProductRow["product_groups"]): ProductGroup | null =>
  g && g.status === "ok" ? { id: g.id, name: g.name, kind: g.kind, default_product_id: g.default_product_id } : null;

const toProduct = (r: ProductRow): Product => {
  const inv = r.store_stock[0];
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    unit_label: r.unit_label,
    mrp: r.mrp,
    price: inv?.price_override ?? r.price,
    images: r.images ?? [],
    is_veg: r.is_veg,
    category_id: r.category_id,
    brand_name: r.brands?.name ?? null,
    available: inv ? (inv.listed ? (inv.available ?? 0) : 0) : 0,
    listed: inv?.listed ?? false,
    orderable: r.orderable,
    image_credit: r.image_credit,
    group: liveGroup(r.product_groups),
    rating_avg: r.rating_avg == null ? null : Number(r.rating_avg),
    rating_count: r.rating_count ?? 0,
  };
};

/** Sizes in the picker's order: by the group's sort, then the amount. */
const bySize = (rows: ProductRow[]) => [...rows].sort((a, b) => (a.size_sort ?? 0) - (b.size_sort ?? 0) || (a.size_amount ?? 0) - (b.size_amount ?? 0));

/**
 * One card per product with sizes (pure; the website, the app and the tests use it). Each grouped
 * product in `list` is replaced by its card where the first of its sizes appears, the others are
 * dropped. The card is the default size, or the first size in stock when the default is out; it
 * carries every size and the lowest price. Products without sizes stay as they are.
 */
/**
 * customer build (r1): the stock part of a product card's last line, by the same Console value as the
 * size cards' "Few left" (Console > Sizes, size_settings.few_left_at; 5 to start, and while it loads):
 * "N left" at that number or fewer, else "In stock". (The words "N left" are To-discuss #180.)
 */
export const FEW_LEFT_AT_START = 5;
export const cardStockLine = (available: number, fewLeftAt: number | null | undefined): string =>
  available <= (fewLeftAt ?? FEW_LEFT_AT_START) ? `${available} left` : "In stock";

export const groupSizes = (list: Product[], sizesByGroup: Map<string, Product[]>, fewLeftAt: number): Product[] => {
  const seen = new Set<string>();
  const out: Product[] = [];
  for (const p of list) {
    const sizes = p.group ? sizesByGroup.get(p.group.id) : undefined;
    if (!p.group || !sizes || sizes.length < 2) {
      out.push(p);
      continue;
    }
    if (seen.has(p.group.id)) continue;
    seen.add(p.group.id);
    const marked = sizes.map((s) => ({ ...s, few_left: s.orderable !== false && s.available > 0 && s.available <= fewLeftAt }));
    const inStock = marked.filter((s) => s.orderable !== false && s.available > 0);
    const def = marked.find((s) => s.id === p.group!.default_product_id);
    const card = def && (def.available > 0 || !inStock.length) ? def : (inStock[0] ?? marked[0]);
    const from = Math.min(...(inStock.length ? inStock : marked).map((s) => s.price));
    out.push({ ...card, sizes: marked, from_price: from });
  }
  return out;
};

// Without a location the catalogue reads the section's active default list (0098, explore.ts): the
// same products, with the list's price and no stock. "storeId" below is a catalogue source: a
// store's id or "list:dark_store" / "list:godown".
const LIST_COLUMNS =
  `id, slug, name, description, unit_label, mrp, price, images, is_veg, category_id, orderable, image_credit, rating_avg, rating_count, brands(name), ${GROUP_COLUMNS}`;

/** A product of a default list, as a store's product: the list price, offered, nothing counted. */
const listProduct = (r: Omit<ProductRow, "store_stock">, price: number): Product =>
  toProduct({ ...r, store_stock: [{ store_id: "", price_override: price, listed: true, available: LIST_AVAILABLE }] });

export const createCatalogApi = (client: Client) => {
  // speed build (0152): the last category list per location with its tag, for "nothing changed" answers.
  const categoryTags = new Map<string, { etag: string; list: Category[] }>();
  /** The list's products among `ids` (in no particular order); those not on the list are left out. */
  const listByIds = async (section: ListSection, ids: string[]): Promise<Product[]> => {
    if (!ids.length) return [];
    const prices = await raw(client).rpc("default_list_prices", { p_section: section, p_product_ids: ids });
    if (prices.error) throw prices.error;
    const priceOf = new Map(((prices.data ?? []) as { product_id: string; price: number }[]).map((x) => [x.product_id, Number(x.price)]));
    if (!priceOf.size) return [];
    const rows = await raw(client).from("products").select(LIST_COLUMNS).in("id", [...priceOf.keys()]);
    if (rows.error) throw rows.error;
    return bySize((rows.data ?? []) as unknown as ProductRow[]).map((r) => listProduct(r, priceOf.get(r.id)!));
  };
  /** In the order of `ids`. */
  const listInOrder = async (section: ListSection, ids: string[]): Promise<Product[]> => {
    const byId = new Map((await listByIds(section, ids)).map((p) => [p.id, p]));
    return ids.map((id) => byId.get(id)).filter((p): p is Product => !!p);
  };
  /** One card per product with sizes, from the sizes on the list (no stock: never "few left"). */
  const listWithSizes = async (section: ListSection, list: Product[]): Promise<Product[]> => {
    const groups = [...new Set(list.map((p) => p.group?.id).filter((x): x is string => !!x))];
    if (!groups.length) return list;
    const members = await raw(client).from("products").select("id").in("group_id", groups).eq("is_active", true);
    if (members.error) throw members.error;
    const byGroup = new Map<string, Product[]>();
    for (const p of await listByIds(section, ((members.data ?? []) as { id: string }[]).map((m) => m.id))) {
      if (p.group) byGroup.set(p.group.id, [...(byGroup.get(p.group.id) ?? []), p]);
    }
    return groupSizes(list, byGroup, 0);
  };
  /** A page of the list (default_list_browse), as browse_products' page. */
  const listBrowse = async (section: ListSection, categoryIds: string[] | null, options: BrowseOptions, offset: number, pageSize: number): Promise<BrowsePage> => {
    const { data, error } = await raw(client).rpc("default_list_browse", {
      p_section: section,
      p_category_ids: categoryIds?.length ? categoryIds : null,
      p_sort: options.sort ?? "shelf",
      p_veg: options.veg ?? null,
      p_brand: options.brand ?? null,
      p_offset: offset,
      p_limit: pageSize,
    });
    if (error) throw error;
    const r = data as { ids: string[]; total: number; brands: { name: string; count: number }[]; has_veg: boolean; veg_hidden?: number };
    const products = r.ids.length ? await listWithSizes(section, await listInOrder(section, r.ids)) : [];
    const next = offset + r.ids.length;
    return { products, total: r.total, brands: r.brands, hasVeg: r.has_veg, vegHidden: r.veg_hidden ?? 0, nextOffset: next < r.total && r.ids.length ? next : null };
  };

  /** Every offered size of the live groups among `list`, and the few-left setting. */
  const sizesFor = async (storeId: string, list: Product[]): Promise<{ byGroup: Map<string, Product[]>; fewLeftAt: number }> => {
    const ids = [...new Set(list.map((p) => p.group?.id).filter((x): x is string => !!x))];
    if (!ids.length) return { byGroup: new Map(), fewLeftAt: 0 };
    const [rows, settings] = await Promise.all([
      raw(client).from("products").select(PRODUCT_COLUMNS).in("group_id", ids).eq("is_active", true).eq("store_stock.store_id", storeId).eq("store_stock.listed", true),
      raw(client).from("size_settings").select("few_left_at").maybeSingle(),
    ]);
    if (rows.error) throw rows.error;
    const byGroup = new Map<string, Product[]>();
    for (const r of bySize((rows.data ?? []) as unknown as ProductRow[])) {
      const p = toProduct(r);
      if (!p.group) continue;
      byGroup.set(p.group.id, [...(byGroup.get(p.group.id) ?? []), p]);
    }
    return { byGroup, fewLeftAt: (settings.data as { few_left_at: number } | null)?.few_left_at ?? 5 };
  };
  const withSizes = async (storeId: string, list: Product[]): Promise<Product[]> => {
    const { byGroup, fewLeftAt } = await sizesFor(storeId, list);
    return byGroup.size ? groupSizes(list, byGroup, fewLeftAt) : list;
  };

  return {
    /** customer build (r1): Console > Sizes' "Few left" number, for the product cards too (5 when unset). */
    fewLeftAt: async (): Promise<number> => {
      const { data, error } = await raw(client).from("size_settings").select("few_left_at").maybeSingle();
      if (error) throw error;
      return (data as { few_left_at: number } | null)?.few_left_at ?? FEW_LEFT_AT_START;
    },
    /**
     * The category tree for a location's customers: RATION's, or at a B2B shop the shop's own
     * arrangement (renamed, hidden and reordered categories, and its own). Without a location, RATION's.
     */
    categories: async (storeId?: string | null): Promise<Category[]> => {
      const list = listSectionOf(storeId);
      // speed build (0152): "nothing changed" answers. The list held from the last answer is sent by its
      // tag; the database answers a one-line no when it is the same. Held in memory only.
      const key = `${list ?? "store"}:${storeId ?? ""}`;
      const held = categoryTags.get(key);
      const tagged = await raw(client).rpc("categories_if_changed", { p_store_id: list ? null : storeId || null, p_list: list, p_etag: held?.etag ?? null });
      if (!tagged.error && tagged.data) {
        const r = tagged.data as { changed: boolean; etag: string; categories?: Category[] };
        if (!r.changed && held) return held.list;
        if (r.categories) {
          const fresh = r.categories.map(({ id, parent_id, name, slug, image_url, sort_order, icon, description }) => ({ id, parent_id, name, slug, image_url, sort_order, icon, description }));
          categoryTags.set(key, { etag: r.etag, list: fresh });
          return fresh;
        }
      }
      // A database without the tagged list (before 0152) answers as before.
      const { data, error } = list
        ? await raw(client).rpc("default_list_categories", { p_section: list })
        : await client.rpc("store_categories", { p_store_id: storeId || undefined });
      if (error) throw error;
      return ((data ?? []) as Category[]).map(({ id, parent_id, name, slug, image_url, sort_order, icon, description }) => ({ id, parent_id, name, slug, image_url, sort_order, icon, description }));
    },

    /** The home page's banners for this location and customer (dates and targeting, 0087). */
    banners: async (storeId?: string | null, pincode?: string | null): Promise<Banner[]> => {
      const { data, error } = await raw(client).rpc("customer_banners", { p_store_id: listSectionOf(storeId) ? null : (storeId ?? null), p_pincode: pincode ?? null });
      if (error) throw error;
      return (data ?? []) as Banner[];
    },

    /**
     * Products in a store's inventory, out-of-stock ones included (after the rest). With shelves
     * (category ids), a product appears on every shelf
     * it is linked to (product_categories), in the catalog's shelf order, once even when it sits
     * on several of the requested shelves.
     */
    products: async (storeId: string, categoryIds?: string[], limit = 200): Promise<Product[]> => {
      const list = listSectionOf(storeId);
      if (list) return (await listBrowse(list, categoryIds ?? null, {}, 0, Math.min(limit, 100))).products;
      if (!categoryIds?.length) {
        // Only what this location offers (a not-offered product is not shown at all).
        const { data, error } = await client.from("products").select(PRODUCT_COLUMNS).eq("is_active", true).eq("store_stock.store_id", storeId).eq("store_stock.listed", true).limit(limit).order("name");
        if (error) throw error;
        return inStockFirst(await withSizes(storeId, (data as unknown as ProductRow[]).map(toProduct)));
      }
      // veg build (0180): a shelf's rail comes from browse_products, the category page's own function, so the
      // customer's Vegetarian home choice (non-veg at the bottom or hidden) holds on Home's rails too.
      // Its first page is the shelf's order, in stock first, one card per product with sizes, as before.
      const { data, error } = await raw(client).rpc("browse_products", {
        p_store_id: storeId,
        p_category_ids: categoryIds,
        p_sort: "shelf",
        p_veg: null,
        p_brand: null,
        p_offset: 0,
        p_limit: Math.min(limit, 100),
      });
      if (error) throw error;
      const ids = (data as { ids: string[] }).ids;
      if (!ids.length) return [];
      const rows = await raw(client).from("products").select(PRODUCT_COLUMNS).in("id", ids).eq("store_stock.store_id", storeId).eq("store_stock.listed", true);
      if (rows.error) throw rows.error;
      const byId = new Map(((rows.data ?? []) as unknown as ProductRow[]).map((x) => [x.id, toProduct(x)]));
      return withSizes(storeId, ids.map((id) => byId.get(id)).filter((x): x is Product => !!x));
    },

    /** Current price and stock of specific products at a store (refreshes a saved cart). Unstocked products are left out. */
    byIds: async (storeId: string, ids: string[]): Promise<Product[]> => {
      if (!ids.length) return [];
      const list = listSectionOf(storeId);
      if (list) return listByIds(list, ids);
      const { data, error } = await client.from("products").select(PRODUCT_COLUMNS).in("id", ids).eq("store_stock.store_id", storeId);
      if (error) throw error;
      return (data as unknown as ProductRow[]).map(toProduct);
    },

    /** A product page: the product itself, with its other sizes when it has some (shown to choose from). */
    product: async (storeId: string, slug: string): Promise<Product | null> => {
      const list = listSectionOf(storeId);
      if (list) {
        const found = await raw(client).from("products").select("id").eq("slug", slug).eq("is_active", true).maybeSingle();
        if (found.error) throw found.error;
        const [p] = found.data ? await listByIds(list, [(found.data as { id: string }).id]) : [];
        if (!p) return null;
        const card = (await listWithSizes(list, [p]))[0];
        return card.sizes && card.sizes.length > 1 ? { ...p, sizes: card.sizes, from_price: card.from_price } : p;
      }
      const { data, error } = await client.from("products").select(PRODUCT_COLUMNS).eq("slug", slug).eq("store_stock.store_id", storeId).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const p = toProduct(data as unknown as ProductRow);
      const { byGroup, fewLeftAt } = await sizesFor(storeId, [p]);
      const sizes = p.group ? byGroup.get(p.group.id) : undefined;
      if (!sizes || sizes.length < 2) return p;
      const card = groupSizes([p], byGroup, fewLeftAt)[0];
      return { ...p, sizes: card.sizes, from_price: card.from_price };
    },

    /** The "Product details" block of a product page, for the store serving the customer. */
    details: async (storeId: string, productId: string): Promise<ProductDetails | null> => {
      // Without a store: what the pack says, with RATION's FSSAI number (no basin batch to date).
      const { data, error } = await raw(client).rpc("product_details", { p_store_id: listSectionOf(storeId) ? null : storeId, p_product_id: productId });
      if (error) throw error;
      return (data as ProductDetails | null) ?? null;
    },

    /**
     * One page of a category (or, without shelves, everything the location offers), sorted and
     * filtered in the database (browse_products), so long categories load fully as the customer
     * scrolls. One card per product with sizes; `nextOffset` is null on the last page.
     */
    browse: async (storeId: string, categoryIds: string[] | null, options: BrowseOptions = {}, offset = 0, pageSize = 40): Promise<BrowsePage> => {
      const list = listSectionOf(storeId);
      if (list) return listBrowse(list, categoryIds, options, offset, pageSize);
      const { data, error } = await raw(client).rpc("browse_products", {
        p_store_id: storeId,
        p_category_ids: categoryIds?.length ? categoryIds : null,
        p_sort: options.sort ?? "shelf",
        p_veg: options.veg ?? null,
        p_brand: options.brand ?? null,
        p_offset: offset,
        p_limit: pageSize,
      });
      if (error) throw error;
      const r = data as { ids: string[]; total: number; brands: { name: string; count: number }[]; has_veg: boolean; veg_hidden?: number };
      let products: Product[] = [];
      if (r.ids.length) {
        const rows = await raw(client).from("products").select(PRODUCT_COLUMNS).in("id", r.ids).eq("store_stock.store_id", storeId).eq("store_stock.listed", true);
        if (rows.error) throw rows.error;
        const byId = new Map(((rows.data ?? []) as unknown as ProductRow[]).map((x) => [x.id, toProduct(x)]));
        products = await withSizes(storeId, r.ids.map((id) => byId.get(id)).filter((p): p is Product => !!p));
      }
      const next = offset + r.ids.length;
      return { products, total: r.total, brands: r.brands, hasVeg: r.has_veg, vegHidden: r.veg_hidden ?? 0, nextOffset: next < r.total && r.ids.length ? next : null };
    },

    /** "Similar items": offered here, the same shelf and size (similar_products), in stock first. */
    similar: async (storeId: string, productId: string, limit = 12): Promise<Product[]> => {
      const list = listSectionOf(storeId);
      if (list) {
        const { data, error } = await raw(client).rpc("default_list_similar", { p_section: list, p_product_id: productId, p_limit: limit });
        if (error) throw error;
        return listInOrder(list, ((data ?? []) as (string | { default_list_similar: string })[]).map((x) => (typeof x === "string" ? x : x.default_list_similar)));
      }
      const { data, error } = await raw(client).rpc("similar_products", { p_store_id: storeId, p_product_id: productId, p_limit: limit });
      if (error) throw error;
      const ids = ((data ?? []) as (string | { similar_products: string })[]).map((x) => (typeof x === "string" ? x : x.similar_products));
      if (!ids.length) return [];
      const rows = await raw(client).from("products").select(PRODUCT_COLUMNS).in("id", ids).eq("store_stock.store_id", storeId).eq("store_stock.listed", true);
      if (rows.error) throw rows.error;
      const byId = new Map(((rows.data ?? []) as unknown as ProductRow[]).map((x) => [x.id, toProduct(x)]));
      return ids.map((id) => byId.get(id)).filter((p): p is Product => !!p);
    },

    search: async (storeId: string, query: string, limit = 40): Promise<Product[]> => {
      const q = query.trim();
      if (!q) return [];
      const list = listSectionOf(storeId);
      const { data, error } = list
        ? await raw(client).rpc("default_list_search", { p_section: list, p_query: q, p_limit: limit })
        : await client.rpc("search_products", { p_store_id: storeId, p_query: q, p_limit: limit });
      if (error) throw error;
      type Row = Omit<Product, "images" | "image_credit" | "available"> & { images: string[] | null; rank: number; available?: number };
      // A default list has no stock: everything on it can be added.
      const found: Product[] = ((data ?? []) as unknown as Row[]).map(({ rank: _rank, ...p }) => ({ ...p, price: Number(p.price), available: list ? LIST_AVAILABLE : (p.available ?? 0), images: p.images ?? [] }));
      if (!found.length) return found;
      // One result per product with sizes: the search names the size it matched, the card all of them.
      const groups = await raw(client).from("products").select(`id, rating_avg, rating_count, ${GROUP_COLUMNS}`).in("id", found.map((p) => p.id));
      if (groups.error) throw groups.error;
      type Extra = Pick<ProductRow, "id" | "product_groups" | "rating_avg" | "rating_count">;
      const extra = new Map(((groups.data ?? []) as unknown as Extra[]).map((r) => [r.id, r]));
      const rated = found.map((p) => {
        const x = extra.get(p.id);
        return { ...p, group: liveGroup(x?.product_groups), rating_avg: x?.rating_avg == null ? null : Number(x.rating_avg), rating_count: x?.rating_count ?? 0 };
      });
      return list ? listWithSizes(list, rated) : withSizes(storeId, rated);
    },
  };
};

export type CatalogApi = ReturnType<typeof createCatalogApi>;
