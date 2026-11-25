import Ionicons from "@expo/vector-icons/Ionicons";
import { buildCategoryTree, categoryIcon, categoryPath, descendantIds, type BrowseOptions } from "@ration/api";
import { FlashList } from "@shopify/flash-list";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { BrowseControls } from "@/components/catalog/BrowseControls";
import { CategoryTile } from "@/components/catalog/CategoryTile";
import { ProductRow } from "@/components/catalog/ProductRow";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { catalogApi } from "@/lib/api/catalog";
import { useLocalNames } from "@/lib/api/usp";
import { queryKeys } from "@/lib/query";
import { useCatalogSource } from "@/stores/location";
import { useCategories } from "@/lib/categories";
import { goBack } from "@/lib/nav";
import { errorDetail, SHOW_TEST_DETAILS } from "@/lib/testBuild";

const RAIL_WIDTH = 84;

/**
 * Department: its categories as tiles. Category: a section rail on the left ("All" first) and
 * products on the right. A subcategory slug (or ?sub=) opens its category on that section.
 */
export default function CategoryScreen() {
  const { slug, sub } = useLocalSearchParams<{ slug: string; sub?: string }>();
  const { width } = useWindowDimensions();
  // The store, or before a location is set the default list (0098).
  const storeId = useCatalogSource() ?? "";
  const bottomSpace = useCartBarSpace();
  const categories = useCategories();
  const tree = useMemo(() => buildCategoryTree(categories.data ?? []), [categories.data]);
  const path = useMemo(() => categoryPath(tree, slug), [tree, slug]);
  const node = path[path.length - 1];
  const category = node && node.depth >= 2 ? path[1] : node;
  const initialSub = node && node.depth >= 2 ? node.slug : (sub ?? null);
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const activeSlug = picked === undefined ? initialSub : picked;
  const selected = category?.children.find((c) => c.slug === activeSlug) ?? null;
  const ids = useMemo(() => (category && category.depth > 0 ? (selected ? [selected.id] : descendantIds(category)) : []), [category, selected]);

  // Sort and filter, kept while moving between sections of the category.
  const [options, setOptions] = useState<BrowseOptions>({});
  // Page by page as the customer scrolls: the whole category, however long.
  const products = useInfiniteQuery({
    queryKey: [...queryKeys.products(storeId, `shelves:${ids.join(",")}`), options],
    queryFn: ({ pageParam }) => catalogApi.browse(storeId, ids, options, pageParam, 40),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
    enabled: !!storeId && ids.length > 0,
  });
  const list = useMemo(() => (products.data?.pages ?? []).flatMap((p) => p.products), [products.data]);
  const first = products.data?.pages[0];
  const names = useLocalNames(list.map((p) => p.id));

  const header = (
    <View style={styles.header}>
      <Pressable onPress={() => goBack()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
        <Ionicons name="arrow-back" size={24} color={colors.text} />
      </Pressable>
      <Typography variant="heading" numberOfLines={1} style={{ flex: 1 }} accessibilityRole="header">{category?.name ?? "Category"}</Typography>
      <Pressable onPress={() => router.push("/search")} hitSlop={12} accessibilityRole="button" accessibilityLabel="Search">
        <Ionicons name="search" size={22} color={colors.text} />
      </Pressable>
    </View>
  );

  if (categories.isLoading) return <Screen padded={false} edges={["top"]}>{header}<ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} accessibilityLabel="Loading" /></Screen>;
  if (categories.isError)
    return (
      <Screen padded={false} edges={["top"]}>
        {header}
        <View style={styles.notice}>
          <Typography tone="muted" center>Could not load categories. Check your internet connection.</Typography>
          <Button title="Try again" onPress={() => void categories.refetch()} />
        </View>
      </Screen>
    );
  if (!category) return <Screen padded={false} edges={["top"]}>{header}<Typography tone="muted" center style={{ marginTop: spacing.xxl }}>This category is not available.</Typography></Screen>;

  if (category.depth === 0) {
    const tileWidth = Math.floor((width - spacing.lg * 2) / 3);
    return (
      <Screen padded={false} edges={["top"]}>
        {header}
        <ScrollView contentContainerStyle={[styles.deptGrid, { paddingBottom: bottomSpace }]}>
          {category.children.map((c) => <CategoryTile key={c.id} category={c} width={tileWidth} icon={categoryIcon(tree, c.slug)} />)}
        </ScrollView>
        <CartBar />
      </Screen>
    );
  }

  const icon = categoryIcon(tree, category.slug);
  const sections = [{ id: "all", slug: null as string | null, name: "All", image_url: category.image_url }, ...category.children.map((c) => ({ id: c.id, slug: c.slug as string | null, name: c.name, image_url: c.image_url }))];
  return (
    <Screen padded={false} edges={["top"]}>
      {header}
      <View style={styles.split}>
        <ScrollView style={styles.rail} contentContainerStyle={{ paddingBottom: bottomSpace }} showsVerticalScrollIndicator={false}>
          {sections.map((s) => {
            const on = s.slug === (selected?.slug ?? null);
            return (
              <Pressable key={s.id} onPress={() => setPicked(s.slug)} accessibilityRole="tab" accessibilityLabel={s.name} accessibilityState={{ selected: on }} style={[styles.section, on && styles.sectionOn]}>
                <View style={styles.sectionImage}>
                  {s.image_url ? <Image source={{ uri: s.image_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Typography style={{ fontSize: 22 }}>{icon}</Typography>}
                </View>
                <Typography variant="caption" weight={on ? "semibold" : "regular"} center numberOfLines={2} style={{ color: on ? colors.primary : colors.text }}>{s.name}</Typography>
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={{ flex: 1 }}>
          {!storeId ? (
            <View style={styles.notice}>
              <Typography tone="muted" center>Set your delivery location to see what is in stock near you.</Typography>
              <Button title="Set location" size="sm" onPress={() => router.push("/location")} />
            </View>
          ) : products.isLoading ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} accessibilityLabel="Loading" />
          ) : products.isError ? (
            <View style={styles.notice}>
              <Typography tone="muted" center>Could not load products.</Typography>
              {SHOW_TEST_DETAILS ? <Typography variant="caption" tone="muted" center>Test build: {errorDetail(products.error)}</Typography> : null}
              <Button title="Try again" size="sm" onPress={() => void products.refetch()} />
            </View>
          ) : (
            <FlashList
              data={list}
              keyExtractor={(p) => p.id}
              renderItem={({ item }) => <ProductRow product={item} localName={names[item.id]} />}
              ItemSeparatorComponent={() => <View style={styles.sep} />}
              contentContainerStyle={{ paddingBottom: bottomSpace }}
              onEndReached={() => { if (products.hasNextPage && !products.isFetchingNextPage) void products.fetchNextPage(); }}
              onEndReachedThreshold={0.6}
              ListHeaderComponent={
                <View>
                  <Typography variant="label" weight="bold" style={styles.listTitle}>
                    {selected ? selected.name : `All ${category.name}`}{first ? ` · ${first.total} item${first.total === 1 ? "" : "s"}` : ""}
                  </Typography>
                  <BrowseControls value={options} onChange={setOptions} brands={first?.brands ?? []} hasVeg={first?.hasVeg ?? true} />
                </View>
              }
              ListFooterComponent={products.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={{ margin: spacing.lg }} accessibilityLabel="Loading more" /> : null}
              ListEmptyComponent={<Typography tone="muted" center style={{ marginTop: spacing.xxl }}>{options.veg != null || options.brand ? "Nothing matches these filters." : "Nothing stocked here yet."}</Typography>}
            />
          )}
        </View>
      </View>
      <CartBar />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  deptGrid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: spacing.lg },
  notice: { marginTop: spacing.xxl, paddingHorizontal: spacing.md, gap: spacing.md, alignItems: "center" },
  split: { flex: 1, flexDirection: "row", borderTopWidth: 1, borderTopColor: colors.divider },
  rail: { width: RAIL_WIDTH, flexGrow: 0, backgroundColor: colors.surfaceMuted },
  section: { alignItems: "center", gap: 4, minHeight: 84, paddingVertical: spacing.sm, paddingHorizontal: 4, borderLeftWidth: 3, borderLeftColor: "transparent" },
  sectionOn: { backgroundColor: colors.surface, borderLeftColor: colors.primary },
  sectionImage: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.primaryTint, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  listTitle: { paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.xs },
  sep: { height: 1, backgroundColor: colors.divider },
});
