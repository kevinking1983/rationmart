"use client";

import {
  areaTitle,
  arrangeCategories,
  arrangeHome,
  buildCategoryTree,
  categoryIcon,
  findPlace,
  vegPlace,
  homeLinkForWeb,
  kitchenGroups,
  morningClockText,
  orderItems,
  perUnitPrice,
  pickHero,
  topUpTotal,
  type Banner,
  type CloseDish,
  type Combo,
  type HomeBrand,
  type HomeChip,
  type HomeHeroDay,
  type HomePersonalPackage,
  type HomePlace,
  type HomeProduct,
  type HomeStorePackage,
  type TopUpItem,
  type UpcomingFestival,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { ProductCard, useLocalNames } from "@/components/catalog/ProductCard";
import { useSections } from "@/components/sections/sections";
import { Grid, Rail, SectionHead } from "@/components/ui";
import { discoverApi } from "@/lib/api";
import { addLines, rupees } from "@/lib/discover";
import { useLocation } from "@/stores/location";

import { OrderYourWay } from "../OrderYourWay";
import { Eyebrow, NOT_EASY, RowSkeleton, Thumb, TileButton } from "../parts";
import { BrandTile, ComboCard, DishCard, SavingsLine } from "../rows";
import { BusinessCard, namesLine, SeasonCard, SignInCard } from "../tiles";

/** A package link as the website's address. */
const href = (link: string | null | undefined) => (link ? homeLinkForWeb(link) : undefined);

/** The hero's moment: now, again every few minutes (the morning ends at 10); the server's first render has none. */
function useNow(everyMs = 5 * 60_000) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, everyMs);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [everyMs]);
  return now;
}

/**
 * 2. The hero chosen by the day, four tiles, Take a look and All.
 * b2bhome build (0154): exported with `pick` for the Business Home (its type's hero, festival weeks first).
 */
