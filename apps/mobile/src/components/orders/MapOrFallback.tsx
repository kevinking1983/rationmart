import { distanceMetres, estimateMinutes } from "@ration/api";
import type { ComponentType } from "react";
import { StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";

import { RiderCard, useOrderTracking, type TrackingProps } from "./tracking";

/**
 * The MapLibre map is a native module, absent in Expo Go. Load it lazily and fall back to a
 * distance/ETA card so the order screen works everywhere.
 */
const loadMap = (): ComponentType<TrackingProps> | null => {
  try {
    // Only the map file loads MapLibre (through its `import`). Requiring the package here as well
    // resolved to its CommonJS build next to the ES build, registering every native view twice
    // ("Tried to register two views with the same name MLRNCamera"), so the map never showed.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require("./LiveMap") as { LiveMap: ComponentType<TrackingProps> }).LiveMap;
  } catch (e) {
    // Shows in the Metro window: tells why the map is missing from this build.
    if (__DEV__) console.warn("In-app tracking map unavailable:", e);
    return null;
  }
};

const NativeMap = loadMap();

function Fallback(props: TrackingProps) {
  const { rider, info, infoLoading } = useOrderTracking(props);
  const metres = rider ? distanceMetres(rider, props.destination) : null;
  return (
    <View style={styles.card}>
      <View style={styles.body}>
        <Typography variant="heading">Live tracking</Typography>
        <Typography tone="muted">
          {metres !== null
            ? `Your delivery partner is ${(metres / 1000).toFixed(1)} km away, about ${estimateMinutes(metres)} min.`
            : props.riderId
              ? "Waiting for the delivery partner location…"
              : props.riderAssigned
                ? "Live location shows once your order is picked up."
                : "A delivery partner is assigned when your order is packed."}
        </Typography>
        <Typography variant="caption" tone="muted">The map needs a development build of the app; Expo Go shows distance only.</Typography>
      </View>
      {props.riderAssigned ? <RiderCard info={info} loading={infoLoading} /> : null}
    </View>
  );
}

export function MapOrFallback(props: TrackingProps) {
  return NativeMap ? <NativeMap {...props} /> : <Fallback {...props} />;
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  body: { padding: spacing.lg, gap: spacing.xs },
});
