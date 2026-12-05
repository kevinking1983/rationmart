import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { LoginPrompt } from "@/components/LoginPrompt";
import { BuyAgainRail } from "@/components/orders/BuyAgainRail";
import { OrderCard } from "@/components/orders/OrderCard";
import { Button, Screen, SectionHead, Typography } from "@/components/ui";
import { b2bApi } from "@/lib/api/b2b";
import { coerceOrderError, ordersApi } from "@/lib/api/orders";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

/**
 * The "Order again" tab: Buy again first (the customer's regulars, one tap each), photo orders
 * waiting for their bill, then every order with its status and "Order again" on finished ones.
 */
export default function OrdersScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const qc = useQueryClient();
  const orders = useQuery({ queryKey: queryKeys.orders(userId), queryFn: ordersApi.list, enabled: !!userId });
  // Photo orders waiting for their bill (once billed, the bill is an order below).
  const photos = useQuery({ queryKey: queryKeys.photoRequests(userId), queryFn: b2bApi.myPhotoRequests, enabled: !!userId, refetchInterval: 30_000 });
  const pending = (photos.data ?? []).filter((p) => p.status === "pending");
  const cancelPhoto = useMutation({
    mutationFn: b2bApi.cancelPhotoRequest,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.photoRequests(userId) }),
    onError: (e) => Alert.alert(word("orders.couldNotWithdraw"), coerceOrderError(e)),
  });
  // Only the pull gesture shows the spinner (background refetches stay silent).
  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    await Promise.allSettled([orders.refetch(), photos.refetch(), qc.invalidateQueries({ queryKey: ["buy-again", userId] })]);
    setPulling(false);
  };
  const bottomSpace = useCartBarSpace({ inTabs: true });

  if (!userId) {
    return (
      <Screen padded={false}>
        <Typography variant="title" style={s.title} accessibilityRole="header">{word("common.orderAgain")}</Typography>
        <LoginPrompt icon="receipt-outline" title={word("orders.yourOrdersLiveHere")} body={word("orders.logInToSee")} reason={word("orders.logInToSeeYour")} />
        <CartBar inTabs />
      </Screen>
    );
  }

  const list = orders.data ?? [];
  return (
    <Screen padded={false}>
      <Typography variant="title" style={s.title} accessibilityRole="header">{word("common.orderAgain")}</Typography>
      {orders.isLoading ? (
        <ActivityIndicator color={c.primaryInk} style={{ marginTop: 24 }} accessibilityLabel={word("common.loading")} />
      ) : orders.isError ? (
        <View style={s.empty}>
          <Typography variant="heading">{word("orders.couldNotLoadYour")}</Typography>
          <Typography tone="muted" center>{word("common.checkYourInternetConnection")}</Typography>
          <Button title={word("common.tryAgain")} onPress={() => void refresh()} />
        </View>
      ) : (
        <FlatList
          data={list}
          keyExtractor={(o) => o.id}
          renderItem={({ item }) => <View style={s.item}><OrderCard order={item} /></View>}
          contentContainerStyle={{ paddingBottom: bottomSpace }}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={c.primaryInk} colors={[c.primary]} />}
          ListHeaderComponent={
            <View>
              <BuyAgainRail />
              {pending.length ? (
                <View style={s.photos}>
                  {pending.map((p) => (
                    <View key={p.id} style={s.photo}>
                      <Ionicons name="document-text-outline" size={22} color={c.primaryInk} />
                      <Typography variant="label" style={{ flex: 1 }}>
                        <Typography variant="label" weight="heavy">{word("common.photoOrder")}</Typography>{word("common.weAreBuildingYour")}{new Date(p.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}{word("common.youWillBeAsked")}
                      </Typography>
                      <Pressable
                        hitSlop={12}
                        accessibilityRole="button"
                        accessibilityLabel={word("orders.withdrawThisPhotoRequest")}
                        disabled={cancelPhoto.isPending}
                        onPress={() =>
                          Alert.alert(word("orders.withdrawThisPhotoRequest2"), word("orders.theShopHasNot"), [
                            { text: word("common.keepIt"), style: "cancel" },
                            { text: word("common.withdraw"), style: "destructive", onPress: () => cancelPhoto.mutate(p.id) },
                          ])
                        }
                      >
                        <Typography variant="label" tone="danger" weight="semibold">{word("common.withdraw")}</Typography>
                      </Pressable>
                    </View>
                  ))}
                </View>
              ) : null}
              {list.length ? <SectionHead title={word("common.yourOrders")} subtitle={word("orders.followOneOrOrder")} /> : null}
            </View>
          }
          ListEmptyComponent={
            pending.length ? undefined : (
              <View style={s.empty}>
                <Ionicons name="receipt-outline" size={56} color={c.mintInk} />
                <Typography variant="heading">{word("common.noOrdersYet")}</Typography>
                <Typography tone="muted" center>{word("orders.yourOrdersAndTheir")}</Typography>
                <Button title={word("common.startShopping")} onPress={() => router.navigate("/(tabs)")} />
              </View>
            )
          }
        />
      )}
      <CartBar inTabs />
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    title: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
    item: { paddingHorizontal: 12 },
    photos: { gap: 8, marginTop: 16, paddingHorizontal: 12 },
    photo: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: t.radius.tile, borderWidth: 1, borderStyle: "dashed", borderColor: c.primaryInk, backgroundColor: c.mint },
    empty: { alignItems: "center", gap: 12, marginTop: 32, padding: 16 },
  }),
);
