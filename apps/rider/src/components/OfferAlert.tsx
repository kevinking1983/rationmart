import Ionicons from "@expo/vector-icons/Ionicons";
import { offerDropLine, offerPayLine, offerTipLine, type RiderOffer } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Modal, StyleSheet, Vibration, View } from "react-native";

import { BrandMark } from "@/components/BrandMark";
import { Button, Typography } from "@/components/ui";
import { riderApi, riderAppApi } from "@/lib/api";
import { queryKeys } from "@/lib/query";
import { tapError } from "@/lib/taps";
import { makeStyles, useTheme } from "@/lib/theme";
import { formatInr } from "@ration/shared";

/**
 * An order given to the rider automatically: a full-screen alert that vibrates until answered,
 * with the seconds left to accept it (rider_rules.offer_accept_s). Not accepted in time, RATION
 * gives it to the next rider. Checked every 10 seconds while online, and at once when a push
 * arrives. The card shows the store, the items, the cash to collect and (point 219, 0197) how far the
 * trip goes and what it pays, as My tab counts it: the drop's area name and km, drop + km pay or the
 * minimum, and a tip already given. Kept in memory only, like the rest of the offer.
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
  const styles = useStyles();
  const { colors: c } = useTheme();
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
  const drop = offerDropLine(offer);
  const pay = offerPayLine(offer, formatInr);
  const tip = offerTipLine(offer, formatInr);
  return (
    <Modal visible animationType="slide" onRequestClose={() => undefined}>
      <View style={styles.wrap} accessibilityViewIsModal>
        <BrandMark variant="horizontal" coin={36} style={styles.brand} />
        <Ionicons name="notifications" size={48} color={c.goldOnGreen} />
        <Typography variant="title" tone="onDark" center accessibilityRole="header">New order for you</Typography>
        <Typography variant="display" tone="onDark" center accessibilityLiveRegion="polite" accessibilityLabel={`${left} seconds left to accept`}>
          {over ? "Time is up" : `${left} s`}
        </Typography>
        <View style={styles.card}>
          <Typography variant="eyebrow">PICK UP FROM</Typography>
          <Typography variant="heading">{offer.store}</Typography>
          <View style={styles.row}>
            <Typography variant="label" tone="muted" style={{ flex: 1 }}>#{offer.order_number} · {offer.items} {offer.items === 1 ? "item" : "items"}</Typography>
            <Typography variant="label" weight="heavy" tone={offer.cash_to_collect > 0 ? "gold" : "mint"}>{offer.cash_to_collect > 0 ? `Collect ${formatInr(offer.cash_to_collect)}` : "Prepaid"}</Typography>
          </View>
          {drop || pay || tip ? (
            // Point 219: how far the trip goes and what it pays, worked out on the server and shown from memory only
            // (the phone rule): the drop's area name, never the address, name or phone.
            <View style={styles.trip} accessible accessibilityLabel={[drop, pay, tip].filter(Boolean).join(". ")}>
              {drop ? <Typography variant="label" weight="bold">{drop}</Typography> : null}
              {pay ? <Typography variant="label" weight="heavy" tone="primary">{pay}</Typography> : null}
              {tip ? <Typography variant="label" weight="heavy" tone="gold">{tip}</Typography> : null}
            </View>
          ) : null}
        </View>
        {error ? <Typography variant="label" tone="goldOnGreen" center accessibilityLiveRegion="polite">{error}</Typography> : null}
        <Button title={over ? "Check if it is still yours" : "Accept order"} variant="accent" size="lg" fullWidth loading={accept.isPending} disabled={decline.isPending}
                onPress={() => { setError(null); accept.mutate(); }} />
        <Button title="Decline" variant="secondary" fullWidth loading={decline.isPending} disabled={accept.isPending}
                onPress={() => { setError(null); decline.mutate(); }} />
        <Typography variant="caption" tone="onPrimaryMuted" center>Not accepted in time, the order goes to the next rider.</Typography>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    // Deep green, the whole screen: an offer must not be missed. Gold Accept (dark ink) stands out on it.
    wrap: { flex: 1, backgroundColor: c.primaryDark, padding: t.space.xxl, justifyContent: "center", alignItems: "center", gap: t.space.lg },
    brand: { marginBottom: t.space.sm },
    card: { alignSelf: "stretch", backgroundColor: c.card, borderRadius: t.radius.box, padding: t.space.lg, gap: t.space.xs },
    row: { flexDirection: "row", alignItems: "center", gap: t.space.sm },
    trip: { borderTopWidth: 1, borderTopColor: c.lineSoft, paddingTop: t.space.sm, marginTop: t.space.xs, gap: t.space.xs },
  }),
);
