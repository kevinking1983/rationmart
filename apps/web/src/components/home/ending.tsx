"use client";

import { BUSINESS_PROMISES, freeDeliveryLeft, type HomeStorePackage } from "@ration/api";
import { brandMark, formatInr } from "@ration/shared";
import { useMutation } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui";
import { discoverApi } from "@/lib/api";
import { useCompany, useUserId } from "@/lib/discover";
import { selectCount, selectSubtotal, useCart } from "@/stores/cart";
import { useCatalogSource, useLocation } from "@/stores/location";

import { Sheet } from "./Sheet";
import { word } from "@ration/shared/src/words";

// The end of a page (the owner's rule: every page ends with something worth seeing, never a dry stop).

export function BackToTop() {
  return (
    <div className="mt-[var(--section-gap)] flex justify-center">
      <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-card px-3.5 py-2 text-label font-bold hover:bg-sunken">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden><path d="m6 15 6-6 6 6" /></svg>
        {word("home.backToTop")}
      </button>
    </div>
  );
}

/** "Request a product": the customer's own words go to the team; the same words still open are not asked twice. */
export function RequestSheet({ open, onClose, initial = "" }: { open: boolean; onClose: () => void; initial?: string }) {
  const storeId = useCatalogSource();
  const [words, setWords] = useState(initial);
  const send = useMutation({ mutationFn: () => discoverApi.requestProduct(words.trim(), storeId) });
  const close = () => { onClose(); send.reset(); setWords(initial); };
  return (
    <Sheet open={open} onClose={close} title={send.isSuccess ? word("home.thankYou") : word("common.couldnTFindSomething")}
      subtitle={send.isSuccess ? undefined : word("home.tellUsWhatYou")}>
      {send.isSuccess ? (
        <div className="space-y-3">
          <p className="text-body">{word("home.weVeNoted")}{words.trim()}{word("home.youLlHearFrom")}</p>
          <Button full onClick={close}>{word("common.done")}</Button>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (words.trim().length >= 2) send.mutate(); }}>
          <label className="block space-y-1">
            <span className="text-label font-semibold">{word("common.whatShouldWeStock")}</span>
            <input value={words} onChange={(e) => setWords(e.target.value)} maxLength={120} autoFocus placeholder={word("home.eGRagiFlour")}
              className="h-12 w-full rounded-xl border border-line bg-card px-3 text-body text-ink outline-none placeholder:text-muted focus:border-primary-ink" />
          </label>
          {send.isError ? <p className="text-caption text-danger-ink" role="alert">{word("home.thatDidnTGo")}</p> : null}
          <Button type="submit" full loading={send.isPending} disabled={words.trim().length < 2}>{word("common.requestIt")}</Button>
        </form>
      )}
    </Sheet>
  );
}

