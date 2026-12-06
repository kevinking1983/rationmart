"use client";

import { B2B_BUY_AGAIN_TITLE, buyAgainInStock, closeDishCta, dishCardLine, storeIdOf, trendingTitle, type AddSource, type CloseDish, type Combo, type DealItem, type FreshItem, type Product } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { ProductCard, useLocalNames } from "@/components/catalog/ProductCard";
import { EmptyHidden, Grid, lineClasses, Rail, SectionHead } from "@/components/ui";
import { useAddSource } from "@/lib/addSource";
import { discoverApi, dishesApi } from "@/lib/api";
import { addLines, buyAgainApi, rupees, useUserId } from "@/lib/discover";
import { useLocation } from "@/stores/location";

import { RowSkeleton, Thumb, TileButton } from "./parts";
import { word } from "@ration/shared/src/words";

/**
 * The home's rows (0118 discover, 0119 dishes): each reads one prepared answer, fixed rules over real
 * orders, prices and stock (not AI). A row hides itself under its minimum, when it fails to load, or
 * without a login (the personal rows); while loading it shows a skeleton its size.
 */
const STALE = 5 * 60_000;

/** One row's data for the signed-in customer at this store. `ok`: false hides it (error or no login). */
function useRow<T>(name: string, storeId: string, fn: () => Promise<T>, enabled = true) {
  const userId = useUserId();
  const q = useQuery({ queryKey: ["home", name, storeId, userId], queryFn: fn, enabled: enabled && !!userId, staleTime: STALE, retry: 0 });
  return { data: q.isError ? undefined : q.data, loading: q.isPending && enabled && !!userId };
}

/** A press that adds lines and says so for a moment ("Added"). */
// search build (0191): the adds carry the source of the place this is in (a Home place), or the one given (a dish).
function useAddOnce(own?: AddSource) {
  const context = useAddSource();
  const source = own ?? context;
  const [state, setState] = useState<Record<string, "busy" | "done" | "none" | undefined>>({});
  const run = async (key: string, storeId: string, lines: { product_id: string; quantity: number }[], known?: Product[]) => {
    setState((s) => ({ ...s, [key]: "busy" }));
    const n = await addLines(storeId, lines, known, source).catch(() => 0);
    setState((s) => ({ ...s, [key]: n ? "done" : "none" }));
    setTimeout(() => setState((s) => ({ ...s, [key]: undefined })), 2500);
  };
  return { state, run };
}
const addedLabel = (s: "busy" | "done" | "none" | undefined, label: string) => (s === "done" ? word("common.added") : s === "none" ? word("common.notInStockNow") : label);

// ---------------------------------------------------------------------------------------------

/** "Buy again": the customer's regulars in stock here, most ordered first. */
export function BuyAgainRow({ storeId }: { storeId: string }) {
  // b2border (0151): on Business, Business orders only ("Kitchen basics, a tap away."), never the household's.
  const business = useLocation((s) => s.section) === "b2b";
  const row = useRow(business ? "buy-again-business" : "buy-again", storeId, () => buyAgainApi.list(storeIdOf(storeId), business));
  const items = (row.data ?? []).filter(buyAgainInStock).map((i) => i.product!).filter(Boolean);
  const names = useLocalNames(items.map((p) => p.id));
  if (row.loading) return <RowSkeleton tall />;
  return (
    <Grid items={items} max={6} head={{ title: word("common.buyAgain"), subtitle: business ? B2B_BUY_AGAIN_TITLE : word("common.yourRegularsOneTap"), href: "/account/buy-again" }}
      keyOf={(p) => p.id} render={(p) => <ProductCard product={p} localName={names[p.id]} tag={{ label: word("common.yourRegular"), tone: "mint" }} />} />
  );
}

/** "You're close to these dishes": what they have (ticked) and the one to three items to add. */
export function DishesCloseRow({ storeId }: { storeId: string }) {
  // Before a location is set (a default list) there is no store to match against: the row waits.
  const row = useRow("dishes-close", storeId, () => dishesApi.closeTo(storeId, 6), !!storeIdOf(storeId));
  if (row.loading) return <RowSkeleton tall />;
  return (
    <Rail items={row.data} min={1} itemClass="w-56" wide="tiles" head={{ title: word("home.dishesForThisWeek"), subtitle: word("home.simpleDishesWithWhat"), action: word("common.more2"), href: "/cook" }}
      keyOf={(d) => d.dish_id} render={(d: CloseDish) => <DishCard d={d} storeId={storeId} />} />
  );
}

