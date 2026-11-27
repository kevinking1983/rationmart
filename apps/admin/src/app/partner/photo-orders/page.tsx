"use client";

import { PhotoQueue } from "@/components/photo-orders";
import { PageHead } from "@/components/page-head";
import { Spinner } from "@/components/ui";
import { useMyShops } from "@/lib/shop";

export default function PartnerPhotoOrdersPage() {
  const { shop } = useMyShops();
  if (!shop) return <Spinner />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Shop"]} title="Photo orders" sub="Customers send a photo of their handwritten list. Always call the customer to confirm it, then bill from your listing, or by total with a photo of your own bill. The customer accepts it in the app." />
      <PhotoQueue key={shop.id} storeId={shop.id} byTotal />
    </div>
  );
}
