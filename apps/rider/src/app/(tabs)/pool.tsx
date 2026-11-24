import Ionicons from "@expo/vector-icons/Ionicons";
import { formatDistance, formatSlot, type PoolOrder } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from "react-native";

import { LoadError } from "@/components/LoadError";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { riderApi, riderAppApi } from "@/lib/api";
import { STORE_KIND_LABEL } from "@/lib/orders";
import { usePullRefresh } from "@/lib/pull";
import { queryKeys } from "@/lib/query";
import { tapError } from "@/lib/taps";
import { useRider } from "@/stores/rider";
import { formatInr } from "@ration/shared";

/**
 * Ready orders nobody has, from stores near the rider (the distance is a setting, 2 km to start),
 * and how many more are farther away. No customer details here: the store, the distance, the
 * drop's pincode, the items and the cash. Taking one needs the rider online and near its store.
 */
export default function PoolScreen() {
  const qc = useQueryClient();
  const online = useRider((s) => s.online);
  const pool = useQuery({ queryKey: queryKeys.pool, queryFn: riderAppApi.rider.pool, refetchInterval: 15_000 });
  const pull = usePullRefresh(pool.refetch);
  const [error, setError] = useState<string | null>(null);
  const claim = useMutation({
    mutationFn: (id: string) => riderApi.claim(id),
    onMutate: () => setError(null),
    onSuccess: (_d, id) => {
      void qc.invalidateQueries({ queryKey: queryKeys.pool });
      void qc.invalidateQueries({ queryKey: queryKeys.active });
      // Straight to the order: the next step is heading to the store.
      router.push({ pathname: "/order/[id]", params: { id } });
    },
    onError: (e) => {
      setError(tapError(e));
      void qc.invalidateQueries({ queryKey: queryKeys.pool });
    },
  });
  const p = pool.data;
  const radius = formatDistance(p?.radius_m ?? 2000);
  return (
    <Screen padded={false}>
      <Typography variant="title" style={styles.title} accessibilityRole="header">Available for pickup</Typography>
      {!online ? <Typography variant="caption" tone="muted" style={styles.hint}>Go online on the Deliveries tab to accept orders.</Typography> : null}
      {p && !p.shop_rider ? (
        <Typography variant="caption" tone="muted" style={styles.hint}>
          {p.has_position ? `Orders from stores within ${radius} of you.` : "Your position is not coming through: orders near you show once it does."}
        </Typography>
      ) : null}
      {error ? <Typography variant="label" tone="danger" style={styles.hint} accessibilityLiveRegion="polite">{error}</Typography> : null}
      {pool.isLoading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} accessibilityLabel="Loading" />
      ) : pool.isError && !p ? (
        <LoadError what="the orders waiting for pickup" onRetry={pull.onRefresh} />
      ) : (
        <FlatList
          data={p?.orders ?? []}
          keyExtractor={(o) => o.id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          refreshControl={<RefreshControl refreshing={pull.pulling} onRefresh={pull.onRefresh} tintColor={colors.primary} />}
          renderItem={({ item }) => (
            <PoolTile
              order={item}
              action={
                <Button
                  title="Accept delivery"
                  variant="accent"
                  fullWidth
                  disabled={!online || claim.isPending}
                  loading={claim.isPending && claim.variables === item.id}
                  onPress={() => claim.mutate(item.id)}
                  accessibilityLabel={`Accept delivery for order ${item.order_number}`}
                />
              }
            />
          )}
          ListEmptyComponent={<Typography tone="muted" center style={{ marginTop: spacing.xxl }}>Nothing waiting near you right now. Pull down to check again.</Typography>}
          ListFooterComponent={
            p && p.farther > 0 ? (
              <Typography variant="caption" tone="muted" center style={{ marginTop: spacing.lg }}>
                {p.farther} more {p.farther === 1 ? "order is" : "orders are"} waiting at stores farther than {radius}.
              </Typography>
            ) : undefined
          }
        />
      )}
    </Screen>
  );
}

function PoolTile({ order, action }: { order: PoolOrder; action: React.ReactNode }) {
  const when = order.channel === "two_day" && order.slot_start && order.slot_end ? formatSlot({ slot_start: order.slot_start, slot_end: order.slot_end })
    : order.promised_at ? `by ${new Date(order.promised_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}` : null;
  const money = order.cash_to_collect > 0 ? `Collect ${formatInr(order.cash_to_collect)}` : "Prepaid";
  return (
    <View style={styles.tile} accessible accessibilityLabel={`Order ${order.order_number} at ${order.store.name}, ${formatDistance(order.store_m)} from you. ${money}. ${order.items} items.`}>
      <View style={styles.row}>
        <Typography variant="label" weight="bold">#{order.order_number}</Typography>
        <Typography variant="label" weight="bold" tone={order.cash_to_collect > 0 ? "accent" : "success"} style={{ marginLeft: "auto" }}>{money}</Typography>
      </View>
      <View style={styles.row}>
        <Ionicons name="storefront-outline" size={16} color={colors.textMuted} />
        <Typography variant="caption" tone="muted" style={{ flex: 1 }} numberOfLines={1}>
          {STORE_KIND_LABEL[order.store.kind] ?? "Store"}: {order.store.name}{order.store_m != null ? ` · ${formatDistance(order.store_m)} from you` : ""}
        </Typography>
      </View>
      <View style={styles.row}>
        <Ionicons name="location-outline" size={16} color={colors.textMuted} />
        <Typography variant="caption" tone="muted" style={{ flex: 1 }}>
          Drop {order.drop_m != null ? `${formatDistance(order.drop_m)} from the store` : ""}{order.pincode ? ` · ${order.pincode}` : ""} · {order.items} {order.items === 1 ? "item" : "items"}
          {order.tip > 0 ? ` · tip ${formatInr(order.tip)}` : ""}{when ? ` · ${when}` : ""}
        </Typography>
      </View>
      <View style={{ marginTop: spacing.sm }}>{action}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  hint: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs },
  list: { padding: spacing.lg, paddingBottom: 100 },
  tile: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
