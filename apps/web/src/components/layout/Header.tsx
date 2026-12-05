"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { useAuth } from "@/stores/auth";
import { selectCount, selectSubtotal, useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { deliveryPromise, openingSoonLine } from "@ration/api";
import { brandMark, formatInr } from "@ration/shared";

import { useAiFeature } from "@/components/ai";
import { useHomeBand } from "@/components/home/HomeTop";
// home build (0148): Home's turning hint and the List ▾ menu.
import { ListMenu, useTurningHint } from "@/components/home/next/ListMenu";
import { FRAME } from "@/components/layout/frame";
import { GetTheAppButton } from "@/components/layout/GetTheApp";
import { useLocationModal } from "@/components/location/LocationModal";
import { SectionSwitcher } from "@/components/sections/sections";
import { word } from "@ration/shared/src/words";

/** mark: the brand as the header shows it, RationMart™ (Console > Company sets ™ or ®; the layout reads it). */
export function Header({ mark = brandMark() }: { mark?: string }) {
  const router = useRouter();
  // Login from any page comes back to it (explore without logging in).
  const pathname = usePathname();
  const [q, setQ] = useState("");
  const { location, store, status, section } = useLocation();
  // Opening soon (0116): no store serves yet.
  const soon = useLocation((s) => s.openingSoon);
  const openingSoon = !!soon?.on;
  const openLocation = useLocationModal((s) => s.open);
  const count = useCart(selectCount);
  const subtotal = useCart(selectSubtotal);
  const setCartOpen = useCart((s) => s.setOpen);
  const authStatus = useAuth((s) => s.status);
  const profile = useAuth((s) => s.profile);
  const assistantOn = useAiFeature("voice_order");
  const smartOn = useAiFeature("smart_search");
  const lensOn = useAiFeature("lens_search");
  const photoOn = useAiFeature("photo_search");
  // On the home the green continues into "Hi" and the categories (HomeBand), so no rounded bottom here.
  const band = useHomeBand();
  // home build (0148): on the household Home the hint turns and List ▾ sits beside the search.
  // b2bhome build (0154): and on the Business Home, with its type's hints.
  const homeNext = band;
  const turningHint = useTurningHint(homeNext, smartOn, section === "b2b");

  return (
    <header className={`sticky top-0 z-30 bg-primary text-on-primary ${band ? "" : "rounded-b-[20px] shadow-md sm:rounded-none"}`}>
      <div className={`${FRAME} flex flex-wrap items-center gap-3 py-3 xl:flex-nowrap xl:gap-5`}>
        <Link href="/" className="flex items-center gap-2" aria-label={word("app.rationmartHome")}>
          <Image src="/logo.png" alt="" width={40} height={40} priority className="h-10 w-10" />
          <span className="hidden text-xl font-extrabold tracking-wide sm:inline xl:text-[1.375rem] xl:[html[data-easy]_&]:hidden">{mark}</span>
        </Link>

        {/* Before a location is set (10-minute and 2-day) there is no location bar: the shop shows the
            default list and the address is set at checkout (0098). B2B is unchanged. */}
        {location || section === "b2b" ? (
          <button type="button" onClick={() => openLocation()} className="flex min-w-0 flex-1 cursor-pointer flex-col items-start rounded-lg px-2 py-1 text-left hover:bg-white/10 sm:max-w-sm xl:max-w-[15rem] xl:flex-none xl:shrink-0">
            <span className="w-full truncate text-small font-bold uppercase tracking-wide text-on-primary-muted">
              {/* Honest while Opening soon (waitlist build): never a delivery time, "Opening soon in Hyderabad". */}
              {openingSoon && soon && section !== "b2b" ? openingSoonLine(soon) : status === "ready" && store ? deliveryPromise(section, store) : status === "unserviceable" ? (openingSoon ? word("common.openingSoon") : word("common.notServiceable")) : word("common.setLocation")}
            </span>
            <span className="w-full truncate text-title font-extrabold xl:text-[1rem]">{location ? location.label : word("common.chooseADeliveryAddress")} ▾</span>
          </button>
        ) : <span className="flex-1 xl:hidden" />}

        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
          }}
          className="order-last flex w-full gap-2 xl:order-none xl:w-auto xl:min-w-0 xl:flex-1 xl:gap-3"
        >
          {/* "Search or ask" (the mockup): a sentence goes to AI search on the search page; the gold button is voice ordering. */}
          <label className="flex h-[46px] w-full items-center gap-2 rounded-xl bg-card pl-3 pr-1.5 focus-within:ring-2 focus-within:ring-gold xl:h-12 xl:rounded-[14px] xl:pl-3.5">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-primary-ink" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={turningHint ?? (smartOn ? word("common.searchOrAskBreakfast") : word("common.searchForAttaMilk"))}
              aria-label={word("common.searchProducts")}
              className="h-full w-full min-w-0 bg-transparent text-label font-medium text-ink outline-none placeholder:text-muted xl:text-[0.9375rem]"
            />
            {/* Lens inside the box on a tablet or laptop (the mockup): the same "Find by photo" as the home's tile. */}
            {lensOn || photoOn ? (
              <Link href="/search?lens=1" className="hidden h-9 shrink-0 place-items-center rounded-[10px] bg-mint px-2 text-micro font-black tracking-wide text-primary-ink hover:brightness-95 sm:grid" aria-label={word("common.findByPhoto2")} title={word("common.findByPhoto2")}>{word("common.lens")}</Link>
            ) : null}
          </label>
          {homeNext ? <ListMenu /> : null}
          {assistantOn ? (
            <Link href="/assistant?listen=1" className="grid h-[46px] w-[46px] shrink-0 place-items-center rounded-xl bg-gold text-on-gold xl:h-12 xl:w-12 xl:rounded-[14px]" aria-label={word("app.speakYourOrderShopping")} title={word("common.speakYourOrder")}>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
            </Link>
          ) : null}
        </form>

        <nav className="ml-auto flex items-center gap-1 sm:gap-2 xl:shrink-0">
          {/* "Get the app" (0095): while Console > Settings > App download on the website is on. */}
          <GetTheAppButton />
          {/* w-shop build: For you (pantry top-up, the monthly list, savings, the festival planner, Cook tonight). */}
          <Link href="/for-you" className="rounded-lg px-2 py-2 text-sm font-medium hover:bg-white/10 sm:px-3 xl:text-[0.9375rem] xl:font-bold">{word("app.forYou")}</Link>
          {authStatus === "signed_in" ? (
            <Link href="/account" className="rounded-lg px-2 py-2 text-sm font-medium hover:bg-white/10 sm:px-3 xl:text-[0.9375rem] xl:font-bold">
              {profile?.full_name?.split(" ")[0] ?? word("common.account")}
            </Link>
          ) : (
            <Link href={pathname && pathname !== "/" && pathname !== "/login" ? `/login?next=${encodeURIComponent(pathname)}` : "/login"} className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-white/10">
              {word("common.logIn")}
            </Link>
          )}
          <button type="button" onClick={() => setCartOpen(true)} className="flex items-center gap-2 rounded-xl bg-gold px-3 py-2 text-sm font-bold text-on-gold xl:min-h-12 xl:px-4" aria-label={word("app.cartItems", { count })}>
            <span aria-hidden className={count > 0 ? "hidden sm:inline" : undefined}>🛒</span>
            {count > 0 ? (
              <span className="flex flex-col leading-tight">
                <span className="text-xs font-semibold">{count} {count === 1 ? word("common.item3") : word("common.items2")}</span>
                <span>{formatInr(subtotal)}</span>
              </span>
            ) : (
              <span>{word("common.cart")}</span>
            )}
          </button>
        </nav>
      </div>
      <SectionSwitcher />
    </header>
  );
}
