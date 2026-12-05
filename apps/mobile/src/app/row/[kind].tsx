import {
  areaTitle,
  businessKitchenGroups,
  businessPopular,
  businessPopularLine,
  businessPopularTitle,
  findPlace,
  homeVeg,
  vegPlace,
  kitchenGroups,
  orderItems,
  perUnitPrice,
  type Combo,
  type HomeBrand,
  type HomePlace,
  type HomeProduct,
} from "@ration/api";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { ProductCard } from "@/components/catalog/ProductCard";
import { ScreenTitle } from "@/components/cook/parts";
import { Combos } from "@/components/home/Combos";
import { BusinessCardLine } from "@/components/home/b2b/Parts";
import { useBusinessBoth } from "@/components/home/b2b/data";
import { useHomeBoth } from "@/components/home/next/data";
import { BrandsRow } from "@/components/home/ShopRows";
import { Button, Grid, Screen } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    empty: { marginTop: 48, alignItems: "center", gap: 12, paddingHorizontal: 24 },
    emptyBody: { fontSize: t.fs(14), lineHeight: t.fs(20), color: c.muted, textAlign: "center" },
    line: { fontSize: t.fs(11), lineHeight: t.fs(14), fontWeight: "700", color: c.mintInk, paddingHorizontal: 4, marginTop: 2 },
  }),
);

/**
 * See all of a Home row (home build, 0148): the same place as on Home, from the packages already
 * held (no new call), every item instead of the first few. Kitchen basics can open one group
 * (Monthly essentials, Fresh, Dairy).
 * b2bhome build (0154): on Business, the same from the shop's package and the business's (memory only), in the
 * business's words (its bulk title, its type's popular row) and kitchen basics' business groups.
 */
export default function HomeRowScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const { kind, group } = useLocalSearchParams<{ kind: string; group?: string }>();
  const business = useLocation((st) => st.section === "b2b");
  const both = useHomeBoth(!business);
  const b2b = useBusinessBoth(business);
  const store = business ? b2b.shop : both.store;
  const personal = business ? b2b.business : both.personal;
  const area = useLocation((st) => (st.location && !st.location.addressLabel ? (st.location.label.split(",")[0]?.trim() ?? null) : null));
  const bottomSpace = useCartBarSpace();
  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    await Promise.allSettled([store.refetch(), personal.refetch()]);
    setPulling(false);
  };

  const mine = findPlace(kind, personal.data);
  const profile = business ? b2b.business.data?.profile : null;
  const theirs: HomePlace | null = business && kind === "popular" ? businessPopular(b2b.shop.data, profile?.type) : findPlace(kind, store.data);
  // veg build (0180): a store row follows the Vegetarian home choice (as on Home).
  const place = mine ?? (theirs ? vegPlace({ ...theirs, items: orderItems(theirs.items, personal.data?.order?.[kind]) }, store.data?.categories ?? [], homeVeg(personal.data)) : null);
  const cats = store.data?.categories ?? [];
  const groups =
    kind === "kitchen" && place && store.data ? (business ? businessKitchenGroups(place.items as HomeProduct[], cats) : kitchenGroups(place.items as HomeProduct[], cats)) : [];
  const items = group ? (groups.find((g) => g.label === group)?.items ?? []) : (place?.items ?? []);
  const title =
    group ??
    (business && kind === "popular"
      ? businessPopularTitle(place?.title, area, profile?.noun)
      : business && kind === "bulk" && profile?.bulk_title
        ? profile.bulk_title
        : kind === "popular"
          ? areaTitle(place?.title, area)
          : (place?.title ?? word("common.home")));
  const subtitle = business && kind === "popular" ? businessPopularLine(place?.subtitle, profile?.noun) : place?.subtitle;

  return (
    <Screen padded={false}>
      <ScreenTitle title={title.replace(/\.$/, "")} sub={subtitle ?? undefined} />
      {store.isLoading ? (
        <ActivityIndicator color={c.primaryInk} style={{ marginTop: 48 }} accessibilityLabel={word("common.loading")} />
      ) : !place || !items.length ? (
        <View style={s.empty}>
          <Text style={s.emptyBody}>{word("row.nothingHereRightNow")}</Text>
          <Button title={word("row.backToHome")} onPress={() => router.navigate("/(tabs)")} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace }} refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={c.primaryInk} />}>
          {kind === "combos" ? (
            <Combos combos={items as unknown as Combo[]} />
          ) : kind === "brands" ? (
            <BrandsRow brands={(items as unknown as HomeBrand[]).map((b) => ({ ...b, orders: 0 }))} head={{ title: word("row.brands") }} onBrand={(b) => router.push({ pathname: "/search", params: { q: b.name } })} />
          ) : (
            <Grid
              items={items as HomeProduct[]}
              min={1}
              keyOf={(p) => p.id}
              renderItem={(p) =>
                business ? (
                  <BusinessCardLine kind={kind} product={p} />
                ) : (
                <View>
                  <ProductCard product={p} fill />
                  {kind === "big_packs" && perUnitPrice(p.price, p.unit_label, p.pack_g) ? <Text style={s.line}>{perUnitPrice(p.price, p.unit_label, p.pack_g)}</Text> : null}
                  {kind === "popular" && p.reason ? <Text style={s.line} numberOfLines={1}>{p.reason}</Text> : null}
                </View>
                )
              }
            />
          )}
        </ScrollView>
      )}
      <CartBar />
    </Screen>
  );
}
