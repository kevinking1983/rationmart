"use client";

import { useState } from "react";

import { PhotoQueue } from "@/components/photo-orders";
import { Select, Spinner } from "@/components/ui";
import { KIND_LABEL } from "@/lib/api";
import { useWorkLocations } from "@/lib/shop";
import { useAuth } from "@/stores/auth";

/** RATION staff bill photo orders for dark stores and godowns; retailers bill their own in the Partner area. */
export default function OpsPhotoOrdersPage() {
  const globalStore = useAuth((s) => s.storeId);
  const { locations, isLoading } = useWorkLocations();
  const [picked, setPicked] = useState("");
  const storeId = [picked, globalStore ?? ""].find((id) => locations.some((l) => l.id === id)) ?? locations[0]?.id ?? "";

  if (isLoading) return <Spinner />;
  if (!storeId) return <p className="text-muted">Create a dark store or godown first.</p>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">Photo orders</h1>
          <p className="text-sm text-muted">Customers send a photo of their handwritten list. Read it (the AI&apos;s first read helps), always call the customer to confirm it, then send the bill from the location&apos;s stock; the customer accepts it in the app.</p>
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
