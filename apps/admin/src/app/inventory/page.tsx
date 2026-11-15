"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { ListingManager } from "@/components/listing-manager";
import { PricePanel } from "@/components/prices";
import { Select, Spinner } from "@/components/ui";
import { KIND_LABEL, admin, qk } from "@/lib/api";
import { useAuth } from "@/stores/auth";

/**
 * Admins: the inventory of any one location (dark store, godown or B2B shop). Each starts from its
 * section's default list; change what it offers, its prices and stock here. Prices: its price area,
 * the price review file, market prices and the AI price suggestions (Accept, Edit or Reject).
 */
export default function InventoryPage() {
  const globalStore = useAuth((s) => s.storeId);
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const [picked, setPicked] = useState("");
  const list = stores.data ?? [];
  const store = list.find((s) => s.id === picked) ?? list.find((s) => s.id === globalStore) ?? list[0];

  if (stores.isLoading) return <Spinner />;
  if (!store) return <p className="text-muted">Create a store first.</p>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex-1">
          <h1 className="text-2xl font-bold">Inventory</h1>
          <p className="text-sm text-muted">
            Each location has its own inventory: what it offers, at what price and with how much stock. Every location starts from its section&apos;s{" "}
            <Link href="/inventory/default-lists" className="text-primary hover:underline">default list</Link>; dark stores and godowns keep following it until an admin customises them here. Stock changes are recorded in the stock register.
          </p>
        </div>
        <Select label="Location" value={store.id} onChange={(e) => setPicked(e.target.value)}>
          {(["dark_store", "godown", "retailer"] as const).map((kind) => (
            <optgroup key={kind} label={KIND_LABEL[kind]}>
              {list.filter((s) => s.kind === kind).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
            </optgroup>
          ))}
        </Select>
      </div>
      <ListingManager key={store.id} store={store} />
      <PricePanel key={`prices-${store.id}`} store={store} />
    </div>
  );
}
