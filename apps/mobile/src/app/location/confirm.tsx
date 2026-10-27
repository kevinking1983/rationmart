import Ionicons from "@expo/vector-icons/Ionicons";
import { Redirect, router } from "expo-router";
import { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";

import { PinMapOrNothing, pinMapAvailable } from "@/components/location/PinMapOrNothing";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { maps, type GeoPoint } from "@/lib/maps";
import { useCloseLocation } from "@/lib/nav";
import { useLocation } from "@/stores/location";

/** Shown after a GPS or search result: confirms serviceability before the user decides to save it. */
export default function ConfirmLocationScreen() {
  const { location, stores, status, error, setLocation, refreshStore } = useLocation();
  const close = useCloseLocation();
  const pinTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (pinTimer.current) clearTimeout(pinTimer.current);
  }, []);

  // Pin dragged: look the point up again (debounced; geocoders are rate limited) and re-check
  // serviceability. The lookup never fails (it falls back to the pinned point).
  const pinMoved = (point: GeoPoint) => {
    if (pinTimer.current) clearTimeout(pinTimer.current);
    pinTimer.current = setTimeout(async () => {
      if (!useLocation.getState().location) return;
      await setLocation(await maps.reverseGeocode(point));
    }, 400);
  };

  if (!location) return <Redirect href="/location" />;

  // Serviceable when any section delivers here: a dark store (10 min) or a godown (2 day).
  const quick = stores.ten_min;
  const checking = status === "resolving";
  const failed = status === "error";
  const serviceable = !checking && !failed && !!(quick || stores.two_day);

  return (
    <Screen scroll edges={["top", "bottom"]} style={styles.content}>
      <View style={styles.header}>
        <Button title="Back" variant="ghost" size="sm" onPress={() => router.back()} left={<Ionicons name="chevron-back" size={18} color={colors.primary} />} accessibilityLabel="Back to search" />
      </View>
      {pinMapAvailable ? (
        <View style={styles.map}>
          <PinMapOrNothing center={{ lat: location.lat, lng: location.lng }} onMove={pinMoved} />
        </View>
      ) : (
        <View style={styles.pin}>
          <Ionicons name="location" size={48} color={serviceable ? colors.primary : colors.danger} />
        </View>
      )}
      <Typography variant="title" center accessibilityRole="header">{location.label}</Typography>
      <Typography tone="muted" center style={{ marginTop: spacing.xs }}>{location.line1}</Typography>

      <View
        style={[styles.status, { backgroundColor: checking ? colors.surfaceMuted : serviceable ? colors.successTint : colors.dangerTint }]}
        accessibilityLiveRegion="polite"
      >
        {checking ? (
          <Typography tone="muted">Checking if we deliver here…</Typography>
        ) : failed ? (
          <>
            <Typography weight="semibold" tone="danger">Could not check this location</Typography>
            <Typography variant="caption" tone="muted" center>{error ?? "Check your internet connection and try again."}</Typography>
            <Button title="Try again" size="sm" variant="secondary" onPress={() => void refreshStore()} />
          </>
        ) : serviceable ? (
          <>
            <Typography weight="semibold" tone="success">We deliver here</Typography>
            <Typography variant="caption" tone="muted" center>
              {quick ? `10-minute delivery from ${quick.name}` : "10-minute delivery is not here yet"}{stores.two_day ? " · 2-day delivery" : ""}
            </Typography>
          </>
        ) : (
          <>
            <Typography weight="semibold" tone="danger">Not serviceable yet</Typography>
            <Typography variant="caption" tone="muted" center>We are not delivering to this area right now. Try another location.</Typography>
          </>
        )}
      </View>

      <View style={styles.actions}>
        <Button title="Deliver here" variant="accent" size="lg" fullWidth disabled={!serviceable} onPress={close} />
        <Button
          title="Save as an address"
          variant="secondary"
          fullWidth
          disabled={!serviceable}
          onPress={() => router.push("/location/form")}
          accessibilityHint="Add your house or flat details and save this address"
        />
        <Button title="Change location" variant="ghost" fullWidth onPress={() => router.back()} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1 },
  header: { flexDirection: "row", marginBottom: spacing.sm },
  pin: { alignItems: "center", marginTop: spacing.xxl, marginBottom: spacing.lg },
  map: { marginBottom: spacing.lg },
  status: { marginTop: spacing.xl, padding: spacing.lg, borderRadius: radius.lg, gap: spacing.xs, alignItems: "center" },
  actions: { marginTop: "auto", paddingTop: spacing.xl, gap: spacing.md },
});
