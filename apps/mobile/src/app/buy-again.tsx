import Ionicons from "@expo/vector-icons/Ionicons";
import { buyAgainInStock } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { ProductImage } from "@/components/catalog/ProductImage";
import { ProductRow } from "@/components/catalog/ProductRow";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, spacing } from "@/constants/theme";
import { buyAgainApi, type BuyAgainItem } from "@/lib/api/buyAgain";
import { goBack } from "@/lib/nav";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const history = (i: BuyAgainItem) =>
  `${i.times_ordered === 1 ? "Ordered once" : `Ordered ${i.times_ordered} times`} · last ${i.last_quantity} on ${day(i.last_ordered_at)}`;

/** "Buy again": everything the customer ordered before, with today's price here, one tap to add. */
export default function BuyAgainScreen() {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const store = useLocation((s) => s.store);
  const items = useQuery({ queryKey: ["buy-again", userId, store?.id ?? "none"], queryFn: () => buyAgainApi.list(store?.id ?? null), enabled: !!userId });
  const bottomSpace = useCartBarSpace();
  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    await items.refetch();
    setPulling(false);
  };
  const stocked = (items.data ?? []).filter(buyAgainInStock).length;

  return (
    <Screen padded={false} edges={["top"]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} style={styles.back} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <Typography variant="heading" accessibilityRole="header">Buy again</Typography>
      </View>
      {!store ? (
        <View style={styles.empty}>
          <Typography tone="muted" center>Set your delivery location to see today&apos;s prices for what you ordered before.</Typography>
          <Button title="Set delivery location" onPress={() => router.push("/location")} />
        </View>
      ) : items.isLoading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxxl }} accessibilityLabel="Loading" />
      ) : items.isError ? (
        <View style={styles.empty}>
          <Typography variant="heading" center>Could not load what you ordered before</Typography>
          <Typography tone="muted" center>Check your internet connection and try again.</Typography>
          <Button title="Try again" onPress={() => void items.refetch()} />
        </View>
      ) : (
        <FlatList
          data={items.data ?? []}
          keyExtractor={(i) => i.product_id}
          contentContainerStyle={{ paddingBottom: bottomSpace }}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={colors.primary} />}
          ListHeaderComponent={
            items.data?.length ? (
              <Typography variant="caption" tone="muted" style={styles.intro}>
                {stocked
                  ? `Everything you ordered before. ${stocked} ${stocked === 1 ? "is" : "are"} in stock at ${store.name} now: tap Add.`
                  : `Everything you ordered before. None of it is in stock at ${store.name} right now.`}
              </Typography>
            ) : undefined
          }
          renderItem={({ item }) =>
            item.product && buyAgainInStock(item) ? (
              <View>
                <ProductRow product={item.product} />
                <Typography variant="caption" tone="muted" style={styles.history}>{history(item)}</Typography>
              </View>
            ) : (
              <View style={styles.row} accessible accessibilityLabel={`${item.name}, ${item.unit_label}, not available here now. ${history(item)}`}>
                <ProductImage uri={item.image} size={56} outOfStock={!!item.product} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Typography variant="label" numberOfLines={2}>{item.name}</Typography>
                  <Typography variant="caption" tone="muted">{item.unit_label} · {item.product ? "out of stock right now" : "not sold here now"}</Typography>
                  <Typography variant="caption" tone="muted">{history(item)}</Typography>
                </View>
              </View>
            )
          }
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="repeat-outline" size={56} color={colors.primaryLight} />
              <Typography variant="heading" center>Nothing to buy again yet</Typography>
              <Typography tone="muted" center>After your first order, everything you bought shows here, ready to add again.</Typography>
              <Button title="Start shopping" onPress={() => router.navigate("/(tabs)")} />
            </View>
          }
        />
      )}
      <CartBar />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  intro: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  history: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, marginTop: -spacing.sm, backgroundColor: colors.surface },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, opacity: 0.7 },
  sep: { height: 1, backgroundColor: colors.divider },
  empty: { alignItems: "center", gap: spacing.md, marginTop: spacing.xxxl, padding: spacing.lg },
});
