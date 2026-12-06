import {
  arrangeHome,
  findPlace,
  vegPlace,
  orderItems,
  pickHero,
  type Banner,
  type CategoryNode,
  type CloseDish,
  type Combo,
  type HomeBrand,
  type HomeBlock,
  type HomePersonalPackage,
  type HomePlace,
  type HomeProduct,
  type HomeStorePackage,
  type TopUpItem,
} from "@ration/api";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { BannerCarousel } from "@/components/catalog/BannerCarousel";
import { Button, Typography } from "@/components/ui";
import { AddSourceProvider } from "@/lib/addSource";
import { discoverApi } from "@/lib/api/discover";
import { makeStyles, useTheme } from "@/lib/theme";

import { BusinessCard, SavingsCard, SeasonCard, SignInCard } from "../Cards";
import { HOME_KEY } from "../data";
import { OrderYourWay } from "../OrderYourWay";
import { RowSkeleton } from "../Skeleton";

import { FamilyBanner, FestivalCard, HomeEndLine, MorningBanner, TwoDayBanner } from "./Banners";
import { CategoriesGrid } from "./CategoriesGrid";
import { LazyBlock } from "./lazy";
import { BrandsPlace, CombosPlace, CookPlace, KitchenBasics, PairsPlace, ProductPlace, StillPlace } from "./Places";
import { Chips, Hero, SideCard } from "./Top";
import { word } from "@ration/shared/src/words";

/** Fewer rows than this and the everyday shelves fill the end of Home (a new store, a default list). */
const ENOUGH_ROWS = 3;

const useStyles = makeStyles(() =>
  StyleSheet.create({
    notice: { marginTop: 32, alignItems: "center", gap: 12, padding: 16 },
  }),
);

