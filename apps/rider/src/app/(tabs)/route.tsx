import Ionicons from "@expo/vector-icons/Ionicons";
import { formatSlot, STATUS_LABEL, type Order } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { LoadError } from "@/components/LoadError";

import { Button, Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { riderApi } from "@/lib/api";
import { MAX_ROUTE_STOPS, googleRouteUrl, nearestNeighbour, openInMaps, openUrl } from "@/lib/maps";
import { amountToCollect, fetchStores, type PickupStore } from "@/lib/orders";
import { usePullRefresh } from "@/lib/pull";
import { queryKeys } from "@/lib/query";
import { formatInr } from "@ration/shared";

interface RouteGroup {
  key: string;
  slot: string;
  slotStart: string;
  store: PickupStore | null;
  stops: Order[];
}

/** 2-day orders grouped by slot and godown, each group in nearest-neighbour order from the godown. */
const buildRoutes = (orders: Order[], stores: PickupStore[]): RouteGroup[] => {
  const groups = new Map<string, Order[]>();
  for (const o of orders) {
    const key = `${o.slot_start ?? ""}|${o.slot_end ?? ""}|${o.store_id}`;
    groups.set(key, [...(groups.get(key) ?? []), o]);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const first = list[0];
      const store = stores.find((s) => s.id === first.store_id) ?? null;
      const start = store ?? first.address_snapshot;
      return {
        key,
        slot: first.slot_start && first.slot_end ? formatSlot({ slot_start: first.slot_start, slot_end: first.slot_end }) : "No slot",
        // Orders without a slot sort last.
        slotStart: first.slot_start ?? "~",
        store,
        stops: nearestNeighbour(start, list, (o) => o.address_snapshot),
      };
    })
    .sort((x, y) => x.slotStart.localeCompare(y.slotStart) || (x.store?.name ?? "").localeCompare(y.store?.name ?? ""));
};

export default function RouteScreen() {
  const active = useQuery({ queryKey: queryKeys.active, queryFn: riderApi.myActive, refetchInterval: 20_000 });
  const orders = (active.data ?? []).filter((o) => o.channel === "two_day");
  const storeIds = [...new Set(orders.map((o) => o.store_id))];
  const stores = useQuery({ queryKey: queryKeys.stores(storeIds), queryFn: () => fetchStores(storeIds), enabled: storeIds.length > 0, staleTime: 10 * 60_000 });
  const routes = buildRoutes(orders, stores.data ?? []);
  const pull = usePullRefresh(active.refetch);

  return (
    <Screen padded={false}>
      <Typography variant="title" style={styles.title} accessibilityRole="header">Route</Typography>
      <Typography variant="caption" tone="muted" style={styles.hint}>Your 2-day deliveries by slot, in driving order from the godown.</Typography>
      <ScrollView contentContainerStyle={styles.list} refreshControl={<RefreshControl refreshing={pull.pulling} onRefresh={pull.onRefresh} tintColor={colors.primary} />}>
        {active.isLoading ? <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} accessibilityLabel="Loading" /> : null}
        {active.isError && !active.data ? <LoadError what="your route" onRetry={pull.onRefresh} /> : null}
        {routes.map((g) => {
          const url = googleRouteUrl(g.store, g.stops.map((o) => o.address_snapshot));
          const collect = g.stops.reduce((n, o) => n + amountToCollect(o), 0);
          return (
            <View key={g.key} style={styles.group}>
              <Typography variant="heading" accessibilityRole="header">{g.slot}</Typography>
              <Typography variant="caption" tone="muted">
                {g.store ? `From ${g.store.name} · ` : ""}{g.stops.length} {g.stops.length === 1 ? "stop" : "stops"}{collect > 0 ? ` · collect ${formatInr(collect)} in all` : ""}
              </Typography>
              {g.stops.map((o, i) => {
                const a = o.address_snapshot;
                const due = amountToCollect(o);
                return (
                  <View key={o.id} style={styles.stop}>
                    <View style={styles.stopNo}><Typography variant="label" weight="bold" tone="onPrimary">{i + 1}</Typography></View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={styles.row}>
                        <Typography variant="label" weight="semibold" numberOfLines={1} style={{ flex: 1 }}>{a.recipient_name || "Customer"}</Typography>
                        <Typography variant="label" weight="bold" tone={due > 0 ? "accent" : "success"}>{due > 0 ? `Collect ${formatInr(due)}` : "Prepaid"}</Typography>
                      </View>
                      <Typography variant="caption" tone="muted" numberOfLines={2}>{[a.line1, a.line2, a.landmark, a.pincode].filter(Boolean).join(", ")}</Typography>
                      <Typography variant="caption" tone="muted">#{o.order_number} · {STATUS_LABEL[o.status]}</Typography>
                      <View style={[styles.row, { marginTop: spacing.xs }]}>
                        <Button title="Map" size="sm" variant="secondary" left={<Ionicons name="navigate" size={14} color={colors.primary} />} onPress={() => openInMaps(a, a.recipient_name || "Customer")} accessibilityLabel={`Directions to stop ${i + 1}, ${a.recipient_name || "customer"}`} style={{ flex: 1 }} />
                        <Button title="Open order" size="sm" variant="secondary" onPress={() => router.push({ pathname: "/order/[id]", params: { id: o.id } })} accessibilityLabel={`Open order ${o.order_number}`} style={{ flex: 1 }} />
                      </View>
                    </View>
                  </View>
                );
              })}
              {url ? <Button title="Open whole route in Google Maps" variant="primary" fullWidth left={<Ionicons name="map" size={16} color={colors.textOnPrimary} />} onPress={() => openUrl(url)} style={{ marginTop: spacing.sm }} /> : null}
              {g.stops.length > MAX_ROUTE_STOPS ? <Typography variant="caption" tone="muted" center>Google Maps shows the first {MAX_ROUTE_STOPS} stops. Open the rest from the list.</Typography> : null}
            </View>
          );
        })}
        {active.isSuccess && routes.length === 0 ? <Typography tone="muted" center style={{ marginTop: spacing.xxl }}>No 2-day deliveries assigned to you. Staff assign them before each slot.</Typography> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  hint: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs },
  list: { padding: spacing.lg, paddingBottom: 100, gap: spacing.md },
  group: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.xs },
  stop: { flexDirection: "row", gap: spacing.md, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.divider },
  stopNo: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
