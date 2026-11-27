"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { useAuth } from "@/stores/auth";
import { selectCount, selectSubtotal, useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { deliveryPromise } from "@ration/api";
import { brandMark, formatInr } from "@ration/shared";

import { useAiFeature } from "@/components/ai";
import { GetTheAppButton } from "@/components/layout/GetTheApp";
import { useLocationModal } from "@/components/location/LocationModal";
import { SectionSwitcher } from "@/components/sections/sections";

/** mark: the brand as the header shows it, RationMart™ (Console > Company sets ™ or ®; the layout reads it). */
export function Header({ mark = brandMark() }: { mark?: string }) {
  const router = useRouter();
  // Login from any page comes back to it (explore without logging in).
  const pathname = usePathname();
  const [q, setQ] = useState("");
  const { location, store, status, section } = useLocation();
  // Opening soon (0116): no store serves yet.
  const openingSoon = useLocation((s) => !!s.openingSoon?.on);
  const openLocation = useLocationModal((s) => s.open);
  const count = useCart(selectCount);
  const subtotal = useCart(selectSubtotal);
  const setCartOpen = useCart((s) => s.setOpen);
  const authStatus = useAuth((s) => s.status);
  const profile = useAuth((s) => s.profile);
  const assistantOn = useAiFeature("voice_order");

  return (
    <header className="sticky top-0 z-30 bg-primary-dark text-ivory shadow-md">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2" aria-label="RationMart home">
          <Image src="/logo-mark.png" alt="" width={40} height={40} priority className="h-10 w-10" />
          <span className="hidden text-xl font-extrabold tracking-wide sm:inline">{mark}</span>
        </Link>

        {/* Before a location is set (10-minute and 2-day) there is no location bar: the shop shows the
            default list and the address is set at checkout (0098). B2B is unchanged. */}
        {location || section === "b2b" ? (
          <button type="button" onClick={() => openLocation()} className="flex min-w-0 flex-1 flex-col items-start rounded-lg px-2 py-1 text-left hover:bg-white/10 sm:flex-none sm:max-w-xs">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-accent">
              {status === "ready" && store ? deliveryPromise(section, store) : status === "unserviceable" ? (openingSoon ? "Opening soon" : "Not serviceable") : "Set location"}
            </span>
            <span className="w-full truncate text-sm">{location ? location.label : "Choose a delivery address"} ▾</span>
          </button>
        ) : <span className="flex-1 sm:hidden" />}

        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
          }}
          className="order-last flex w-full gap-2 sm:order-none sm:flex-1"
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search for atta, milk, chips…"
            aria-label="Search products"
            className="h-11 w-full rounded-xl border-0 bg-surface px-4 text-[15px] text-ink outline-none placeholder:text-muted focus:ring-2 focus:ring-accent"
          />
          {assistantOn ? (
            <Link href="/assistant?listen=1" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent text-ink" aria-label="Talk to RationMart (shopping assistant)" title="Talk to RationMart">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12h-2Z" /></svg>
            </Link>
          ) : null}
        </form>

        <nav className="flex items-center gap-2">
          {/* "Get the app" (0095): while Console > Settings > App download on the website is on. */}
          <GetTheAppButton />
          {authStatus === "signed_in" ? (
            <Link href="/account" className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-white/10">
              {profile?.full_name?.split(" ")[0] ?? "Account"}
            </Link>
          ) : (
            <Link href={pathname && pathname !== "/" && pathname !== "/login" ? `/login?next=${encodeURIComponent(pathname)}` : "/login"} className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-white/10">
              Log in
            </Link>
          )}
          <button type="button" onClick={() => setCartOpen(true)} className="flex items-center gap-2 rounded-xl bg-accent px-3 py-2 text-sm font-bold text-ink" aria-label={`Cart, ${count} items`}>
            <span aria-hidden>🛒</span>
            {count > 0 ? (
              <span className="flex flex-col leading-tight">
                <span className="text-xs font-semibold">{count} {count === 1 ? "item" : "items"}</span>
                <span>{formatInr(subtotal)}</span>
              </span>
            ) : (
              <span>Cart</span>
            )}
          </button>
        </nav>
      </div>
      <SectionSwitcher />
    </header>
  );
}
