import type { ComponentType } from "react";
import { StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { makeStyles } from "@/lib/theme";

import { RiderCard, TrackingStatus, sharedWaitingText, useDeliveryEta, useOrderTracking, useSharedTrack, waitingText, type TrackingProps } from "./tracking";
import { word } from "@ration/shared/src/words";

type MapModule = { LiveMap: ComponentType<TrackingProps>; SharedLiveMap: ComponentType<{ token: string }> };

/**
 * The MapLibre map is a native module, absent in Expo Go. Load it lazily and fall back to a
 * time and distance card so the order screen works everywhere.
 */
const loadMap = (): MapModule | null => {
  try {
    // Only the map file loads MapLibre (through its `import`). Requiring the package here as well
    // resolved to its CommonJS build next to the ES build, registering every native view twice
    // ("Tried to register two views with the same name MLRNCamera"), so the map never showed.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("./LiveMap") as MapModule;
  } catch (e) {
    // Shows in the Metro window: tells why the map is missing from this build.
    if (__DEV__) console.warn("In-app tracking map unavailable:", e);
    return null;
  }
};

const Native = loadMap();

function Fallback(props: TrackingProps) {
  const styles = useStyles();
  const { rider, info, infoLoading } = useOrderTracking(props);
  const eta = useDeliveryEta({ orderId: props.orderId }, !!props.riderId);
  return (
    <View style={styles.card}>
      <View style={styles.body}>
        <Typography variant="heading" weight="heavy">{word("orders.liveTracking")}</Typography>
        <Typography variant="caption" tone="muted">{word("orders.theMapNeedsA")}</Typography>
      </View>
      {props.riderAssigned ? <RiderCard info={info} loading={infoLoading} /> : null}
      <TrackingStatus rider={rider} destination={props.destination} eta={eta} stopsBefore={info?.stops_before} waiting={waitingText(props.riderId, props.riderAssigned)} />
    </View>
  );
}

export function MapOrFallback(props: TrackingProps) {
  return Native ? <Native.LiveMap {...props} /> : <Fallback {...props} />;
}

/** The shared view's map (livemap), or its time and distance without the map module. */
function SharedFallback({ token }: { token: string }) {
  const styles = useStyles();
  const { data } = useSharedTrack(token, true);
  const rider = data?.rider ?? null;
  const eta = useDeliveryEta({ token }, !!rider);
  if (!data?.destination) return null;
  return (
    <View style={styles.card}>
      <View style={styles.body}>
        <Typography variant="heading" weight="heavy">{word("orders.liveTracking")}</Typography>
      </View>
      <TrackingStatus rider={rider} destination={data.destination} eta={eta} stopsBefore={data.stops_before} waiting={sharedWaitingText(data)} />
    </View>
  );
}

export function SharedMapOrFallback({ token }: { token: string }) {
  return Native ? <Native.SharedLiveMap token={token} /> : <SharedFallback token={token} />;
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, overflow: "hidden" },
    body: { padding: 14, gap: 4 },
  }),
);
