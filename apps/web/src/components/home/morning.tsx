"use client";

import { morningClockText } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { morningApi, useMyMornings } from "@/lib/morning";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/**
 * Home's Morning deliveries card (0144, morning build): only for a signed-in customer whose address a
 * store brings morning deliveries to (10-minute section). Book, or the calendar while a booking runs.
 */
export function MorningCard() {
  const signedIn = useAuth((s) => s.status === "signed_in");
  const section = useLocation((s) => s.section);
  const addressId = useLocation((s) => s.location?.addressId ?? null);
  const offer = useQuery({ queryKey: ["morning-offer", addressId], queryFn: () => morningApi.customer.offer(addressId), enabled: signedIn && section === "ten_min", staleTime: 5 * 60_000 });
  const mine = useMyMornings();
  if (!signedIn || section !== "ten_min" || !offer.data?.store) return null;
  const active = mine.data?.bookings.some((b) => b.status === "active");
  return (
    <div className="mt-[var(--section-gap)] flex items-center gap-3 rounded-tile bg-cream p-3.5 lg:p-[18px]">
      <div className="min-w-0 flex-1">
        <p className="text-micro font-extrabold tracking-wide text-gold-ink">{word("common.morningDeliveries")}{morningClockText(offer.data.window_from).toUpperCase()}{word("common.to")}{morningClockText(offer.data.window_to).toUpperCase()}</p>
        <p className="mt-0.5 text-title font-extrabold">{word("common.milkCurdBreadEggs")}</p>
        <p className="text-caption text-muted">{word("home.leftInABag")}</p>
      </div>
      <Link href={active ? "/account/morning" : "/account/morning/book"} className="shrink-0 rounded-xl bg-gold px-4 py-2 font-extrabold text-on-gold hover:brightness-95">{active ? word("home.yourCalendar") : word("home.book")}</Link>
    </div>
  );
}
