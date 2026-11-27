import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, View, useWindowDimensions } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { AddButton } from "@/components/catalog/AddButton";
import { NeverReplace } from "@/components/preferences/NeverReplace";
import { NotifyMe } from "@/components/catalog/NotifyMe";
import { PhotoCarousel } from "@/components/catalog/PhotoCarousel";
import { SimilarItems } from "@/components/catalog/SimilarItems";
import { Stars } from "@/components/catalog/Stars";
import { ProductDetailsBlock, SizeRows } from "@/components/catalog/Sizes";
import { hasSizes, productUrl, shareText, storeIdOf, unitPriceText } from "@ration/api";
import { discountPercent, isOutOfStock } from "@/components/catalog/ProductCard";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { analytics } from "@/lib/analytics";
import { catalogApi } from "@/lib/api/catalog";
import { uspApi, useLocalNames } from "@/lib/api/usp";
import { queryKeys } from "@/lib/query";
import { useCatalogSource, useLocation } from "@/stores/location";
import { formatInr } from "@ration/shared";
import { goBack } from "@/lib/nav";
import { env } from "@/lib/env";

export default function ProductScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { width } = useWindowDimensions();
  // The store's product, or before a location is set the default list's (0098); freshness needs a store.
  const source = useCatalogSource() ?? "";
  const storeId = storeIdOf(source) ?? "";
  const product = useQuery({ queryKey: queryKeys.product(`${source}:${slug}`), queryFn: () => catalogApi.product(source, slug), enabled: !!source && !!slug });
  const p = product.data;
  const bottomSpace = useCartBarSpace();
  const section = useLocation((s) => s.section);
  const localName = useLocalNames(p ? [p.id] : [])[p?.id ?? ""];
  const fresh = useQuery({ queryKey: ["freshness", storeId, p?.id ?? ""], queryFn: () => uspApi.freshness(storeId, p!.id), enabled: !!p && !!storeId, staleTime: 5 * 60_000 });
  // Views (and whether the item was in stock) go to the demand report.
  useEffect(() => {
    if (p) analytics.track({ event: "product_view", product_id: p.id, available: p.available, section, store_id: storeId || null });
  }, [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The website's link: it opens this app on phones that have it, the website otherwise.
  const share = () => {
    if (!p) return;
    const url = env.siteUrl ? productUrl(env.siteUrl, p.slug) : undefined;
    const text = shareText(p, formatInr(p.price));
    void Share.share(url ? { message: `${text}: ${url}`, url, title: p.name } : { message: text, title: p.name }).catch(() => {});
  };

  return (
    <Screen padded={false} edges={["top"]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <View style={styles.actions}>
          {p ? (
            <Pressable onPress={share} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Share ${p.name}`}>
              <Ionicons name="share-social-outline" size={22} color={colors.text} />
            </Pressable>
          ) : null}
          <Pressable onPress={() => router.push("/search")} hitSlop={12} accessibilityRole="button" accessibilityLabel="Search">
            <Ionicons name="search" size={22} color={colors.text} />
          </Pressable>
        </View>
      </View>
      {!source ? (
        <View style={styles.notice}>
          <Typography tone="muted" center>Set your delivery location to see the price and stock here.</Typography>
          <Button title="Set delivery location" onPress={() => router.push("/location")} />
        </View>
      ) : product.isLoading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} accessibilityLabel="Loading" />
      ) : product.isError ? (
        <View style={styles.notice}>
          <Typography tone="muted" center>Could not load this product. Check your internet connection.</Typography>
          <Button title="Try again" onPress={() => void product.refetch()} />
        </View>
      ) : !p ? (
        <Typography tone="muted" center style={{ marginTop: spacing.xxl }}>{storeId ? "This product is not available at your store." : "This product is not available right now."}</Typography>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace + spacing.lg }} showsVerticalScrollIndicator={false}>
          <PhotoCarousel images={p.images} name={p.name} size={width - spacing.lg * 2} outOfStock={isOutOfStock(p)} />
          {p.images[0] && p.image_credit ? <Typography variant="caption" tone="muted" center style={{ paddingHorizontal: spacing.lg, marginTop: spacing.xs }}>{p.image_credit}</Typography> : null}
          <View style={styles.body}>
            {p.brand_name ? <Typography variant="label" tone="muted">{p.brand_name}</Typography> : null}
            <Typography variant="title">{p.name}</Typography>
            {localName ? <Typography variant="heading" style={{ color: colors.primary }}>{localName}</Typography> : null}
            <Typography tone="muted">{p.unit_label}</Typography>
            <Stars product={p} size="label" />
            <View style={styles.priceRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.price}>
                  <Typography variant="title">{formatInr(p.price)}</Typography>
                </View>
                {discountPercent(p) > 0 ? <Typography variant="label" weight="bold" tone="success">{discountPercent(p)}% OFF</Typography> : null}
                {/* What the law asks for on the page (0109): MRP inclusive of all taxes, and the unit sale price. */}
                <Typography variant="caption" tone="muted">MRP <Typography variant="caption" tone="muted" style={discountPercent(p) > 0 ? styles.mrp : undefined}>{formatInr(p.mrp)}</Typography> (inclusive of all taxes)</Typography>
                {unitPriceText(p.price, p.unit_label) ? <Typography variant="caption" tone="muted">{unitPriceText(p.price, p.unit_label)}</Typography> : null}
              </View>
              {hasSizes(p) ? null : <AddButton product={p} />}
            </View>
            {hasSizes(p) ? (
              <View style={styles.section} accessibilityLabel="Sizes">
                <Typography variant="heading">Choose a size</Typography>
                <SizeRows product={p} />
              </View>
            ) : null}
            {p.orderable === false ? <Typography variant="caption" tone="muted">We are getting this ready for delivery. It will be available to order soon.</Typography> : null}
            {isOutOfStock(p) ? <Typography variant="label" tone="danger">Out of stock at this store right now.</Typography> : null}
            {isOutOfStock(p) ? <NotifyMe storeId={storeId} productId={p.id} /> : null}
            {fresh.data ? (
              <View style={styles.fresh} accessibilityRole="text">
                <Ionicons name="leaf-outline" size={20} color={colors.success} />
                <Typography variant="caption" style={{ flex: 1 }}>
                  <Typography variant="caption" weight="bold" tone="success">Freshness promise: </Typography>
                  at least {fresh.data.days} day{fresh.data.days === 1 ? "" : "s"} before its expiry date when it reaches you
                  {fresh.data.fresh_until ? `, today best before ${new Date(fresh.data.fresh_until).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} or later` : ""}.
                  If not, get help on the order for a full refund.
                </Typography>
              </View>
            ) : null}
            {section !== "b2b" ? <NeverReplace productId={p.id} /> : null}
            {p.is_veg !== null ? (
              <View style={styles.row}>
                <View style={[styles.vegMark, { borderColor: p.is_veg ? colors.success : colors.danger }]}>
                  <View style={[styles.vegDot, { backgroundColor: p.is_veg ? colors.success : colors.danger }]} />
                </View>
                <Typography variant="label" tone="muted">{p.is_veg ? "Vegetarian" : "Non-vegetarian"}</Typography>
              </View>
            ) : null}
            <ProductDetailsBlock storeId={source} productId={p.id} />
            {p.description ? (
              <View style={styles.section}>
                <Typography variant="heading">About this product</Typography>
                <Typography tone="muted">{p.description}</Typography>
              </View>
            ) : null}
            <SimilarItems storeId={source} productId={p.id} />
            <View style={styles.section}>
              <Typography variant="heading">Why RationMart</Typography>
              <Typography tone="muted">Fresh stock from your nearest store, delivered in minutes. Easy returns on damaged or incorrect items.</Typography>
            </View>
          </View>
        </ScrollView>
      )}
      <CartBar />
    </Screen>
  );
}

const styles = StyleSheet.create({
  fresh: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.success, backgroundColor: colors.successTint },
  notice: { marginTop: spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.md, alignItems: "center" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  actions: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  body: { padding: spacing.lg, gap: spacing.xs },
  priceRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.md },
  price: { flexDirection: "row", alignItems: "baseline", gap: spacing.sm },
  mrp: { textDecorationLine: "line-through" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.md },
  vegMark: { width: 16, height: 16, borderWidth: 1.5, borderRadius: 2, alignItems: "center", justifyContent: "center" },
  vegDot: { width: 8, height: 8, borderRadius: 4 },
  section: { marginTop: spacing.xl, gap: spacing.sm },
});
