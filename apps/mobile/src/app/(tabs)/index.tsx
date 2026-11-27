import Ionicons from "@expo/vector-icons/Ionicons";
import { buildCategoryTree, categoryIcon, findCategory, type CategoryNode } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { CartBar } from "@/components/cart/CartBar";
import { BannerCarousel } from "@/components/catalog/BannerCarousel";
import { CategoryTile } from "@/components/catalog/CategoryTile";
import { SearchBar } from "@/components/catalog/SearchBar";
import { SectionHeader } from "@/components/catalog/SectionHeader";
import { ShelfRail } from "@/components/catalog/ShelfRail";
import { DeliveryHeader } from "@/components/home/DeliveryHeader";
import { OpeningSoonNotice } from "@/components/location/OpeningSoon";
import { B2bGate } from "@/components/sections/B2bGate";
import { RetailerPicker } from "@/components/sections/RetailerPicker";
import { InviteOnlyNotice, SectionClosed, SectionSwitcher, StoreClosedNotice } from "@/components/sections/Sections";
import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { catalogApi } from "@/lib/api/catalog";
import { useAiFeature } from "@/lib/api/ai";
import { useB2bAccess } from "@/lib/api/b2b";
import { useSectionStatus } from "@/lib/api/sections";
import { queryKeys } from "@/lib/query";
import { errorDetail, SHOW_TEST_DETAILS } from "@/lib/testBuild";
import { useCatalogSource, useLocation } from "@/stores/location";
import { useCategories } from "@/lib/categories";
import { useLightStatusBar } from "@/lib/statusBar";
import { openWithLogin } from "@/lib/login";

/** Everyday shelves featured on the home screen, in this order (same list as the website). */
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

