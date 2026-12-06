"use client";

import {
  INVOICE_BANNER,
  INVOICE_SAMPLE_PARTS,
  STANDING_NONE,
  arrangeBusinessHome,
  businessChips,
  businessHero,
  businessKitchen,
  businessKitchenGroups,
  dateWords,
  findPlace,
  homeLinkForWeb,
  oneTapTotal,
  orderItems,
  perUnitPrice,
  standingCardLines,
  standingClosesWords,
  standingEyebrow,
  type BusinessOurs,
  type BusinessProduct,
  type BusinessStandingCard,
  type HomeBrand,
  type HomeBusinessPackage,
  type HomePlace,
  type HomeProduct,
  type HomeShopPackage,
} from "@ration/api";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { ProductCard, useLocalNames } from "@/components/catalog/ProductCard";
import { Grid, Rail, SectionHead } from "@/components/ui";
import { useAddSource } from "@/lib/addSource";
import { b2bOrdersApi } from "@/lib/api";
import { addLines, rupees } from "@/lib/discover";
import { useLocation } from "@/stores/location";

import { OrderYourWay } from "../OrderYourWay";
import { Eyebrow, NOT_EASY, RowSkeleton, Thumb, TileButton } from "../parts";
import { BrandTile } from "../rows";
import { Sheet } from "../Sheet";
import { BackToTopPill, Banners, CategoriesGrid, Chips, EndLine, Hero, SideCard } from "../next/HomeNext";
import { word } from "@ration/shared/src/words";

const href = (link: string | null | undefined) => (link ? homeLinkForWeb(link) : undefined);

