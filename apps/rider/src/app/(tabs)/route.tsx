import Ionicons from "@expo/vector-icons/Ionicons";
import { formatSlot, formatTimeIst, STATUS_LABEL, type MyShift, type Order } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { LoadError } from "@/components/LoadError";
import { Button, Card, Screen, TopBar, TopBarFigure, Typography } from "@/components/ui";
import { riderApi, twoDayApi } from "@/lib/api";
import { MAX_ROUTE_STOPS, googleRouteUrl, nearestNeighbour, openInMaps, openUrl } from "@/lib/maps";
import { amountToCollect, fetchStores, type PickupStore } from "@/lib/orders";
import { usePullRefresh } from "@/lib/pull";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { formatInr } from "@ration/shared";

interface RouteGroup {
  key: string;
  slot: string;
  slotStart: string;
  store: PickupStore | null;
  stops: Order[];
  /** Planned arrival per order (the released 2-day plan). */
  etas: Map<string, string>;
  planned: boolean;
}

/** The released plan's stops for a slot at a godown, in order. */
const planFor = (shifts: MyShift[], storeId: string, slotStart: string | null) =>
  shifts.find((s) => s.store_id === storeId && slotStart && new Date(s.slot_start).getTime() === new Date(slotStart).getTime() && s.plan_status === "released")?.stops ?? null;

/**
 * 2-day orders grouped by slot and godown: in the released plan's order with its arrival times,
 * else (and for orders added after the plan) nearest-neighbour order from the godown.
 */
const buildRoutes = (orders: Order[], stores: PickupStore[], shifts: MyShift[]): RouteGroup[] => {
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
      const plan = planFor(shifts, first.store_id, first.slot_start);
      const seq = new Map((plan ?? []).map((p) => [p.order_id, p.seq]));
      const inPlan = list.filter((o) => seq.has(o.id)).sort((a, b) => (seq.get(a.id) ?? 0) - (seq.get(b.id) ?? 0));
      const rest = list.filter((o) => !seq.has(o.id));
      const after = inPlan.length ? inPlan[inPlan.length - 1].address_snapshot : start;
      return {
        key,
        slot: first.slot_start && first.slot_end ? formatSlot({ slot_start: first.slot_start, slot_end: first.slot_end }) : "No slot",
        // Orders without a slot sort last.
        slotStart: first.slot_start ?? "~",
        store,
        stops: [...inPlan, ...nearestNeighbour(after, rest, (o) => o.address_snapshot)],
        etas: new Map((plan ?? []).map((p) => [p.order_id, p.eta])),
        planned: inPlan.length > 0,
      };
    })
    .sort((x, y) => x.slotStart.localeCompare(y.slotStart) || (x.store?.name ?? "").localeCompare(y.store?.name ?? ""));
};

