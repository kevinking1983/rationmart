import Ionicons from "@expo/vector-icons/Ionicons";
import { buildCategoryTree, findCategory, searchHints, type Category, type CategoryNode } from "@ration/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { BannerCarousel } from "@/components/catalog/BannerCarousel";
import { ProductCard } from "@/components/catalog/ProductCard";
import { SearchBar } from "@/components/catalog/SearchBar";
import { ShelfRail } from "@/components/catalog/ShelfRail";
import { BusinessCard, CookFamilyTiles, SavingsCard, SeasonCard, SignInCard } from "@/components/home/Cards";
import { CategoryStrip } from "@/components/home/CategoryStrip";
import { Combos } from "@/components/home/Combos";
import {
  HOME_KEY,
  useBecause,
  useBrands,
  useBuyAgainRow,
  useCombos,
  useDeals,
  useDishesClose,
  useFresh,
  useHomeContext,
  useRecent,
  useSavings,
  useSummary,
  useTopUp,
  useTrending,
  useUpcomingFestival,
} from "@/components/home/data";
import { DeliveryHeader } from "@/components/home/DeliveryHeader";
import { DishesClose } from "@/components/home/DishesClose";
import { BackToTop, BrandSlip, Promises, RequestProduct } from "@/components/home/HomeEnd";
import { OrderYourWay } from "@/components/home/OrderYourWay";
import { SectionTabs } from "@/components/home/SectionTabs";
import { BrandsRow, FreshRow, RecentRow, TrendingRow } from "@/components/home/ShopRows";
import { RowSkeleton } from "@/components/home/Skeleton";
import { TodayForYou } from "@/components/home/TodayForYou";
import { OpeningSoonNotice } from "@/components/location/OpeningSoon";
import { MorningCard } from "@/components/home/MorningCard";
// home build (0148): the household Home from the two prepared packages.
import { usePersonalPackage, useStorePackage } from "@/components/home/next/data";
import { HomeNext } from "@/components/home/next/HomeNext";
import { BackToTopPill, onHomeScroll, resetHomeScroll } from "@/components/home/next/lazy";
import { ListSheet, useListSheet } from "@/components/home/next/Top";
import { B2bGate } from "@/components/sections/B2bGate";
import { RetailerPicker } from "@/components/sections/RetailerPicker";
import { InviteOnlyNotice, SectionClosed, StoreClosedNotice } from "@/components/sections/Sections";
import { Button, Grid, Typography } from "@/components/ui";
import { useB2bAccess } from "@/lib/api/b2b";
import { catalogApi } from "@/lib/api/catalog";
import { discoverApi } from "@/lib/api/discover";
import { useSectionStatus, useSections } from "@/lib/api/sections";
import { useCategories } from "@/lib/categories";
import { queryKeys } from "@/lib/query";
import { homeReady } from "@/lib/speed";
import { errorDetail, SHOW_TEST_DETAILS } from "@/lib/testBuild";
import { makeStyles, useLightStatusBar, useTheme } from "@/lib/theme";
import { useLocation } from "@/stores/location";

/**
 * Everyday shelves for the end of Home when the personal and discovery rows are still thin (a new
 * customer, a visitor, a quiet store), so Home is never empty. Same list as the website.
 */
const FEATURED_SHELVES = [
  "dairy-bread-eggs-milk",
  "atta-rice-dal-dal",
  "dairy-bread-eggs-bread-pav",
  "vegetables-fruits-fresh-vegetables",
  "vegetables-fruits-fresh-fruits",
  "chips-namkeen-chips-wafers",
  "drinks-juices-soft-drinks",
  "sweets-chocolates-chocolates",
  "bath-body-bathing-soaps",
  "cleaners-repellents-liquid-detergents",
];

