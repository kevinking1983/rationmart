import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";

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
      {summary.isError ? (
        <Button title="Could not load your numbers. Try again" variant="ghost" fullWidth onPress={() => void summary.refetch()} />
      ) : null}
      <View style={{ marginTop: spacing.lg }}>
        <RiderHelp />
      </View>
      <Typography variant="caption" tone="muted" style={{ marginTop: spacing.lg }}>RATION pays you in person from your tab (My tab): per delivery and per km, plus tips.</Typography>
      <Button
        title="Log out"
        variant="secondary"
        fullWidth
        loading={leaving}
        style={{ marginTop: spacing.xl }}
        onPress={() =>
          Alert.alert("Log out?", "You will go offline and stop receiving deliveries on this phone.", [
            { text: "Cancel", style: "cancel" },
            { text: "Log out", style: "destructive", onPress: () => void logOut() },
          ])
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({ card: { marginTop: spacing.lg, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.xs } });
