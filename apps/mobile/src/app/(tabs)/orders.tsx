import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { LoginPrompt } from "@/components/LoginPrompt";
import { OrderCard } from "@/components/orders/OrderCard";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { b2bApi } from "@/lib/api/b2b";
import { coerceOrderError, ordersApi } from "@/lib/api/orders";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/stores/auth";

export default function OrdersScreen() {
  const userId = useAuth((s) => s.session?.user.id ?? "");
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
    await Promise.allSettled([orders.refetch(), photos.refetch()]);
    setPulling(false);
  };
  const bottomSpace = useCartBarSpace({ inTabs: true });

  if (!userId) {
    return (
      <Screen padded={false}>
        <Typography variant="title" style={styles.title} accessibilityRole="header">Your orders</Typography>
        <LoginPrompt icon="receipt-outline" title="Your orders live here" body="Log in to see your orders, follow a delivery live and get help with an order." reason="Log in to see your orders." />
        <CartBar inTabs />
      </Screen>
    );
  }

  return (
    <Screen padded={false}>
      <View style={styles.titleRow}>
        <Typography variant="title" style={[styles.title, { flex: 1 }]} accessibilityRole="header">Your orders</Typography>
        {orders.data?.length ? (
          <Pressable onPress={() => router.push("/buy-again")} hitSlop={8} style={styles.buyAgain} accessibilityRole="button" accessibilityLabel="Buy again: everything you ordered before">
            <Ionicons name="repeat-outline" size={18} color={colors.primary} />
            <Typography variant="label" weight="semibold" style={{ color: colors.primary }}>Buy again</Typography>
          </Pressable>
        ) : null}
      </View>
      {orders.isLoading ? (
        <ActivityIndicator color={colors.primary} accessibilityLabel="Loading" />
      ) : orders.isError ? (
        <View style={styles.empty}>
          <Typography variant="heading">Could not load your orders</Typography>
          <Typography tone="muted" center>Check your internet connection and try again.</Typography>
          <Button title="Try again" onPress={() => void refresh()} />
        </View>
      ) : (
        <FlatList
          data={orders.data ?? []}
          keyExtractor={(o) => o.id}
          renderItem={({ item }) => <OrderCard order={item} />}
          contentContainerStyle={[styles.list, { paddingBottom: bottomSpace }]}
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={colors.primary} />}
          ListHeaderComponent={
            pending.length ? (
              <View style={styles.photos}>
                {pending.map((p) => (
                  <View key={p.id} style={styles.photo}>
                    <Ionicons name="document-text-outline" size={22} color={colors.primary} />
                    <Typography variant="label" style={{ flex: 1 }}>
                      <Typography variant="label" weight="bold">Photo order</Typography> · we are building your bill ({new Date(p.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}). You will be asked to accept it here.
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
            ) : undefined
          }
          ListEmptyComponent={
            pending.length ? undefined : (
              <View style={styles.empty}>
                <Ionicons name="receipt-outline" size={56} color={colors.primaryLight} />
                <Typography variant="heading">No orders yet</Typography>
                <Typography tone="muted" center>Your orders and their live status will show up here.</Typography>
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

const styles = StyleSheet.create({
  title: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm },
  titleRow: { flexDirection: "row", alignItems: "center" },
  buyAgain: { flexDirection: "row", alignItems: "center", gap: spacing.xs, marginRight: spacing.lg, marginTop: spacing.sm, minHeight: 44 },
  list: { padding: spacing.lg },
  photos: { gap: spacing.sm, marginBottom: spacing.md },
  photo: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderStyle: "dashed", borderColor: colors.primary, backgroundColor: colors.primaryTint },
  empty: { alignItems: "center", gap: spacing.md, marginTop: spacing.xxxl, padding: spacing.lg },
});
