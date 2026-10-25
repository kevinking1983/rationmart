"use client";

import { Button, Spinner } from "@/components/ui";
import { useLocationModal } from "@/components/location/LocationModal";
import { InviteOnlyNotice, SectionClosed, useSectionStatus } from "@/components/sections/sections";
import { useLocation } from "@/stores/location";

/**
 * Wraps catalog pages: shows "coming soon" for a switched-off section, prompts for a location,
 * explains unserviceable areas, else renders children with the store id (with an invite-only
 * notice for visitors who cannot order yet).
 */
export function StoreGate({ children }: { children: (storeId: string) => React.ReactNode }) {
  const { store, status, hydrated, section } = useLocation();
  const open = useLocationModal((s) => s.open);
  const sectionStatus = useSectionStatus(section);

  if (!hydrated || status === "resolving" || !sectionStatus) return <div className="py-20 text-center"><Spinner /></div>;
  // B2B ordering (retailer confirmation) opens in a later release; until then it is a waitlist.
  if (!sectionStatus.is_enabled || section === "b2b") return <SectionClosed status={sectionStatus} />;
  if (status === "unserviceable") {
    return (
      <div className="py-16 text-center">
        <h2 className="text-xl font-bold">We are not here yet</h2>
        <p className="mx-auto mt-2 max-w-md text-muted">{section === "two_day" ? "RATION 2-day delivery does not reach this location yet." : "RATION 10-minute delivery does not reach this location yet."} Pick another address, or try the other section.</p>
        <Button className="mt-4" onClick={open}>Change location</Button>
      </div>
    );
  }
  if (!store) {
    return (
      <div className="py-16 text-center">
        <h2 className="text-xl font-bold">Where should we deliver?</h2>
        <p className="mx-auto mt-2 max-w-md text-muted">Set your location to see what is in stock at your nearest RATION store.</p>
        <Button className="mt-4" variant="accent" onClick={open}>Set delivery location</Button>
      </div>
    );
  }
  return (
    <>
      {sectionStatus.has_access ? null : <div className="mt-4"><InviteOnlyNotice status={sectionStatus} compact /></div>}
      {children(store.id)}
    </>
  );
}
