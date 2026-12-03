import type { SupabaseClient } from "@supabase/supabase-js";

import { createCatalogApi, type Product } from "./catalog";
import type { Client } from "./client";

/** One product the customer ordered before. */
export interface BuyAgainItem {
  product_id: string;
  /** As last ordered (shown when the location being shopped does not sell it now). */
  name: string;
  unit_label: string;
  image: string | null;
  /** Today's price and stock at the location being shopped; null when it does not sell it. */
  product: Product | null;
  times_ordered: number;
  last_ordered_at: string;
  last_quantity: number;
}

export interface BuyAgainRow {
  product_id: string;
  name: string;
  unit_label: string;
  image_url: string | null;
  times_ordered: number;
  last_ordered_at: string;
  last_quantity: number;
}

/** Product ids per request: a long list would make the address too long for some networks. */
const CHUNK = 80;

/** Whether a "Buy again" item can go in the cart now. */
export const buyAgainInStock = (i: BuyAgainItem): boolean => !!i.product && i.product.available > 0 && i.product.orderable !== false;

/**
 * "Buy again" (app and website): everything the customer ordered before (customer_buy_again,
 * 0083: their own orders that went through), with today's price and stock at the location being
 * shopped. In stock first, then the rest ("Not available here now"), each newest first.
 */
export const buyAgainList = (rows: BuyAgainRow[], products: Product[]): BuyAgainItem[] => {
  const byId = new Map(products.map((p) => [p.id, p]));
  const items: BuyAgainItem[] = rows.map((r) => {
    const product = byId.get(r.product_id) ?? null;
    return {
      product_id: r.product_id,
      name: product?.name ?? r.name,
      unit_label: product?.unit_label ?? r.unit_label,
      image: product?.images[0] ?? r.image_url ?? null,
      product,
      times_ordered: r.times_ordered,
      last_ordered_at: r.last_ordered_at,
      last_quantity: r.last_quantity,
    };
  });
  // Stable: the server's order (newest first) stays within each group.
  return items
    .map((i, n) => ({ i, n }))
    .sort((a, b) => Number(buyAgainInStock(b.i)) - Number(buyAgainInStock(a.i)) || a.n - b.n)
    .map(({ i }) => i);
};

export const createBuyAgainApi = (client: Client) => {
  const catalog = createCatalogApi(client);
  return {
    /** Nothing without a login (the server refuses visitors). */
    // b2border (0151): business true lists the Business orders only (b2b_buy_again); the household
    // list leaves them out, so the two never mix.
    list: async (storeId: string | null, business = false): Promise<BuyAgainItem[]> => {
      const { data, error } = await (client as unknown as SupabaseClient).rpc(business ? "b2b_buy_again" : "customer_buy_again", { p_limit: 200 });
      if (error) throw error;
      const rows = (data ?? []) as BuyAgainRow[];
      if (!rows.length) return [];
      const ids = rows.map((r) => r.product_id);
      const chunks: string[][] = [];
      for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
      const products = storeId ? (await Promise.all(chunks.map((c) => catalog.byIds(storeId, c)))).flat() : [];
      return buyAgainList(rows, products);
    },
  };
};
