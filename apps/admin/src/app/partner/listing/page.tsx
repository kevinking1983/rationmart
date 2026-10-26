"use client";

import { ListingManager } from "@/components/listing-manager";
import { Spinner } from "@/components/ui";
import { useMyShops } from "@/lib/shop";

/** The shop's listing: what it sells, at what price, with how much stock. */
export default function PartnerListingPage() {
  const { shop } = useMyShops();
  if (!shop) return <Spinner />;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Listing and prices</h1>
        <p className="text-sm text-muted">
          What {shop.name} sells on RATION B2B. It starts with the RATION catalogue at RATION&apos;s prices: remove what you do not sell, stop offering what you are out of
          for now, and set your own prices (up to the MRP). Tick products to change many at once. Arrange the categories your customers see on Categories.
        </p>
      </div>
      <ListingManager key={shop.id} store={shop} />
    </div>
  );
}
