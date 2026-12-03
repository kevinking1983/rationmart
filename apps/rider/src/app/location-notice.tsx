import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { BrandMark } from "@/components/BrandMark";
import { BottomBar, Button, Card, Screen, Typography } from "@/components/ui";
import { riderAppApi } from "@/lib/api";
import { saveLocationConsent } from "@/lib/location";
import { goBack } from "@/lib/nav";
import { makeStyles, useTheme } from "@/lib/theme";
import { useRider } from "@/stores/rider";

// One feature is declared to Google Play for background location: live delivery tracking (0112).
// Everything the location is used for is part of it.
const POINTS: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { icon: "navigate", text: "Live delivery tracking: during a delivery, that order's customer sees your location on a map (so does anyone they share the order's link with), the store sees it too, and orders near you reach you." },
  { icon: "bicycle", text: "It also checks Arrived and Delivered at the customer's door." },
  { icon: "power", text: "It runs only while you are online, also with the phone locked, and stops when you go offline or log out. A notification shows while it runs." },
  { icon: "shield-checkmark", text: "Customers see your location only from pickup until their order is delivered, updated every 10 seconds. RationMart does not sell your data." },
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
    <Screen padded={false} edges={["top"]} background={c.page}>
      <ScrollView contentContainerStyle={styles.body}>
        <BrandMark variant="stacked" coin={64} onDark={false} style={styles.brand} />
        <Typography variant="title" center accessibilityRole="header">Live delivery tracking uses your location</Typography>
        <Typography center>
          RationMart Delivery collects location data to enable live delivery tracking, even when the app is closed or not in use.
        </Typography>
        <Card tone="cream" style={styles.closed} accessible accessibilityRole="text">
          <Ionicons name="alert-circle-outline" size={22} color={c.goldInk} />
          <Typography variant="label" weight="heavy" style={styles.flex}>Location is used even when the app is closed.</Typography>
        </Card>
        <Card style={styles.card}>
          {POINTS.map((p, i) => (
            <View key={p.icon} style={[styles.point, i > 0 && styles.rule]}>
              <Ionicons name={p.icon} size={22} color={c.primaryInk} />
              <Typography variant="label" style={styles.flex}>{p.text}</Typography>
            </View>
          ))}
        </Card>
        <Typography variant="caption" tone="muted" center>
          Next, your phone asks for location access: choose &quot;While using the app&quot;, then &quot;Allow all the time&quot; so orders reach you with the phone locked.
        </Typography>
      </ScrollView>
      {/* The choice stays in view under the notice (the Login-Rider-LocationNotice mockup). */}
      <BottomBar>
        <Button title="Agree and continue" size="xl" fullWidth loading={busy} onPress={() => void agree()} />
        <View style={styles.pair}>
          <Button title="Not now" variant="secondary" disabled={busy} onPress={() => goBack()} style={styles.flex} />
          <Button title="Read the privacy notice" variant="ghost" onPress={() => router.push({ pathname: "/legal", params: { page: "privacy" } })} style={styles.flex} />
        </View>
        <Typography variant="caption" tone="muted" center>Without location you cannot go online or take orders.</Typography>
      </BottomBar>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    body: { padding: t.space.gutter, gap: t.space.md, paddingBottom: t.space.xl },
    brand: { alignSelf: "center", marginTop: t.space.sm },
    card: { gap: 0, paddingVertical: t.space.xs },
    point: { flexDirection: "row", gap: t.space.md, alignItems: "flex-start", paddingVertical: t.space.md },
    rule: { borderTopWidth: 1, borderTopColor: c.lineSoft },
    pair: { flexDirection: "row", gap: t.space.sm, alignItems: "center" },
    closed: { flexDirection: "row", gap: t.space.sm, alignItems: "center" },
    flex: { flex: 1 },
  }),
);
