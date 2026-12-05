import { mapStyleFor } from "@ration/api";
import { Camera, Map as MapLibreMap, Marker, type CameraRef, type LngLatBounds, type StyleSpecification } from "@maplibre/maplibre-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";
import { env } from "@/lib/env";

import { RiderCard, TrackingStatus, sharedWaitingText, useDeliveryEta, useGlide, useOrderTracking, useSharedTrack, waitingText, type TrackingProps } from "./tracking";
import { word } from "@ration/shared/src/words";

function Pin({ color, label }: { color: string; label: string }) {
  const styles = useStyles();
  return <View accessibilityLabel={label} style={[styles.pin, { backgroundColor: color }]} />;
}

type Pt = [number, number];
const bbox = (pts: Pt[]): LngLatBounds => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
const inside = (b: LngLatBounds, p: Pt, margin: number) => {
  const dx = (b[2] - b[0]) * margin;
  const dy = (b[3] - b[1]) * margin;
  return p[0] > b[0] + dx && p[0] < b[2] - dx && p[1] > b[1] + dy && p[1] < b[3] - dy;
};

/**
 * One map: the address, the store and the gliding rider. `interactive` maps follow the rider until
 * the customer moves or zooms; "Re-centre" follows again. The preview in the order page does not
 * take gestures at all, so the page scrolls over it.
 */
function TrackingMap({ interactive, style, destination, rider, store, pickedUp }: { interactive: boolean; style: object; destination: { lat: number; lng: number }; rider: Pt | null; store: { lat: number; lng: number; name: string } | null; pickedUp: boolean }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const camera = useRef<CameraRef>(null);
  const bounds = useRef<LngLatBounds | null>(null);
  const followRef = useRef(true);
  const [follow, setFollow] = useState(true);
  const mapStyle = useMemo(() => mapStyleFor(env.mapsProvider === "ola" ? "ola" : "osm", env.olaMapsApiKey, undefined, env.mapStyleUrl) as string | StyleSpecification, []);
  const dest: Pt = [destination.lng, destination.lat];

  const frame = useCallback(
    (duration: number) => {
      const pts: Pt[] = [dest];
      if (rider) pts.push(rider);
      if (store && !pickedUp) pts.push([store.lng, store.lat]);
      if (pts.length === 1) camera.current?.easeTo({ center: dest, zoom: 15, duration });
      else camera.current?.fitBounds(bbox(pts), { padding: { top: 70, right: 50, bottom: 70, left: 50 }, duration });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dest[0], dest[1], rider?.[0], rider?.[1], store, pickedUp],
  );

  // Frame when something new appears (the store, the rider's first position, the pickup).
  const riderKnown = !!rider;
  useEffect(() => {
    if (followRef.current) frame(700);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [riderKnown, !!store, pickedUp]);

  // Following: move the camera only when the rider is leaving the view or the address is off screen.
  useEffect(() => {
    if (!rider || !followRef.current) return;
    const b = bounds.current;
    if (!b || !inside(b, rider, 0.12) || !inside(b, dest, 0)) frame(900);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rider?.[0], rider?.[1]]);

  return (
    <View style={style}>
      <MapLibreMap
        style={StyleSheet.absoluteFill}
        mapStyle={mapStyle}
        logo={false}
        attribution
        attributionPosition={{ bottom: 6, left: 6 }}
        dragPan={interactive}
        touchZoom={interactive}
        doubleTapZoom={interactive}
        doubleTapHoldZoom={interactive}
        touchRotate={false}
        touchPitch={false}
        onRegionWillChange={(e) => {
          if (interactive && e.nativeEvent.userInteraction && followRef.current) {
            followRef.current = false;
            setFollow(false);
          }
        }}
        onRegionDidChange={(e) => {
          bounds.current = e.nativeEvent.bounds;
        }}
      >
        <Camera ref={camera} initialViewState={{ center: dest, zoom: 14 }} />
        <Marker id="destination" lngLat={dest} anchor="bottom">
          <Pin color={c.primary} label={word("orders.deliveryAddress")} />
        </Marker>
        {store ? (
          <Marker id="store" lngLat={[store.lng, store.lat]} anchor="bottom">
            <Pin color={c.mintInk} label={store.name} />
          </Marker>
        ) : null}
        {rider ? (
          <Marker id="rider" lngLat={rider} anchor="center">
            <View accessibilityLabel={word("orders.deliveryPartner")} style={styles.rider}>
              <Text style={styles.riderIcon}>🛵</Text>
            </View>
          </Marker>
        ) : null}
      </MapLibreMap>
      {interactive && !follow ? (
        <Pressable
          onPress={() => {
            followRef.current = true;
            setFollow(true);
            frame(700);
          }}
          style={[styles.chip, styles.recentre]}
          accessibilityRole="button"
          accessibilityLabel={word("orders.reCentreTheMap")}
        >
          <Typography variant="label" weight="semibold">{word("common.reCentre")}</Typography>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The preview in the page, the full-screen map on a tap, and what goes under both. */
function MapCard({ common, below, title = word("common.liveDeliveryMap") }: { common: { destination: { lat: number; lng: number }; rider: Pt | null; store: { lat: number; lng: number; name: string } | null; pickedUp: boolean }; below: React.ReactNode; title?: string }) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.wrap}>
      <View>
        <TrackingMap interactive={false} style={styles.preview} {...common} />
        {/* A see-through layer over the preview: taps open the full map, drags scroll the page. */}
        <Pressable onPress={() => setOpen(true)} style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={word("orders.openTheLiveMap")} />
        <View style={[styles.chip, styles.expand]} pointerEvents="none">
          <Typography variant="label" weight="semibold">{word("orders.tapToOpenThe")}</Typography>
        </View>
      </View>
      {below}

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)} presentationStyle="fullScreen">
        <SafeAreaView style={styles.full} edges={["top", "bottom"]}>
          <View style={styles.fullHeader}>
            <Typography variant="heading">{title}</Typography>
            <Pressable onPress={() => setOpen(false)} style={styles.close} accessibilityRole="button" accessibilityLabel={word("orders.closeTheMap")} hitSlop={8}>
              <Typography variant="label" weight="semibold">{word("common.close2")}</Typography>
            </Pressable>
          </View>
          <TrackingMap interactive style={{ flex: 1 }} {...common} />
          {below}
        </SafeAreaView>
      </Modal>
    </View>
  );
}

