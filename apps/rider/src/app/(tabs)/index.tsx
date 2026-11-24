import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { router } from "expo-router";
import { ActivityIndicator, Alert, Linking, RefreshControl, ScrollView, StyleSheet, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { OrderTile } from "@/components/OrderTile";
import { PhoneChecks } from "@/components/PhoneChecks";
import { TodayCard } from "@/components/TodayCard";
import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { riderApi } from "@/lib/api";
import { hasLocationConsent } from "@/lib/location";
import { queryKeys } from "@/lib/query";
import { useLightStatusBar } from "@/lib/statusBar";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";
import { useRider } from "@/stores/rider";
import { formatInr } from "@ration/shared";

export default function DeliveriesScreen() {
  useLightStatusBar();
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
  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Typography variant="caption" tone="onDark" style={{ opacity: 0.8 }}>Hello{firstName ? `, ${firstName}` : ""}</Typography>
          <Typography variant="title" tone="onDark" accessibilityRole="header">
            {busy ? (online ? "Going offline…" : "Going online…") : online ? "You are online" : "You are offline"}
          </Typography>
          {!busy && online && foregroundOnly ? (
            <Typography variant="caption" tone="onDark" style={{ opacity: 0.8 }}>Keep the app open: location is shared only while it is on screen.</Typography>
          ) : null}
        </View>
        {busy ? <ActivityIndicator color={colors.accent} /> : null}
        <Switch
          value={online}
          disabled={busy}
          onValueChange={(v) => (v ? void goOnline() : goOffline())}
          trackColor={{ true: colors.accent, false: colors.textMuted }}
          thumbColor={colors.surface}
          accessibilityRole="switch"
          accessibilityLabel={online ? "Online. Turn off to stop receiving deliveries" : "Offline. Turn on to receive deliveries"}
          accessibilityState={{ checked: online, disabled: busy, busy }}
        />
      </View>
      {error ? (
        <View style={styles.errorBox} accessibilityLiveRegion="polite">
          <Typography variant="label" tone="danger">{error}</Typography>
          {problem === "consent" ? (
            <Button title="Read and continue" size="sm" variant="secondary" onPress={() => router.push("/location-notice")} />
          ) : problem === "blocked" ? (
            <Button title="Open Settings" size="sm" variant="secondary" onPress={() => void Linking.openSettings()} />
          ) : problem ? (
            <Button title="Try again" size="sm" variant="secondary" disabled={busy} onPress={() => void goOnline()} />
          ) : null}
        </View>
      ) : null}
      <ScrollView
        style={styles.sheet}
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={colors.primary} />}
      >
        <PhoneChecks online={online} />
        <View style={styles.tiles}>
          {[
            ["Delivered today", String(s?.delivered_today ?? 0)],
            ["Tips today", formatInr(s?.tips_today ?? 0)],
            ["Collected today", formatInr(s?.cod_collected_today ?? 0)],
          ].map(([l, v]) => (
            <View key={l} style={styles.tile} accessible accessibilityLabel={`${l}: ${v}`}>
              <Typography variant="caption" tone="muted" numberOfLines={2}>{l}</Typography>
              <Typography variant="heading" numberOfLines={1} adjustsFontSizeToFit>{v}</Typography>
            </View>
          ))}
        </View>
        <TodayCard refreshKey={active.dataUpdatedAt} />
        <Typography variant="heading" style={{ marginTop: spacing.lg, marginBottom: spacing.sm }} accessibilityRole="header">Your deliveries</Typography>
        {active.isLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} accessibilityLabel="Loading" />
        ) : active.isError && !active.data ? (
          <View style={styles.empty}>
            <Typography tone="danger" center>Could not load your deliveries.</Typography>
            <Typography variant="caption" tone="muted" center>Check your internet connection and try again.</Typography>
            <Button title="Try again" onPress={() => void refresh()} />
          </View>
        ) : active.data?.length ? (
          active.data.map((o) => (
            <View key={o.id} style={{ marginBottom: spacing.sm }}>
              <OrderTile order={o} />
            </View>
          ))
        ) : (
          <View style={styles.empty}>
            <Typography tone="muted" center>{online ? "No deliveries yet. Orders near you are assigned automatically, or pick one from the Available tab." : "Go online to receive deliveries."}</Typography>
            {!online ? <Button title="Go online" variant="accent" loading={busy} onPress={() => void goOnline()} /> : null}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.primaryDark },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  errorBox: { marginHorizontal: spacing.lg, marginBottom: spacing.md, padding: spacing.md, gap: spacing.sm, borderRadius: radius.md, backgroundColor: colors.dangerTint },
  sheet: { backgroundColor: colors.background, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
  body: { padding: spacing.lg, paddingBottom: 100, flexGrow: 1 },
  tiles: { flexDirection: "row", gap: spacing.sm },
  tile: { flex: 1, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: 2 },
  empty: { padding: spacing.xl, alignItems: "center", gap: spacing.md },
});
