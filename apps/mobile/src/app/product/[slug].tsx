import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { hasSizes, productUrl, shareText, storeIdOf, unitPriceText } from "@ration/api";
import { formatInr } from "@ration/shared";

import { CartBar } from "@/components/cart/CartBar";
import { NotifyMe } from "@/components/catalog/NotifyMe";
import { ProductCard, discountPercent, isOutOfStock } from "@/components/catalog/ProductCard";
import { AllDetails } from "@/components/product/AllDetails";
import { discoverApi } from "@/components/product/api";
import { BrandPromise } from "@/components/product/BrandPromise";
import { BrandsInShelf } from "@/components/product/BrandsInShelf";
import { Closing } from "@/components/product/Closing";
import { Gallery } from "@/components/product/Gallery";
import { GoesWellWith } from "@/components/product/GoesWellWith";
import { MakeItInto } from "@/components/product/MakeItInto";
import { ProductHead } from "@/components/product/ProductHead";
import { SizeCards } from "@/components/product/SizeCards";
import { STICKY_ADD_HEIGHT, StickyAdd } from "@/components/product/StickyAdd";
import { Button, Grid, Screen, Typography } from "@/components/ui";
import { analytics } from "@/lib/analytics";
import { useAiFeature } from "@/lib/api/ai";
import { catalogApi } from "@/lib/api/catalog";
import { uspApi, useLocalNames } from "@/lib/api/usp";
import { useCategories } from "@/lib/categories";
import { env } from "@/lib/env";
import { goBack } from "@/lib/nav";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useCatalogSource, useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    notice: { marginTop: 48, paddingHorizontal: 16, gap: 12, alignItems: "center" },
    bar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, minHeight: 52 },
    back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    price: { paddingHorizontal: 16, gap: 2 },
    priceRow: { flexDirection: "row", alignItems: "baseline", gap: 8, flexWrap: "wrap" },
    bigPrice: { fontSize: t.fs(24), fontWeight: "900", color: c.ink },
    mrp: { fontSize: t.fs(12), color: c.muted },
    strike: { textDecorationLine: "line-through" },
    off: { fontSize: t.fs(13), fontWeight: "800", color: c.mintInk },
    small: { fontSize: t.fs(11), color: c.muted },
    pad: { paddingHorizontal: 16, gap: 8 },
    seeAll: { marginHorizontal: 16, marginTop: 14, minHeight: t.touch, borderRadius: t.radius.box, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, alignItems: "center", justifyContent: "center" },
    seeAllText: { fontSize: t.fs(14), fontWeight: "800", color: c.ink },
  }),
);

/**
 * The product page (mockup screen 4): the photos with the page's buttons over them; at a glance and
 * All details; the name; sizes as cards; the brand and the fresh promise; Goes well with (bought
 * together here, Add all); Make it into (dishes that use it); Similar products; People also bought;
 * Brands on this shelf; the green brand ending; the sticky size, price and Add to cart. Every row
 * hides when its data is short (the owner's rule: never empty). Opening it counts as a view for
 * "Recently viewed" (signed in only).
 */
