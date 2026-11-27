"use client";

import { useState } from "react";

import { PhotoQueue } from "@/components/photo-orders";
import { EmptyState, LinkButton, PageHead } from "@/components/page-head";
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
  if (!storeId) return <EmptyState title="No dark store or godown yet" hint="Photo orders are billed from a location's stock. Add a dark store or godown on Stores first." action={<LinkButton href="/stores">Stores</LinkButton>} />;
  return (
    <div className="space-y-4">
      <PageHead
        crumbs={["Ops"]}
        title="Photo orders"
        sub="Customers send a photo of their handwritten list. Read it (the AI's first read helps), always call the customer to confirm it, then send the bill from the location's stock; the customer accepts it in the app."
        actions={
          <div className="w-full sm:w-72">
            <Select label="Location" value={storeId} onChange={(e) => setPicked(e.target.value)}>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({KIND_LABEL[l.kind]})</option>)}
            </Select>
          </div>
        }
      />
      <PhotoQueue key={storeId} storeId={storeId} byTotal={false} />
    </div>
  );
}
