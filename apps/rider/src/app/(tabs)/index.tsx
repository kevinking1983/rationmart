import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { router } from "expo-router";
import { ActivityIndicator, Alert, Linking, RefreshControl, ScrollView, StyleSheet, Switch, View } from "react-native";

import { OrderTile } from "@/components/OrderTile";
import { MorningRoundsCard } from "@/components/MorningRoundsCard";
import { PhoneChecks } from "@/components/PhoneChecks";
import { TodayCard } from "@/components/TodayCard";
import { CashCard } from "@/components/CashCard";
import { Button, Card, Screen, TopBar, Typography } from "@/components/ui";
import { riderApi } from "@/lib/api";
import { hasLocationConsent } from "@/lib/location";
import { queryKeys } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useRider } from "@/stores/rider";
import { formatInr } from "@ration/shared";

/** The rider's home: online or offline (top bar), today's numbers, the next stop and the deliveries in hand. */
export default function DeliveriesScreen() {
  const st = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const profile = useAuth((s) => s.profile);
  const { online, busy, error, problem, foregroundOnly, setOnline, hydrate } = useRider();
  const summary = useQuery({ queryKey: queryKeys.summary, queryFn: riderApi.summary, refetchInterval: 60_000 });
  const active = useQuery({ queryKey: queryKeys.active, queryFn: riderApi.myActive, refetchInterval: 20_000 });

  useEffect(() => {
    if (summary.data) hydrate(summary.data.is_online);
  }, [summary.data, hydrate]);

  useEffect(() => {
    const ch = supabase
      .channel("rider-orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => {
        void qc.invalidateQueries({ queryKey: queryKeys.active });
        void qc.invalidateQueries({ queryKey: queryKeys.pool });
        // An open order screen updates too (e.g. "ready for pickup" while waiting at the store).
        void qc.invalidateQueries({ queryKey: ["rider-order"] });
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [qc]);

  // Going online asks for location only after the rider has read how it is used (Play's disclosure).
  const goOnline = async () => {
    if (!(await hasLocationConsent())) return router.push("/location-notice");
    await setOnline(true);
  };
  // Not offline while holding orders (the server refuses too): say why straight away.
  const goOffline = () => {
    const holding = summary.data?.holding ?? active.data?.filter((o) => o.channel !== "two_day" || o.status === "picked_up" || o.status === "out_for_delivery").length ?? 0;
    if (holding > 0) {
      Alert.alert("You have deliveries on hand", "Deliver them, or decline the ones not picked up yet, before going offline.");
      return;
    }
    void setOnline(false);
  };

  // Only the pull gesture shows the spinner (background refetches stay silent).
  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    await Promise.allSettled([active.refetch(), summary.refetch()]);
    setPulling(false);
  };

  const s = summary.data;
  const firstName = profile?.full_name?.split(" ")[0];
  // morning build (0144): morning doors are worked from their round, not from this list.
  const list = (active.data ?? []).filter((o) => o.channel !== "morning");
  const count = list.length;
  return (
    <Screen padded={false} edges={[]}>
      <TopBar
        eyebrow={`Hello${firstName ? `, ${firstName}` : ""}`}
        title={busy ? (online ? "Going offline…" : "Going online…") : online ? "You are online" : "You are offline"}
        sub={!busy && online && foregroundOnly ? "Keep the app open: location is shared only while it is on screen." : null}
        right={
          <View style={st.switch}>
            {busy ? <ActivityIndicator color={c.goldOnGreen} /> : null}
            <Switch
              value={online}
              disabled={busy}
              onValueChange={(v) => (v ? void goOnline() : goOffline())}
              trackColor={{ true: c.gold, false: c.muted }}
              thumbColor={c.card}
              style={st.toggle}
              accessibilityRole="switch"
              accessibilityLabel={online ? "Online. Turn off to stop receiving deliveries" : "Offline. Turn on to receive deliveries"}
              accessibilityState={{ checked: online, disabled: busy, busy }}
            />
          </View>
        }
      >
        {error ? (
          <Card tone="danger" accessibilityLiveRegion="polite">
            <Typography variant="label" weight="bold" tone="danger">{error}</Typography>
            {problem === "consent" ? (
              <Button title="Read and continue" size="sm" variant="secondary" onPress={() => router.push("/location-notice")} style={st.left} />
            ) : problem === "blocked" ? (
              <Button title="Open Settings" size="sm" variant="secondary" onPress={() => void Linking.openSettings()} style={st.left} />
            ) : problem ? (
              <Button title="Try again" size="sm" variant="secondary" disabled={busy} onPress={() => void goOnline()} style={st.left} />
            ) : null}
          </Card>
        ) : null}
      </TopBar>
      <ScrollView contentContainerStyle={st.body} refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={c.primaryInk} />}>
        <PhoneChecks online={online} />
        {/* cash build (0171): paused by an admin, and the handovers to confirm. */}
        <CashCard />
        <View style={st.tiles}>
          {[
            ["Delivered today", String(s?.delivered_today ?? 0)],
            ["Tips today", formatInr(s?.tips_today ?? 0)],
            ["Collected today", formatInr(s?.cod_collected_today ?? 0)],
          ].map(([l, v]) => (
            <Card key={l} style={st.tile} accessible accessibilityLabel={`${l}: ${v}`}>
              <Typography variant="eyebrow" numberOfLines={2}>{l.toUpperCase()}</Typography>
              <Typography variant="heading" weight="black" numberOfLines={1} adjustsFontSizeToFit>{v}</Typography>
            </Card>
          ))}
        </View>
        <TodayCard refreshKey={active.dataUpdatedAt} />
        {/* morning build (0144): morning rounds (their doors are on the round's own screen). */}
        <MorningRoundsCard />
        <View style={st.head}>
          <Typography variant="heading" accessibilityRole="header" style={st.flex}>Your deliveries</Typography>
          {count ? <Typography variant="label" weight="bold" tone="muted">{count} in hand</Typography> : null}
        </View>
        {active.isLoading ? (
          <ActivityIndicator color={c.primaryInk} size="large" style={st.loading} accessibilityLabel="Loading" />
        ) : active.isError && !active.data ? (
          <Card style={st.empty}>
            <Typography tone="danger" center>Could not load your deliveries.</Typography>
            <Typography variant="caption" tone="muted" center>Check your internet connection and try again.</Typography>
            <Button title="Try again" onPress={() => void refresh()} />
          </Card>
        ) : count ? (
          list.map((o) => <OrderTile key={o.id} order={o} />)
        ) : (
          <Card style={st.empty}>
            <Typography tone="muted" center>{online ? "No deliveries yet. Orders near you are assigned automatically, or pick one from the Available tab." : "Go online to receive deliveries."}</Typography>
            {!online ? <Button title="Go online" size="lg" loading={busy} onPress={() => void goOnline()} /> : null}
          </Card>
        )}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((_c, t) =>
  StyleSheet.create({
    switch: { flexDirection: "row", alignItems: "center", gap: t.space.sm },
    // A bigger switch: riders flip it with gloves on.
    toggle: { transform: [{ scale: 1.15 }] },
    left: { alignSelf: "flex-start", marginTop: t.space.xs },
    body: { padding: t.space.md, paddingBottom: 100, gap: t.space.md, flexGrow: 1 },
    tiles: { flexDirection: "row", gap: t.space.sm },
    tile: { flex: 1, gap: 2, padding: t.space.md },
    head: { flexDirection: "row", alignItems: "center", marginTop: t.space.sm },
    flex: { flex: 1 },
    loading: { marginTop: t.space.xl },
    empty: { alignItems: "center", gap: t.space.md, padding: t.space.xl },
  }),
);
