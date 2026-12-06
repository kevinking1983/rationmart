"use client";

import { storeIdOf, type TopUpItem, type UpcomingFestival } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { useSections } from "@/components/sections/sections";
import { SectionHead } from "@/components/ui";
import { useAddSource } from "@/lib/addSource";
import { discoverApi, dishesApi } from "@/lib/api";
import { addLines, useUserId } from "@/lib/discover";
import { useLocation } from "@/stores/location";

import { Eyebrow, Thumb, TileButton } from "./parts";
import { word } from "@ration/shared/src/words";

const STALE = 5 * 60_000;

// A tile's title and line, a step larger on a laptop (the mockups' 19 px and 14 px).
const TILE_TITLE = word("home.textCardTitleFont");
const TILE_LINE = word("home.textCaptionLgText");

/** "Toor Dal, Oil and Rice". */
export const namesLine = (names: string[], max = 3): string => {
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  if (rest > 0) return word("home.andMore", { value: shown.join(", "), rest });
  return shown.length > 1 ? word("home.and", { value: shown.slice(0, -1).join(", "), shown: shown[shown.length - 1] }) : (shown[0] ?? "");
};

/** The upcoming festival within the days set in Settings (works before login); null hides its tiles. */
export const useUpcomingFestival = (storeId: string, enabled = true) =>
  useQuery({ queryKey: ["upcoming-festival", storeIdOf(storeId)], queryFn: () => dishesApi.upcomingFestival(storeIdOf(storeId)), staleTime: 30 * 60_000, retry: 0, enabled });

/** Usual staples that are due ("Time to top up?"), at the customer's usual quantities. */
export const useTopUp = (storeId: string) => {
  const userId = useUserId();
  return useQuery({ queryKey: ["home", "top-up", storeId, userId], queryFn: () => discoverApi.topUp(storeId), enabled: !!userId, staleTime: STALE, retry: 0 });
};

/** The customer's summary: the monthly list when a ration plan is saved. */
export const useSummary = () => {
  const userId = useUserId();
  return useQuery({ queryKey: ["customer-summary", userId], queryFn: discoverApi.summary, enabled: !!userId, staleTime: STALE, retry: 0 });
};

