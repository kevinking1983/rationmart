import Ionicons from "@expo/vector-icons/Ionicons";
import { mapStyleFor } from "@ration/api";
import { Camera, Map as MapLibreMap, type CameraRef, type StyleSpecification } from "@maplibre/maplibre-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";

import { radius, spacing } from "@/constants/theme";
import { makeStyles, useTheme } from "@/lib/theme";
import { env } from "@/lib/env";
import type { GeoPoint } from "@/lib/maps";
import { word } from "@ration/shared/src/words";

export interface PinMapProps {
  center: GeoPoint;
  /** Called with the spot under the pin after the user drags the map or taps a spot on it. */
  onMove: (point: GeoPoint) => void;
  /** Starting zoom: 17 shows streets and buildings; lower when the start point is only a city. */
  zoom?: number;
  /** "Find me" button on the map (hidden when not given). */
  onLocate?: () => void;
  locating?: boolean;
}

const same = (a: GeoPoint, b: GeoPoint) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;

/**
 * Map with a fixed centre pin, like the website: drag the map (or tap a spot) until the pin sits on
 * the door. Fills its parent. Needs a development build (MapLibre is a native module); see PinMapOrNothing.
 */
export function PinMap({ center, onMove, zoom = 17, onLocate, locating }: PinMapProps) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const camera = useRef<CameraRef>(null);
  const mapStyle = useMemo(() => mapStyleFor(env.mapsProvider === "ola" ? "ola" : "osm", env.olaMapsApiKey, undefined, env.mapStyleUrl) as string | StyleSpecification, []);
  // Where the map is centred now. A new centre from outside (search, "find me") moves the map;
  // the centre the map itself reported does not move it again.
  const shown = useRef<GeoPoint>(center);
  const zoomLevel = useRef(zoom);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (same(shown.current, center)) return;
    shown.current = center;
    camera.current?.easeTo({ center: [center.lng, center.lat], zoom: Math.max(zoomLevel.current, 15), duration: 500 });
  }, [center]);

  const placeAt = (point: GeoPoint) => {
    shown.current = point;
    onMove(point);
  };

  const zoomBy = (step: number) => {
    zoomLevel.current = Math.min(19, Math.max(4, zoomLevel.current + step));
    camera.current?.zoomTo(zoomLevel.current, { duration: 200 });
  };

  return (
    <View style={styles.wrap}>
      <MapLibreMap
        style={styles.map}
        mapStyle={mapStyle}
        logo={false}
        attribution
        attributionPosition={{ bottom: 6, left: 6 }}
        touchRotate={false}
        touchPitch={false}
        onRegionIsChanging={(e) => {
          if (e.nativeEvent.userInteraction && !dragging) setDragging(true);
        }}
        onRegionDidChange={(e) => {
          zoomLevel.current = e.nativeEvent.zoom;
          setDragging(false);
          // Only the user's own gestures move the pin, not camera moves made in code.
          if (!e.nativeEvent.userInteraction) return;
          const [lng, lat] = e.nativeEvent.center;
          placeAt({ lat, lng });
        }}
        onPress={(e) => {
          // A tap puts that spot under the pin.
          const [lng, lat] = e.nativeEvent.lngLat;
          camera.current?.easeTo({ center: [lng, lat], duration: 300 });
          placeAt({ lat, lng });
        }}
      >
        <Camera ref={camera} initialViewState={{ center: [center.lng, center.lat], zoom }} />
      </MapLibreMap>

      {/* The pin's tip sits on the exact centre of the map; it lifts while the map moves. */}
      <View pointerEvents="none" style={styles.pinHolder}>
        <View style={[styles.pinBody, dragging && styles.pinLifted]} accessibilityLabel={word("location.deliveryPin")}>
          <View style={styles.pin} />
        </View>
        <View style={[styles.pinShadow, dragging && styles.pinShadowLifted]} />
      </View>

      <View style={styles.controls}>
        {onLocate ? (
          <Pressable onPress={onLocate} disabled={locating} style={styles.control} accessibilityRole="button" accessibilityLabel={word("location.moveThePinTo")}>
            {locating ? <ActivityIndicator size="small" color={c.primaryInk} /> : <Ionicons name="locate" size={22} color={c.primaryInk} />}
          </Pressable>
        ) : null}
        <View style={styles.zoom}>
          <Pressable onPress={() => zoomBy(1)} style={styles.zoomButton} accessibilityRole="button" accessibilityLabel={word("location.zoomIn")}>
            <Ionicons name="add" size={22} color={c.ink} />
          </Pressable>
          <View style={styles.zoomDivider} />
          <Pressable onPress={() => zoomBy(-1)} style={styles.zoomButton} accessibilityRole="button" accessibilityLabel={word("location.zoomOut")}>
            <Ionicons name="remove" size={22} color={c.ink} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const PIN = 32;
const shadowOf = (color: string) => ({ shadowColor: color, shadowOpacity: 0.18, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 });
const useStyles = makeStyles((c) =>
  StyleSheet.create({
    wrap: { flex: 1, overflow: "hidden", backgroundColor: c.mint },
    map: { flex: 1 },
    pinHolder: { position: "absolute", left: "50%", top: "50%", width: PIN, marginLeft: -PIN / 2, marginTop: -(PIN + 8), alignItems: "center" },
    pinBody: { alignItems: "center" },
    pinLifted: { transform: [{ translateY: -10 }] },
    pin: { width: PIN, height: PIN, borderRadius: PIN / 2, borderBottomRightRadius: 0, transform: [{ rotate: "45deg" }], backgroundColor: c.primary, borderWidth: 3, borderColor: c.card, ...shadowOf(c.shadow) },
    pinShadow: { marginTop: 6, width: 10, height: 4, borderRadius: 2, backgroundColor: c.shadow, opacity: 0.3 },
    pinShadowLifted: { width: 14, opacity: 0.5 },
    controls: { position: "absolute", right: spacing.md, bottom: spacing.xl, gap: spacing.sm, alignItems: "center" },
    control: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.card, alignItems: "center", justifyContent: "center", ...shadowOf(c.shadow) },
    zoom: { width: 44, borderRadius: radius.md, backgroundColor: c.card, overflow: "hidden", ...shadowOf(c.shadow) },
    zoomButton: { height: 44, alignItems: "center", justifyContent: "center" },
    zoomDivider: { height: 1, backgroundColor: c.lineSoft },
  }),
);