/** One dish on a close-to card (home build: shared with the new Home's Cook tonight). */
export function DishCard({ d, storeId }: { d: CloseDish; storeId: string }) {
  const add = useAddOnce({ from: "dish", dish: d.name });
  return (
        <article className="flex h-full flex-col overflow-hidden rounded-tile border border-line bg-card">
          <Thumb src={d.photo_url} alt={d.name} tone="cream" className="h-24 w-full sm:h-40 lg:h-48" />
          <div className="flex flex-1 flex-col px-3 pb-3 pt-2.5 sm:px-4 sm:pb-4 sm:pt-3.5">
            <Link href={`/cook?dish=${d.dish_id}`} className="text-card-title font-extrabold hover:underline lg:text-[1.125rem]">{d.name}</Link>
            <p className="mt-0.5 text-small text-muted lg:text-label">{dishCardLine(d)}</p>
            <ul className="mt-2 flex flex-wrap gap-1" aria-label={word("home.whatYouHaveAnd")}>
              {d.have.map((h) => <li key={h} className="rounded-tag bg-mint px-1.5 py-0.5 text-micro font-bold text-primary-ink lg:text-caption">✓ {h}</li>)}
              {d.need.map((n) => <li key={n.product_id} className="rounded-tag bg-cream px-1.5 py-0.5 text-micro font-bold text-gold-ink lg:text-caption">+ {n.label}</li>)}
            </ul>
            <span className="flex-1" />
            <TileButton className="mt-2.5" busy={add.state[d.dish_id] === "busy"}
              onClick={() => void add.run(d.dish_id, storeId, d.need.map((n) => ({ product_id: n.product_id, quantity: n.quantity })))}>
              {addedLabel(add.state[d.dish_id], closeDishCta(d))}
            </TileButton>
          </div>
        </article>
  );
}

/** "Combos people here buy together": each item at its usual quantity, at today's prices (no combo discount). */
export function CombosRow({ storeId }: { storeId: string }) {
  const row = useRow("combos", storeId, () => discoverApi.combos(storeId));
  if (row.loading) return <RowSkeleton />;
  return (
    <Rail items={row.data} min={1} itemClass="w-64" wide="tiles" head={{ title: word("home.combosPeopleHereBuy"), subtitle: word("home.eachItemAtIts") }}
      keyOf={(c) => String(c.id)} render={(c: Combo) => <ComboCard c={c} storeId={storeId} />} />
  );
}

/** One combo, Add all adds each item at its usual quantity (home build: shared with the new Home). */
export function ComboCard({ c, storeId }: { c: Combo; storeId: string }) {
  const add = useAddOnce();
  return (
        <article className="flex h-full flex-col gap-1.5 rounded-tile bg-cream p-3.5 sm:gap-2.5 sm:p-[18px]">
          <div className="flex gap-1.5 sm:gap-2">{c.items.slice(0, 4).map((i) => <Thumb key={i.id} src={i.images[0]} alt={i.name} tone="card" className="h-12 w-12 rounded-btn lg:h-16 lg:w-16 lg:rounded-card" />)}</div>
          <p className="text-card-title font-extrabold lg:text-[1.125rem]">{c.name}</p>
          <ul className="text-caption leading-relaxed text-muted lg:text-label">
            {c.items.map((i) => <li key={i.id}>{i.quantity} × <Link href={`/product/${i.slug}`} className="hover:underline">{i.name}</Link> {i.unit_label}</li>)}
          </ul>
          <span className="flex-1" />
          <div className="flex items-center justify-between gap-2">
            <p className="text-body font-extrabold lg:text-title">{formatInr(c.total)}{c.mrp_total > c.total ? <s className="ml-1.5 text-micro font-semibold text-muted">{formatInr(c.mrp_total)}</s> : null}</p>
            <TileButton busy={add.state[c.id] === "busy"} onClick={() => void add.run(String(c.id), storeId, c.items.map((i) => ({ product_id: i.id, quantity: i.quantity })), c.items)}>
              {addedLabel(add.state[c.id], "Add all")}
            </TileButton>
          </div>
        </article>
  );
}

