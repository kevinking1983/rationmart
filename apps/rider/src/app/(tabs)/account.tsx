import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";

import { CompanyDetails } from "@/components/CompanyDetails";
import { openBatterySettings } from "@/components/PhoneChecks";
import { RiderHelp } from "@/components/RiderHelp";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { riderApi } from "@/lib/api";
import { formatIndianMobile } from "@/lib/phone";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/stores/auth";
import { useRider } from "@/stores/rider";
import { formatInr } from "@ration/shared";

export default function AccountScreen() {
  const profile = useAuth((s) => s.profile);
  const signOut = useAuth((s) => s.signOut);
  const goOfflineForLogout = useRider((s) => s.goOfflineForLogout);
  const summary = useQuery({ queryKey: queryKeys.summary, queryFn: riderApi.summary });
  const [leaving, setLeaving] = useState(false);

  // Not while holding orders: the rider would go offline with customers' orders on them.
  const holding = summary.data?.holding ?? 0;
  const s = summary.data;
  const logOut = async () => {
    setLeaving(true);
    // Stop sharing location first, whatever the network does, then end the session.
    await goOfflineForLogout();
    await signOut();
  };

  return (
    <Screen scroll>
      <Typography variant="title" accessibilityRole="header">{profile?.full_name ?? "Delivery partner"}</Typography>
      <Typography tone="muted">{profile?.phone ? formatIndianMobile(profile.phone) : ""}</Typography>
      <View style={styles.card} accessible accessibilityLabel={`Lifetime deliveries: ${summary.data?.delivered_total ?? 0}. Cash collected today: ${formatInr(summary.data?.cod_collected_today ?? 0)}`}>
        <Typography variant="caption" tone="muted">LIFETIME DELIVERIES</Typography>
        <Typography variant="display">{summary.isError ? "—" : (summary.data?.delivered_total ?? 0)}</Typography>
        <Typography variant="caption" tone="muted">Cash collected today: {formatInr(summary.data?.cod_collected_today ?? 0)} · deposit at the store at end of shift</Typography>
      </View>
      {s?.rating_count ? (
        <View style={styles.card} accessible accessibilityLabel={`Your rating: ${Number(s.rating_avg ?? 0).toFixed(1)} out of 5 from ${s.rating_count} customers`}>
          <Typography variant="caption" tone="muted">YOUR RATING</Typography>
          <Typography variant="title">★ {Number(s.rating_avg ?? 0).toFixed(1)} <Typography variant="caption" tone="muted">from {s.rating_count} {s.rating_count === 1 ? "rating" : "ratings"}</Typography></Typography>
          <Typography variant="caption" tone="muted">Customers rate deliveries after they arrive. You see your average only.</Typography>
        </View>
      ) : null}
      {summary.isError ? (
        <Button title="Could not load your numbers. Try again" variant="ghost" fullWidth onPress={() => void summary.refetch()} />
      ) : null}
      <View style={{ marginTop: spacing.lg }}>
        <RiderHelp />
      </View>
      <View style={[styles.card, { gap: 0, paddingVertical: spacing.xs }]}>
        <Button title="Battery settings (orders with the phone locked)" variant="ghost" fullWidth onPress={openBatterySettings} />
        <Button title="Privacy notice for delivery partners" variant="ghost" fullWidth onPress={() => router.push({ pathname: "/legal", params: { page: "privacy" } })} />
        <Button title="Terms of use" variant="ghost" fullWidth onPress={() => router.push({ pathname: "/legal", params: { page: "terms" } })} />
        <Button title="Delete my account" variant="ghost" fullWidth onPress={() => router.push("/delete-account")} />
      </View>
      <Typography variant="caption" tone="muted" style={{ marginTop: spacing.lg }}>RationMart pays you in person from your tab (My tab): per delivery and per km, plus tips.</Typography>
      <Button
        title="Log out"
        variant="secondary"
        fullWidth
        loading={leaving}
        style={{ marginTop: spacing.xl }}
        onPress={() =>
          // Checked again with the server first (the numbers on screen may be a minute old).
          void summary.refetch().then((r) =>
            (r.data?.holding ?? holding) > 0
              ? Alert.alert("You have deliveries on hand", "Deliver them, or decline the ones not picked up yet, before logging out.")
              : Alert.alert("Log out?", "You will go offline and stop receiving deliveries on this phone.", [
                  { text: "Cancel", style: "cancel" },
                  { text: "Log out", style: "destructive", onPress: () => void logOut() },
                ]),
          )
        }
      />
      {/* The company details on every app (brandlegal build). */}
      <CompanyDetails />
    </Screen>
  );
}

const styles = StyleSheet.create({ card: { marginTop: spacing.lg, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.xs } });