/**
 * Live delivery map (MapLibre, open source): our own map when it is set up, else OpenStreetMap
 * tiles ("osm"/"device") or Ola Maps ("ola"). Needs a development build (native module). A still
 * preview in the order page; tap it for the full-screen map.
 */
export function LiveMap(props: TrackingProps) {
  const { rider, info, infoLoading } = useOrderTracking(props);
  const shown = useGlide(rider);
  const eta = useDeliveryEta({ orderId: props.orderId }, !!props.riderId);
  const store = info?.store ?? null;
  const pickedUp = info?.picked_up ?? !!props.riderId;
  return (
    <MapCard
      common={{ destination: props.destination, rider: shown, store, pickedUp }}
      below={
        <>
          {props.riderAssigned ? <RiderCard info={info} loading={infoLoading} /> : null}
          <TrackingStatus rider={rider} destination={props.destination} eta={eta} stopsBefore={info?.stops_before} waiting={waitingText(props.riderId, props.riderAssigned)} />
        </>
      }
    />
  );
}

/**
 * The same map for the person an order was shared with (livemap): by the link, with the rider only
 * from pickup to delivery; no rider card (no photo or phone), the screen names the rider itself.
 */
export function SharedLiveMap({ token }: { token: string }) {
  const { data } = useSharedTrack(token, true);
  const rider = data?.rider ?? null;
  const shown = useGlide(rider);
  const eta = useDeliveryEta({ token }, !!rider);
  if (!data?.destination) return null;
  return (
    <MapCard
      common={{ destination: data.destination, rider: shown, store: data.store, pickedUp: data.picked_up }}
      below={<TrackingStatus rider={rider} destination={data.destination} eta={eta} stopsBefore={data.stops_before} waiting={sharedWaitingText(data)} />}
    />
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    wrap: { borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, overflow: "hidden", backgroundColor: c.card },
    preview: { height: 220, backgroundColor: c.mint },
    full: { flex: 1, backgroundColor: c.card },
    fullHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, paddingVertical: 8 },
    close: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: t.radius.pill, borderWidth: 1, borderColor: c.line, minHeight: 40, justifyContent: "center" },
    chip: { position: "absolute", backgroundColor: c.card, borderRadius: t.radius.pill, borderWidth: 1, borderColor: c.line, paddingHorizontal: 12, paddingVertical: 4, minHeight: 36, justifyContent: "center" },
    expand: { left: 8, top: 8 },
    recentre: { right: 12, bottom: 12 },
    pin: { width: 26, height: 26, borderRadius: 13, borderBottomRightRadius: 0, transform: [{ rotate: "45deg" }], borderWidth: 2, borderColor: c.card },
    rider: { width: 38, height: 38, borderRadius: 19, backgroundColor: c.gold, borderWidth: 3, borderColor: c.card, alignItems: "center", justifyContent: "center" },
    riderIcon: { fontSize: 19 },
  }),
);