/** 2. The standing order card: the next open date; Change, Skip this one (Undo right after), See the week. */
function StandingCard({ standing }: { standing: BusinessStandingCard | null }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<{ id: string; date: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const skip = async (id: string, date: string, on: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      await b2bOrdersApi.standingSkip(id, date, on);
      setSkipped(on ? { id, date } : null);
      await qc.invalidateQueries({ queryKey: ["home", "b2b-business"] });
      void qc.invalidateQueries({ queryKey: ["standing"] });
    } catch {
      setProblem(word("home.couldNotChangeIt"));
    } finally {
      setBusy(false);
    }
  };
  const undo = skipped ? (
    <p className="flex items-center gap-2 text-caption font-bold text-mint-ink" role="status">
      {dateWords(skipped.date)}{word("home.skipped")}
      <button type="button" disabled={busy} onClick={() => void skip(skipped.id, skipped.date, false)} className="cursor-pointer text-primary-ink underline">{word("home.undo")}</button>
    </p>
  ) : null;
  if (!standing) {
    return (
      <section className="mt-4 flex flex-col gap-2 rounded-tile border border-line bg-card p-4 sm:mt-[var(--section-gap)] sm:flex-row sm:items-center sm:gap-4 lg:p-5" aria-label={word("common.standingOrder")}>
        <div className="min-w-0 flex-1">
          <Eyebrow tone="gold">{word("common.standingOrder")}</Eyebrow>
          <p className="mt-0.5 text-title font-extrabold">{STANDING_NONE}</p>
          {undo}
        </div>
        <TileButton href="/account/standing/setup">{word("home.setOneUp")}</TileButton>
      </section>
    );
  }
  const w = standingCardLines(standing);
  return (
    <section className="mt-4 flex flex-col gap-2 rounded-tile border border-line bg-card p-4 sm:mt-[var(--section-gap)] sm:flex-row sm:items-center sm:gap-4 lg:p-5" aria-label={word("common.standingOrder")}>
      <div className="min-w-0 flex-1">
        <Eyebrow tone="gold">{standingEyebrow(standing)}</Eyebrow>
        <h2 className="mt-0.5 text-title font-black">{w.date}</h2>
        <p className="text-caption text-muted lg:text-body">{w.line}</p>
        <p className="text-card-title font-extrabold">{w.amount}</p>
        <p className="text-caption font-bold text-mint-ink">{standingClosesWords(standing.closes_at)}</p>
        {undo}
        {problem ? <p className="text-caption font-bold text-mint-ink" role="status">{problem}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <TileButton href={`/account/standing/setup?id=${encodeURIComponent(standing.id)}`}>{word("common.change")}</TileButton>
        <TileButton tone="outline" busy={busy && !skipped} onClick={() => void skip(standing.id, standing.date, true)}>{word("home.skipThisOne")}</TileButton>
        <Link href="/account/standing" className="text-label font-bold text-primary-ink hover:underline">{word("common.seeTheWeek")}</Link>
      </div>
    </section>
  );
}

/** What a Business row's card may truly say. */
const cardLine = (kind: string, p: HomeProduct): string | null =>
  kind === "popular" ? (p.reason ?? null) : kind === "bulk" ? perUnitPrice(p.price, p.unit_label, p.pack_g) : kind === "new" ? word("home.newThisWeek") : kind === "deals" && p.lowest_in_30_days ? word("home.lowestIn30Days") : null;
const cardTag = (kind: string, p: HomeProduct) =>
  kind === "new" ? { label: word("home.new"), tone: "gold" as const } : kind === "deals" && p.off_pct ? { label: word("home.off", { off_pct: p.off_pct }), tone: "primary" as const } : null;

/** 8, 9, 11, 12. A Business row of cards, in the business's words. */
function BusinessRow({ place }: { place: HomePlace<HomeProduct> }) {
  const names = useLocalNames(place.items.map((p) => p.id));
  return (
    <Rail items={place.items} min={1} itemClass="w-36 sm:w-40" head={{ title: place.title ?? "", subtitle: place.subtitle ?? undefined, href: href(place.link) }}
      keyOf={(p) => p.id} render={(p) => (
        <div className="flex h-full flex-col gap-1">
          <ProductCard product={p} localName={names[p.id]} tag={cardTag(place.kind, p)} />
          {cardLine(place.kind, p) ? <p className="px-1 text-micro font-bold text-mint-ink">{cardLine(place.kind, p)}</p> : null}
        </div>
      )} />
  );
}

/** 7. "Kitchen basics, a tap away." from Business orders only: three groups, in one tap, quick ADD. */
function BusinessKitchen({ place, oneTap, shop, storeId }: { place: HomePlace<BusinessProduct>; oneTap: HomePlace<BusinessProduct> | null; shop: HomeShopPackage; storeId: string }) {
  const groups = businessKitchenGroups(place.items, shop.categories);
  const names = useLocalNames(place.items.map((p) => p.id));
  const tap = oneTap?.items ?? [];
  const [state, setState] = useState<"idle" | "busy" | "done" | "none">("idle");
  const source = useAddSource(); // search build (0191)
  const add = async () => {
    setState("busy");
    const n = await addLines(storeId, tap.map((p) => ({ product_id: p.id, quantity: Math.max(1, p.quantity ?? 1) })), tap, source).catch(() => 0);
    setState(n ? "done" : "none");
  };
  return (
    <section>
      <SectionHead title={place.title ?? word("home.kitchenBasicsATap")} subtitle={place.subtitle ?? undefined} href={href(place.link ?? "/row/kitchen")} />
      {groups.length ? (
        <ul className="grid grid-cols-3 gap-2 sm:gap-4">
          {groups.map((g) => (
            <li key={g.label}>
              <Link href={`/row/kitchen?group=${encodeURIComponent(g.label)}`} className="flex flex-col gap-1.5 rounded-box border border-line bg-card p-2 hover:bg-sunken sm:p-3">
                <span className="grid grid-cols-2 gap-1">{g.items.slice(0, 4).map((p) => <Thumb key={p.id} src={p.images[0]} alt="" className="aspect-square w-full rounded-lg" />)}</span>
                <span className="text-caption font-extrabold lg:text-label">{g.label}</span>
                <span className="text-small text-muted">{g.items.length} {g.items.length === 1 ? word("common.item3") : word("common.items2")}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {tap.length >= 2 && oneTap ? (
        <div className="mt-3 flex items-center gap-3 rounded-tile bg-cream p-3.5 lg:p-[18px]">
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-card-title font-extrabold">{oneTap.title}</p>
            <p className="text-caption text-muted">{oneTap.subtitle ?? word("home.inOneTap")} · {rupees(oneTapTotal(tap))}</p>
          </div>
          <TileButton busy={state === "busy"} onClick={() => void add()}>{state === "done" ? word("common.added") : state === "none" ? word("common.notInStockNow") : word("common.addToCart")}</TileButton>
        </div>
      ) : null}
      <Rail items={place.items.slice(0, 12)} min={1} itemClass="w-36 sm:w-40" keyOf={(p) => p.id} render={(p) => <ProductCard product={p} localName={names[p.id]} />} />
    </section>
  );
}

/** 10. "A tax invoice with every order." See a sample shows what each invoice holds. */
function InvoiceBanner() {
  const [open, setOpen] = useState(false);
  return (
    <section className="mt-[var(--section-gap)] flex flex-col gap-1 rounded-tile bg-cream p-4 sm:flex-row sm:items-center sm:gap-4 lg:p-6">
      <div className="min-w-0 flex-1">
        <Eyebrow tone="gold">{INVOICE_BANNER.eyebrow}</Eyebrow>
        <p className="mt-0.5 text-title font-extrabold">{INVOICE_BANNER.title}</p>
        <p className="text-caption text-muted lg:text-body">{INVOICE_BANNER.line}</p>
      </div>
      <TileButton tone="outline" className="mt-2 sm:mt-0" onClick={() => setOpen(true)}>{word("home.seeASample")}</TileButton>
      <Sheet open={open} onClose={() => setOpen(false)} title={word("home.whatATaxInvoice")} subtitle={word("home.thePdfOnEach")}>
        <dl className="divide-y divide-line">
          {INVOICE_SAMPLE_PARTS.map((p) => (
            <div key={p.label} className="py-2.5">
              <dt className="text-label font-extrabold">{p.label}</dt>
              <dd className="text-caption text-muted">{p.value}</dd>
            </div>
          ))}
        </dl>
      </Sheet>
    </section>
  );
}

/** 14. "Til, jaggery and oil tins for festival orders." while a festival is near; See the list. */
function FestivalBanner({ title, eyebrow, link }: { title: string; eyebrow: string | null | undefined; link: string | null | undefined }) {
  return (
    <section className="mt-[var(--section-gap)] flex flex-col gap-1 rounded-tile bg-primary-dark p-4 text-on-primary sm:flex-row sm:items-center sm:gap-4 lg:p-6">
      <div className="min-w-0 flex-1">
        {eyebrow ? <Eyebrow tone="goldOnGreen">{eyebrow}</Eyebrow> : null}
        <p className="mt-0.5 text-title font-extrabold">{title}</p>
      </div>
      {link ? <TileButton tone="gold" className="mt-2 sm:mt-0" href={href(link)}>{word("home.seeTheList")}</TileButton> : null}
    </section>
  );
}

/**
 * The Business Home (b2bhome build, 0154; the WebB2B-Home and WebB2B-HomeDark boards), from the shop's package and
 * the business's (both memory only): the standing order card, the hero by type (festival weeks first) beside "Fresh in
 * today.", the chips by type, the Business section's banners, the categories grid in the business's order, then the
 * rows in its order with Order your way, the tax invoice banner and the festival banner between them, the everyday
 * shelves when the rows are few, and the end.
 */
export function BusinessHome({ storeId, shop, mine, loading, failed, onRetry, everyday }: {
  storeId: string;
  shop: HomeShopPackage | undefined;
  mine: HomeBusinessPackage | null | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  everyday: (count: number) => React.ReactNode;
}) {
  const area = useLocation((s) => (s.location && !s.location.addressLabel ? (s.location.label.split(",")[0]?.trim() ?? null) : null));
  if (!shop) {
    if (loading) return <RowSkeleton tall />;
    if (failed)
      return (
        <div className="mt-10 flex flex-col items-center gap-3 text-center">
          <p className="text-title font-extrabold">{word("home.couldNotLoadThe")}</p>
          <p className="text-muted">{word("common.checkYourInternetConnection")}</p>
          <TileButton onClick={onRetry} className="self-center">{word("common.tryAgain")}</TileButton>
        </div>
      );
    return null;
  }

  // Easy mode hides the discovery rows by CSS (NOT_EASY), so the server's page and the first render match.
  const ours = { festival: !!shop.festival_banner } as Partial<Record<BusinessOurs, boolean>>;
  const blocks = arrangeBusinessHome(shop, mine, { area, ours });
  const easyKeeps = new Set(arrangeBusinessHome(shop, mine, { area, ours, easy: true }).map((b) => (b.type === "place" ? b.place.kind : b.name)));
  const chips = businessChips(shop, mine);
  const festivalChip = chips.find((c) => c.kind === "festival") ?? null;
  const fresh = findPlace<HomeProduct>("fresh", shop);
  const freshOrdered = fresh ? { ...fresh, items: orderItems(fresh.items, mine?.order?.fresh) } : null;
  const { oneTap } = businessKitchen(mine);
  const banners = [...shop.banners, ...(mine?.banners ?? []).filter((b) => !shop.banners.some((x) => x.id === b.id))];
  const rows = blocks.filter((b) => b.type === "place").length;
  const hasHero = !!businessHero(shop, mine);

  const place = (p: HomePlace) => {
    if (p.kind === "kitchen") return <BusinessKitchen place={p as HomePlace<BusinessProduct>} oneTap={oneTap} shop={shop} storeId={storeId} />;
    if (p.kind === "brands")
      return <Grid items={p.items as HomeBrand[]} min={1} max={6} head={{ title: p.title ?? "", href: href(p.link) }} keyOf={(b) => b.id} render={(b) => <BrandTile b={b} />} />;
    return <BusinessRow place={p as HomePlace<HomeProduct>} />;
  };
  const our = (name: BusinessOurs) =>
    name === "order_your_way" ? <OrderYourWay /> : name === "invoice" ? <InvoiceBanner /> : shop.festival_banner ? <FestivalBanner title={shop.festival_banner} eyebrow={festivalChip?.label} link={festivalChip?.link} /> : null;

  return (
    <>
      {mine ? <StandingCard standing={mine.standing} /> : null}
      <div className="mt-4 grid gap-3 sm:mt-[var(--section-gap)] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-4">
        {hasHero ? <Hero pick={(now) => businessHero(shop, mine, now)} /> : null}
        <SideCard fresh={freshOrdered} newCustomer={false} />
      </div>
      <Chips chips={chips} />
      <Banners banners={banners} />
      <CategoriesGrid store={shop} personal={mine ?? null} />
      {blocks.map((b) => {
        const key = b.type === "place" ? b.place.kind : b.name;
        return (
          <div key={key} className={easyKeeps.has(key) ? "" : NOT_EASY}>
            {b.type === "place" ? place(b.place) : our(b.name)}
          </div>
        );
      })}
      {rows < 3 ? <section aria-label={word("home.moreToExplore")}>{everyday(4)}</section> : null}
      <EndLine />
      <BackToTopPill />
    </>
  );
}