/** Fewer full rows than this and the everyday shelves fill the end of Home. */
const ENOUGH_ROWS = 3;

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.primary },
    // Green behind the scroll: pulling down shows the header's green, the page ends on the green slip.
    scroll: { backgroundColor: c.primary },
    content: { flexGrow: 1 },
    header: { backgroundColor: c.primary, paddingBottom: 2, borderBottomLeftRadius: 20, borderBottomRightRadius: 20, zIndex: 1 },
    page: { flex: 1, backgroundColor: c.page, marginTop: -20, paddingTop: 20 },
    notice: { marginTop: 48, alignItems: "center", gap: 12, padding: 16 },
    shop: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingTop: 12 },
    shopText: { flex: 1, fontSize: t.fs(13), color: c.muted },
    shopName: { fontWeight: "700", color: c.ink },
    change: { fontSize: t.fs(13), fontWeight: "700", color: c.primaryInk },
  }),
);

/** The trending row's area: the first part of a looked-up place ("Madhapur, Hyderabad"); a saved address's name is not an area. */
const areaOf = (loc: { label: string; addressLabel?: string } | null): string | null =>
  loc && !loc.addressLabel ? (loc.label.split(",")[0]?.trim() || null) : null;

/** The everyday shelves (FEATURED_SHELVES) found in a category tree, with their parents. */
const featuredIn = (tree: CategoryNode[], categories: Category[]) =>
  FEATURED_SHELVES.map((slug) => findCategory(tree, slug))
    .filter((n): n is CategoryNode => !!n)
    .map((shelf) => ({ shelf, parent: categories.find((x) => x.id === shelf.parent_id) }));

/**
 * Home. The green header (where and how fast, hello, the three sections, search with the List
 * button, the category tabs), the notices, then the section's Home:
 * - 10 minutes and 2-day (home build, 0148): the places of the HomeFinal boards from two prepared
 *   packages, the store's (kept on the phone up to 24 hours) and the customer's (memory only);
 *   see components/home/next/HomeNext.tsx.
 * - Business keeps today's Home (BusinessHome below).
 * Then the end (request a product, the promises and the ration slip). Every row hides under its
 * minimum; Easy mode keeps the header, the hero, kitchen basics, big packs, good value, the
 * banners and the end.
 */