export default function RouteScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const active = useQuery({ queryKey: queryKeys.active, queryFn: riderApi.myActive, refetchInterval: 20_000 });
  const orders = (active.data ?? []).filter((o) => o.channel === "two_day");
  const storeIds = [...new Set(orders.map((o) => o.store_id))];
  const stores = useQuery({ queryKey: queryKeys.stores(storeIds), queryFn: () => fetchStores(storeIds), enabled: storeIds.length > 0, staleTime: 10 * 60_000 });
  const schedule = useQuery({ queryKey: queryKeys.schedule, queryFn: () => twoDayApi.mySchedule(7), refetchInterval: 60_000 });
  const shifts = schedule.data?.shifts ?? [];
  const routes = buildRoutes(orders, stores.data ?? [], shifts);
  const pull = usePullRefresh(async () => { await Promise.all([active.refetch(), schedule.refetch()]); });

  const stops = routes.reduce((n, g) => n + g.stops.length, 0);
  return (
    <Screen padded={false} edges={[]}>
      <TopBar
        eyebrow="2-day deliveries"
        title="Route"
        sub="Your shifts, and your stops by slot in driving order from the godown."
        right={active.isSuccess ? <TopBarFigure value={String(stops)} caption={stops === 1 ? "stop" : "stops"} /> : null}
      />
      <ScrollView contentContainerStyle={s.list} refreshControl={<RefreshControl refreshing={pull.pulling} onRefresh={pull.onRefresh} tintColor={c.primaryInk} />}>
        {active.isLoading ? <ActivityIndicator color={c.primaryInk} size="large" style={s.loading} accessibilityLabel="Loading" /> : null}
        {active.isError && !active.data ? <LoadError what="your route" onRetry={pull.onRefresh} /> : null}
        {shifts.length ? (
          <Card eyebrow="Your shifts">
            {shifts.map((sh, i) => (
              <View key={`${sh.store_id}|${sh.slot_start}`} style={[s.shift, i > 0 && s.line]}>
                <Typography variant="label" weight="heavy">{formatSlot(sh)}</Typography>
                <Typography variant="caption" tone="muted">
                  {sh.store_name} · pick up at {formatTimeIst(sh.pickup_at)} ·{" "}
                  {sh.plan_status === "released" ? `${sh.stops?.length ?? 0} ${sh.stops?.length === 1 ? "stop" : "stops"}${sh.stops?.length ? `, first at ${formatTimeIst(sh.stops[0].eta)}` : ""}` : "stops come the evening before"}
                </Typography>
              </View>
            ))}
          </Card>
        ) : null}
        {routes.map((g) => {
          const url = googleRouteUrl(g.store, g.stops.map((o) => o.address_snapshot));
          const collect = g.stops.reduce((n, o) => n + amountToCollect(o), 0);
          return (
            <Card key={g.key} eyebrow={g.store ? `From ${g.store.name}` : "Slot"}>
              <Typography variant="heading" accessibilityRole="header">{g.slot}</Typography>
              <Typography variant="caption" tone="muted">
                {g.stops.length} {g.stops.length === 1 ? "stop" : "stops"}{collect > 0 ? ` · collect ${formatInr(collect)} in all` : ""}{g.planned ? " · planned order and times" : ""}
              </Typography>
              {url ? <Button title="Open whole route in Google Maps" size="lg" fullWidth left={<Ionicons name="navigate" size={18} color={c.onPrimary} />} onPress={() => openUrl(url)} style={s.whole} /> : null}
              {g.stops.length > MAX_ROUTE_STOPS ? <Typography variant="caption" tone="muted" center>Google Maps shows the first {MAX_ROUTE_STOPS} stops. Open the rest from the list.</Typography> : null}
              {g.stops.map((o, i) => {
                const a = o.address_snapshot;
                const due = amountToCollect(o);
                return (
                  <View key={o.id} style={[s.stop, s.line]}>
                    <View style={s.stopNo}><Typography variant="label" weight="black" tone="onPrimary">{i + 1}</Typography></View>
                    <View style={s.stopBody}>
                      <View style={s.row}>
                        <Typography variant="label" weight="heavy" numberOfLines={1} style={s.flex}>{a.recipient_name || "Customer"}</Typography>
                        <Typography variant="label" weight="heavy" tone={due > 0 ? "gold" : "mint"}>{due > 0 ? `Collect ${formatInr(due)}` : "Prepaid"}</Typography>
                      </View>
                      <Typography variant="caption" tone="muted" numberOfLines={2}>{[a.line1, a.line2, a.landmark, a.pincode].filter(Boolean).join(", ")}</Typography>
                      <Typography variant="caption" tone="muted">#{o.order_number} · {STATUS_LABEL[o.status]}{g.etas.get(o.id) ? ` · arrive about ${formatTimeIst(g.etas.get(o.id)!)}` : ""}</Typography>
                      <View style={[s.row, s.actions]}>
                        <Button title="Navigate" size="sm" variant="secondary" left={<Ionicons name="navigate" size={16} color={c.primaryInk} />} onPress={() => openInMaps(a, a.recipient_name || "Customer")} accessibilityLabel={`Directions to stop ${i + 1}, ${a.recipient_name || "customer"}`} style={s.flex} />
                        <Button title="Open order" size="sm" variant="outline" onPress={() => router.push({ pathname: "/order/[id]", params: { id: o.id } })} accessibilityLabel={`Open order ${o.order_number}`} style={s.flex} />
                      </View>
                    </View>
                  </View>
                );
              })}
            </Card>
          );
        })}
        {active.isSuccess && routes.length === 0 ? (
          <Card style={s.empty}>
            <Ionicons name="map-outline" size={32} color={c.muted} />
            <Typography tone="muted" center>No 2-day deliveries assigned to you. Your stops come when the plan is released, the evening before each shift.</Typography>
          </Card>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    list: { padding: t.space.md, paddingBottom: 100, gap: t.space.md },
    loading: { marginTop: t.space.xxl },
    shift: { paddingVertical: t.space.xs, gap: 2 },
    line: { borderTopWidth: 1, borderTopColor: c.lineSoft },
    whole: { marginVertical: t.space.sm },
    stop: { flexDirection: "row", gap: t.space.md, paddingVertical: t.space.md },
    stopNo: { width: 30, height: 30, borderRadius: 15, backgroundColor: c.primary, alignItems: "center", justifyContent: "center" },
    stopBody: { flex: 1, gap: 2 },
    row: { flexDirection: "row", alignItems: "center", gap: t.space.sm },
    actions: { marginTop: t.space.xs },
    flex: { flex: 1 },
    empty: { alignItems: "center", gap: t.space.sm, padding: t.space.xl },
  }),
);
