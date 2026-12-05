"use client";

import { OPEN_WAITLIST_WEB_NOTE, openingSoonTitle } from "@ration/api";

import { AreaWaitlist } from "@/components/location/AreaWaitlist";
import { OpenWaitlistForm } from "@/components/location/OpenWaitlist";
import { useLocation } from "@/stores/location";

/** "Opening soon" is on (Console > Settings, 0116): read with the delivery location. */
export const useOpeningSoonOn = (): boolean => useLocation((s) => !!s.openingSoon?.on);

/**
 * Where a location or checkout meets "opening soon": "We're opening soon in Hyderabad. Join the list
 * and we'll tell you", with the area waitlist for the place when there is one, else the waitlist
 * without a login.
 */
export function OpeningSoonNotice({ at, className = "" }: { at?: { lat: number; lng: number; label?: string; pincode?: string } | null; className?: string }) {
  const city = useLocation((s) => s.openingSoon?.city ?? "Hyderabad");
  return (
    <div className={className} aria-live="polite">
      {/* waitlist build (0175): the website's list sends nothing; the app's list is the one that tells. */}
      <p><b className="text-primary-ink">{openingSoonTitle({ city })}</b> {OPEN_WAITLIST_WEB_NOTE}</p>
      {/* waitlist build: with no place chosen yet, the waitlist without a login (name, phone and area). */}
      {at ? <AreaWaitlist at={at} /> : <OpenWaitlistForm />}
    </div>
  );
}
