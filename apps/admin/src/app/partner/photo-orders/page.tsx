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
        <p className="text-sm text-muted">Customers send a photo of their handwritten list. Always call the customer to confirm it, then bill from your listing, or by total with a photo of your own bill. The customer accepts it in the app.</p>
      </div>
      <PhotoQueue key={shop.id} storeId={shop.id} byTotal />
    </div>
  );
}
