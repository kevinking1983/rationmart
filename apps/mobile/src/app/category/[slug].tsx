import Ionicons from "@expo/vector-icons/Ionicons";
import { buildCategoryTree, categoryIcon, categoryPath, descendantIds, SORT_LABEL, vegHiddenLine, type BrowseOptions, type BrowseSort } from "@ration/api";
import { FlashList } from "@shopify/flash-list";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { CategoryTile } from "@/components/catalog/CategoryTile";
import { ProductCard } from "@/components/catalog/ProductCard";
import { ProductRow } from "@/components/catalog/ProductRow";
import { FilterBar } from "@/components/product/FilterBar";
import { FilterSheet, type SheetGroup } from "@/components/product/FilterSheet";
import { Button, Screen, Typography } from "@/components/ui";
import { catalogApi } from "@/lib/api/catalog";
import { useLocalNames } from "@/lib/api/usp";
import { useCategories } from "@/lib/categories";
import { goBack } from "@/lib/nav";
import { queryKeys } from "@/lib/query";
import { errorDetail, SHOW_TEST_DETAILS } from "@/lib/testBuild";
import { makeStyles, useTheme } from "@/lib/theme";
import { useCatalogSource } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const RAIL_WIDTH = 84;
const SORTS: BrowseSort[] = ["shelf", "popular", "price_asc", "price_desc"];

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 4, paddingRight: 12, paddingVertical: 6 },
    icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    deptGrid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 16 },
    notice: { marginTop: 32, paddingHorizontal: 12, gap: 12, alignItems: "center" },
    split: { flex: 1, flexDirection: "row", borderTopWidth: 1, borderTopColor: c.line },
    rail: { width: RAIL_WIDTH, flexGrow: 0, backgroundColor: c.sunken },
    section: { alignItems: "center", gap: 4, minHeight: t.fs(84), paddingVertical: 8, paddingHorizontal: 4, borderLeftWidth: 3, borderLeftColor: "transparent" },
    sectionOn: { backgroundColor: c.card, borderLeftColor: c.primary },
    sectionImage: { width: 48, height: 48, borderRadius: t.radius.card, backgroundColor: c.mint, overflow: "hidden", alignItems: "center", justifyContent: "center" },
    sectionText: { fontSize: t.fs(11), lineHeight: t.fs(14), textAlign: "center", color: c.ink },
    sectionTextOn: { color: c.primaryInk, fontWeight: "800" },
    listTitle: { paddingHorizontal: 12, paddingTop: 12 },
    cell: { flex: 1, padding: 4 },
    sep: { height: 1, backgroundColor: c.lineSoft },
  }),
);

/**
 * Department: its categories as tiles. Category: a section rail on the left ("All" first) and
 * products on the right, with the same Filters and Sort as search (the filters the server pages by:
 * brand and diet; the sorts it offers). A subcategory slug (or ?sub=) opens its category on that section.
 */
