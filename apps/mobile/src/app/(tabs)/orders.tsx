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
    onError: (e) => Alert.alert("Could not withdraw", coerceOrderError(e)),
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
        <Typography variant="title" style={s.title} accessibilityRole="header">Order again</Typography>
        <LoginPrompt icon="receipt-outline" title="Your orders live here" body="Log in to see your orders, buy your regulars again in one tap and follow a delivery live." reason="Log in to see your orders." />
        <CartBar inTabs />
      </Screen>
    );
  }

  const list = orders.data ?? [];
  return (
    <Screen padded={false}>
      <Typography variant="title" style={s.title} accessibilityRole="header">Order again</Typography>
      {orders.isLoading ? (
        <ActivityIndicator color={c.primaryInk} style={{ marginTop: 24 }} accessibilityLabel="Loading" />
      ) : orders.isError ? (
        <View style={s.empty}>
          <Typography variant="heading">Could not load your orders</Typography>
          <Typography tone="muted" center>Check your internet connection and try again.</Typography>
          <Button title="Try again" onPress={() => void refresh()} />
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
                        <Typography variant="label" weight="heavy">Photo order</Typography> · we are building your bill ({new Date(p.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}). You will be asked to accept it here.
                      </Typography>
                      <Pressable
                        hitSlop={12}
                        accessibilityRole="button"
                        accessibilityLabel="Withdraw this photo request"
                        disabled={cancelPhoto.isPending}
                        onPress={() =>
                          Alert.alert("Withdraw this photo request?", "The shop has not made a bill from it yet, so nothing was ordered.", [
                            { text: "Keep it", style: "cancel" },
                            { text: "Withdraw", style: "destructive", onPress: () => cancelPhoto.mutate(p.id) },
                          ])
                        }
                      >
                        <Typography variant="label" tone="danger" weight="semibold">Withdraw</Typography>
                      </Pressable>
                    </View>
                  ))}
                </View>
              ) : null}
              {list.length ? <SectionHead title="Your orders" subtitle="Follow one, or order it again" /> : null}
            </View>
          }
          ListEmptyComponent={
            pending.length ? undefined : (
              <View style={s.empty}>
                <Ionicons name="receipt-outline" size={56} color={c.mintInk} />
                <Typography variant="heading">No orders yet</Typography>
                <Typography tone="muted" center>Your orders and their live status will show up here, ready to order again in one tap.</Typography>
                <Button title="Start shopping" onPress={() => router.navigate("/(tabs)")} />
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