/** "Because you bought X": what goes with the customer's latest notable purchase here. */
export function BecauseRow({ storeId }: { storeId: string }) {
  const row = useRow("because", storeId, () => discoverApi.becauseYouBought(storeId));
  const items = row.data?.items ?? [];
  const names = useLocalNames(items.map((p) => p.id));
  if (row.loading) return <RowSkeleton tall />;
  if (!row.data) return null;
  return (
    <Grid items={items} max={6} head={{ title: word("home.goesWellWith", { name: row.data.product.name }), subtitle: word("common.oftenPickedTogetherHere") }}
      keyOf={(p) => p.id} render={(p) => <ProductCard product={p} localName={names[p.id]} />} />
  );
}

/** "Deals today": real MRP discounts; "Lowest in 30 days" only when the price history proves it. */
export function DealsRow({ storeId }: { storeId: string }) {
  const row = useRow("deals", storeId, () => discoverApi.deals(storeId));
  const items = row.data ?? [];
  const names = useLocalNames(items.map((p) => p.id));
  if (row.loading) return <RowSkeleton tall />;
  return (
    <Grid items={items} max={6} head={{ title: word("home.dealsToday"), subtitle: word("home.realMrpDiscountsToday") }}
      keyOf={(p) => p.id} render={(p: DealItem) => (
        <ProductCard product={p} localName={names[p.id]}
          tag={p.lowest_in_30_days ? { label: word("home.lowestIn30Days"), tone: "gold" } : { label: word("home.off", { off_pct: p.off_pct }), tone: "primary" }} />
      )} />
  );
}

/** What a fresh item may truthfully say: loose ones are packed for the order; packed goods carry no packing date. */
export const freshLine = (f: FreshItem): string | null => {
  if (f.packed_for_order) return word("common.packedForYourOrder");
  if (f.arrived_today) return word("home.cameInToday");
  if (f.arrived_on) return word("home.cameIn", { value: new Date(f.arrived_on).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) });
  if (f.best_before) return word("home.bestBefore", { value: new Date(f.best_before).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) });
  return f.shelf_life;
};

