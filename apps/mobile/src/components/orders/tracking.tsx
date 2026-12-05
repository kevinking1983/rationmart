import { createTrackingApi, distanceMetres, etaLine, lastUpdatedLine, sharedTrackRefetchMs, stopsBeforeLine, type DeliveryEta, type OrderRider, type RiderPosition, type SharedTrack } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Image } from "expo-image";
import { Linking, Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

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

/**
 * The time on the map (the delivery-eta function: the road route, or the distance only), refreshed
 * every 20 seconds while the rider is on the way (positions arrive every 10 seconds).
 */
export function useDeliveryEta(by: { orderId: string } | { token: string }, onTheWay: boolean): DeliveryEta | null {
  const key = "token" in by ? `t:${by.token}` : `o:${by.orderId}`;
  const q = useQuery({
    queryKey: ["delivery-eta", key],
    queryFn: () => tracking.eta(by),
    enabled: onTheWay,
    refetchInterval: onTheWay ? 20_000 : false,
    retry: false,
  });
  return onTheWay ? (q.data ?? null) : null;
}

/**
 * A shared order's map by its link (livemap): what share_track gives, asked again every 10 seconds
 * while the order is on its way (the receiver has no live channel of their own; the rider reports
 * every 10 seconds then), every 30 seconds before pickup.
 */
export function useSharedTrack(token: string, enabled: boolean): { data: SharedTrack | null; error: unknown } {
  const q = useQuery({
    queryKey: ["shared-track", token],
    queryFn: () => tracking.sharedTrack(token),
    enabled,
    retry: false,
    // Stops once delivered or once the link stopped working (rv-share review).
    refetchInterval: (query) => sharedTrackRefetchMs(query.state.data, query.state.error),
  });
  return { data: q.data ?? null, error: q.error };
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

/** The rider's position as the status line needs it. */
type Reported = { lat: number; lng: number; updated_at: string };

/**
 * Under the map: the time from the road route ("About 6 min · 1.8 km by road") or the distance only
 * ("1.2 km away"), never a guessed time; "1 stop before yours" when the rider has another drop
 * first; "Last updated location" with its time. The same words as the website (packages/api).
 */
export function TrackingStatus({ rider, destination, eta, stopsBefore, waiting }: { rider: Reported | null; destination: { lat: number; lng: number }; eta: DeliveryEta | null; stopsBefore: number | null | undefined; waiting: string }) {
  const styles = useStyles();
  const line = rider ? etaLine(eta, distanceMetres(rider, destination)) : null;
  const stops = rider ? stopsBeforeLine(eta?.on_the_way ? eta.stops_before : stopsBefore) : null;
  return (
    <View style={styles.footer} accessibilityLiveRegion="polite">
      {rider && line ? (
        <>
          <Typography variant="label" weight="bold">{line}</Typography>
          {stops ? <Typography variant="caption">{stops}</Typography> : null}
          <Typography variant="caption" tone="muted">{lastUpdatedLine(rider.updated_at)}</Typography>
        </>
      ) : (
        <Typography variant="caption" tone="muted">{waiting}</Typography>
      )}
    </View>
  );
}

export const waitingText = (riderId: string | null, riderAssigned: boolean) =>
  riderId ? word("orders.waitingForTheDelivery") : riderAssigned ? word("orders.liveLocationShowsOnceYour") : word("orders.aDeliveryPartnerIsAssigned");

/** The same for the person an order was shared with. */
export const sharedWaitingText = (d: Pick<SharedTrack, "picked_up" | "rider_assigned">) =>
  d.picked_up ? word("orders.waitingForTheDelivery") : d.rider_assigned ? word("orders.liveLocationShowsOnce") : word("orders.aDeliveryPartnerIs");

/** Who is bringing the order: name, photo, deliveries done and a call button while it is on its way. */
export function RiderCard({ info, loading }: { info: OrderRider | null; loading: boolean }) {
  const styles = useStyles();
  if (loading || !info) {
    return (
      <View style={styles.card}>
        <Typography variant="caption" tone="muted">{word("common.deliveryPartnerAssigned")}</Typography>
      </View>
    );
  }
  const phone = info.phone?.replace(/^\+/, "");
  return (
    <View style={styles.card}>
      {info.avatar_url ? (
        // A person's photo: shown from memory only, never saved on the phone (point 24).
        <Image source={{ uri: info.avatar_url }} cachePolicy="memory" style={styles.avatar} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.avatar, styles.initial]}>
          <Typography variant="label" weight="bold" tone="onGold">{info.first_name.charAt(0).toUpperCase()}</Typography>
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Typography variant="label" weight="semibold" numberOfLines={1}>{info.first_name}{word("common.isYourDeliveryPartner")}</Typography>
        <Typography variant="caption" tone="muted" numberOfLines={2}>
          {info.picked_up ? word("common.hasYourOrderAnd") : info.store ? word("common.headingToToPick", { name: info.store.name }) : word("common.headingToTheStore")}
          {info.deliveries ? word("common.withRationmart", { deliveries: info.deliveries, value: info.deliveries === 1 ? word("common.delivery2") : word("common.deliveries") }) : ""}
        </Typography>
      </View>
      {phone ? (
        <Pressable onPress={() => void Linking.openURL(`tel:+${phone}`)} style={styles.call} accessibilityRole="button" accessibilityLabel={word("common.call", { first_name: info.first_name })}>
          <Typography variant="label" weight="heavy" tone="onPrimary">{word("orders.call")}</Typography>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    footer: { gap: 2, paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.card },
    card: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.card },
    avatar: { width: 44, height: 44, borderRadius: 22 },
    initial: { backgroundColor: c.gold, alignItems: "center", justifyContent: "center" },
    call: { backgroundColor: c.primary, borderRadius: t.radius.pill, paddingHorizontal: 18, paddingVertical: 8, minHeight: t.touch - 4, justifyContent: "center" },
  }),
);
