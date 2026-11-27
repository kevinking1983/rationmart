import { createTrackingApi, type OrderRider, type RiderPosition } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Image, Linking, Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { supabase } from "@/lib/supabase";

export interface TrackingProps {
  orderId: string;
  /** The rider whose live position may be shown (only once the order is picked up). */
  riderId: string | null;
  /** A rider is assigned: their details show from then on, before the position does. */
  riderAssigned: boolean;
  /** Order status, so the rider details refresh when it changes. */
  status: string;
  destination: { lat: number; lng: number };
}

const tracking = createTrackingApi(supabase);

/** The rider's live position (realtime) and who the rider is (from assignment). */
export function useOrderTracking({ orderId, riderId, riderAssigned, status }: TrackingProps) {
  const [rider, setRider] = useState<RiderPosition | null>(null);
  useEffect(() => {
    if (!riderId) return;
    tracking.getRiderPosition(riderId).then((p) => p && setRider(p)).catch(() => undefined);
    return tracking.subscribeRider(riderId, setRider);
  }, [riderId]);
  const info = useQuery({
    queryKey: ["order-rider", orderId, status, riderAssigned],
    queryFn: () => tracking.orderRider(orderId),
    enabled: riderAssigned,
    staleTime: 30_000,
  });
  return { rider, info: info.data ?? null, infoLoading: info.isLoading && riderAssigned };
}

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** A position that glides to each new target over about a second, instead of jumping. */
export function useGlide(target: { lat: number; lng: number } | null): [number, number] | null {
  const [shown, setShown] = useState<[number, number] | null>(null);
  const current = useRef<[number, number] | null>(null);
  useEffect(() => {
    if (!target) return;
    const to: [number, number] = [target.lng, target.lat];
    const from = current.current;
    if (!from) {
      current.current = to;
      setShown(to);
      return;
    }
    const start = Date.now();
    const ms = 1200;
    // About 25 updates a second: smooth on screen without re-rendering the map every frame.
    const timer = setInterval(() => {
      const t = Math.min(1, (Date.now() - start) / ms);
      const k = ease(t);
      const p: [number, number] = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
      current.current = p;
      setShown(p);
      if (t >= 1) clearInterval(timer);
    }, 40);
    return () => clearInterval(timer);
  }, [target?.lat, target?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  return shown;
}

/** Who is bringing the order: name, photo, deliveries done and a call button while it is on its way. */
export function RiderCard({ info, loading }: { info: OrderRider | null; loading: boolean }) {
  if (loading || !info) {
    return (
      <View style={styles.card}>
        <Typography variant="caption" tone="muted">Delivery partner assigned…</Typography>
      </View>
    );
  }
  const phone = info.phone?.replace(/^\+/, "");
  return (
    <View style={styles.card}>
      {info.avatar_url ? (
        <Image source={{ uri: info.avatar_url }} style={styles.avatar} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.avatar, styles.initial]}>
          <Typography variant="label" weight="bold">{info.first_name.charAt(0).toUpperCase()}</Typography>
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Typography variant="label" weight="semibold" numberOfLines={1}>{info.first_name} is your delivery partner</Typography>
        <Typography variant="caption" tone="muted" numberOfLines={2}>
          {info.picked_up ? "Has your order and is on the way" : info.store ? `Heading to ${info.store.name} to pick up your order` : "Heading to the store to pick up your order"}
          {info.deliveries ? ` · ${info.deliveries} ${info.deliveries === 1 ? "delivery" : "deliveries"} with RationMart` : ""}
        </Typography>
      </View>
      {phone ? (
        <Pressable onPress={() => void Linking.openURL(`tel:+${phone}`)} style={styles.call} accessibilityRole="button" accessibilityLabel={`Call ${info.first_name}`}>
          <Typography variant="label" weight="semibold" style={{ color: colors.textOnPrimary }}>Call</Typography>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  initial: { backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  call: { backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, minHeight: 40, justifyContent: "center" },
});