/** "Couldn't find something? Request it" (visitors log in first: a request is kept under the customer). */
export function RequestIt({ initial, className = "mt-5" }: { initial?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const userId = useUserId();
  const pathname = usePathname();
  return (
    <div className={`flex items-center gap-3 rounded-tile bg-primary p-4 text-on-primary lg:px-5 ${className}`}>
      <div className="min-w-0 flex-1">
        <p className="text-card-title font-extrabold lg:text-[1.125rem]">{word("common.couldnTFindSomething")}</p>
        <p className="text-caption text-on-primary-muted lg:text-body">{word("home.tellUsWeTell")}</p>
      </div>
      {userId ? (
        <button type="button" onClick={() => setOpen(true)} className="cursor-pointer rounded-btn bg-gold px-3 py-2.5 text-caption font-extrabold text-on-gold hover:brightness-95 lg:rounded-xl lg:px-[18px] lg:text-body">{word("common.requestIt")}</button>
      ) : (
        <Link href={`/login?next=${encodeURIComponent(pathname || "/")}`} className="rounded-btn bg-gold px-3 py-2.5 text-caption font-extrabold text-on-gold hover:brightness-95 lg:rounded-xl lg:px-[18px] lg:text-body">{word("common.requestIt")}</Link>
      )}
      <RequestSheet open={open} onClose={() => setOpen(false)} initial={initial} />
    </div>
  );
}

const PROMISES = [
  { h: word("home.easyRefunds"), b: word("home.backToYourUpi") },
  { h: word("home.freshPromise"), b: word("home.reportWithin24Hours") },
];

/** The three promises. */
export function Promises() {
  const section = useLocation((s) => s.section);
  // Honest while Opening soon (waitlist build): no delivery time before a store opens.
  const soon = useLocation((s) => s.openingSoon);
  // How fast, true to the section being shopped.
  const fast = soon?.on && section !== "b2b" ? { h: word("common.openingSoon"), b: word("home.in", { city: soon.city }) } : section === "two_day" ? { h: word("home.in2Days"), b: word("home.inTheSlotYou") } : section === "b2b" ? { h: word("home.fromYourShop"), b: word("home.businessPricesGstBill") } : { h: word("home.in10Minutes"), b: word("home.fromTheStoreNear") };
  return (
    <ul className="mt-3.5 grid grid-cols-3 gap-2 sm:mt-4 sm:gap-4">
      {/* b2bhome build (0154): Business promises the GST tax invoice, its receiving hours and its ways to pay. */}
      {(section === "b2b" ? BUSINESS_PROMISES : [fast, ...PROMISES]).map((t) => (
        <li key={t.h} className="rounded-card border border-line bg-card p-2.5 text-small leading-snug text-muted sm:rounded-tile sm:p-4 sm:text-body">
          <b className="mb-0.5 block text-caption text-ink sm:text-card-title">{t.h}</b>{t.b}
        </li>
      ))}
    </ul>
  );
}

/**
 * The closing ration slip on deep green (the mockup's end of Home): "Daily needs in minutes. Monthly
 * ration in two days." with our trademark coin, the brand line and "Made with care in Hyderabad".
 * The coin is the exact logo file (/logo.png): never redrawn, recoloured, cropped or written around.
 */
export function BrandSlip() {
  const company = useCompany();
  // While Opening soon (waitlist build) the eyebrow says so, so the brand line reads as the promise to come.
  const soon = useLocation((s) => s.openingSoon);
  return (
    <section aria-label={word("common.rationmart")} className="relative -mx-4 mt-7 overflow-hidden bg-primary-dark px-[18px] pb-12 pt-9 sm:mx-0 sm:mt-[var(--section-gap)] sm:rounded-tile sm:px-10 lg:pb-[52px] lg:pt-11">
      <svg width="220" height="220" viewBox="0 0 220 220" className="absolute -right-14 -top-12 opacity-10" aria-hidden><circle cx="110" cy="110" r="100" fill="none" stroke="var(--gold)" strokeWidth="2" /><circle cx="110" cy="110" r="78" fill="none" stroke="var(--gold)" strokeWidth="1" /></svg>
      <div className="relative mx-auto max-w-xl -rotate-[1.2deg] sm:max-w-[680px] sm:px-8 sm:pt-7 rounded-b-tile rounded-t-md border-t-[3px] border-dashed border-gold bg-page px-[18px] pb-[18px] pt-[22px] shadow-[0_14px_30px_rgba(0,0,0,.25)]">
        <p className="text-micro font-extrabold tracking-[0.22em] text-gold-ink">{soon?.on ? word("common.openingSoonIn", { toUpperCase: soon.city.toUpperCase() }) : word("home.yourNeighbourhoodRationReimagined")}</p>
        <p className="mt-2.5 text-brand font-black leading-[0.98]">
          <span className="block sm:mr-3.5 sm:inline tracking-[-0.03em] text-primary-ink">{word("common.dailyNeeds")}</span>
          <span className="block italic tracking-[-0.02em] sm:inline text-transparent [-webkit-text-stroke:1.6px_var(--primary-ink)]">{word("common.inMinutes")}</span>
        </p>
        <svg width="190" height="12" viewBox="0 0 190 12" className="mb-2 ml-1 mt-0.5 block" aria-hidden><path d="M2 8 C40 2, 80 12, 120 5 S170 3, 188 7" fill="none" stroke="var(--gold)" strokeWidth="3.5" strokeLinecap="round" /></svg>
        <p className="text-brand font-black leading-[0.98]">
          <span className="block sm:mr-3.5 sm:inline tracking-[-0.03em] text-gold-ink">{word("common.monthlyRation")}</span>
          <span className="block italic tracking-[-0.02em] sm:inline text-transparent [-webkit-text-stroke:1.6px_var(--gold-ink)]">{word("common.inTwoDays")}</span>
        </p>
        <div className="mt-4 flex items-end justify-between gap-4">
          <p className="text-small leading-normal text-muted">
            <b className="text-body text-primary-ink">{brandMark(company)}</b><br />{word("home.aBrandOf")}{company.legalName}<br />{word("common.madeWithCareIn")}
          </p>
          {/* Upright on the page: the slip leans -1.2deg, so the coin turns back by the same. */}
          <Image src="/logo.png" alt={word("common.rationmart")} width={74} height={74} className="h-[74px] w-[74px] shrink-0 rotate-[1.2deg]" />
        </div>
      </div>
    </section>
  );
}

/** The floating "View cart · N items" pill on a phone-width page (the header's cart button does it on wide screens). */
export function ViewCartPill({ fees, minimum = null }: {
  // home build (0148): on Home, "₹120 more for free delivery" and a bar from the store's fee rule (the cart re-checks).
  fees?: HomeStorePackage["fees"];
  // b2bhome build (0154): on the Business Home, "₹350 more for the shop's ₹1,500 minimum" (the cart re-checks).
  minimum?: string | null;
} = {}) {
  const count = useCart(selectCount);
  const subtotal = useCart(selectSubtotal);
  const setOpen = useCart((s) => s.setOpen);
  const first = useCart((s) => Object.values(s.lines)[0]);
  if (!count) return null;
  const left = freeDeliveryLeft(fees, subtotal);
  return (
    <button type="button" onClick={() => setOpen(true)} aria-label={word("home.viewCart", { count, value: count === 1 ? word("common.item3") : word("common.items2"), value2: left ? word("common.moreForFreeDelivery2", { left: formatInr(left) }) : "", value3: minimum ? `. ${minimum}` : "" })}
      className="fixed bottom-5 left-1/2 z-20 flex -translate-x-1/2 cursor-pointer items-center gap-2.5 rounded-full bg-primary py-2 pl-2 pr-4 text-left text-on-primary shadow-[0_6px_18px_rgba(18,60,45,.3)] sm:hidden">
      <span className="relative grid h-[38px] w-[38px] place-items-center overflow-hidden rounded-full bg-card" aria-hidden>
        {first?.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- a 38 px thumbnail of a cart line
          <img src={first.image} alt="" className="h-full w-full object-cover" />
        ) : <span className="text-body">🛒</span>}
      </span>
      <span className="leading-tight">
        <b className="block text-card-title">{word("common.viewCart")}</b>
        <span className="text-small text-on-primary-muted">{count} {count === 1 ? word("common.item3") : word("common.items2")} · {formatInr(subtotal)}</span>
        {left && fees ? (
          <>
            <span className="block text-small font-bold text-gold-on-green">{formatInr(left)}{word("common.moreForFreeDelivery")}</span>
            <span className="mt-0.5 block h-[3px] overflow-hidden rounded bg-white/25" aria-hidden><span className="block h-full bg-gold" style={{ width: `${Math.min(100, Math.round((subtotal / fees.free_delivery_from) * 100))}%` }} /></span>
          </>
        ) : null}
        {minimum ? <span className="block text-small font-bold text-gold-on-green">{minimum}</span> : null}
      </span>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden><path d="m9 18 6-6-6-6" /></svg>
    </button>
  );
}
