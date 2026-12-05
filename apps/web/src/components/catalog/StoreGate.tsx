"use client";

import { busyNotice, catalogSource, closedHint, closedNotice } from "@ration/api";
import { useEffect } from "react";

import { Button, Spinner } from "@/components/ui";
import { useLocationModal } from "@/components/location/LocationModal";
import { OpeningSoonNotice } from "@/components/location/OpeningSoon";
import { B2bGate } from "@/components/sections/B2bGate";
import { RetailerPicker } from "@/components/sections/RetailerPicker";
import { InviteOnlyNotice, SectionClosed, useSectionStatus } from "@/components/sections/sections";
import { useB2bAccess } from "@/lib/b2b";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/**
 * Wraps catalog pages: shows "coming soon" for a switched-off section, asks for login and a GSTIN
 * before B2B shows anything (0099), prompts for a location,
 * explains unserviceable areas, else renders children with the store id (with an invite-only
 * notice for visitors who cannot order yet).
 *
 * `explore` (the home, category, search and product pages, 0098): before a location is set,
 * 10-minute and 2-day render straight away from the section's active default list (children get
 * "list:dark_store" or "list:godown", which catalogApi reads like a store). No location is asked
 * for; the customer sets one at checkout. B2B is unchanged.
 */
export function StoreGate({ children, explore = false, loading }: {
  children: (storeId: string) => React.ReactNode;
  explore?: boolean;
  /** speed build (0152): shown while the location loads instead of the spinner (a product page's saved description). */
  loading?: React.ReactNode;
}) {
  const { store, status, hydrated, section, location, chooseRetailer, openingSoon } = useLocation();
  // Opening soon (0116): no store yet, the catalogue stays on the default list with a location too.
  const soon = !!openingSoon?.on && !store && section !== "b2b";
  const open = useLocationModal((s) => s.open);
  const sectionStatus = useSectionStatus(section);
  const b2bAccess = useB2bAccess();

  if (!hydrated || status === "resolving" || !sectionStatus) return loading ?? <div className="py-20 text-center"><Spinner /></div>;
  if (!sectionStatus.is_enabled) return <SectionClosed status={sectionStatus} />;
  // B2B shows nothing before login and a GSTIN that passes (0099): no shops, items or prices.
  if (section === "b2b" && b2bAccess !== "ok") return <B2bGate />;
  // B2B: pick a wholesale shop first (it then serves as the section's store).
  if (section === "b2b" && location && !store) return <RetailerPicker />;
  if (status === "unserviceable" && !(soon && explore)) {
    return (
      <div className="py-16 text-center">
        <h2 className="text-xl font-bold">{word("common.weAreNotHere")}</h2>
        <p className="mx-auto mt-2 max-w-md text-muted">{section === "two_day" ? word("common.rationmart2DayDelivery") : word("common.rationmart10MinuteDelivery")}{word("common.pickAnotherAddressOr")}</p>
        <Button className="mt-4" onClick={open}>{word("common.changeLocation")}</Button>
      </div>
    );
  }
  const list = explore && (!location || soon) ? catalogSource(section, null, false) : null;
  if (list) {
    return (
      <>
        {/* waitlist build: with no place chosen too, so every visitor can join the list while Opening soon is on. */}
        {soon ? <OpeningSoonNotice className="mt-4 rounded-xl bg-mint p-3 text-sm" at={location ? { lat: location.lat, lng: location.lng, label: location.label, pincode: location.pincode } : null} /> : null}
        {sectionStatus.has_access ? null : <div className="mt-4"><InviteOnlyNotice status={sectionStatus} compact /></div>}
        {children(list)}
      </>
    );
  }
  if (!store) {
    return (
      <div className="py-16 text-center">
        <h2 className="text-xl font-bold">{word("common.whereShouldWeDeliver")}</h2>
        <p className="mx-auto mt-2 max-w-md text-muted">{word("catalog.setYourLocationTo")}</p>
        <Button className="mt-4" variant="accent" onClick={open}>{word("common.setDeliveryLocation")}</Button>
      </div>
    );
  }
  return (
    <>
      {section === "b2b" ? (
        <p className="mt-4 text-sm text-muted">{word("common.shoppingAt")}<b className="text-ink">{store.name}</b> · <button type="button" className="text-primary-ink underline" onClick={() => chooseRetailer(null)}>{word("common.changeShop")}</button></p>
      ) : null}
      {sectionStatus.has_access ? null : <div className="mt-4"><InviteOnlyNotice status={sectionStatus} compact /></div>}
      <StoreClosedNotice />
      {children(store.id)}
    </>
  );
}

/**
 * A location that is not taking orders now: "Closed for now" or "Closed, opens at 7 am" (0066), a
 * shop's own pause with when it is back ("Paused · back at 3:30 pm", 0095), or new 10-minute orders
 * paused while riders are busy (0081), with the reason and when to try again. While paused it looks
 * again every minute, so ordering reopens on its own when it clears.
 */
export function StoreClosedNotice({ className = "mt-4" }: { className?: string }) {
  const store = useLocation((s) => s.store);
  const refreshStore = useLocation((s) => s.refreshStore);
  const paused = !!busyNotice(store) || !!store?.reopens_at;
  useEffect(() => {
    if (!paused) return;
    const t = setInterval(() => void refreshStore(), 60_000);
    return () => clearInterval(t);
  }, [paused, refreshStore]);
  const notice = closedNotice(store);
  if (!notice) return null;
  return (
    <div className={`${className} rounded-xl border border-danger/30 bg-danger-tint px-4 py-3`} role="status">
      <p className="font-semibold text-danger-ink">{notice}</p>
      <p className="text-sm text-muted">{closedHint(store)}</p>
    </div>
  );
}
