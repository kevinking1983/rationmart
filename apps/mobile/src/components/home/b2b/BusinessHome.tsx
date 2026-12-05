import {
  arrangeBusinessHome,
  businessChips,
  businessHero,
  businessKitchen,
  findPlace,
  orderItems,
  type Banner,
  type BusinessBlock,
  type BusinessOurs,
  type CategoryNode,
  type HomeBrand,
  type HomeBusinessPackage,
  type HomePersonalPackage,
  type HomePlace,
  type HomeProduct,
  type HomeShopPackage,
} from "@ration/api";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { BannerCarousel } from "@/components/catalog/BannerCarousel";
import { Button, Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

import { OrderYourWay } from "../OrderYourWay";
import { RowSkeleton } from "../Skeleton";
import { HomeEndLine } from "../next/Banners";
import { CategoriesGrid } from "../next/CategoriesGrid";
import { LazyBlock } from "../next/lazy";
import { BrandsPlace } from "../next/Places";
import { Chips, Hero, SideCard } from "../next/Top";

import { BusinessKitchen, BusinessRow, FestivalBanner, InvoiceBanner, StandingCard } from "./Parts";
import { word } from "@ration/shared/src/words";

/** Fewer rows than this and the everyday shelves fill the end (a new shop, a quiet week). */
const ENOUGH_ROWS = 3;

const useStyles = makeStyles(() =>
  StyleSheet.create({
    notice: { marginTop: 32, alignItems: "center", gap: 12, padding: 16 },
  }),
);

function useNow(everyMs = 5 * 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

/**
 * The Business Home (b2bhome build, 0154; the B2B-Home and B2B-HomeDark boards), from the shop's package and the
 * business's: the standing order card, the hero by type (festival weeks first), "Fresh in today.", the chips by type,
 * the Console's banners for the Business section, the categories grid in the business's order, then the rows in its
 * order ("Kitchen basics, a tap away." from Business orders only, "Bulk packs for kitchens.", "Popular with Kondapur
 * kitchens this week.", new, good value, brands) with Order your way, the tax invoice banner and the festival banner
 * between them, the everyday shelves when the rows are few, and the end. Before its first delivered Business order
 * the business's package comes from its type's starting profile (an estimate); after, from its own buying.
 */
export function BusinessHome({
  shop,
  mine,
  tree,
  area,
  onTop,
  everyday,
  loading,
  failed,
  onRetry,
}: {
  shop: HomeShopPackage | undefined;
  mine: HomeBusinessPackage | null | undefined;
  tree: CategoryNode[];
  area: string | null;
  onTop: () => void;
  everyday: (count: number) => React.ReactNode;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}) {
  const s = useStyles();
  const { easyMode } = useTheme();
  const now = useNow();
  const hero = useMemo(() => {
    const h = businessHero(shop, mine, now);
    return h ? { ...h, kind: "other" as const } : null;
  }, [shop, mine, now]);
  const chips = useMemo(() => businessChips(shop, mine), [shop, mine]);
  const festivalChip = chips.find((c) => c.kind === "festival") ?? null;

  const blocks: BusinessBlock[] = useMemo(
    () => (shop ? arrangeBusinessHome(shop, mine, { easy: easyMode, area, ours: { festival: !!shop.festival_banner } }) : []),
    [shop, mine, easyMode, area],
  );

  if (!shop) {
    if (loading) return <RowSkeleton kind="tiles" />;
    if (failed)
      return (
        <View style={s.notice}>
          <Typography variant="heading" center>{word("home.couldNotLoadThe")}</Typography>
          <Typography tone="muted" center>{word("common.checkYourInternetConnection")}</Typography>
          <Button title={word("common.tryAgain")} onPress={onRetry} />
        </View>
      );
    return null;
  }

  const fresh = findPlace<HomeProduct>("fresh", shop);
  const freshOrdered = fresh ? { ...fresh, items: orderItems(fresh.items, mine?.order?.fresh) } : null;
  const { oneTap } = businessKitchen(mine);
  // The banners for the Business section, then the business's own.
  const banners: Banner[] = [...shop.banners, ...(mine?.banners ?? []).filter((b) => !shop.banners.some((x) => x.id === b.id))];
  const rows = blocks.filter((b) => b.type === "place").length;
  // The categories grid in the business's order (the same keys as the household's personal package).
  const order = mine ? ({ category_order: mine.category_order, tile_order: mine.tile_order } as Pick<HomePersonalPackage, "category_order" | "tile_order">) : null;

  const place = (p: HomePlace) => {
    if (p.kind === "kitchen") return <BusinessKitchen place={p as HomePlace<HomeProduct>} oneTap={oneTap} categories={shop.categories} />;
    if (p.kind === "brands") return <BrandsPlace place={p as HomePlace<HomeBrand>} />;
    return <BusinessRow place={p as HomePlace<HomeProduct>} />;
  };
  const ours = (name: BusinessOurs) => {
    if (name === "order_your_way") return <OrderYourWay />;
    if (name === "invoice") return <InvoiceBanner />;
    return <FestivalBanner title={shop.festival_banner} eyebrow={festivalChip?.label} link={festivalChip?.link} />;
  };

  return (
    <>
      <StandingCard standing={mine?.standing ?? null} show={!!mine} />
      <Hero hero={hero} />
      <SideCard fresh={freshOrdered} newCustomer={false} />
      <Chips chips={chips} />
      <BannerCarousel banners={banners} />
      <CategoriesGrid tree={tree} personal={order as HomePersonalPackage | null} />
      {blocks.map((b, i) =>
        b.type === "place" ? (
          i < 2 ? (
            <View key={b.place.kind}>{place(b.place)}</View>
          ) : (
            <LazyBlock key={b.place.kind}>{place(b.place)}</LazyBlock>
          )
        ) : (
          <LazyBlock key={b.name} placeholder={160}>{ours(b.name)}</LazyBlock>
        ),
      )}
      {rows < ENOUGH_ROWS ? everyday(easyMode ? 3 : 6) : null}
      <HomeEndLine onTop={onTop} />
    </>
  );
}
