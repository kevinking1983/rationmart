"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { ListingManager } from "@/components/listing-manager";
import { PricePanel } from "@/components/prices";
import { EmptyState, LinkButton, PageHead } from "@/components/page-head";
import { Select, Spinner } from "@/components/ui";
import { KIND_LABEL, admin, qk } from "@/lib/api";
import { useUrlFilters } from "@/lib/url-filters";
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
  // aiwait build (0196): Waiting for you opens a store's price suggestions (?store=…#prices).
  useUrlFilters({ store: setPicked });
  const list = stores.data ?? [];
  const store = list.find((s) => s.id === picked) ?? list.find((s) => s.id === globalStore) ?? list[0];

  if (stores.isLoading) return <Spinner />;
  if (!store) return <EmptyState title="No locations yet" hint="Add a dark store, godown or B2B shop on the Stores page first." action={<LinkButton href="/stores" variant="secondary">Stores</LinkButton>} />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main"]} title="Inventory" sub={<p>
        Each location has its own inventory: what it offers, at what price and with how much stock. Every location starts from its section&apos;s{" "}
        <Link href="/inventory/default-lists" className="font-semibold text-primary-ink hover:underline">default list</Link>; dark stores and godowns keep following it until an admin customises them here. Stock changes are recorded in the stock register.
      </p>} actions={<>
        {/* freshness build (0130). */}
        <LinkButton href="/inventory/throw-out" variant="secondary">Throw out</LinkButton>
        <div className="w-64">
        <Select label="Location" value={store.id} onChange={(e) => setPicked(e.target.value)}>
          {(["dark_store", "godown", "retailer"] as const).map((kind) => (
            <optgroup key={kind} label={KIND_LABEL[kind]}>
              {list.filter((s) => s.kind === kind).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
            </optgroup>
          ))}
        </Select>
      </div></>} />
      <ListingManager key={store.id} store={store} inventory />
      <div id="prices" className="scroll-mt-4"><PricePanel key={`prices-${store.id}`} store={store} /></div>
    </div>
  );
}
