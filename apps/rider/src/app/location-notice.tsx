import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button, Card, Screen, Typography } from "@/components/ui";
import { riderAppApi } from "@/lib/api";
import { saveLocationConsent } from "@/lib/location";
import { goBack } from "@/lib/nav";
import { makeStyles, useTheme } from "@/lib/theme";
import { useRider } from "@/stores/rider";

// One feature is declared to Google Play for background location: live delivery tracking (0112).
// Everything the location is used for is part of it.
const POINTS: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { icon: "navigate", text: "Live delivery tracking: customers and the store see where their order is while you carry it, and orders near you reach you." },
  { icon: "bicycle", text: "It also checks Arrived and Delivered at the customer's door." },
  { icon: "power", text: "It runs only while you are online, also with the phone locked, and stops when you go offline or log out. A notification shows while it runs." },
  { icon: "shield-checkmark", text: "Customers see your position only while you carry their order. RationMart does not sell your data." },
];

/**
 * The prominent disclosure (Google Play) before any location permission is asked: what is
 * collected, that it runs in the background, and why. Agreeing records it (this phone and the
 * server, by notice version) and goes online; "Not now" asks nothing.
 */
export default function LocationNoticeScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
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
    <Screen scroll edges={["top", "bottom"]} style={styles.body}>
      <View style={styles.icon}><Ionicons name="location" size={40} color={c.primaryInk} /></View>
      <Typography variant="title" center accessibilityRole="header">Live delivery tracking uses your location</Typography>
      <Typography center>
        RationMart Delivery collects location data to enable live delivery tracking, even when the app is closed or not in use.
      </Typography>
      <Card tone="cream" style={styles.closed} accessible accessibilityRole="text">
        <Ionicons name="alert-circle" size={22} color={c.goldInk} />
        <Typography variant="label" weight="heavy" style={styles.flex}>Location is used even when the app is closed.</Typography>
      </Card>
      <Card style={styles.card}>
        {POINTS.map((p) => (
          <View key={p.icon} style={styles.point}>
            <Ionicons name={p.icon} size={22} color={c.primaryInk} />
            <Typography variant="label" style={styles.flex}>{p.text}</Typography>
          </View>
        ))}
      </Card>
      <Typography variant="caption" tone="muted" center>
        Next, your phone asks for location access: choose &quot;While using the app&quot;, then &quot;Allow all the time&quot; so orders reach you with the phone locked.
      </Typography>
      <Button title="Agree and continue" size="xl" fullWidth loading={busy} onPress={() => void agree()} />
      <Button title="Not now" variant="secondary" fullWidth disabled={busy} onPress={() => goBack()} />
      <Button title="Read the privacy notice" variant="ghost" fullWidth onPress={() => router.push({ pathname: "/legal", params: { page: "privacy" } })} />
      <Typography variant="caption" tone="muted" center>Without location you cannot go online or take orders.</Typography>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    body: { gap: t.space.md, paddingBottom: t.space.xxl },
    icon: { alignSelf: "center", width: 72, height: 72, borderRadius: 36, backgroundColor: c.mint, alignItems: "center", justifyContent: "center", marginTop: t.space.lg },
    card: { gap: t.space.md },
    point: { flexDirection: "row", gap: t.space.md, alignItems: "flex-start" },
    closed: { flexDirection: "row", gap: t.space.sm, alignItems: "center" },
    flex: { flex: 1 },
  }),
);
