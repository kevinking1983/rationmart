"use client";

import { PhotoQueue } from "@/components/photo-orders";
import { Spinner } from "@/components/ui";
import { useMyShops } from "@/lib/shop";

export default function PartnerPhotoOrdersPage() {
  const { shop } = useMyShops();
  if (!shop) return <Spinner />;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Photo orders</h1>
        <p className="text-sm text-muted">Customers send a photo of their handwritten list. Build the bill from your listing, or bill by total with a photo of your own bill. The customer then accepts or declines it.</p>
      </div>
      <PhotoQueue key={shop.id} storeId={shop.id} byTotal />
    </div>
  );
}