export default function HomeScreen() {
  useLightStatusBar();
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  const { status, store, location, refreshStore, section, setSection, chooseRetailer, error, openingSoon } = useLocation();
  // Opening soon (0116): no store yet; the catalogue stays on the default list with a location too.
  const soon = !!openingSoon?.on && !store && section !== "b2b";
  const sectionStatus = useSectionStatus(section);
  const sections = useSections().data;
  const b2bOpen = !!sections?.find((x) => x.channel === "b2b" && x.is_enabled);
  const twoDayOpen = !!sections?.find((x) => x.channel === "two_day" && x.is_enabled);
  // B2B shows nothing before login and a GSTIN (0099).
  const b2bAccess = useB2bAccess();
  const b2bClosed = section === "b2b" && b2bAccess !== "ok";
  const { signedIn, storeId } = useHomeContext();
  const bottomSpace = useCartBarSpace({ inTabs: true });
  // home build (0148): 10 minutes and 2-day read the two packages; Business keeps its calls.
  const household = section !== "b2b";
  const storePkg = useStorePackage(household && storeId ? storeId : null);
  const personalPkg = usePersonalPackage(household && storeId ? storeId : null);
  const list = useListSheet();

  // The saved address loads from storage just after launch: refresh its store once it has.
  useEffect(() => {
    resetHomeScroll();
    const decide = () => {
      if (useLocation.getState().location) void refreshStore();
    };
    if (useLocation.persist.hasHydrated()) {
      decide();
      return;
    }
    return useLocation.persist.onFinishHydration(decide);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The household Home's categories come in the store's package (and fill the Categories tab's
  // cache); Business reads its shop's own arrangement.
  const categories = useCategories({ enabled: !household });
  const pkgCategories = storePkg.data?.categories;
  useEffect(() => {
    if (pkgCategories && storeId) qc.setQueryData(queryKeys.categories(storeId), pkgCategories);
  }, [pkgCategories, storeId, qc]);
  const catList = useMemo(() => (household ? (pkgCategories ?? []) : (categories.data ?? [])), [household, pkgCategories, categories.data]);
  const catLoading = household ? !pkgCategories && storePkg.isLoading : categories.isLoading;
  const catError = household ? !pkgCategories && storePkg.isError : categories.isError;
  const tree = useMemo(() => buildCategoryTree(catList), [catList]);
  const featured = useMemo(() => featuredIn(tree, catList), [tree, catList]);
  const hints = useMemo(() => searchHints(storePkg.data), [storePkg.data]);

  // Only the pull gesture shows the spinner (background refetches stay silent).
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await Promise.allSettled([refreshStore(), household ? Promise.resolve() : categories.refetch(), qc.invalidateQueries({ queryKey: [HOME_KEY] })]);
    setRefreshing(false);
  };
  const toTop = () => scroll.current?.scrollTo({ y: 0, animated: true });

  const showCatalog =
    !(sectionStatus && !sectionStatus.is_enabled) &&
    !b2bClosed &&
    !(section === "b2b" && !store) &&
    status !== "error" &&
    !(status === "unserviceable" && !soon) &&
    !!storeId &&
    !catLoading &&
    !catError;
  // speed build (0152): Home ready (the store's shelves and rows on screen), once per start of the app.
  // home build (0148): the household Home is ready when both packages have answered; Business when
  // its rows have (in BusinessHome).
  const householdSettled = household && !!storePkg.data && !personalPkg.isLoading;
  useEffect(() => {
    if (showCatalog && householdSettled) homeReady();
  }, [showCatalog, householdSettled]);

  const everyday = (count: number) =>
    featured.slice(0, count).map(({ shelf, parent }) => <ShelfRail key={shelf.id} storeId={storeId} shelf={shelf} parent={parent} />);

  const body = sectionStatus && !sectionStatus.is_enabled ? (
    <SectionClosed status={sectionStatus} />
  ) : b2bClosed ? (
    <B2bGate />
  ) : section === "b2b" && location && !store ? (
    // B2B: pick a wholesale shop first (it then serves as the section's store).
    sectionStatus ? <RetailerPicker /> : <ActivityIndicator color={c.primaryInk} style={{ marginTop: 48 }} />
  ) : section === "b2b" && !location ? (
    <View style={s.notice}>
      <Ionicons name="location-outline" size={44} color={c.primaryInk} />
      <Typography variant="heading" center>Where should we deliver?</Typography>
      <Typography tone="muted" center>Set your delivery location to see what is available near you.</Typography>
      <Button title="Set delivery location" onPress={() => router.push("/location")} />
    </View>
  ) : status === "error" ? (
    <View style={s.notice} accessibilityLiveRegion="polite">
      <Ionicons name="cloud-offline-outline" size={44} color={c.muted} />
      <Typography variant="heading" center>Could not load your store</Typography>
      <Typography tone="muted" center>{error ?? "Check your internet connection and try again."}</Typography>
      <Button title="Try again" onPress={() => void refreshStore()} />
    </View>
  ) : status === "unserviceable" && !soon ? (
    <View style={s.notice}>
      <Typography variant="heading" center>We are not here yet</Typography>
      <Typography tone="muted" center>{section === "two_day" ? "RationMart 2-day delivery does not reach this location yet." : "RationMart 10-minute delivery does not reach this location yet."} Pick another address, or try the other section.</Typography>
      <Button title="Change location" onPress={() => router.push("/location")} />
    </View>
  ) : !storeId || catLoading ? (
    <ActivityIndicator color={c.primaryInk} style={{ marginTop: 48 }} accessibilityLabel="Loading" />
  ) : catError ? (
    <View style={s.notice}>
      <Typography variant="heading" center>Could not load the shelves</Typography>
      <Typography tone="muted" center>Check your internet connection and try again.</Typography>
      {SHOW_TEST_DETAILS ? <Typography variant="caption" tone="muted" center>Test build: {errorDetail(household ? storePkg.error : categories.error)}</Typography> : null}
      <Button title="Try again" onPress={() => void (household ? storePkg.refetch() : categories.refetch())} />
    </View>
  ) : (
    <>
      {/* The notices first: they change what the customer can do today. */}
      {section === "b2b" && store ? (
        <View style={s.shop}>
          <Text style={s.shopText} numberOfLines={1}>Shopping at <Text style={s.shopName}>{store.name}</Text></Text>
          <Pressable onPress={() => chooseRetailer(null)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Change shop">
            <Text style={s.change}>Change shop</Text>
          </Pressable>
        </View>
      ) : null}
      {/* waitlist build: with no place chosen too, so everyone can join the list while Opening soon is on. */}
      {soon ? <OpeningSoonNotice at={location ? { lat: location.lat, lng: location.lng, label: location.label, pincode: location.pincode } : null} /> : null}
      {sectionStatus && !sectionStatus.has_access ? <InviteOnlyNotice status={sectionStatus} /> : null}
      <StoreClosedNotice />

      {household ? (
        <HomeNext
          store={storePkg.data}
          personal={personalPkg.data}
          tree={tree}
          signedIn={signedIn}
          area={areaOf(location)}
          section={section}
          b2bOpen={b2bOpen}
          twoDayOpen={twoDayOpen}
          onSection={setSection}
          onTop={toTop}
          everyday={everyday}
          loading={storePkg.isLoading}
          failed={storePkg.isError}
          onRetry={() => void storePkg.refetch()}
        />
      ) : (
        <BusinessHome
          featured={featured}
          freshSlug={tree.find((d) => /fruit|vegetable/i.test(d.slug))?.slug ?? null}
          storeId={storeId}
          b2bOpen={b2bOpen}
          section={section}
          setSection={setSection}
          location={location}
        />
      )}

      {household ? null : <BackToTop onPress={toTop} />}
      <RequestProduct />
      <Promises />
      <BrandSlip bottom={Math.max(48, bottomSpace + 32)} />
    </>
  );

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView
        ref={scroll}
        style={s.scroll}
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
        onScroll={onHomeScroll}
        scrollEventThrottle={100}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={c.onPrimary} colors={[c.primary]} />}
      >
        <View style={s.header}>
          <DeliveryHeader />
          <SectionTabs />
          {b2bClosed ? (
            <View style={{ height: 12 }} />
          ) : (
            <SearchBar style={{ marginTop: 12, marginBottom: 0 }} hints={household ? hints : undefined} onList={household ? list.show : undefined} />
          )}
          {showCatalog ? <CategoryStrip departments={tree} /> : <View style={{ height: 12 }} />}
        </View>
        <View style={[s.page, !showCatalog && { paddingBottom: bottomSpace }]}>{body}</View>
      </ScrollView>
      {household ? <BackToTopPill top={insets.top > 0 ? 8 : 12} onPress={toTop} /> : null}
      {household ? <ListSheet visible={list.open} onClose={list.hide} /> : null}
      {/* home build (0148): the free-delivery line on Home, from the store's fee rule (the cart re-checks). */}
      <CartBar inTabs fees={household ? storePkg.data?.fees : undefined} />
    </SafeAreaView>
  );
}

/**
 * Business keeps today's Home (the home build changes the household Home only; a later B2B build
 * reuses the packages): Order your way, the banners, Today for you, Buy again, the dishes, combos,
 * because you bought, deals, morning deliveries, fresh, trending, the season, brands, Cook tonight
 * and Family cart, recently viewed, savings, and the everyday shelves when the rows are few.
 */
function BusinessHome({ featured, freshSlug, storeId, b2bOpen, section, setSection, location }: {
  featured: { shelf: CategoryNode; parent: Category | undefined }[];
  storeId: string;
  b2bOpen: boolean;
  section: string;
  setSection: (s: "b2b") => void;
  freshSlug: string | null;
  location: Parameters<typeof areaOf>[0];
}) {
  const { easyMode } = useTheme();
  const qc = useQueryClient();
  const { signedIn } = useHomeContext();
  const banners = useQuery({ queryKey: [...queryKeys.banners, storeId], queryFn: () => catalogApi.banners(storeId || null) });
  const topUp = useTopUp();
  const summary = useSummary();
  const festival = useUpcomingFestival();
  const buyAgain = useBuyAgainRow();
  const dishes = useDishesClose();
  const combos = useCombos();
  const because = useBecause();
  const deals = useDeals();
  const fresh = useFresh();
  const trending = useTrending();
  const brands = useBrands();
  const recent = useRecent();
  const savings = useSavings("month");

  // How many real rows Home has; too few and the everyday shelves fill the end.
  const fullRows = [
    (buyAgain.data?.length ?? 0) >= 3,
    (dishes.data?.length ?? 0) >= 1,
    (combos.data?.length ?? 0) >= 2,
    (because.data?.items.length ?? 0) >= 3,
    (deals.data?.length ?? 0) >= 3,
    !easyMode && (fresh.data?.length ?? 0) >= 4,
    !easyMode && (trending.data?.length ?? 0) >= 3,
  ].filter(Boolean).length;
  const rowsSettled = [buyAgain, dishes, combos, because, deals, fresh, trending].every((q) => !q.isLoading);
  const showShelves = rowsSettled && fullRows < ENOUGH_ROWS;
  // speed build (0152): Home ready for Business once its rows have answered (BusinessHome only draws
  // when the catalogue shows).
  useEffect(() => {
    if (rowsSettled) homeReady();
  }, [rowsSettled]);
  const clearRecent = async () => {
    await discoverApi.clearViews().catch(() => 0);
    void qc.invalidateQueries({ queryKey: [HOME_KEY, "recent"] });
  };
  return (
    <>
      <OrderYourWay />
      <BannerCarousel banners={banners.data ?? []} />

      {signedIn && topUp.isLoading ? (
        <RowSkeleton kind="tiles" />
      ) : (
        <TodayForYou topUp={topUp.data ?? []} plan={summary.data?.plan ?? null} festival={festival.data ?? null} />
      )}
      {signedIn ? null : <SignInCard />}

      {buyAgain.isLoading ? (
        <RowSkeleton />
      ) : (
        <Grid
          items={buyAgain.data}
          max={6}
          head={{ title: "Buy again", subtitle: "Your regulars, one tap away", onAction: () => router.push("/buy-again") }}
          keyOf={(p) => p.id}
          renderItem={(p) => <ProductCard product={p} fill tag={{ label: "Your regular", tone: "mint" }} />}
        />
      )}

      {easyMode ? null : (
        <>
          <DishesClose dishes={dishes.data ?? []} />
          <Combos combos={combos.data ?? []} />
          {because.data ? (
            <Grid
              items={because.data.items}
              max={6}
              head={{ title: `Goes well with ${because.data.product.name}`, subtitle: "Often picked together here" }}
              keyOf={(p) => p.id}
              renderItem={(p) => <ProductCard product={p} fill />}
            />
          ) : null}
        </>
      )}

      {deals.isLoading ? (
        <RowSkeleton />
      ) : (
        <Grid
          items={deals.data}
          max={6}
          head={{ title: "Deals today", subtitle: "Real discounts on MRP" }}
          keyOf={(p) => p.id}
          renderItem={(p) => (
            <ProductCard
              product={p}
              fill
              // "Lowest in 30 days" only when the price history proves it (0118's flag).
              tag={p.lowest_in_30_days ? { label: "Lowest in 30 days", tone: "gold" } : p.off_pct > 0 ? { label: `${p.off_pct}% OFF`, tone: "primary" } : null}
            />
          )}
        />
      )}

      {/* morning build (0144): morning deliveries, where the store brings them. */}
      {section === "ten_min" ? <MorningCard /> : null}

      {easyMode ? null : (
        <>
          <FreshRow items={fresh.data ?? []} onShopFresh={freshSlug ? () => router.push({ pathname: "/category/[slug]", params: { slug: freshSlug } }) : undefined} />
          <TrendingRow items={trending.data ?? []} area={areaOf(location)} />
          {festival.data ? <SeasonCard festival={festival.data} /> : null}
          <BrandsRow brands={brands.data ?? []} />
          {b2bOpen && section !== "b2b" ? <BusinessCard onSwitch={() => setSection("b2b")} /> : null}
          <CookFamilyTiles />
          <RecentRow items={recent.data ?? []} onClear={() => void clearRecent()} />
          <SavingsCard paise={savings.data?.total ?? 0} />
        </>
      )}

      {/* A new customer's or a visitor's Home is never empty: the everyday shelves fill the end. */}
      {showShelves
        ? featured.slice(0, easyMode ? 3 : 6).map(({ shelf, parent }) => <ShelfRail key={shelf.id} storeId={storeId} shelf={shelf} parent={parent} />)
        : null}
    </>
  );
}
