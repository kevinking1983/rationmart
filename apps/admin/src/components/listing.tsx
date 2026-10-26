"use client";

import type { ListingRow } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { partner, qk } from "@/lib/api";

import { Field, rupees } from "./ui";

/** Selling price at the location: its own price, else the suggested price. */
export const listedPrice = (r: ListingRow) => r.price_override ?? r.products?.price ?? 0;
/** Orderable quantity: free stock, or for a shop that confirms every order, any offered product. */
export const availableQty = (r: ListingRow) => r.available ?? (r.listed ? r.quantity - r.reserved : 0);
/** "12 in stock", or "available" at a shop that confirms every order (it reports 999). */
export const stockText = (r: ListingRow) => (availableQty(r) >= 999 ? "available" : `${availableQty(r)} in stock`);

/** A location's stocked products (inventory joined to products; inactive products drop out). */
export const useListing = (storeId: string) =>
  useQuery({ queryKey: qk.listing(storeId), queryFn: () => partner.listing(storeId), enabled: !!storeId });

/** Search the location's listing by name and pick a product with stock. */
export function ListingSearch({ storeId, onPick, label = "Add a product", exclude }: { storeId: string; onPick: (row: ListingRow) => void; label?: string; exclude?: Set<string> }) {
  const listing = useListing(storeId);
  const [search, setSearch] = useState("");
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return (listing.data ?? []).filter((r) => r.products && !exclude?.has(r.product_id) && r.products.name.toLowerCase().includes(q)).slice(0, 20);
  }, [listing.data, search, exclude]);
  return (
    <div className="relative">
      <Field label={label} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={listing.isLoading ? "Loading the listing…" : "Search the listing by name"} />
      {matches.length ? (
        <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-surface shadow-lg">
          {matches.map((r) => {
            const left = availableQty(r);
            return (
              <li key={r.product_id}>
                <button type="button" disabled={left <= 0} onClick={() => { onPick(r); setSearch(""); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-primary-tint disabled:cursor-not-allowed disabled:opacity-50">
                  {r.products?.name} <span className="text-muted">· {r.products?.unit_label} · ₹{rupees(listedPrice(r))} · {left > 0 ? stockText(r) : "out of stock"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : search.trim() && !listing.isLoading ? <p className="mt-1 text-xs text-muted">Nothing in the listing matches.</p> : null}
    </div>
  );
}