/** The hero's moment: now, again every few minutes (the morning ends at 10). */
function useNow(everyMs = 5 * 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

/**
 * The household Home's places (home build, 0148; the HomeFinal and HomeFinalDark boards), from the
 * store's package and the customer's: the hero chosen by the day, the side card, the chips, the
 * sign-in card for visitors, the banners, the categories grid copy, the rows in the customer's order
 * with our own blocks between them, the everyday shelves when the rows are few, and the end. The
 * screen keeps the header, the notices and what follows the end. Rows below the first screen draw
 * (and load their photos) as the customer scrolls.
 */
export function HomeNext({
  store,
  personal,
  tree,
  signedIn,
  area,
  section,
  b2bOpen,
  twoDayOpen,
  onSection,
  onTop,
  everyday,
  loading,
  failed,
  onRetry,
}: {
  store: HomeStorePackage | undefined;
  personal: HomePersonalPackage | null | undefined;
  tree: CategoryNode[];
  signedIn: boolean;
  area: string | null;
  section: string;
  b2bOpen: boolean;
  twoDayOpen: boolean;
  onSection: (s: "two_day" | "b2b") => void;
  onTop: () => void;
  /** The everyday shelves, drawn when the rows are few. */
  everyday: (count: number) => React.ReactNode;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}) {
  const s = useStyles();
  const { easyMode } = useTheme();
  const qc = useQueryClient();
  const now = useNow();
  const hero = useMemo(() => (store ? pickHero(store, now) : null), [store, now]);

  const blocks: HomeBlock[] = useMemo(
    () =>
      store
        ? arrangeHome(store, personal, {
            easy: easyMode,
            ours: {
              morning: section === "ten_min" && !!store.morning,
              two_day: section === "ten_min" && twoDayOpen,
              festival: !!store.festival,
              season: !!store.festival,
              savings: (personal?.savings_month ?? 0) > 0,
              business: b2bOpen,
            },
          })
        : [],
    [store, personal, easyMode, section, twoDayOpen, b2bOpen],
  );

  if (!store) {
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

  const fresh = findPlace<HomeProduct>("fresh", store);
  // The side card's three, the customer's kinds first.
  // veg build (0180): the side card follows the Vegetarian home choice too.
  const freshOrdered = fresh ? vegPlace({ ...fresh, items: orderItems(fresh.items, personal?.order?.fresh) }, store.categories, personal?.veg) : null;
  const topUp = (findPlace<TopUpItem>("top_up", personal)?.items ?? []) as TopUpItem[];
  // The banners that reach everyone, then the customer's own (new customers, a pincode, a quiet while).
  const banners: Banner[] = [...store.banners, ...(personal?.banners ?? []).filter((b) => !store.banners.some((x) => x.id === b.id))];
  const rows = blocks.filter((b) => b.type === "place").length;

  const clearStill = async () => {
    await discoverApi.clearViews().catch(() => 0);
    void qc.invalidateQueries({ queryKey: [HOME_KEY, "personal-package"] });
  };

  const placeBody = (p: HomePlace) => {
    switch (p.kind) {
      case "kitchen":
        return <KitchenBasics place={p as HomePlace<HomeProduct>} topUp={topUp} categories={store.categories} />;
      case "combos":
        return <CombosPlace place={p as HomePlace<Combo>} />;
      case "pairs":
        return <PairsPlace place={p as HomePlace<HomeProduct>} />;
      case "still":
        return <StillPlace place={p as HomePlace<HomeProduct>} onClear={() => void clearStill()} />;
      case "cook":
        return <CookPlace place={p as HomePlace<CloseDish>} />;
      case "brands":
        return <BrandsPlace place={p as HomePlace<HomeBrand>} />;
      default:
        return <ProductPlace place={p as HomePlace<HomeProduct>} area={area} section={section} />;
    }
  };
  // search build (0191): every ADD in a place says which Home place it came from (Reports > Search quality).
  const place = (p: HomePlace) => <AddSourceProvider source={{ from: "home", place: p.kind }}>{placeBody(p)}</AddSourceProvider>;

  const ours = (name: string) => {
    switch (name) {
      case "order_your_way":
        return <OrderYourWay />;
      case "morning":
        return store.morning ? <MorningBanner window={store.morning} active={!!personal?.morning_active} /> : null;
      case "two_day":
        return <TwoDayBanner line={store.two_day_line} onShop={() => onSection("two_day")} />;
      case "festival":
        return store.festival ? <FestivalCard festival={store.festival} /> : null;
      case "season":
        return store.festival ? <SeasonCard festival={store.festival} /> : null;
      case "savings":
        return <SavingsCard paise={personal?.savings_month ?? 0} />;
      case "family":
        return <FamilyBanner />;
      case "business":
        return <BusinessCard onSwitch={() => onSection("b2b")} />;
      default:
        return null;
    }
  };

  return (
    <>
      <AddSourceProvider source={{ from: "home", place: "hero" }}><Hero hero={hero} /></AddSourceProvider>
      <SideCard fresh={freshOrdered} newCustomer={signedIn && !!personal?.new_customer} />
      <Chips chips={store.chips} />
      {signedIn ? null : <SignInCard />}
      <BannerCarousel banners={banners} />
      <CategoriesGrid tree={tree} personal={personal} />
      {blocks.map((b, i) =>
        b.type === "place" ? (
          // The first two rows draw at once; the rest as the customer scrolls to them.
          i < 2 ? (
            <View key={b.place.kind}>{place(b.place)}</View>
          ) : (
            <LazyBlock key={b.place.kind}>{place(b.place)}</LazyBlock>
          )
        ) : (
          <LazyBlock key={b.name} placeholder={160}>{ours(b.name)}</LazyBlock>
        ),
      )}
      {rows < ENOUGH_ROWS ? <AddSourceProvider source={{ from: "home", place: "everyday" }}>{everyday(easyMode ? 3 : 6)}</AddSourceProvider> : null}
      <HomeEndLine onTop={onTop} />
    </>
  );
}
