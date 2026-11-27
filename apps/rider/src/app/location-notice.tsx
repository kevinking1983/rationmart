import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button, Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { riderAppApi } from "@/lib/api";
import { saveLocationConsent } from "@/lib/location";
import { goBack } from "@/lib/nav";
import { useRider } from "@/stores/rider";

const POINTS: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { icon: "navigate", text: "Your precise location is shared while you are online, also when the app is closed or not in use and the phone is locked." },
  { icon: "bicycle", text: "It is used to give you orders near you, show customers and the store where their order is, and check Arrived and Delivered at the customer's door." },
  { icon: "power", text: "It stops when you go offline or log out. A notification shows while it runs." },
  { icon: "shield-checkmark", text: "Customers see your position only while you carry their order. RationMart does not sell your data." },
];

/**
 * The prominent disclosure (Google Play) before any location permission is asked: what is
 * collected, that it runs in the background, and why. Agreeing records it (this phone and the
 * server, by notice version) and goes online; "Not now" asks nothing.
 */
export default function LocationNoticeScreen() {
  const setOnline = useRider((s) => s.setOnline);
  const [busy, setBusy] = useState(false);
  const agree = async () => {
    setBusy(true);
    await saveLocationConsent();
    // The server's copy of the consent is best effort: going online does not wait on it.
    void riderAppApi.rider.acceptNotice().catch(() => undefined);
    goBack();
    await setOnline(true);
    setBusy(false);
  };
  return (
    <Screen scroll edges={["top", "bottom"]}>
      <View style={styles.icon}><Ionicons name="location" size={40} color={colors.primary} /></View>
      <Typography variant="title" center accessibilityRole="header">RationMart Delivery uses your location</Typography>
      <Typography center style={{ marginTop: spacing.sm }}>
        RationMart Delivery collects location data to give you nearby orders, share your live position with customers and check deliveries at the door, even when the app is closed or not in use.
      </Typography>
      <View style={styles.card}>
        {POINTS.map((p) => (
          <View key={p.icon} style={styles.point}>
            <Ionicons name={p.icon} size={20} color={colors.primary} />
            <Typography variant="label" style={{ flex: 1 }}>{p.text}</Typography>
          </View>
        ))}
      </View>
      <Typography variant="caption" tone="muted" center>
        Next, your phone asks for location access: choose &quot;While using the app&quot;, then &quot;Allow all the time&quot; so orders reach you with the phone locked.
      </Typography>
      <Button title="Read the privacy notice" variant="ghost" fullWidth onPress={() => router.push({ pathname: "/legal", params: { page: "privacy" } })} />
      <Button title="Agree and continue" variant="accent" size="lg" fullWidth loading={busy} onPress={() => void agree()} style={{ marginTop: spacing.sm }} />
      <Button title="Not now" variant="secondary" fullWidth disabled={busy} onPress={() => goBack()} style={{ marginTop: spacing.sm }} />
      <Typography variant="caption" tone="muted" center style={{ marginTop: spacing.md }}>Without location you cannot go online or take orders.</Typography>
    </Screen>
  );
}

const styles = StyleSheet.create({
  icon: { alignSelf: "center", width: 72, height: 72, borderRadius: 36, backgroundColor: colors.primaryTint, alignItems: "center", justifyContent: "center", marginBottom: spacing.md, marginTop: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.md, marginVertical: spacing.lg },
  point: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
});
