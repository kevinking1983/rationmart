import Ionicons from "@expo/vector-icons/Ionicons";
import type { RiderOffer } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Modal, StyleSheet, Vibration, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { riderApi, riderAppApi } from "@/lib/api";
import { queryKeys } from "@/lib/query";
import { tapError } from "@/lib/taps";
import { formatInr } from "@ration/shared";

/**
 * An order given to the rider automatically: a full-screen alert that vibrates until answered,
 * with the seconds left to accept it (rider_rules.offer_accept_s). Not accepted in time, RATION
 * gives it to the next rider. Checked every 10 seconds while online, and at once when a push
 * arrives.
 */
export function OfferAlert({ online }: { online: boolean }) {
  const qc = useQueryClient();
  const offers = useQuery({ queryKey: queryKeys.offers, queryFn: riderAppApi.rider.offers, enabled: online, refetchInterval: online ? 10_000 : false });
  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener(() => void qc.invalidateQueries({ queryKey: queryKeys.offers }));
    return () => sub.remove();
  }, [qc]);
  // The first open offer; the clock runs from when the server's answer arrived.
  const offer = online ? offers.data?.[0] : undefined;
  return offer ? <OfferModal key={offer.order_id} offer={offer} receivedAt={offers.dataUpdatedAt} /> : null;
}

function OfferModal({ offer, receivedAt }: { offer: RiderOffer; receivedAt: number }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const deadline = useRef(receivedAt + offer.seconds_left * 1000);
  const [left, setLeft] = useState(offer.seconds_left);
  useEffect(() => {
    const t = setInterval(() => setLeft(Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000))), 500);
    // A long, repeating vibration until the rider answers.
    Vibration.vibrate([0, 700, 500], true);
    return () => {
      clearInterval(t);
      Vibration.cancel();
    };
  }, []);
  const done = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.offers });
    void qc.invalidateQueries({ queryKey: queryKeys.active });
  };
  const accept = useMutation({
    mutationFn: () => riderAppApi.rider.accept(offer.order_id),
    onSuccess: () => {
      done();
      router.push({ pathname: "/order/[id]", params: { id: offer.order_id } });
    },
    onError: (e) => {
      setError(tapError(e));
      done();
    },
  });
  const decline = useMutation({
    mutationFn: () => riderApi.decline(offer.order_id, "Declined the offer"),
    onSuccess: done,
    onError: (e) => setError(tapError(e)),
  });
  const over = left <= 0;
  return (
    <Modal visible animationType="slide" onRequestClose={() => undefined}>
      <View style={styles.wrap} accessibilityViewIsModal>
        <Ionicons name="notifications" size={48} color={colors.accent} />
        <Typography variant="title" tone="onDark" center accessibilityRole="header">New order for you</Typography>
        <Typography variant="display" tone="onDark" center accessibilityLiveRegion="polite" accessibilityLabel={`${left} seconds left to accept`}>
          {over ? "Time is up" : `${left} s`}
        </Typography>
        <View style={styles.card}>
          <Typography variant="heading">#{offer.order_number}</Typography>
          <Typography tone="muted">Pick up from {offer.store}</Typography>
          <Typography variant="label">{offer.items} {offer.items === 1 ? "item" : "items"} · {offer.cash_to_collect > 0 ? `collect ${formatInr(offer.cash_to_collect)}` : "prepaid"}</Typography>
        </View>
        {error ? <Typography variant="label" style={{ color: colors.accent }} center accessibilityLiveRegion="polite">{error}</Typography> : null}
        <Button title={over ? "Check if it is still yours" : "Accept order"} variant="accent" size="lg" fullWidth loading={accept.isPending} disabled={decline.isPending}
                onPress={() => { setError(null); accept.mutate(); }} />
        <Button title="Decline" variant="secondary" fullWidth loading={decline.isPending} disabled={accept.isPending}
                onPress={() => { setError(null); decline.mutate(); }} />
        <Typography variant="caption" tone="onDark" center style={{ opacity: 0.8 }}>Not accepted in time, the order goes to the next rider.</Typography>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.primaryDark, padding: spacing.xxl, justifyContent: "center", alignItems: "center", gap: spacing.lg },
  card: { alignSelf: "stretch", backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.xs },
});