/** "Fresh today": round photos with what the data backs (never "Packed today" for packed goods). */
export function FreshRow({ storeId }: { storeId: string }) {
  const row = useRow("fresh", storeId, () => discoverApi.fresh(storeId));
  if (row.loading) return <RowSkeleton />;
  const list = row.data ?? [];
  // A phone scrolls the photos; a tablet and a laptop show whole lines of six and eight.
  const vis = lineClasses(list.length, [{ bp: "sm", cols: 6, lines: 1 }, { bp: "lg", cols: 8, lines: 1 }]);
  return (
    <EmptyHidden items={row.data} min={3}>
      <section className={`-mx-4 mt-[var(--section-gap)] bg-mint px-4 py-4 sm:mx-0 sm:rounded-tile sm:px-6 sm:py-5 ${vis.row}`}>
        <SectionHead className="!mt-0" title={word("home.freshToday")} subtitle={word("home.freshStockWithWhat")} />
        <ul className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:grid sm:grid-cols-6 sm:gap-3 sm:overflow-visible sm:px-0 lg:grid-cols-8">
          {list.map((f, i) => (
            <li key={f.id} className={`w-[84px] shrink-0 sm:w-auto sm:min-w-0 ${vis.item(i)}`}>
              <Link href={`/product/${f.slug}`} className="flex flex-col items-center gap-1 text-center">
                <Thumb src={f.images[0]} alt={f.name} tone="card" className="h-[78px] w-[78px] rounded-box sm:aspect-square sm:h-auto sm:w-full" />
                <span className="line-clamp-2 text-small font-bold leading-tight text-ink sm:text-caption">{f.name}</span>
                {freshLine(f) ? <span className="text-micro leading-tight text-primary-ink sm:text-small">{freshLine(f)}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </EmptyHidden>
  );
}

/** "Trending in <area>": ordered more this week than usual here, with the reason in plain words. */
export function TrendingRow({ storeId }: { storeId: string }) {
  const area = useLocation((s) => s.location?.label?.split(",")[0] ?? null);
  const row = useRow("trending", storeId, () => discoverApi.trending(storeId));
  const items = row.data ?? [];
  const names = useLocalNames(items.map((p) => p.id));
  if (row.loading) return <RowSkeleton tall />;
  return (
    <Rail items={items} itemClass="w-36 sm:w-40" head={{ title: trendingTitle(area), subtitle: word("home.orderedMoreThisWeek") }}
      keyOf={(p) => p.id} render={(p) => (
        <div className="flex h-full flex-col gap-1">
          <ProductCard product={p} localName={names[p.id]} />
          <p className="px-1 text-micro font-bold text-mint-ink">{p.reason}</p>
        </div>
      )} />
  );
}

/** "Brands you buy": each brand with two of its products here; the brand opens its search. */
export function BrandsRow({ storeId }: { storeId: string }) {
  const row = useRow("brands", storeId, () => discoverApi.brands(storeId));
  if (row.loading) return <RowSkeleton />;
  return (
    <Grid items={row.data} max={6} head={{ title: word("home.yourBrands") }} keyOf={(b) => b.id} render={(b) => <BrandTile b={b} />} />
  );
}

/** A brand and two of its products; it opens the brand's search (home build: shared with the new Home). */
export function BrandTile({ b }: { b: { name: string; logo_url: string | null; products: Product[] } }) {
  return (
      <Link href={`/search?q=${encodeURIComponent(b.name)}`} className="flex h-full flex-col items-center gap-1.5 rounded-card border border-line bg-card p-2.5 text-center hover:bg-sunken">
        {b.logo_url ? <Thumb src={b.logo_url} alt="" className="h-10 w-10 rounded-full" /> : (
          <span className="grid h-10 w-10 place-items-center rounded-full bg-mint text-caption font-extrabold text-primary-ink" aria-hidden>{b.name.slice(0, 2).toUpperCase()}</span>
        )}
        <span className="line-clamp-1 text-caption font-bold">{b.name}</span>
        <span className="flex gap-1">{b.products.slice(0, 2).map((p) => <Thumb key={p.id} src={p.images[0]} alt="" className="h-10 w-10 rounded-lg" />)}</span>
      </Link>
  );
}

/** "Recently viewed": small photos with names, newest first (the customer can clear them in Account). */
export function RecentRow({ storeId }: { storeId: string }) {
  const row = useRow("recent", storeId, () => discoverApi.recentlyViewed(storeId));
  if (row.loading) return <RowSkeleton />;
  return (
    <Rail items={row.data} itemClass="w-[76px]" wide="small" head={{ title: word("common.recentlyViewed") }} keyOf={(p) => p.id} render={(p) => (
      <Link href={`/product/${p.slug}`} className="flex flex-col items-center gap-1 text-center">
        <Thumb src={p.images[0]} alt={p.name} className="h-[72px] w-[72px] rounded-card sm:h-auto sm:w-full sm:aspect-square" />
        <span className="line-clamp-2 text-micro leading-tight sm:text-caption">{p.name}</span>
      </Link>
    )} />
  );
}

/** "Your savings" this month, from the customer's own delivered orders (hidden at ₹0). */
export function SavingsCard() {
  const userId = useUserId();
  const q = useQuery({ queryKey: ["savings", "month", userId], queryFn: () => discoverApi.savings("month"), enabled: !!userId, staleTime: STALE, retry: 0 });
  return <SavingsLine paise={q.data?.total ?? 0} />;
}

/** "₹1,240 That's what you saved this month. See how ›" (home build: the boards' words; hidden at ₹0). */
export function SavingsLine({ paise }: { paise: number }) {
  if (paise <= 0) return null;
  return (
    <div className="flex h-full items-center gap-3 rounded-tile border border-line bg-card p-3.5 sm:gap-4 sm:p-[18px]">
      <p className="text-display font-black text-primary-ink lg:text-[2.125rem]">{rupees(paise)}</p>
      <p className="text-caption leading-snug text-muted lg:text-card-title">{word("home.thatSWhatYou")}<Link href="/for-you#savings" className="font-bold text-primary-ink hover:underline">{word("home.seeHow")}</Link></p>
    </div>
  );
}
