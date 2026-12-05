import Ionicons from "@expo/vector-icons/Ionicons";
import { B2B_BUY_AGAIN_TITLE, buyAgainInStock } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { ProductImage } from "@/components/catalog/ProductImage";
import { ProductRow } from "@/components/catalog/ProductRow";
import { ScreenTitle } from "@/components/cook/parts";
import { Button, Screen, Tag } from "@/components/ui";
import { buyAgainApi, type BuyAgainItem } from "@/lib/api/buyAgain";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const history = (i: BuyAgainItem) =>
  `${i.times_ordered === 1 ? "Ordered once" : `Ordered ${i.times_ordered} times`} · last ${i.last_quantity} on ${day(i.last_ordered_at)}`;

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    intro: { fontSize: t.fs(12), lineHeight: t.fs(17), color: c.muted, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
    card: { marginHorizontal: 16, marginTop: 10, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.box, overflow: "hidden" },
    history: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingBottom: 10 },
    historyText: { flex: 1, fontSize: t.fs(11), lineHeight: t.fs(15), color: c.muted },
    row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, opacity: 0.75 },
    name: { fontSize: t.fs(13), lineHeight: t.fs(17), fontWeight: "600", color: c.ink },
    meta: { fontSize: t.fs(11), lineHeight: t.fs(15), color: c.muted },
    head: { fontSize: t.fs(15), fontWeight: "800", color: c.ink, paddingHorizontal: 16, marginTop: 22 },
    empty: { alignItems: "center", gap: 12, marginTop: 48, padding: 16 },
    emptyTitle: { fontSize: t.fs(17), fontWeight: "800", color: c.ink, textAlign: "center" },
    emptyBody: { fontSize: t.fs(13), lineHeight: t.fs(19), color: c.muted, textAlign: "center" },
  }),
);

/** "Buy again": everything the customer ordered before, with today's price here, one tap to add. */
export default function BuyAgainScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const store = useLocation((st) => st.store);
  // b2border (0151): on Business, the business's own Buy again (Business orders only, at this shop).
  const business = useLocation((st) => st.section) === "b2b";
  const items = useQuery({ queryKey: ["buy-again", userId, store?.id ?? "none", business], queryFn: () => buyAgainApi.list(store?.id ?? null, business), enabled: !!userId });
  const bottomSpace = useCartBarSpace();
  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    await items.refetch();
    setPulling(false);
  };
  const all = items.data ?? [];
  const stocked = all.filter(buyAgainInStock);
  const rest = all.filter((i) => !buyAgainInStock(i));
  // In stock first (one tap to add), then the rest under its own heading.
  const rows: ({ kind: "item"; item: BuyAgainItem } | { kind: "head"; text: string })[] = [
    ...stocked.map((item) => ({ kind: "item" as const, item })),
    ...(rest.length && stocked.length ? [{ kind: "head" as const, text: word("buyAgain.notHereRightNow") }] : []),
    ...rest.map((item) => ({ kind: "item" as const, item })),
  ];

  return (
    <Screen padded={false}>
      <ScreenTitle title={word("common.buyAgain")} sub={business ? B2B_BUY_AGAIN_TITLE : word("common.yourRegularsOneTapAway")} />
      {!store ? (
        <View style={s.empty}>
          <Text style={s.emptyBody}>{word("common.setYourDeliveryLocationTo")}</Text>
          <Button title={word("common.setDeliveryLocation")} onPress={() => router.push("/location")} />
        </View>
      ) : items.isLoading ? (
        <ActivityIndicator color={c.primaryInk} style={{ marginTop: 48 }} accessibilityLabel={word("common.loading")} />
      ) : items.isError ? (
        <View style={s.empty}>
          <Text style={s.emptyTitle}>{word("buyAgain.couldnTLoadWhat")}</Text>
          <Text style={s.emptyBody}>{word("common.checkYourInternetConnection")}</Text>
          <Button title={word("common.tryAgain")} onPress={() => void items.refetch()} />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r, i) => (r.kind === "item" ? r.item.product_id : `head-${i}`)}
          contentContainerStyle={{ paddingBottom: bottomSpace }}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={c.primaryInk} />}
          ListHeaderComponent={
            all.length ? (
              <Text style={s.intro}>
                {stocked.length
                  ? word("buyAgain.ofYourRegularsIn", { stocked: stocked.length, value: stocked.length === 1 ? word("common.is") : word("common.are"), name: store.name })
                  : word("buyAgain.noneOfYourRegulars", { name: store.name })}
              </Text>
            ) : undefined
          }
          renderItem={({ item: r }) => {
            if (r.kind === "head") return <Text style={s.head} accessibilityRole="header">{r.text}</Text>;
            const item = r.item;
            return item.product && buyAgainInStock(item) ? (
              <View style={s.card}>
                <ProductRow product={item.product} />
                <View style={s.history}>
                  {item.times_ordered > 1 ? <Tag label={word("common.yourRegular")} tone="mint" /> : null}
                  <Text style={s.historyText}>{history(item)}</Text>
                </View>
              </View>
            ) : (
              <View style={[s.card, s.row]} accessible accessibilityLabel={word("buyAgain.notAvailableHereNow", { name: item.name, unit_label: item.unit_label, item: history(item) })}>
                <ProductImage uri={item.image} size={56} outOfStock={!!item.product} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.name} numberOfLines={2}>{item.name}</Text>
                  <Text style={s.meta}>{item.unit_label} · {item.product ? word("buyAgain.outOfStockRight") : word("buyAgain.notSoldHereNow")}</Text>
                  <Text style={s.meta}>{history(item)}</Text>
                </View>
              </View>
            );
          }}
          ListEmptyComponent={
            <View style={s.empty}>
              <Ionicons name="repeat-outline" size={56} color={c.mintInk} />
              <Text style={s.emptyTitle}>{word("common.nothingToBuyAgain")}</Text>
              <Text style={s.emptyBody}>{word("common.afterYourFirstOrder")}</Text>
              <Button title={word("common.startShopping")} onPress={() => router.navigate("/(tabs)")} />
            </View>
          }
        />
      )}
      <CartBar />
    </Screen>
  );
}