export default function ProductScreen() {
  const s = useStyles();
  const { colors: c, easyMode } = useTheme();
  const insets = useSafeAreaInsets();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  // The store's product, or before a location is set the default list's (0098); freshness needs a store.
  const source = useCatalogSource() ?? "";
  const storeId = storeIdOf(source) ?? "";
  const section = useLocation((st) => st.section);
  const signedIn = useAuth((st) => !!st.session);
  const voiceOn = useAiFeature("voice_order");
  const product = useQuery({ queryKey: queryKeys.product(`${source}:${slug}`), queryFn: () => catalogApi.product(source, slug), enabled: !!source && !!slug });
  const p = product.data;
  const [pickedId, setPickedId] = useState<string | null>(null);
  const size = useMemo(() => (p ? (p.sizes ?? [p]).find((z) => z.id === pickedId) ?? p : null), [p, pickedId]);
  const localName = useLocalNames(p ? [p.id] : [])[p?.id ?? ""];
  const categories = useCategories();
  const category = (categories.data ?? []).find((c) => c.id === p?.category_id) ?? null;

  const details = useQuery({ queryKey: ["product-details", source, size?.id ?? ""], queryFn: () => catalogApi.details(source, size!.id), enabled: !!size, staleTime: 10 * 60_000 });
  const fresh = useQuery({ queryKey: ["freshness", storeId, size?.id ?? ""], queryFn: () => uspApi.freshness(storeId, size!.id), enabled: !!size && !!storeId, staleTime: 5 * 60_000 });
  const similar = useQuery({ queryKey: ["similar", source, p?.id ?? ""], queryFn: () => catalogApi.similar(source, p!.id), enabled: !!p, staleTime: 5 * 60_000 });
  // Bought together needs a login and a store (0118); without them the rows simply do not show.
  const together = useQuery({
    queryKey: ["people-also-bought", storeId, p?.id ?? ""],
    queryFn: () => discoverApi.peopleAlsoBought(storeId, p!.id, 12),
    enabled: !!p && !!storeId && signedIn,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const [detailsOpen, setDetailsOpen] = useState(false);

  // Views (and whether the item was in stock) go to the demand report; signed in, also "Recently viewed".
  useEffect(() => {
    if (!p) return;
    analytics.track({ event: "product_view", product_id: p.id, available: p.available, section, store_id: storeId || null });
    if (signedIn) void discoverApi.recordView(p.slug).catch(() => {});
  }, [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // The website's link: it opens this app on phones that have it, the website otherwise.
  const share = () => {
    if (!p) return;
    const url = env.siteUrl ? productUrl(env.siteUrl, p.slug) : undefined;
    const text = shareText(p, formatInr(p.price));
    void Share.share(url ? { message: `${text}: ${url}`, url, title: p.name } : { message: text, title: p.name }).catch(() => {});
  };

  const plainBar = (
    <View style={s.bar}>
      <Pressable onPress={() => goBack()} hitSlop={8} style={s.back} accessibilityRole="button" accessibilityLabel={word("common.back")}>
        <Ionicons name="arrow-back" size={24} color={c.ink} />
      </Pressable>
    </View>
  );
  if (!source || product.isLoading || product.isError || !p || !size) {
    return (
      <Screen padded={false} edges={["top"]}>
        {plainBar}
        {!source ? (
          <View style={s.notice}>
            <Typography tone="muted" center>{word("product.setYourDeliveryLocation")}</Typography>
            <Button title={word("common.setDeliveryLocation")} onPress={() => router.push("/location")} />
          </View>
        ) : product.isLoading ? (
          <ActivityIndicator color={c.primaryInk} style={{ marginTop: 48 }} accessibilityLabel={word("common.loading")} />
        ) : product.isError ? (
          <View style={s.notice}>
            <Typography tone="muted" center>{word("product.couldNotLoadThis")}</Typography>
            <Button title={word("common.tryAgain")} onPress={() => void product.refetch()} />
          </View>
        ) : (
          <View style={s.notice}>
            <Typography tone="muted" center>{storeId ? word("product.thisProductIsNot") : word("product.thisProductIsNotAvailable")}</Typography>
            <Button title={word("product.searchForSomethingLike")} variant="secondary" onPress={() => router.replace("/search")} />
          </View>
        )}
      </Screen>
    );
  }

  const off = discountPercent(size);
  const out = isOutOfStock(size);
  const partners = together.data ?? [];
  // Goes well with takes the first two partners in stock; People also bought shows the rest.
  const inStockPartners = partners.filter((x) => x.orderable !== false && x.available > 0);
  const goesWith = inStockPartners.length >= 2 ? inStockPartners.slice(0, 2) : [];
  const alsoBought = partners.filter((x) => !goesWith.some((g) => g.id === x.id));
  const per = unitPriceText(size.price, size.unit_label);
  const food = p.is_veg != null;

  return (
    <Screen padded={false} edges={[]}>
      <ScrollView contentContainerStyle={{ paddingBottom: STICKY_ADD_HEIGHT + insets.bottom + 72 }} showsVerticalScrollIndicator={false}>
        <Gallery
          images={p.images}
          name={p.name}
          outOfStock={out}
          isVeg={p.is_veg}
          tag={off >= 5 && !hasSizes(p) ? { label: word("product.off3", { off }), tone: "primary" } : null}
          actions={[
            { icon: "chevron-down", label: word("common.back"), onPress: () => goBack(), left: true },
            { icon: "search", label: word("common.search"), onPress: () => router.push("/search") },
            { icon: "share-outline", label: word("product.share", { name: p.name }), onPress: share },
          ]}
        />
        {p.images[0] && p.image_credit ? <Typography variant="micro" tone="muted" center style={{ marginTop: 4, paddingHorizontal: 16 }}>{p.image_credit}</Typography> : null}
        <View style={{ gap: 16, marginTop: 12 }}>
          <ProductHead product={p} size={size} details={details.data} category={category?.name ?? null} onAllDetails={() => setDetailsOpen(true)} />
          {localName ? <Typography variant="label" tone="primary" style={{ paddingHorizontal: 16, marginTop: -8 }}>{localName}</Typography> : null}

          {hasSizes(p) ? (
            <SizeCards product={p} selected={size.id} onSelect={(z) => setPickedId(z.id)} />
          ) : (
            <View style={s.price} accessible accessibilityLabel={word("product.mrpInclusiveOfAll", { price: formatInr(size.price), mrp: formatInr(size.mrp), value: off ? word("product.off2", { off }) : "" })}>
              <View style={s.priceRow}>
                <Text style={s.bigPrice}>{formatInr(size.price)}</Text>
                <Text style={s.mrp}>{word("common.mrp")}<Text style={off ? s.strike : undefined}>{formatInr(size.mrp)}</Text></Text>
                {off ? <Text style={s.off}>{off}{word("product.off")}</Text> : null}
              </View>
              <Text style={s.small}>{word("product.inclusiveOfAllTaxes2")}{per ? ` · ${per}` : ""}</Text>
            </View>
          )}

          {size.orderable === false ? <Typography variant="caption" tone="muted" style={{ paddingHorizontal: 16 }}>{word("product.weAreGettingThis")}</Typography> : null}
          {out ? (
            <View style={s.pad}>
              <Typography variant="label" tone="danger">{word("product.outOfStockAt")}</Typography>
              <NotifyMe storeId={storeId} productId={size.id} />
            </View>
          ) : null}

          <BrandPromise brand={p.brand_name} fresh={fresh.data} onBrand={() => router.push({ pathname: "/search", params: { q: p.brand_name ?? "" } })} />

          <GoesWellWith size={size} partners={goesWith} storeId={source} />
        </View>

        {/* Easy mode keeps what the customer came for: the discovery rows go. */}
        {easyMode ? null : <MakeItInto productId={p.id} storeId={storeId || null} />}
        <Grid
          items={similar.data}
          max={6}
          head={{ title: word("product.similarProducts"), subtitle: word("product.theSameShelfAnd") }}
          keyOf={(x) => x.id}
          renderItem={(x) => <ProductCard product={x} fill />}
        />
        {easyMode ? null : (
          <Grid
            items={alsoBought}
            max={6}
            head={{ title: word("product.peopleAlsoBought"), subtitle: word("product.withThisAtYour") }}
            keyOf={(x) => x.id}
            renderItem={(x) => <ProductCard product={x} fill />}
          />
        )}
        {category ? (
          <Pressable onPress={() => router.push({ pathname: "/category/[slug]", params: { slug: category.slug } })} style={({ pressed }) => [s.seeAll, pressed && { opacity: 0.85 }]}
            accessibilityRole="button" accessibilityLabel={word("product.seeAll2", { name: category.name })}>
            <Text style={s.seeAllText}>{word("product.seeAll")}{category.name} ›</Text>
          </Pressable>
        ) : null}
        {!easyMode && storeId && category ? <BrandsInShelf storeId={storeId} categoryId={category.id} categoryName={category.name} current={p.brand_name} /> : null}
        <Closing title={food ? word("product.goodFoodStartsWith") : word("product.goodThingsForYour")} />
      </ScrollView>
      <StickyAdd size={size} />
      <CartBar bottom={STICKY_ADD_HEIGHT} />
      <AllDetails visible={detailsOpen} onClose={() => setDetailsOpen(false)} product={p} size={size} details={details.data} fresh={fresh.data} voiceOn={voiceOn} />
    </Screen>
  );
}
