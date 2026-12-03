import Ionicons from "@expo/vector-icons/Ionicons";
import { openingSoonLine } from "@ration/api";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AreaWaitlist } from "@/components/location/AreaWaitlist";
import { OpeningSoonNotice, useOpeningSoonOn } from "@/components/location/OpeningSoon";
import { PinMapOrNothing, pinMapAvailable } from "@/components/location/PinMapOrNothing";
import { Button, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { makeStyles, useTheme } from "@/lib/theme";
import { maps, type GeoPoint } from "@/lib/maps";
import { useCloseLocation } from "@/lib/nav";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

/**
 * Shown after a GPS fix, a search result or "Pick on the map": the user drags the map (or taps a
 * spot) to put the pin on their door, sees whether we deliver there, then confirms or saves it.
 */
export default function ConfirmLocationScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const { location, stores, status, error, errorCode, setLocation, refreshStore, detectLocation } = useLocation();
  const { zoom, kind } = useLocalSearchParams<{ zoom?: string; kind?: string }>();
  const forFamily = kind === "family";
  const close = useCloseLocation();
  // A visitor's location stays on the phone; addresses are saved to an account after login.
  const signedIn = useAuth((st) => st.status === "signed_in");
  // Opening soon (0116): an area no store serves yet says so, with the waitlist.
  const soon = useOpeningSoonOn();
  const soonCity = useLocation((st) => st.openingSoon?.city ?? "Hyderabad");
  const insets = useSafeAreaInsets();
  const [locating, setLocating] = useState(false);
  const pinTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (pinTimer.current) clearTimeout(pinTimer.current);
  }, []);

  // Pin moved: look the point up again (debounced; geocoders are rate limited) and re-check
  // serviceability. The lookup never fails (it falls back to the pinned point).
  const pinMoved = (point: GeoPoint) => {
    if (pinTimer.current) clearTimeout(pinTimer.current);
    pinTimer.current = setTimeout(async () => {
      if (!useLocation.getState().location) return;
      await setLocation(await maps.reverseGeocode(point));
    }, 400);
  };

  const locate = async () => {
    setLocating(true);
    await detectLocation();
    setLocating(false);
  };

  if (!location) return <Redirect href="/location" />;

  // Serviceable when any section delivers here: a dark store (10 min) or a godown (2 day).
  const quick = stores.ten_min;
  const checking = status === "resolving";
  const failed = status === "error";
  const serviceable = !checking && !failed && !!(quick || stores.two_day);
  // "Find me" on the map failed (no permission, location off, no fix): say why under the address.
  const locateProblem = errorCode && errorCode !== "failed" ? error : null;

  return (
    <View style={styles.screen}>
      <View style={styles.mapArea}>
        {pinMapAvailable ? (
          <PinMapOrNothing center={{ lat: location.lat, lng: location.lng }} onMove={pinMoved} zoom={zoom ? Number(zoom) : undefined} onLocate={() => void locate()} locating={locating} />
        ) : (
          <View style={styles.noMap}>
            <Ionicons name="map-outline" size={44} color={c.muted} />
            <Typography variant="label" weight="semibold" center>The map could not load on this phone</Typography>
            <Typography variant="caption" tone="muted" center>The address below is where we will deliver. Search again to pick another place.</Typography>
          </View>
        )}
        <Pressable
          onPress={() => router.back()}
          style={[styles.back, { top: insets.top + spacing.sm }]}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Back to search"
        >
          <Ionicons name="arrow-back" size={22} color={c.ink} />
        </Pressable>
      </View>

      <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]}>
        {pinMapAvailable ? (
          <Typography variant="caption" tone="muted" center>Drag the map or tap a spot to put the pin on your door</Typography>
        ) : null}
        <View style={styles.address}>
          <Ionicons name="location" size={22} color={c.primaryInk} />
          <View style={{ flex: 1 }}>
            <Typography variant="heading" numberOfLines={1} accessibilityRole="header">{location.label}</Typography>
            <Typography variant="caption" tone="muted" numberOfLines={2}>{location.line1}</Typography>
          </View>
        </View>
        {locateProblem ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{locateProblem}</Typography> : null}

        <View
          style={[styles.status, { backgroundColor: checking ? c.sunken : serviceable ? c.mint : c.dangerTint }]}
          accessibilityLiveRegion="polite"
        >
          {checking ? (
            <Typography variant="label" tone="muted">Checking if we deliver here…</Typography>
          ) : failed ? (
            <View style={styles.statusRow}>
              <View style={{ flex: 1 }}>
                <Typography variant="label" weight="semibold" tone="danger">Could not check this location</Typography>
                <Typography variant="caption" tone="muted">{error ?? "Check your internet connection and try again."}</Typography>
              </View>
              <Button title="Retry" size="sm" variant="secondary" onPress={() => void refreshStore()} />
            </View>
          ) : serviceable && soon ? (
            // Honest while Opening soon (waitlist build): the owner and the reviewers reach a store early.
            <>
              <Typography variant="label" weight="semibold" tone="success">{openingSoonLine({ city: soonCity })}</Typography>
              <Typography variant="caption" tone="muted">You can try ordering here before we open.</Typography>
            </>
          ) : serviceable ? (
            <>
              <Typography variant="label" weight="semibold" tone="success">We deliver here</Typography>
              <Typography variant="caption" tone="muted">
                {quick ? `10-minute delivery from ${quick.name}` : "10-minute delivery is not here yet"}{stores.two_day ? " · 2-day delivery" : ""}
              </Typography>
            </>
          ) : soon ? (
            <OpeningSoonNotice boxed={false} at={{ lat: location.lat, lng: location.lng, label: location.label, pincode: location.pincode }} />
          ) : (
            <>
              <Typography variant="label" weight="semibold" tone="danger">Not serviceable yet</Typography>
              <Typography variant="caption" tone="muted">We are not delivering here right now. Move the pin or search for another address.</Typography>
              <AreaWaitlist at={{ lat: location.lat, lng: location.lng, label: location.label, pincode: location.pincode }} />
            </>
          )}
        </View>

        {forFamily && signedIn ? (
          // Adding the family's address (Account > Addresses): saving it is the point; delivering there comes after.
          <Button title="Save their address" variant="accent" size="lg" fullWidth disabled={!serviceable}
            onPress={() => router.push({ pathname: "/location/form", params: { kind: "family" } })}
            accessibilityHint="Add their house or flat details and who lives there" />
        ) : (
          <Button title="Deliver here" variant="accent" size="lg" fullWidth disabled={!serviceable} onPress={close} />
        )}
        <View style={styles.row}>
          {signedIn && !forFamily ? <Button
            title="Save address"
            variant="secondary"
            disabled={!serviceable}
            onPress={() => router.push("/location/form")}
            accessibilityHint="Add your house or flat details and save this address"
            style={{ flex: 1 }}
          /> : null}
          <Button title="Search again" variant="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.page },
    mapArea: { flex: 1, minHeight: 240 },
    noMap: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.sm, padding: spacing.xl, backgroundColor: c.mint },
    back: {
      position: "absolute",
      left: spacing.md,
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: c.card,
      alignItems: "center",
      justifyContent: "center",
      shadowColor: c.shadow,
      shadowOpacity: 0.18,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 2 },
      elevation: 3,
    },
    sheet: {
      marginTop: -radius.xl,
      paddingTop: spacing.md,
      paddingHorizontal: spacing.lg,
      gap: spacing.md,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      backgroundColor: c.page,
    },
    address: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
    status: { padding: spacing.md, borderRadius: radius.lg, gap: 2 },
    statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    row: { flexDirection: "row", gap: spacing.sm },
  }),
);
