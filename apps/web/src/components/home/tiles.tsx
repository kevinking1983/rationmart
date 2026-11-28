"use client";

import { storeIdOf, type TopUpItem, type UpcomingFestival } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { useSections } from "@/components/sections/sections";
import { SectionHead } from "@/components/ui";
import { discoverApi, dishesApi } from "@/lib/api";
import { addLines, useUserId } from "@/lib/discover";
import { useLocation } from "@/stores/location";

import { Eyebrow, Thumb, TileButton } from "./parts";

const STALE = 5 * 60_000;

/** "Toor Dal, Oil and Rice". */
export const namesLine = (names: string[], max = 3): string => {
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  if (rest > 0) return `${shown.join(", ")} and ${rest} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : (shown[0] ?? "");
};

/** The upcoming festival within the days set in Settings (works before login); null hides its tiles. */
export const useUpcomingFestival = (storeId: string) =>
  useQuery({ queryKey: ["upcoming-festival", storeIdOf(storeId)], queryFn: () => dishesApi.upcomingFestival(storeIdOf(storeId)), staleTime: 30 * 60_000, retry: 0 });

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
  const add = async () => {
    setState("busy");
    await addLines(storeId, items.map((p) => ({ product_id: p.id, quantity: p.quantity })), items).catch(() => 0);
    setState("done");
  };
  return (
    <div className={`flex flex-col gap-1.5 rounded-tile border border-line bg-card p-3.5 ${className}`}>
      <Eyebrow>Time to top up?</Eyebrow>
      <p className="line-clamp-2 text-card-title font-extrabold">{namesLine(items.map((p) => p.name))}</p>
      <p className="text-caption text-muted">Your usual staples, in one tap</p>
      <span className="flex-1" />
      <TileButton busy={state === "busy"} onClick={() => void add()}>{state === "done" ? "Added ✓" : "Add to cart"}</TileButton>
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
      <div key="plan" className="flex h-full flex-col gap-1.5 rounded-tile bg-mint p-3.5">
        <Eyebrow tone="primary">Monthly ration</Eyebrow>
        <p className="text-card-title font-extrabold">Your monthly list, ready when you are</p>
        <p className="text-caption text-muted">{plan.items} {plan.items === 1 ? "item" : "items"} · change anything you like</p>
        <span className="flex-1" />
        <TileButton href="/account/plan">Take a look</TileButton>
      </div>,
    );
  }
  if (festival.data) tiles.push(<FestivalTile key="fest" f={festival.data} />);
  if (!tiles.length) return null;
  return (
    <section>
      <SectionHead title="Today for you" action="All" href="/for-you" className="!mt-4" />
      <div className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:grid sm:grid-cols-3 sm:px-6">
        {tiles.map((t, i) => <div key={i} className="w-64 shrink-0 sm:w-auto">{t}</div>)}
      </div>
    </section>
  );
}

function FestivalTile({ f }: { f: UpcomingFestival }) {
  return (
    <div className="flex h-full flex-col gap-1.5 rounded-tile bg-primary-dark p-3.5 text-on-primary">
      <Eyebrow tone="goldOnGreen">{f.title}</Eyebrow>
      <p className="text-card-title font-extrabold">Plan your festive list</p>
      <p className="text-caption text-on-primary-muted">{f.line}</p>
      <span className="flex-1" />
      <TileButton tone="gold" href={`/festival?f=${f.festival_id}`}>Let&apos;s plan</TileButton>
    </div>
  );
}

/** The season card (the coming festival): its warm words, a few items as chips with photos, and the planner. */
export function SeasonCard({ storeId }: { storeId: string }) {
  const festival = useUpcomingFestival(storeId);
  const f = festival.data;
  if (!f) return null;
  return (
    <section className="mt-6 rounded-[20px] bg-primary-dark p-4 text-on-primary" aria-label={f.title}>
      <Eyebrow tone="goldOnGreen">{f.name}</Eyebrow>
      <h2 className="mt-0.5 text-title font-black">{f.title}</h2>
      <p className="text-caption text-on-primary-muted">{f.line}</p>
      {f.preview.length ? (
        <>
          <ul className="mt-2.5 flex flex-wrap gap-1.5">
            {f.preview.map((p, i) => <li key={p.product_id} className={`rounded-full px-3 py-1.5 text-caption font-bold ${i === 0 ? "bg-card text-primary-ink" : "bg-white/15"}`}>{p.label}</li>)}
          </ul>
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
            {f.preview.slice(0, 4).map((p, i) => <Thumb key={p.product_id} src={p.image} alt={p.name} className={`h-[90px] w-full rounded-card ${i === 3 ? "hidden sm:grid" : ""}`} />)}
          </div>
        </>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <TileButton tone="gold" href={`/festival?f=${f.festival_id}`}>Plan my festive list</TileButton>
      </div>
    </section>
  );
}

/** "RationMart Business": only while the B2B section is open and the customer shops another section. */
export function BusinessCard() {
  const section = useLocation((s) => s.section);
  const setSection = useLocation((s) => s.setSection);
  const b2b = useSections().data?.find((s) => s.channel === "b2b");
  if (!b2b?.is_enabled || section === "b2b") return null;
  return (
    <div className="mt-6 flex items-center gap-3 rounded-tile border-[1.5px] border-primary-ink bg-card p-3.5">
      <div className="min-w-0 flex-1">
        <Eyebrow>{b2b.name || "RationMart Business"}</Eyebrow>
        <p className="mt-0.5 text-card-title font-extrabold">Run a shop, hotel or office?</p>
        <p className="text-caption text-muted">{b2b.tagline ?? "Business prices in bulk, with a GST bill."}</p>
      </div>
      <TileButton onClick={() => { setSection("b2b"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Switch</TileButton>
    </div>
  );
}

/** Cook tonight and Family cart, side by side. */
export function CookFamilyTiles() {
  const tile = "rounded-box border border-line bg-card p-3.5 hover:bg-sunken";
  return (
    <div className="mt-6 grid grid-cols-2 gap-2.5">
      <Link href="/cook" className={tile}><p className="text-card-title font-extrabold">Cook tonight</p><p className="mt-0.5 text-caption text-muted">Pick a dish, get the list</p></Link>
      <Link href="/family" className={tile}><p className="text-card-title font-extrabold">Family cart</p><p className="mt-0.5 text-caption text-muted">Everyone adds, you pay</p></Link>
    </div>
  );
}

/** For a visitor: the personal rows need a login; say so gently, once, instead of empty rows. */
export function SignInCard() {
  const pathname = usePathname();
  return (
    <div className="mt-6 flex items-center gap-3 rounded-tile bg-mint p-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-card-title font-extrabold">Your regulars, dishes and savings</p>
        <p className="text-caption text-muted">Log in and this page fills with what you buy, combos people here love and today&apos;s deals.</p>
      </div>
      <TileButton href={`/login${pathname && pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : ""}`}>Log in</TileButton>
    </div>
  );
}
