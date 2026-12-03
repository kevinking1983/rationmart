import { areaTitle, findPlace, kitchenGroups, orderItems, perUnitPrice, type Combo, type HomeBrand, type HomeProduct } from "@ration/api";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { ProductCard } from "@/components/catalog/ProductCard";
import { ScreenTitle } from "@/components/cook/parts";
import { Combos } from "@/components/home/Combos";
import { useHomeBoth } from "@/components/home/next/data";
import { BrandsRow } from "@/components/home/ShopRows";
import { Button, Grid, Screen } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";
import { useLocation } from "@/stores/location";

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
 */
export default function HomeRowScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const { kind, group } = useLocalSearchParams<{ kind: string; group?: string }>();
  const { store, personal } = useHomeBoth();
  const area = useLocation((st) => (st.location && !st.location.addressLabel ? (st.location.label.split(",")[0]?.trim() ?? null) : null));
  const bottomSpace = useCartBarSpace();
  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    await Promise.allSettled([store.refetch(), personal.refetch()]);
    setPulling(false);
  };

  const mine = findPlace(kind, personal.data);
  const theirs = findPlace(kind, store.data);
  const place = mine ?? (theirs ? { ...theirs, items: orderItems(theirs.items, personal.data?.order?.[kind]) } : null);
  const groups = kind === "kitchen" && place && store.data ? kitchenGroups(place.items as HomeProduct[], store.data.categories) : [];
  const items = group ? (groups.find((g) => g.label === group)?.items ?? []) : (place?.items ?? []);
  const title = group ?? (kind === "popular" ? areaTitle(place?.title, area) : (place?.title ?? "Home"));

  return (
    <Screen padded={false}>
      <ScreenTitle title={title.replace(/\.$/, "")} sub={place?.subtitle ?? undefined} />
      {store.isLoading ? (
        <ActivityIndicator color={c.primaryInk} style={{ marginTop: 48 }} accessibilityLabel="Loading" />
      ) : !place || !items.length ? (
        <View style={s.empty}>
          <Text style={s.emptyBody}>Nothing here right now. The shelves change through the day.</Text>
          <Button title="Back to Home" onPress={() => router.navigate("/(tabs)")} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace }} refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={c.primaryInk} />}>
          {kind === "combos" ? (
            <Combos combos={items as unknown as Combo[]} />
          ) : kind === "brands" ? (
            <BrandsRow brands={(items as unknown as HomeBrand[]).map((b) => ({ ...b, orders: 0 }))} head={{ title: "Brands" }} onBrand={(b) => router.push({ pathname: "/search", params: { q: b.name } })} />
          ) : (
            <Grid
              items={items as HomeProduct[]}
              min={1}
              keyOf={(p) => p.id}
              renderItem={(p) => (
                <View>
                  <ProductCard product={p} fill />
                  {kind === "big_packs" && perUnitPrice(p.price, p.unit_label, p.pack_g) ? <Text style={s.line}>{perUnitPrice(p.price, p.unit_label, p.pack_g)}</Text> : null}
                  {kind === "popular" && p.reason ? <Text style={s.line} numberOfLines={1}>{p.reason}</Text> : null}
                </View>
              )}
            />
          )}
        </ScrollView>
      )}
      <CartBar />
    </Screen>
  );
}