export function Hero({ store, pick }: { store?: HomeStorePackage; pick?: (now: Date) => HomeHeroDay | null }) {
  const now = useNow();
  const hero = now ? (pick ? pick(now) : store ? pickHero(store, now) : null) : null;
  if (!hero) return <div className="min-h-[220px] animate-pulse rounded-[20px] bg-skeleton" aria-hidden />;
  return (
    <section className="flex flex-col gap-3 rounded-[20px] bg-primary-dark p-4 text-on-primary sm:p-6" aria-label={hero.title}>
      <div>
        <h2 className="text-title font-black leading-tight sm:text-[1.75rem]">{hero.title}</h2>
        {hero.line ? <p className="mt-1 text-caption text-on-primary-muted sm:text-body">{hero.line}</p> : null}
      </div>
      {hero.tiles.length ? (
        <ul className="grid grid-cols-4 gap-2 sm:gap-3">
          {hero.tiles.slice(0, 4).map((t) => (
            <li key={t.label}>
              <Link href={href(t.link) ?? "/"} className="flex flex-col items-center gap-1 text-center hover:opacity-90">
                <Thumb src={t.image} alt="" tone="card" className="aspect-square w-full rounded-card" />
                <span className="line-clamp-2 text-small font-bold leading-tight sm:text-caption">{t.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-auto flex items-center justify-between">
        {hero.action_label && hero.action_link ? <TileButton tone="gold" href={href(hero.action_link)}>{hero.action_label}</TileButton> : <span />}
        <Link href="/for-you" className="text-label font-bold text-gold-on-green hover:underline">All ›</Link>
      </div>
    </section>
  );
}

/** 3. The side card: fresh today, or for a new customer the month's ration with Start a list. */
export function SideCard({ fresh, newCustomer }: { fresh: HomePlace<HomeProduct> | null; newCustomer: boolean }) {
  if (newCustomer) {
    return (
      <section className="flex flex-col justify-between gap-3 rounded-tile bg-cream p-4 sm:p-5">
        <p className="text-title font-extrabold leading-tight">A month&apos;s ration, planned in a minute.</p>
        <TileButton href="/monthly-list">Start a list</TileButton>
      </section>
    );
  }
  const items = (fresh?.items ?? []).slice(0, 3);
  if (items.length < 3) return null;
  const note = items.some((f) => f.packed_for_order) ? "Packed for your order" : items.some((f) => f.arrived_today) ? "Came in today" : null;
  return (
    <section className="flex flex-col gap-3 rounded-tile bg-mint p-4 sm:p-5" aria-label="Fresh on the shelves today">
      <h2 className="text-card-title font-extrabold lg:text-title">{fresh?.title ?? "Fresh on the shelves today."}</h2>
      <ul className="grid grid-cols-3 gap-2">
        {items.map((f) => (
          <li key={f.id}>
            <Link href={`/product/${f.slug}`} className="flex flex-col gap-1 hover:opacity-90">
              <Thumb src={f.images[0]} alt={f.name} tone="card" className="aspect-square w-full rounded-card" />
              <span className="line-clamp-2 text-small font-bold leading-tight">{f.name} {f.unit_label} · {formatInr(f.price)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex items-center justify-between gap-2">
        {note ? <span className="text-small font-bold text-mint-ink">{note}</span> : <span />}
        {fresh?.link ? <Link href={href(fresh.link)!} className="text-label font-bold text-primary-ink hover:underline">Shop fresh ›</Link> : null}
      </div>
    </section>
  );
}

/** 4. The chips. */
export function Chips({ chips }: { chips: HomeChip[] }) {
  if (!chips.length) return null;
  return (
    <nav aria-label="Quick picks" className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
      {chips.map((c) => (
        <Link key={c.kind + c.label} href={href(c.link)!} className="shrink-0 rounded-full border border-line bg-card px-4 py-2 text-label font-bold hover:bg-sunken">{c.label}</Link>
      ))}
    </nav>
  );
}

/** Console's banners (the store's for everyone, then the customer's own). */
export function Banners({ banners }: { banners: Banner[] }) {
  if (!banners.length) return null;
  return (
    <div className="no-scrollbar -mx-4 mt-4 flex snap-x gap-3 overflow-x-auto px-4 sm:mx-0 sm:mt-[var(--section-gap)] sm:gap-4 sm:px-0">
      {banners.map((b) => (
        <Link key={b.id} href={b.target_type === "category" && b.target_id ? `/category/${b.target_id}` : b.target_type === "product" && b.target_id ? `/product/${b.target_id}` : "/"}
          className="relative aspect-[2.6] w-[85%] shrink-0 snap-start overflow-hidden rounded-tile bg-mint sm:w-[calc((100%-1rem)/2)] lg:w-[calc((100%-2rem)/3)]">
          <Image src={b.image_url} alt={b.title ?? "Offer"} fill className="object-cover" unoptimized />
        </Link>
      ))}
    </div>
  );
}

/** 5. A copy of the categories grid, its groups and tiles in the customer's order (the Categories page keeps its own). */
export function CategoriesGrid({ store, personal }: { store: Pick<HomeStorePackage, "categories">; personal: Pick<HomePersonalPackage, "category_order" | "tile_order"> | null | undefined }) {
  const tree = useMemo(() => buildCategoryTree(store.categories), [store.categories]);
  const groups = useMemo(() => arrangeCategories(tree, personal), [tree, personal]);
  if (!groups.some((g) => g.children.length)) return null;
  return (
    <section>
      <SectionHead title="Shop by category" subtitle="Every category, as on the Categories page" />
      {groups.map((d) =>
        d.children.length ? (
          <div key={d.id} className="mt-3">
            <h3 className="mb-2 text-card-title font-extrabold">{d.name}</h3>
            <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6 sm:gap-3 lg:grid-cols-8">
              {d.children.map((c) => (
                <li key={c.id}>
                  <Link href={`/category/${c.slug}`} className="flex flex-col items-center gap-1 text-center hover:opacity-90">
                    {c.image_url ? <Thumb src={c.image_url} alt="" className="aspect-square w-full rounded-box" /> : (
                      <span className="grid aspect-square w-full place-items-center rounded-box bg-mint text-2xl" aria-hidden>{categoryIcon(tree, c.slug)}</span>
                    )}
                    <span className="line-clamp-2 text-small font-bold leading-tight sm:text-caption">{c.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null,
      )}
      <div className="mt-3 flex justify-center">
        <Link href="/categories" className="text-label font-bold text-primary-ink hover:underline">See all categories ›</Link>
      </div>
    </section>
  );
}

/** 6. Kitchen basics: the three groups, the due items in one tap, ADD on each card. */
function KitchenBasics({ place, topUp, store, storeId }: { place: HomePlace<HomeProduct>; topUp: TopUpItem[]; store: HomeStorePackage; storeId: string }) {
  const groups = kitchenGroups(place.items, store.categories);
  const names = useLocalNames(place.items.map((p) => p.id));
  const [state, setState] = useState<"idle" | "busy" | "done" | "none">("idle");
  const add = async () => {
    setState("busy");
    const n = await addLines(storeId, topUp.map((p) => ({ product_id: p.id, quantity: p.quantity })), topUp).catch(() => 0);
    setState(n ? "done" : "none");
  };
  return (
    <section>
      <SectionHead title={place.title ?? "Kitchen basics, a tap away."} href={href(place.link ?? "/row/kitchen")} />
      {groups.length ? (
        <ul className="grid grid-cols-3 gap-2 sm:gap-4">
          {groups.map((g) => (
            <li key={g.label}>
              <Link href={`/row/kitchen?group=${encodeURIComponent(g.label)}`} className="flex flex-col gap-1.5 rounded-box border border-line bg-card p-2 hover:bg-sunken sm:p-3">
                <span className="grid grid-cols-2 gap-1">{g.items.slice(0, 4).map((p) => <Thumb key={p.id} src={p.images[0]} alt="" className="aspect-square w-full rounded-lg" />)}</span>
                <span className="text-caption font-extrabold lg:text-label">{g.label}</span>
                <span className="text-small text-muted">{g.items.length} {g.items.length === 1 ? "item" : "items"}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {topUp.length ? (
        <div className="mt-3 flex items-center gap-3 rounded-tile bg-cream p-3.5 lg:p-[18px]">
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-card-title font-extrabold">{namesLine(topUp.map((p) => p.name))}</p>
            <p className="text-caption text-muted">In one tap · {rupees(topUpTotal(topUp))}</p>
          </div>
          <TileButton busy={state === "busy"} onClick={() => void add()}>{state === "done" ? "Added ✓" : state === "none" ? "Not in stock now" : "Add to cart"}</TileButton>
        </div>
      ) : null}
      <Rail items={place.items.slice(0, 12)} min={1} itemClass="w-36 sm:w-40" keyOf={(p) => p.id} render={(p) => <ProductCard product={p} localName={names[p.id]} />} />
    </section>
  );
}

/** A row of product cards with what each kind may truly say. */
function ProductPlace({ place, area, section }: { place: HomePlace<HomeProduct>; area: string | null; section: string }) {
  const names = useLocalNames(place.items.map((p) => p.id));
  const title = place.kind === "popular" ? areaTitle(place.title, area) : (place.title ?? "");
  const line = (p: HomeProduct): string | null =>
    place.kind === "popular" ? (p.reason ?? null) : place.kind === "big_packs" ? perUnitPrice(p.price, p.unit_label, p.pack_g) : place.kind === "new" ? "New this week" : place.kind === "still" ? "In stock" : place.kind === "deals" && p.lowest_in_30_days ? "Lowest in 30 days" : null;
  const tag = (p: HomeProduct) =>
    place.kind === "new" ? { label: "New", tone: "gold" as const } : place.kind === "deals" && p.off_pct ? { label: `${p.off_pct}% OFF`, tone: "primary" as const } : place.kind === "big_packs" && section === "two_day" ? { label: "2-day", tone: "mint" as const } : null;
  return (
    <Rail items={place.items} min={1} itemClass="w-36 sm:w-40" head={{ title, subtitle: place.subtitle ?? undefined, href: href(place.link) }}
      keyOf={(p) => p.id} render={(p) => (
        <div className="flex h-full flex-col gap-1">
          <ProductCard product={p} localName={names[p.id]} tag={tag(p)} />
          {line(p) ? <p className="px-1 text-micro font-bold text-mint-ink">{line(p)}</p> : null}
        </div>
      )} />
  );
}

/** 9. Morning deliveries: Book, or the calendar while a booking runs. */
function MorningBanner({ window, active }: { window: { from: string; to: string }; active: boolean }) {
  const a = morningClockText(window.from);
  const b = morningClockText(window.to);
  const span = a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} to ${b}` : `${a} to ${b}`;
  return (
    <section className="mt-[var(--section-gap)] flex items-center gap-3 rounded-tile bg-cream p-4 lg:p-6">
      <div className="min-w-0 flex-1">
        <Eyebrow tone="gold">Morning deliveries</Eyebrow>
        <p className="mt-0.5 text-title font-extrabold">Milk at the door before the day begins.</p>
        <p className="text-caption text-muted lg:text-body">Milk, bread and eggs at your door, {span}</p>
      </div>
      <TileButton tone="gold" href={active ? "/account/morning" : "/account/morning/book"}>{active ? "Your calendar" : "Book"}</TileButton>
    </section>
  );
}

/** 14. The 2-day banner (shopping in 10 minutes). */
function TwoDayBanner({ line }: { line: string }) {
  const setSection = useLocation((s) => s.setSection);
  return (
    <section className="mt-[var(--section-gap)] flex flex-col gap-1 rounded-tile bg-primary-dark p-4 text-on-primary sm:flex-row sm:items-center sm:gap-4 lg:p-6">
      <div className="min-w-0 flex-1">
        <Eyebrow tone="goldOnGreen">2-day delivery</Eyebrow>
        <p className="mt-0.5 text-title font-extrabold">The month&apos;s groceries, on a day that suits you.</p>
        <p className="text-caption text-on-primary-muted lg:text-body">Pick a day and a 2-hour slot. {line}</p>
      </div>
      <TileButton tone="gold" className="mt-2 sm:mt-0" onClick={() => { setSection("two_day"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Shop 2-day</TileButton>
    </section>
  );
}

/** Kept: the coming festival's card (was Today for you's third card). */
function FestivalCard({ f }: { f: UpcomingFestival }) {
  return (
    <section className="mt-[var(--section-gap)] flex flex-col gap-1 rounded-tile bg-primary-dark p-4 text-on-primary sm:flex-row sm:items-center sm:gap-4 lg:p-6">
      <div className="min-w-0 flex-1">
        <Eyebrow tone="goldOnGreen">Coming up</Eyebrow>
        <p className="mt-0.5 text-title font-extrabold">{f.title}</p>
        <p className="text-caption text-on-primary-muted lg:text-body">{f.short_line ?? f.line}</p>
      </div>
      <TileButton tone="gold" className="mt-2 sm:mt-0" href={`/festival?f=${f.festival_id}`}>See the list</TileButton>
    </section>
  );
}

/** 19. Family cart. */
function FamilyBanner() {
  return (
    <section className="mt-[var(--section-gap)] flex flex-col gap-1 rounded-tile bg-mint p-4 sm:flex-row sm:items-center sm:gap-4 lg:p-6">
      <div className="min-w-0 flex-1">
        <Eyebrow tone="primary">Family cart</Eyebrow>
        <p className="mt-0.5 text-title font-extrabold">One basket for the whole family.</p>
        <p className="text-caption text-muted lg:text-body">Everyone adds what they need; one person pays.</p>
      </div>
      <TileButton className="mt-2 sm:mt-0" href="/family">Start one</TileButton>
    </section>
  );
}

/** 20. The end. */
export function EndLine() {
  return (
    <section className="mt-[var(--section-gap)] flex flex-col items-center gap-3 text-center">
      <p className="text-title font-extrabold">That&apos;s the whole shelf for today.</p>
      <div className="flex gap-2.5">
        <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-card px-3.5 py-2 text-label font-bold hover:bg-sunken">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden><path d="m6 15 6-6 6 6" /></svg>
          Back to top
        </button>
        <Link href="/categories" className="inline-flex items-center rounded-full border border-line bg-card px-3.5 py-2 text-label font-bold hover:bg-sunken">Browse all categories</Link>
      </div>
    </section>
  );
}

/** The floating Back to top pill: while scrolling back up, after the first two screens. */
export function BackToTopPill() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const on = () => {
      const y = window.scrollY;
      setShow(y < last - 4 && y > window.innerHeight * 2 ? true : y > last + 4 || y <= window.innerHeight * 2 ? false : (s) => s);
      last = y;
    };
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  if (!show) return null;
  return (
    <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      className="fixed left-1/2 top-24 z-20 inline-flex -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-card px-3.5 py-2 text-label font-bold shadow-md hover:bg-sunken">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden><path d="m6 15 6-6 6 6" /></svg>
      Back to top
    </button>
  );
}

/**
 * The household Home (home build, 0148; the WebHome and WebHomeDark boards), from the store's
 * package and the customer's: the hero and the side card side by side on a laptop, the chips, the
 * sign-in card for visitors, the banners, the categories grid copy, the rows in the customer's
 * order with our own blocks between them, the everyday shelves when the rows are few, and the end.
 * Photos below the first screen load as the customer scrolls (the browser's lazy loading).
 */
export function HomeNext({ storeId, store, personal, signedIn, loading, failed, onRetry, everyday }: {
  storeId: string;
  store: HomeStorePackage | undefined;
  personal: HomePersonalPackage | null | undefined;
  signedIn: boolean;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  everyday: (count: number) => React.ReactNode;
}) {
  const qc = useQueryClient();
  const section = useLocation((s) => s.section);
  const area = useLocation((s) => s.location?.label?.split(",")[0] ?? null);
  const sections = useSections().data;
  const twoDayOpen = !!sections?.find((x) => x.channel === "two_day" && x.is_enabled);
  const b2bOpen = !!sections?.find((x) => x.channel === "b2b" && x.is_enabled);

  if (!store) {
    if (loading) return <RowSkeleton tall />;
    if (failed)
      return (
        <div className="mt-10 flex flex-col items-center gap-3 text-center">
          <p className="text-title font-extrabold">Could not load the shelves</p>
          <p className="text-muted">Check your internet connection and try again.</p>
          <TileButton onClick={onRetry} className="self-center">Try again</TileButton>
        </div>
      );
    return null;
  }

  // Easy mode hides the discovery rows by CSS (NOT_EASY), so the server's page and the first render match.
  const blocks = arrangeHome(store, personal, {
    ours: {
      morning: section === "ten_min" && !!store.morning,
      two_day: section === "ten_min" && twoDayOpen,
      festival: !!store.festival,
      season: !!store.festival,
      savings: (personal?.savings_month ?? 0) > 0,
      business: b2bOpen,
    },
  });
  const easyHides = new Set(arrangeHome(store, personal, { easy: true }).map((b) => (b.type === "place" ? b.place.kind : b.name)));
  const fresh = findPlace<HomeProduct>("fresh", store);
  // veg build (0180): the side card follows the Vegetarian home choice too.
  const freshOrdered = fresh ? vegPlace({ ...fresh, items: orderItems(fresh.items, personal?.order?.fresh) }, store.categories, personal?.veg) : null;
  const topUp = (findPlace<TopUpItem>("top_up", personal)?.items ?? []) as TopUpItem[];
  const banners = [...store.banners, ...(personal?.banners ?? []).filter((b) => !store.banners.some((x) => x.id === b.id))];
  const rows = blocks.filter((b) => b.type === "place").length;
  const clearStill = async () => {
    await discoverApi.clearViews().catch(() => 0);
    void qc.invalidateQueries({ queryKey: ["home", "personal-package"] });
  };

  const place = (p: HomePlace) => {
    switch (p.kind) {
      case "kitchen":
        return <KitchenBasics place={p as HomePlace<HomeProduct>} topUp={topUp} store={store} storeId={storeId} />;
      case "combos":
        return (
          <Rail items={p.items as Combo[]} min={1} itemClass="w-64" wide="tiles" head={{ title: p.title ?? "", subtitle: p.subtitle ?? undefined, href: href(p.link) }}
            keyOf={(c) => String(c.id)} render={(c) => <ComboCard c={c} storeId={storeId} />} />
        );
      case "pairs":
        return (
          <Grid items={p.items as HomeProduct[]} min={1} max={6} head={{ title: p.title ?? "", action: "More like this", href: href(p.link) }}
            keyOf={(x) => x.id} render={(x) => <ProductCard product={x} />} />
        );
      case "cook":
        return (
          <section>
            <Rail items={p.items as CloseDish[]} min={1} itemClass="w-56" wide="tiles" head={{ title: p.title ?? "", subtitle: p.subtitle ?? undefined, action: "More", href: "/cook" }}
              keyOf={(d) => d.dish_id} render={(d) => <DishCard d={d} storeId={storeId} />} />
            <Link href="/cook" className="mt-3 flex items-center gap-3 rounded-box border border-line bg-card p-3.5 hover:bg-sunken lg:p-[18px]">
              <span className="min-w-0 flex-1"><b className="block text-card-title">Cook tonight</b><span className="text-caption text-muted">Pick a dish and the number of people; get the list.</span></span>
              <span className="rounded-xl border-[1.5px] border-primary-ink px-4 py-2 text-label font-extrabold text-primary-ink">Pick a dish</span>
            </Link>
          </section>
        );
      case "brands":
        return (
          <Grid items={p.items as HomeBrand[]} min={2} max={6} head={{ title: p.title ?? "", href: href(p.link) }} keyOf={(b) => b.id} render={(b) => <BrandTile b={b} />} />
        );
      case "still":
        return (
          <section>
            <ProductPlace place={p as HomePlace<HomeProduct>} area={area} section={section} />
            <button type="button" onClick={() => void clearStill()} className="mt-1.5 cursor-pointer text-caption font-bold text-muted hover:underline">Clear</button>
          </section>
        );
      default:
        return <ProductPlace place={p as HomePlace<HomeProduct>} area={area} section={section} />;
    }
  };

  const ours = (name: string) => {
    switch (name) {
      case "order_your_way":
        return <OrderYourWay />;
      case "morning":
        return store.morning ? <MorningBanner window={store.morning} active={!!personal?.morning_active} /> : null;
      case "two_day":
        return <TwoDayBanner line={store.two_day_line} />;
      case "festival":
        return store.festival ? <FestivalCard f={store.festival} /> : null;
      case "season":
        return store.festival ? <SeasonCard storeId={storeId} festival={store.festival} /> : null;
      case "savings":
        return <div className="mt-[var(--section-gap)]"><SavingsLine paise={personal?.savings_month ?? 0} /></div>;
      case "family":
        return <FamilyBanner />;
      case "business":
        return <div className="mt-[var(--section-gap)]"><BusinessCard /></div>;
      default:
        return null;
    }
  };

  return (
    <>
      <div className="mt-4 grid gap-3 sm:mt-[var(--section-gap)] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-4">
        <Hero store={store} />
        <SideCard fresh={freshOrdered} newCustomer={signedIn && !!personal?.new_customer} />
      </div>
      <Chips chips={store.chips} />
      {signedIn ? null : <SignInCard />}
      <Banners banners={banners} />
      <CategoriesGrid store={store} personal={personal} />
      {blocks.map((b) => {
        const key = b.type === "place" ? b.place.kind : b.name;
        return (
          <div key={key} className={easyHides.has(key) ? "" : NOT_EASY}>
            {b.type === "place" ? place(b.place) : ours(b.name)}
          </div>
        );
      })}
      {rows < 3 ? <section aria-label="More to explore">{everyday(signedIn ? 4 : 10)}</section> : null}
      <EndLine />
      <BackToTopPill />
    </>
  );
}