export default function HomeScreen() {
  useLightStatusBar();
  const { status, store, location, refreshStore, section, chooseRetailer, error, openingSoon } = useLocation();
  // Opening soon (0116): no store yet; the catalogue stays on the default list with a location too.
  const soon = !!openingSoon?.on && !store && section !== "b2b";
  const sectionStatus = useSectionStatus(section);
  // B2B shows nothing before login and a GSTIN (0099).
  const b2bAccess = useB2bAccess();
  const b2bClosed = section === "b2b" && b2bAccess !== "ok";
  const listToCart = useAiFeature("list_to_cart");
  // "Snap" (a photo) only while "Reading list photos" is on (photo reading off for now, 25 Nov 2026).
  const listPhotos = useAiFeature("photo_reading");
  const voiceOrder = useAiFeature("voice_order");
  const { width } = useWindowDimensions();
  // The store, or before a location is set the section's default list (0098): the shop opens
  // straight away, with no location asked; the customer sets one at checkout.
  const storeId = useCatalogSource() ?? "";

  // The saved address loads from storage just after launch: refresh its store once it has.
  useEffect(() => {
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

  const categories = useCategories();
  const banners = useQuery({ queryKey: [...queryKeys.banners, storeId], queryFn: () => catalogApi.banners(storeId || null) });
  const tree = useMemo(() => buildCategoryTree(categories.data ?? []), [categories.data]);
  const featured = useMemo(
    () =>
      FEATURED_SHELVES.map((slug) => findCategory(tree, slug))
        .filter((n): n is CategoryNode => !!n)
        .map((shelf) => ({ shelf, parent: (categories.data ?? []).find((c) => c.id === shelf.parent_id) })),
    [tree, categories.data],
  );

  // Only the pull gesture shows the spinner (background refetches stay silent).
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await Promise.allSettled([refreshStore(), categories.refetch(), banners.refetch()]);
    setRefreshing(false);
  };

  const tileWidth = Math.floor((width - spacing.lg * 2) / 4);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <DeliveryHeader />
      <SectionSwitcher />
      {b2bClosed ? null : <SearchBar />}
      <View style={styles.body}>
        {sectionStatus && !sectionStatus.is_enabled ? (
          <SectionClosed status={sectionStatus} />
        ) : b2bClosed ? (
          <B2bGate />
        ) : section === "b2b" && location && !store ? (
          // B2B: pick a wholesale shop first (it then serves as the section's store).
          sectionStatus ? <RetailerPicker /> : <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxxl }} />
        ) : section === "b2b" && !location ? (
          <View style={styles.notice}>
            <Ionicons name="location-outline" size={44} color={colors.primary} />
            <Typography variant="heading" center>Where should we deliver?</Typography>
            <Typography tone="muted" center>Set your delivery location to see what is available near you.</Typography>
            <Button title="Set delivery location" variant="accent" onPress={() => router.push("/location")} />
          </View>
        ) : status === "error" ? (
          <View style={styles.notice} accessibilityLiveRegion="polite">
            <Ionicons name="cloud-offline-outline" size={44} color={colors.textMuted} />
            <Typography variant="heading" center>Could not load your store</Typography>
            <Typography tone="muted" center>{error ?? "Check your internet connection and try again."}</Typography>
            <Button title="Try again" onPress={() => void refreshStore()} />
          </View>
        ) : status === "unserviceable" && !soon ? (
          <View style={styles.notice}>
            <Typography variant="heading">We are not here yet</Typography>
            <Typography tone="muted" center>{section === "two_day" ? "RationMart 2-day delivery does not reach this location yet." : "RationMart 10-minute delivery does not reach this location yet."} Pick another address, or try the other section.</Typography>
            <Button title="Change location" onPress={() => router.push("/location")} />
          </View>
        ) : !storeId || categories.isLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxxl }} accessibilityLabel="Loading" />
        ) : categories.isError ? (
          <View style={styles.notice}>
            <Typography variant="heading" center>Could not load the shelves</Typography>
            <Typography tone="muted" center>Check your internet connection and try again.</Typography>
            {SHOW_TEST_DETAILS ? <Typography variant="caption" tone="muted" center>Test build: {errorDetail(categories.error)}</Typography> : null}
            <Button title="Try again" onPress={() => void categories.refetch()} />
          </View>
        ) : (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}>
            {section === "b2b" && store ? (
              <View style={styles.shop}>
                <Typography variant="label" tone="muted" style={{ flex: 1 }} numberOfLines={1}>
                  Shopping at <Typography variant="label" weight="bold">{store.name}</Typography>
                </Typography>
                <Pressable onPress={() => chooseRetailer(null)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Change shop">
                  <Typography variant="label" weight="semibold" style={{ color: colors.primary }}>Change shop</Typography>
                </Pressable>
              </View>
            ) : null}
            {soon && location ? <OpeningSoonNotice at={{ lat: location.lat, lng: location.lng, label: location.label, pincode: location.pincode }} /> : null}
            {sectionStatus && !sectionStatus.has_access ? <InviteOnlyNotice status={sectionStatus} /> : null}
            <StoreClosedNotice />
            <BannerCarousel banners={banners.data ?? []} />

            <Pressable
              onPress={() => openWithLogin("/photo-order", "Log in to order with a photo of your list.")}
              style={({ pressed }) => [styles.photo, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
              accessibilityLabel="Order with a photo of your handwritten list"
            >
              <Ionicons name="document-text-outline" size={28} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Typography variant="label" weight="semibold" style={{ color: colors.primary }}>Have a handwritten list? Order with a photo</Typography>
                <Typography variant="caption" tone="muted">Snap your list; we build the bill and you approve it before anything is final.</Typography>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.primary} />
            </Pressable>
            <Pressable
              onPress={() => openWithLogin("/list", "Log in to fill your cart from a list.")}
              style={({ pressed }) => [styles.photo, styles.aiCard, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
              accessibilityLabel={listToCart ? `Type ${listPhotos ? "or snap " : ""}your list and we fill the cart, using AI. You check every item.` : "Paste your shopping list and we fill the cart. You check every item."}
            >
              <Ionicons name={listToCart ? "sparkles-outline" : "list-outline"} size={28} color={colors.goldText} />
              <View style={{ flex: 1 }}>
                <Typography variant="label" weight="semibold">{listToCart ? (listPhotos ? "Type or snap your list, we fill the cart (AI)" : "Type your list, we fill the cart (AI)") : "Paste your shopping list, we fill the cart"}</Typography>
                <Typography variant="caption" tone="muted">You check every item first.</Typography>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.goldText} />
            </Pressable>
            {voiceOrder ? (
              <Pressable
                onPress={() => openWithLogin("/assistant", "Log in to talk to RationMart.")}
                style={({ pressed }) => [styles.photo, styles.aiCard, pressed && { opacity: 0.8 }]}
                accessibilityRole="button"
                accessibilityLabel="Order by talking to RationMart, using AI. You confirm every item."
              >
                <Ionicons name="mic-outline" size={28} color={colors.goldText} />
                <View style={{ flex: 1 }}>
                  <Typography variant="label" weight="semibold">Talk or type what you need (AI)</Typography>
                  <Typography variant="caption" tone="muted">“1 kg tomatoes and 2 milk”. You confirm every item first.</Typography>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.goldText} />
              </Pressable>
            ) : null}

            <SectionHeader title="Shop by category" onSeeAll={() => router.navigate("/(tabs)/categories")} />
            {tree.length === 0 ? <Typography tone="muted" center style={styles.dept}>Nothing on the shelves yet. Please check again soon.</Typography> : null}
            {tree.map((dept) => (
              <View key={dept.id}>
                <Typography variant="label" weight="bold" style={styles.dept}>{dept.name}</Typography>
                <View style={styles.grid}>
                  {dept.children.map((c) => (
                    <CategoryTile key={c.id} category={c} width={tileWidth} icon={categoryIcon(tree, c.slug)} />
                  ))}
                </View>
              </View>
            ))}

            {featured.map(({ shelf, parent }) => (
              <ShelfRail key={shelf.id} storeId={storeId} shelf={shelf} parent={parent} />
            ))}
          </ScrollView>
        )}
      </View>
      <CartBar inTabs />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.primaryDark },
  body: { flex: 1, backgroundColor: colors.background, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, overflow: "hidden" },
  scroll: { paddingBottom: 120 },
  grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: spacing.lg },
  dept: { paddingHorizontal: spacing.lg, marginTop: spacing.md },
  notice: { marginTop: spacing.xxxl, alignItems: "center", gap: spacing.md, padding: spacing.lg },
  shop: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  aiCard: { borderColor: colors.accent, backgroundColor: colors.accentTint },
  photo: {
    flexDirection: "row", alignItems: "center", gap: spacing.md,
    marginHorizontal: spacing.lg, marginTop: spacing.md, padding: spacing.md,
    borderRadius: radius.lg, borderWidth: 1, borderStyle: "dashed", borderColor: colors.primary, backgroundColor: colors.primaryTint,
  },
});
