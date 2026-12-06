import Ionicons from "@expo/vector-icons/Ionicons";
import { buildCategoryTree, businessHints, businessReceivingLine, findCategory, searchHints, shopMinimumLine, type Category, type CategoryNode } from "@ration/api";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { SearchBar } from "@/components/catalog/SearchBar";
import { ShelfRail } from "@/components/catalog/ShelfRail";
import { CategoryStrip } from "@/components/home/CategoryStrip";
import { HOME_KEY, useHomeContext } from "@/components/home/data";
import { DeliveryHeader } from "@/components/home/DeliveryHeader";
import { BrandSlip, Promises, RequestProduct } from "@/components/home/HomeEnd";
import { SectionTabs } from "@/components/home/SectionTabs";
import { OpeningSoonNotice } from "@/components/location/OpeningSoon";
// b2bhome build (0154): the Business Home from the shop's package and the business's (memory only).
import { BusinessHome } from "@/components/home/b2b/BusinessHome";
import { useBusinessBoth } from "@/components/home/b2b/data";
// home build (0148): the household Home from the two prepared packages.
import { usePersonalPackage, useStorePackage } from "@/components/home/next/data";
import { HomeNext } from "@/components/home/next/HomeNext";
import { BackToTopPill, onHomeScroll, resetHomeScroll } from "@/components/home/next/lazy";
import { ListSheet, useListSheet } from "@/components/home/next/Top";
import { B2bGate } from "@/components/sections/B2bGate";
import { RetailerPicker } from "@/components/sections/RetailerPicker";
import { InviteOnlyNotice, SectionClosed, StoreClosedNotice } from "@/components/sections/Sections";
import { Button, Typography } from "@/components/ui";
import { AddSourceProvider } from "@/lib/addSource";
import { useB2bAccess } from "@/lib/api/b2b";
import { useSectionStatus, useSections } from "@/lib/api/sections";
import { queryKeys } from "@/lib/query";
import { homeReady } from "@/lib/speed";
import { errorDetail, SHOW_TEST_DETAILS } from "@/lib/testBuild";
import { makeStyles, useLightStatusBar, useTheme } from "@/lib/theme";
import { selectSubtotal, useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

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
 * - Business (b2bhome build, 0154): the B2B-Home boards' places from the shop's package and the
 *   business's, both in memory only (the shop is gated); see components/home/b2b/BusinessHome.tsx.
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
  // home build (0148): 10 minutes and 2-day read the two packages.
  const household = section !== "b2b";
  const storePkg = useStorePackage(household && storeId ? storeId : null);
  const personalPkg = usePersonalPackage(household && storeId ? storeId : null);
  // b2bhome build (0154): Business reads its shop's package and its own, once it may see the shop.
  const b2b = useBusinessBoth(!household && !b2bClosed && !!store);
  const shopPkg = b2b.shop;
  const bizPkg = b2b.business;
  const subtotal = useCart(selectSubtotal);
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

  // Home's categories come in the store's (or the shop's) package and fill the Categories tab's
  // cache (memory only).
  const pkg = household ? storePkg : shopPkg;
  const pkgCategories = pkg.data?.categories;
  useEffect(() => {
    if (pkgCategories && storeId) qc.setQueryData(queryKeys.categories(storeId), pkgCategories);
  }, [pkgCategories, storeId, qc]);
  const catList = useMemo(() => pkgCategories ?? [], [pkgCategories]);
  const catLoading = !pkgCategories && pkg.isLoading;
  const catError = !pkgCategories && pkg.isError;
  const tree = useMemo(() => buildCategoryTree(catList), [catList]);
  const featured = useMemo(() => featuredIn(tree, catList), [tree, catList]);
  const hints = useMemo(() => (household ? searchHints(storePkg.data) : businessHints(bizPkg.data)), [household, storePkg.data, bizPkg.data]);
  // b2bhome build (0154): the header's business name and receiving hours; the cart pill's shop minimum.
  const biz = bizPkg.data?.business ?? null;
  const businessHeader = !household && biz ? { name: biz.name, line: businessReceivingLine(location?.label, biz.receiving_times) } : null;
  const minimum = !household && store ? shopMinimumLine(store.name, shopPkg.data?.fees?.min_order, subtotal) : null;

  // Only the pull gesture shows the spinner (background refetches stay silent).
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await Promise.allSettled([refreshStore(), qc.invalidateQueries({ queryKey: [HOME_KEY] })]);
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
  // home build (0148): the household Home is ready when both packages have answered; Business
  // (b2bhome build, 0154) when the shop's and the business's have.
  const householdSettled = household ? !!storePkg.data && !personalPkg.isLoading : !!shopPkg.data && !bizPkg.isLoading;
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
      <Typography variant="heading" center>{word("common.whereShouldWeDeliver")}</Typography>
      <Typography tone="muted" center>{word("home.setYourDeliveryLocation")}</Typography>
      <Button title={word("common.setDeliveryLocation")} onPress={() => router.push("/location")} />
    </View>
  ) : status === "error" ? (
    <View style={s.notice} accessibilityLiveRegion="polite">
      <Ionicons name="cloud-offline-outline" size={44} color={c.muted} />
      <Typography variant="heading" center>{word("home.couldNotLoadYour")}</Typography>
      <Typography tone="muted" center>{error ?? word("common.checkYourInternetConnection")}</Typography>
      <Button title={word("common.tryAgain")} onPress={() => void refreshStore()} />
    </View>
  ) : status === "unserviceable" && !soon ? (
    <View style={s.notice}>
      <Typography variant="heading" center>{word("common.weAreNotHere")}</Typography>
      <Typography tone="muted" center>{section === "two_day" ? word("common.rationmart2DayDelivery") : word("common.rationmart10MinuteDelivery")}{word("common.pickAnotherAddressOr")}</Typography>
      <Button title={word("common.changeLocation")} onPress={() => router.push("/location")} />
    </View>
  ) : !storeId || catLoading ? (
    <ActivityIndicator color={c.primaryInk} style={{ marginTop: 48 }} accessibilityLabel={word("common.loading")} />
  ) : catError ? (
    <View style={s.notice}>
      <Typography variant="heading" center>{word("home.couldNotLoadThe")}</Typography>
      <Typography tone="muted" center>{word("common.checkYourInternetConnection")}</Typography>
      {SHOW_TEST_DETAILS ? <Typography variant="caption" tone="muted" center>{word("common.testBuild")}{errorDetail(pkg.error)}</Typography> : null}
      <Button title={word("common.tryAgain")} onPress={() => void pkg.refetch()} />
    </View>
  ) : (
    <>
      {/* The notices first: they change what the customer can do today. */}
      {section === "b2b" && store ? (
        <View style={s.shop}>
          <Text style={s.shopText} numberOfLines={1}>{word("common.shoppingAt")}<Text style={s.shopName}>{store.name}</Text></Text>
          <Pressable onPress={() => chooseRetailer(null)} hitSlop={12} accessibilityRole="button" accessibilityLabel={word("common.changeShop")}>
            <Text style={s.change}>{word("common.changeShop")}</Text>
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
        // search build (0191): adds on the Business Home count as its Home place (the business section's own figures).
        <AddSourceProvider source={{ from: "home", place: "business" }}>
        <BusinessHome
          shop={shopPkg.data}
          mine={bizPkg.data}
          tree={tree}
          area={areaOf(location)}
          onTop={toTop}
          everyday={everyday}
          loading={shopPkg.isLoading}
          failed={shopPkg.isError}
          onRetry={() => void shopPkg.refetch()}
        />
        </AddSourceProvider>
      )}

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
          <DeliveryHeader business={businessHeader} />
          <SectionTabs />
          {b2bClosed ? (
            <View style={{ height: 12 }} />
          ) : (
            <SearchBar style={{ marginTop: 12, marginBottom: 0 }} hints={hints} onList={list.show} />
          )}
          {showCatalog ? <CategoryStrip departments={tree} /> : <View style={{ height: 12 }} />}
        </View>
        <View style={[s.page, !showCatalog && { paddingBottom: bottomSpace }]}>{body}</View>
      </ScrollView>
      <BackToTopPill top={insets.top > 0 ? 8 : 12} onPress={toTop} />
      {b2bClosed ? null : <ListSheet visible={list.open} onClose={list.hide} />}
      {/* home build (0148): the free-delivery line on Home, from the store's fee rule (the cart re-checks).
          b2bhome build (0154): Business shows the shop's minimum instead. */}
      <CartBar inTabs fees={household ? storePkg.data?.fees : undefined} minimum={minimum} />
    </SafeAreaView>
  );
}