/** The tile that adds the due staples in one tap. */
export function TopUpTile({ storeId, items, className = "" }: { storeId: string; items: TopUpItem[]; className?: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const source = useAddSource(); // search build (0191): the place this tile is in
  const add = async () => {
    setState("busy");
    await addLines(storeId, items.map((p) => ({ product_id: p.id, quantity: p.quantity })), items, source).catch(() => 0);
    setState("done");
  };
  return (
    <div className={`flex flex-col gap-1.5 rounded-tile border border-line bg-card p-3.5 lg:p-[18px] ${className}`}>
      <Eyebrow>{word("home.kitchenBasics")}</Eyebrow>
      <p className={`line-clamp-2 ${TILE_TITLE}`}>{namesLine(items.map((p) => p.name))}</p>
      <p className={`text-muted ${TILE_LINE}`}>{word("common.kitchenBasicsReadyWhen")}</p>
      <span className="flex-1" />
      <TileButton busy={state === "busy"} onClick={() => void add()}>{state === "done" ? word("common.added") : word("common.addToCart")}</TileButton>
    </div>
  );
}

/**
 * "Today for you" (right after Order your way): time to top up, the monthly list, the coming
 * festival; each tile only when its data is there, the row only with at least one.
 */
export function TodayForYou({ storeId }: { storeId: string }) {
  const topUp = useTopUp(storeId);
  const summary = useSummary();
  const festival = useUpcomingFestival(storeId);
  const tiles: React.ReactNode[] = [];
  if (topUp.data?.length) tiles.push(<TopUpTile key="top" storeId={storeId} items={topUp.data} className="h-full" />);
  const plan = summary.data?.plan;
  if (plan && plan.items > 0) {
    tiles.push(
      <div key="plan" className="flex h-full flex-col gap-1.5 rounded-tile bg-mint p-3.5 lg:p-[18px]">
        <Eyebrow tone="primary">{word("common.monthlyRation")}</Eyebrow>
        <p className={TILE_TITLE}>{word("home.yourMonthlyListReady")}</p>
        <p className={`text-muted ${TILE_LINE}`}>{plan.items} {plan.items === 1 ? word("common.item3") : word("common.items2")}{word("home.changeAnythingYouLike")}</p>
        <span className="flex-1" />
        <TileButton href="/monthly">{word("common.takeALook")}</TileButton>
      </div>,
    );
  }
  if (festival.data) tiles.push(<FestivalTile key="fest" f={festival.data} />);
  if (!tiles.length) return null;
  return (
    <section>
      <SectionHead title={word("home.todayForYou")} action={word("common.all")} href="/for-you" className="max-sm:!mt-4" />
      {/* A phone scrolls the tiles; a tablet or laptop shows them as even cards sharing the width. */}
      <div className={`no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 ${["", "sm:grid-cols-1", "sm:grid-cols-2", "sm:grid-cols-3"][Math.min(tiles.length, 3)]}`}>
        {tiles.map((t, i) => <div key={i} className="w-64 shrink-0 sm:w-auto">{t}</div>)}
      </div>
    </section>
  );
}

function FestivalTile({ f }: { f: UpcomingFestival }) {
  return (
    <div className="flex h-full flex-col gap-1.5 rounded-tile bg-primary-dark p-3.5 text-on-primary lg:p-[18px]">
      <Eyebrow tone="goldOnGreen">{f.title}</Eyebrow>
      <p className={TILE_TITLE}>{word("home.planYourFestiveList")}</p>
      <p className={`text-on-primary-muted ${TILE_LINE}`}>{f.line}</p>
      <span className="flex-1" />
      <TileButton tone="gold" href={`/festival?f=${f.festival_id}`}>{word("home.letSPlan")}</TileButton>
    </div>
  );
}

/**
 * The season card (the coming festival): its warm words, a few items as chips with photos, and the
 * planner. On a tablet or laptop the words sit on the left and the photos on the right (the mockup).
 */
export function SeasonCard({ storeId, festival: given }: { storeId: string; festival?: UpcomingFestival | null }) {
  // home build (0148): the new Home passes the festival from the store's package (no call of its own).
  const festival = useUpcomingFestival(storeId, given === undefined);
  const f = given === undefined ? festival.data : given;
  if (!f) return null;
  const photos = f.preview.length > 0;
  const plan = (cls: string) => <div className={`mt-3 flex flex-wrap gap-2 ${cls}`}><TileButton tone="gold" href={`/festival?f=${f.festival_id}`}>{word("common.planMyFestiveList")}</TileButton></div>;
  return (
    <section className={`mt-[var(--section-gap)] rounded-[20px] bg-primary-dark p-4 text-on-primary md:items-center md:gap-6 md:rounded-sheet md:p-6 ${photos ? "md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" : ""}`} aria-label={f.title}>
      <div>
        <Eyebrow tone="goldOnGreen">{f.name}</Eyebrow>
        <h2 className="mt-0.5 text-title font-black lg:text-[1.625rem] lg:leading-tight">{f.title}</h2>
        <p className="text-caption text-on-primary-muted lg:text-body">{f.line}</p>
        {photos ? (
          <ul className="mt-2.5 flex flex-wrap gap-1.5">
            {f.preview.map((p, i) => <li key={p.product_id} className={`rounded-full px-3 py-1.5 text-caption font-bold ${i === 0 ? "bg-card text-primary-ink" : "bg-white/15"}`}>{p.label}</li>)}
          </ul>
        ) : null}
        {/* The planner under the words on a tablet or laptop; under the photos on a phone (one button either way). */}
        {plan(photos ? "hidden md:flex" : "")}
      </div>
      {photos ? (
        <>
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 md:mt-0 md:gap-3">
            {f.preview.slice(0, 4).map((p, i) => <Thumb key={p.product_id} src={p.image} alt={p.name} className={`h-[90px] w-full rounded-card md:aspect-square md:h-auto ${i === 3 ? "hidden sm:grid" : ""}`} />)}
          </div>
          {plan("md:hidden")}
        </>
      ) : null}
    </section>
  );
}

/** "RationMart Business": only while the B2B section is open and the customer shops another section. */
function useShowBusiness() {
  const section = useLocation((s) => s.section);
  const b2b = useSections().data?.find((s) => s.channel === "b2b");
  return b2b?.is_enabled && section !== "b2b" ? b2b : null;
}

export function BusinessCard() {
  const setSection = useLocation((s) => s.setSection);
  const b2b = useShowBusiness();
  if (!b2b) return null;
  return (
    <div className="mt-[var(--section-gap)] flex items-center gap-3 rounded-tile border-[1.5px] border-primary-ink bg-card p-3.5 sm:mt-0 sm:flex-col sm:items-start sm:border-2 lg:p-[18px]">
      <div className="min-w-0 flex-1">
        {/* Named Business, as the section switch (the owner's decision). */}
        <Eyebrow>{word("common.rationmartBusiness")}</Eyebrow>
        <p className={`mt-0.5 ${TILE_TITLE}`}>{word("home.runAShopHotel")}</p>
        <p className={`text-muted ${TILE_LINE}`}>{b2b.tagline ?? word("home.businessPricesInBulk")}</p>
      </div>
      <TileButton onClick={() => { setSection("b2b"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>{word("home.switch")}</TileButton>
    </div>
  );
}

/**
 * The entry cards: RationMart Business (while it is open), Cook tonight and Family cart. A phone
 * keeps the business card over the two tiles; a tablet or laptop shows them side by side as even
 * cards (never thin full-width bars), two or three across.
 */
export function EntryCards() {
  const business = !!useShowBusiness();
  const tile = "flex flex-col rounded-box border border-line bg-card p-3.5 hover:bg-sunken lg:p-[18px]";
  const cta = "mt-auto hidden self-start rounded-xl border-[1.5px] border-primary-ink px-4 py-2 text-label font-extrabold text-primary-ink sm:inline-flex lg:text-body";
  return (
    <div className={`sm:mt-[var(--section-gap)] sm:grid sm:gap-4 ${business ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
      <BusinessCard />
      <div className="mt-[var(--section-gap)] grid grid-cols-2 gap-2.5 sm:contents">
        <Link href="/cook" className={tile}><p className={TILE_TITLE}>{word("common.cookTonight")}</p><p className={`mt-0.5 text-muted sm:mb-3.5 ${TILE_LINE}`}>{word("home.pickADishGet")}</p><span className={cta} aria-hidden>{word("home.pickADish")}</span></Link>
        <Link href="/family" className={tile}><p className={TILE_TITLE}>{word("common.familyCart")}</p><p className={`mt-0.5 text-muted sm:mb-3.5 ${TILE_LINE}`}>{word("home.everyoneAddsYouPay")}</p><span className={cta} aria-hidden>{word("home.startOne")}</span></Link>
      </div>
    </div>
  );
}

/** For a visitor: the personal rows need a login; say so gently, once, instead of empty rows. */
export function SignInCard() {
  const pathname = usePathname();
  return (
    <div className="mt-[var(--section-gap)] flex items-center gap-3 rounded-tile bg-mint p-3.5 lg:p-[18px]">
      <div className="min-w-0 flex-1">
        {/* home build (0148): the boards' words. */}
        <p className={TILE_TITLE}>{word("home.dealsAndSavingsAll")}</p>
        <p className={`text-muted ${TILE_LINE}`}>{word("home.logInToSee")}</p>
      </div>
      <TileButton href={`/login${pathname && pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : ""}`}>{word("common.logIn")}</TileButton>
    </div>
  );
}