export default function CategoryScreen() {
  const s = useStyles();
  const { colors: c, easyMode } = useTheme();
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
  const selected = category?.children.find((ch) => ch.slug === activeSlug) ?? null;
  const ids = useMemo(() => (category && category.depth > 0 ? (selected ? [selected.id] : descendantIds(category)) : []), [category, selected]);

  // Sort and filter, kept while moving between sections of the category.
  const [options, setOptions] = useState<BrowseOptions>({});
  const [sheet, setSheet] = useState<{ start?: "sort" } | null>(null);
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

  // The sheet's groups: what browse_products pages by (one brand, one diet).
  const groups: SheetGroup[] = [
    ...((first?.brands.length ?? 0) >= 2 || options.brand ? [{ key: "brand", label: word("common.brand"), multi: false, options: (first?.brands ?? []).map((b) => ({ key: b.name, label: b.name, count: b.count })) }] : []),
    ...(first?.hasVeg || options.veg != null ? [{ key: "diet", label: word("common.diet"), multi: false, options: [{ key: "veg", label: word("common.veg2") }, { key: "nonveg", label: word("common.nonVeg2") }] }] : []),
  ];
  const value = { brand: options.brand ? [options.brand] : undefined, diet: options.veg == null ? undefined : [options.veg ? "veg" : "nonveg"] };
  const toggle = (g: string, k: string) => {
    if (g === "brand") setOptions((o) => ({ ...o, brand: o.brand === k ? null : k }));
    if (g === "diet") setOptions((o) => { const v = k === "veg"; return { ...o, veg: o.veg === v ? null : v }; });
  };
  const chips = [
    ...(options.brand ? [{ group: "brand", key: options.brand, label: options.brand }] : []),
    ...(options.veg != null ? [{ group: "diet", key: options.veg ? "veg" : "nonveg", label: options.veg ? word("common.veg2") : word("common.nonVeg2") }] : []),
  ];
  const sort = options.sort ?? "shelf";

  const header = (
    <View style={s.header}>
      <Pressable onPress={() => goBack()} hitSlop={8} style={s.icon} accessibilityRole="button" accessibilityLabel={word("common.back")}>
        <Ionicons name="arrow-back" size={24} color={c.ink} />
      </Pressable>
      <Typography variant="heading" weight="heavy" numberOfLines={1} style={{ flex: 1 }} accessibilityRole="header">{category?.name ?? word("category.category")}</Typography>
      <Pressable onPress={() => router.push("/search")} hitSlop={8} style={s.icon} accessibilityRole="button" accessibilityLabel={word("common.search")}>
        <Ionicons name="search" size={22} color={c.ink} />
      </Pressable>
    </View>
  );

  if (categories.isLoading) return <Screen padded={false} edges={["top"]}>{header}<ActivityIndicator color={c.primaryInk} style={{ marginTop: 32 }} accessibilityLabel={word("common.loading")} /></Screen>;
  if (categories.isError)
    return (
      <Screen padded={false} edges={["top"]}>
        {header}
        <View style={s.notice}>
          <Typography tone="muted" center>{word("common.couldNotLoadCategories")}</Typography>
          <Button title={word("common.tryAgain")} onPress={() => void categories.refetch()} />
        </View>
      </Screen>
    );
  if (!category) {
    return (
      <Screen padded={false} edges={["top"]}>
        {header}
        <View style={s.notice}>
          <Typography tone="muted" center>{word("category.thisCategoryIsNot")}</Typography>
          <Button title={word("category.searchInstead")} variant="secondary" onPress={() => router.replace("/search")} />
        </View>
      </Screen>
    );
  }

  if (category.depth === 0) {
    const tileWidth = Math.floor((width - 32) / 3);
    return (
      <Screen padded={false} edges={["top"]}>
        {header}
        <ScrollView contentContainerStyle={[s.deptGrid, { paddingBottom: bottomSpace }]}>
          {category.children.map((ch) => <CategoryTile key={ch.id} category={ch} width={tileWidth} icon={categoryIcon(tree, ch.slug)} />)}
        </ScrollView>
        <CartBar />
      </Screen>
    );
  }

  const icon = categoryIcon(tree, category.slug);
  const sections = [{ id: "all", slug: null as string | null, name: "All", image_url: category.image_url }, ...category.children.map((ch) => ({ id: ch.id, slug: ch.slug as string | null, name: ch.name, image_url: ch.image_url }))];
  // Easy mode: one product a row (bigger text); otherwise two cards across beside the rail.
  const cols = easyMode ? 1 : 2;
  return (
    <Screen padded={false} edges={["top"]}>
      {header}
      <View style={s.split}>
        <ScrollView style={s.rail} contentContainerStyle={{ paddingBottom: bottomSpace }} showsVerticalScrollIndicator={false}>
          {sections.map((sec) => {
            const on = sec.slug === (selected?.slug ?? null);
            return (
              <Pressable key={sec.id} onPress={() => setPicked(sec.slug)} accessibilityRole="tab" accessibilityLabel={sec.name} accessibilityState={{ selected: on }} style={[s.section, on && s.sectionOn]}>
                <View style={s.sectionImage}>
                  {sec.image_url ? <Image source={{ uri: sec.image_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Text style={{ fontSize: 22 }}>{icon}</Text>}
                </View>
                <Text style={[s.sectionText, on && s.sectionTextOn]} numberOfLines={2}>{sec.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={{ flex: 1 }}>
          {!storeId ? (
            <View style={s.notice}>
              <Typography tone="muted" center>{word("category.setYourDeliveryLocation")}</Typography>
              <Button title={word("common.setLocation")} size="sm" onPress={() => router.push("/location")} />
            </View>
          ) : products.isLoading ? (
            <ActivityIndicator color={c.primaryInk} style={{ marginTop: 32 }} accessibilityLabel={word("common.loading")} />
          ) : products.isError ? (
            <View style={s.notice}>
              <Typography tone="muted" center>{word("category.couldNotLoadProducts")}</Typography>
              {SHOW_TEST_DETAILS ? <Typography variant="caption" tone="muted" center>{word("common.testBuild")}{errorDetail(products.error)}</Typography> : null}
              <Button title={word("common.tryAgain")} size="sm" onPress={() => void products.refetch()} />
            </View>
          ) : (
            <FlashList
              key={cols}
              data={list}
              numColumns={cols}
              keyExtractor={(p) => p.id}
              renderItem={({ item }) => cols === 1
                ? <ProductRow product={item} localName={names[item.id]} />
                : <View style={s.cell}><ProductCard product={item} fill localName={names[item.id]} /></View>}
              ItemSeparatorComponent={cols === 1 ? () => <View style={s.sep} /> : undefined}
              contentContainerStyle={{ paddingHorizontal: cols === 1 ? 0 : 4, paddingBottom: bottomSpace }}
              onEndReached={() => { if (products.hasNextPage && !products.isFetchingNextPage) void products.fetchNextPage(); }}
              onEndReachedThreshold={0.6}
              ListHeaderComponent={
                <View>
                  <Typography variant="label" weight="heavy" style={s.listTitle}>
                    {selected ? selected.name : word("category.all", { name: category.name })}{first ? word("category.item", { total: first.total, value: first.total === 1 ? "" : word("common.s") }) : ""}
                  </Typography>
                  <FilterBar on={chips.length} sortLabel={sort === "shelf" ? null : SORT_LABEL[sort]} chips={chips} onOpen={(start) => setSheet({ start })} onRemove={toggle} />
                  {/* veg build (0180): say so when the customer's vegetarian home hid items here. */}
                  {first?.vegHidden ? <Typography variant="caption" tone="muted" style={{ paddingHorizontal: 16, paddingBottom: 6 }}>{vegHiddenLine(first.vegHidden)}</Typography> : null}
                </View>
              }
              ListFooterComponent={products.isFetchingNextPage ? <ActivityIndicator color={c.primaryInk} style={{ margin: 16 }} accessibilityLabel={word("category.loadingMore")} /> : null}
              ListEmptyComponent={
                <View style={s.notice}>
                  <Typography tone="muted" center>{options.veg != null || options.brand ? word("category.nothingMatchesTheseFilters") : word("category.nothingStockedHereYet2")}</Typography>
                  {options.veg != null || options.brand ? <Button title={word("common.clearFilters")} size="sm" variant="secondary" onPress={() => setOptions({ sort: options.sort })} /> : null}
                </View>
              }
            />
          )}
        </View>
      </View>
      {sheet ? <FilterSheet
        visible
        onClose={() => setSheet(null)}
        start={sheet?.start}
        groups={groups}
        sortOptions={SORTS.map((k) => ({ key: k, label: SORT_LABEL[k] }))}
        sort={sort}
        onSort={(k) => setOptions((o) => ({ ...o, sort: k as BrowseSort }))}
        value={value}
        onToggle={toggle}
        onClear={() => setOptions({})}
        total={first?.total ?? 0}
      /> : null}
      <CartBar />
    </Screen>
  );
}
