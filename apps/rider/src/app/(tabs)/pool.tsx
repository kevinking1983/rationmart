import Ionicons from "@expo/vector-icons/Ionicons";
import { formatDistance, formatSlot, type PoolOrder } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from "react-native";

import { PausedNotice, useRiderCash } from "@/components/CashCard";
import { LoadError } from "@/components/LoadError";
import { Button, Card, Screen, TopBar, TopBarFigure, Typography } from "@/components/ui";
import { riderApi, riderAppApi } from "@/lib/api";
import { STORE_KIND_LABEL } from "@/lib/orders";
import { usePullRefresh } from "@/lib/pull";
import { queryKeys } from "@/lib/query";
import { tapError } from "@/lib/taps";
import { makeStyles, useTheme } from "@/lib/theme";
import { useRider } from "@/stores/rider";
import { formatInr } from "@ration/shared";

/**
 * Ready orders nobody has, from stores near the rider (the distance is a setting, 2 km to start),
 * and how many more are farther away. No customer details here: the store, the distance, the
 * drop's pincode, the items and the cash. Taking one needs the rider online and near its store.
 */
export default function PoolScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const online = useRider((s) => s.online);
  const pool = useQuery({ queryKey: queryKeys.pool, queryFn: riderAppApi.rider.pool, refetchInterval: 15_000 });
  const pull = usePullRefresh(pool.refetch);
  // cash build (0171): a rider paused by an admin sees why the list is empty.
  const paused = useRiderCash().data;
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
  const waiting = p?.orders.length ?? 0;
  // Why the list is what it is: offline, the distance, or no position yet.
  const why = !online ? "Go online on the Deliveries tab to accept orders."
    : p && !p.shop_rider ? (p.has_position ? `Orders from stores within ${radius} of you.` : "Your position is not coming through: orders near you show once it does.")
    : null;
  return (
    <Screen padded={false} edges={[]}>
      <TopBar
        eyebrow="Ready orders nobody has yet"
        title="Available for pickup"
        sub={why}
        right={p ? <TopBarFigure value={String(waiting)} caption={waiting === 1 ? "order waiting" : "orders waiting"} /> : null}
      />
      {paused?.paused ? <View style={s.error}><PausedNotice paused={paused.paused} held={paused.held} limit={paused.limit} /></View> : null}
      {error ? <Card tone="danger" style={s.error} accessibilityLiveRegion="polite"><Typography variant="label" weight="bold" tone="danger">{error}</Typography></Card> : null}
      {pool.isLoading ? (
        <ActivityIndicator color={c.primaryInk} size="large" style={s.loading} accessibilityLabel="Loading" />
      ) : pool.isError && !p ? (
        <LoadError what="the orders waiting for pickup" onRetry={pull.onRefresh} />
      ) : (
        <FlatList
          data={p?.orders ?? []}
          keyExtractor={(o) => o.id}
          contentContainerStyle={s.list}
          ItemSeparatorComponent={() => <View style={s.gap} />}
          refreshControl={<RefreshControl refreshing={pull.pulling} onRefresh={pull.onRefresh} tintColor={c.primaryInk} />}
          renderItem={({ item }) => (
            <PoolTile
              order={item}
              action={
                <Button
                  title="Accept delivery"
                  size="lg"
                  fullWidth
                  disabled={!online || claim.isPending}
                  loading={claim.isPending && claim.variables === item.id}
                  onPress={() => claim.mutate(item.id)}
                  accessibilityLabel={`Accept delivery for order ${item.order_number}`}
                />
              }
            />
          )}
          ListEmptyComponent={
            <Card style={s.empty}>
              <Ionicons name="layers-outline" size={32} color={c.muted} />
              <Typography tone="muted" center>Nothing waiting near you right now. Pull down to check again.</Typography>
            </Card>
          }
          ListFooterComponent={
            p && p.farther > 0 ? (
              <Typography variant="caption" tone="muted" center style={s.footer}>
                {p.farther} more {p.farther === 1 ? "order is" : "orders are"} waiting at stores farther than {radius}.
              </Typography>
            ) : undefined
          }
        />
      )}
    </Screen>
  );
}

const formatKg = (kg: number) => `${Number(kg) < 10 ? Number(kg).toFixed(1) : Math.round(Number(kg))} kg`;

function PoolTile({ order, action }: { order: PoolOrder; action: React.ReactNode }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const when = order.channel === "two_day" && order.slot_start && order.slot_end ? formatSlot({ slot_start: order.slot_start, slot_end: order.slot_end })
    : order.promised_at ? `by ${new Date(order.promised_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}` : null;
  const money = order.cash_to_collect > 0 ? `Collect ${formatInr(order.cash_to_collect)}` : "Prepaid";
  const heavy = order.heavy ? " Heavy order." : "";
  return (
    <Card style={s.tile}>
      <View accessible accessibilityLabel={`Order ${order.order_number} at ${order.store.name}, ${formatDistance(order.store_m)} from you. ${money}. ${order.items} items.${heavy}`} style={s.tileBody}>
        <View style={s.row}>
          <Typography variant="eyebrow" style={s.flex}>{`Pick up from · ${STORE_KIND_LABEL[order.store.kind] ?? "Store"}`.toUpperCase()}</Typography>
          {order.store_m != null ? <Typography variant="label" weight="black">{formatDistance(order.store_m)}</Typography> : null}
        </View>
        <Typography variant="heading" numberOfLines={1}>{order.store.name}</Typography>
        <View style={s.row}>
          <Ionicons name="location-outline" size={18} color={c.muted} />
          <Typography variant="label" tone="muted" style={s.flex}>
            Drop {order.drop_m != null ? `${formatDistance(order.drop_m)} from the store` : ""}{order.pincode ? ` · ${order.pincode}` : ""}{when ? ` · ${when}` : ""}
          </Typography>
        </View>
        {/* leftovers build (0185): the weight, and heavy orders marked (an auto or a van takes them first). */}
        {order.kg > 0 ? (
          <View style={s.row}>
            <Ionicons name="barbell-outline" size={18} color={order.heavy ? c.goldInk : c.muted} />
            <Typography variant="label" weight={order.heavy ? "bold" : undefined} tone={order.heavy ? "gold" : "muted"} style={s.flex}>
              {`${order.about ? "About " : ""}${formatKg(order.kg)}${order.heavy ? " · heavy order: for an auto or a van first" : ""}`}
            </Typography>
          </View>
        ) : null}
        <View style={s.row}>
          <Typography variant="label" weight="bold" style={s.flex}>#{order.order_number} · {order.items} {order.items === 1 ? "item" : "items"}{order.tip > 0 ? ` · tip ${formatInr(order.tip)}` : ""}</Typography>
          <Typography variant="label" weight="heavy" tone={order.cash_to_collect > 0 ? "gold" : "mint"}>{money}</Typography>
        </View>
      </View>
      {action}
    </Card>
  );
}

const useStyles = makeStyles((_c, t) =>
  StyleSheet.create({
    error: { margin: t.space.md, marginBottom: 0 },
    loading: { marginTop: t.space.xxl },
    list: { padding: t.space.md, paddingBottom: 100, flexGrow: 1 },
    gap: { height: t.space.md },
    empty: { alignItems: "center", gap: t.space.sm, padding: t.space.xl },
    footer: { marginTop: t.space.lg },
    tile: { gap: t.space.sm },
    tileBody: { gap: t.space.xs },
    row: { flexDirection: "row", alignItems: "center", gap: t.space.sm },
    flex: { flex: 1 },
  }),
);
