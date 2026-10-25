"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { PhotoQueue } from "@/components/photo-orders";
import { Select, Spinner } from "@/components/ui";
import { KIND_LABEL, admin, qk } from "@/lib/api";
import { useAuth } from "@/stores/auth";

/** RATION staff bill photo orders for dark stores and godowns; retailers bill their own in the Partner area. */
export default function OpsPhotoOrdersPage() {
  const globalStore = useAuth((s) => s.storeId);
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const locations = useMemo(() => (stores.data ?? []).filter((s) => s.kind !== "retailer"), [stores.data]);
  const [picked, setPicked] = useState("");
  const storeId = [picked, globalStore ?? ""].find((id) => locations.some((l) => l.id === id)) ?? locations[0]?.id ?? "";

  if (stores.isLoading) return <Spinner />;
  if (!storeId) return <p className="text-muted">Create a dark store or godown first.</p>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">Photo orders</h1>
          <p className="text-sm text-muted">Customers send a photo of their handwritten list. Build the bill from the location&apos;s stock; the customer then accepts or declines it.</p>
        </div>
        <div className="w-full sm:w-72">
          <Select label="Location" value={storeId} onChange={(e) => setPicked(e.target.value)}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({KIND_LABEL[l.kind]})</option>)}
          </Select>
        </div>
      </div>
      <PhotoQueue key={storeId} storeId={storeId} byTotal={false} />
    </div>
  );
}
