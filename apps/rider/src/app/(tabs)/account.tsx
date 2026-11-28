import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { CompanyDetails } from "@/components/CompanyDetails";
import { openBatterySettings } from "@/components/PhoneChecks";
import { RiderHelp } from "@/components/RiderHelp";
import { Button, Card, Screen, TopBar, TopBarFigure, Typography } from "@/components/ui";
import { riderApi } from "@/lib/api";
import { formatIndianMobile } from "@/lib/phone";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useRider } from "@/stores/rider";
import { formatInr } from "@ration/shared";

export default function AccountScreen() {
  const s = useStyles();
  const profile = useAuth((st) => st.profile);
  const signOut = useAuth((st) => st.signOut);
  const goOfflineForLogout = useRider((st) => st.goOfflineForLogout);
  const summary = useQuery({ queryKey: queryKeys.summary, queryFn: riderApi.summary });
  const [leaving, setLeaving] = useState(false);

  // Not while holding orders: the rider would go offline with customers' orders on them.
  const holding = summary.data?.holding ?? 0;
  const sum = summary.data;
  const logOut = async () => {
    setLeaving(true);
    // Stop sharing location first, whatever the network does, then end the session.
    await goOfflineForLogout();
    await signOut();
  };
  const askLogOut = () =>
    // Checked again with the server first (the numbers on screen may be a minute old).
    void summary.refetch().then((r) =>
      (r.data?.holding ?? holding) > 0
        ? Alert.alert("You have deliveries on hand", "Deliver them, or decline the ones not picked up yet, before logging out.")
        : Alert.alert("Log out?", "You will go offline and stop receiving deliveries on this phone.", [
            { text: "Cancel", style: "cancel" },
            { text: "Log out", style: "destructive", onPress: () => void logOut() },
          ]),
    );

  return (
    <Screen padded={false} edges={[]}>
      <TopBar
        eyebrow="Delivery partner"
        title={profile?.full_name ?? "Delivery partner"}
        sub={profile?.phone ? formatIndianMobile(profile.phone) : null}
        right={sum?.rating_count ? (
          <TopBarFigure value={`★ ${Number(sum.rating_avg ?? 0).toFixed(1)}`} caption={`${sum.rating_count} ${sum.rating_count === 1 ? "rating" : "ratings"}`} label={`Your rating: ${Number(sum.rating_avg ?? 0).toFixed(1)} out of 5 from ${sum.rating_count} customers`} />
        ) : null}
      />
      <ScrollView contentContainerStyle={s.body}>
        <Card eyebrow="Lifetime deliveries" accessible accessibilityLabel={`Lifetime deliveries: ${sum?.delivered_total ?? 0}. Cash collected today: ${formatInr(sum?.cod_collected_today ?? 0)}`}>
          <Typography variant="display">{summary.isError ? "—" : (sum?.delivered_total ?? 0)}</Typography>
          <Typography variant="caption" tone="muted">Cash collected today: {formatInr(sum?.cod_collected_today ?? 0)} · deposit at the store at end of shift</Typography>
          {sum?.rating_count ? (
            <Typography variant="caption" tone="muted">Your rating ★ {Number(sum.rating_avg ?? 0).toFixed(1)} from {sum.rating_count} {sum.rating_count === 1 ? "rating" : "ratings"}. Customers rate deliveries after they arrive; you see your average only.</Typography>
          ) : null}
        </Card>
        {summary.isError ? (
          <Button title="Could not load your numbers. Try again" variant="ghost" fullWidth onPress={() => void summary.refetch()} />
        ) : null}
        <RiderHelp />
        <Card style={s.list}>
          <Row icon="battery-charging-outline" label="Battery settings (orders with the phone locked)" onPress={openBatterySettings} first />
          <Row icon="shield-checkmark-outline" label="Privacy notice for delivery partners" onPress={() => router.push({ pathname: "/legal", params: { page: "privacy" } })} />
          <Row icon="document-text-outline" label="Terms of use" onPress={() => router.push({ pathname: "/legal", params: { page: "terms" } })} />
          <Row icon="trash-outline" label="Delete my account" onPress={() => router.push("/delete-account")} />
          <Row icon="log-out-outline" label="Log out" danger busy={leaving} onPress={askLogOut} />
        </Card>
        <Typography variant="caption" tone="muted" style={s.note}>RationMart pays you in person from your tab (My tab): per delivery and per km, plus tips.</Typography>
        {/* The company details on every app (brandlegal build). */}
        <CompanyDetails />
      </ScrollView>
    </Screen>
  );
}

/** One row of the settings card: a big tap target with an icon and a chevron. */
function Row({ icon, label, onPress, danger, busy, first }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; danger?: boolean; busy?: boolean; first?: boolean }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <Pressable onPress={onPress} disabled={busy} style={({ pressed }) => [s.row, !first && s.rule, pressed && s.pressed]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy: !!busy }}>
      <View style={[s.tile, danger && s.tileDanger]}><Ionicons name={icon} size={18} color={danger ? c.dangerInk : c.primaryInk} /></View>
      <Typography variant="label" weight="bold" tone={danger ? "danger" : "default"} style={s.flex}>{label}</Typography>
      {busy ? <ActivityIndicator color={c.dangerInk} /> : <Ionicons name="chevron-forward" size={20} color={c.muted} />}
    </Pressable>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    body: { padding: t.space.md, paddingBottom: 100, gap: t.space.md },
    list: { paddingVertical: 0 },
    row: { flexDirection: "row", alignItems: "center", gap: t.space.md, minHeight: 56 },
    // The mockup's small tinted squares behind the row icons (mint; red tint for Log out).
    tile: { width: 30, height: 30, borderRadius: t.radius.tag + 2, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
    tileDanger: { backgroundColor: c.dangerTint },
    rule: { borderTopWidth: 1, borderTopColor: c.lineSoft },
    pressed: { opacity: 0.6 },
    flex: { flex: 1 },
    note: { paddingHorizontal: t.space.xs },
  }),
);
