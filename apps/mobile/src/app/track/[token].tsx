import Ionicons from "@expo/vector-icons/Ionicons";
import { SHARE_TOKEN, describeForOthersError, formatSlot } from "@ration/api";
import type { OrderStatus } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { forOthers } from "@/components/forOthers/api";
import { LoginPrompt } from "@/components/LoginPrompt";
import { SharedMapOrFallback } from "@/components/orders/MapOrFallback";
import { isActive, STATUS_LABEL } from "@/components/orders/status";
import { Timeline } from "@/components/orders/Timeline";
import { Button, Screen, Typography } from "@/components/ui";
import { goBack } from "@/lib/nav";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/**
 * A shared order (https://rationmart.in/track/<token>, docs/for-others.md): the person it was sent
 * to follows it in the app, logged in. Only the progress shows: the live map (livemap: the address,
 * the store and the rider from pickup to delivery, with the time), the timeline, when it arrives,
 * the store, the delivery partner's first name, the orderer's first name and how many items; never
 * prices, numbers or the street.
 * The customer opening their own link goes to their full order instead.
 */
export default function TrackScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  const { token = "" } = useLocalSearchParams<{ token: string }>();
  const signedIn = useAuth((st) => st.status === "signed_in");
  const valid = SHARE_TOKEN.test(token);
  const view = useQuery({
    queryKey: ["shared-order", token],
    queryFn: () => forOthers.share.view(token),
    enabled: signedIn && valid,
    retry: false,
    // While it moves, look again every half minute.
    refetchInterval: (q) => (q.state.data && isActive(q.state.data.status as OrderStatus) ? 30_000 : false),
  });
  const o = view.data;
  useEffect(() => {
    if (o?.is_mine && o.order_id) router.replace({ pathname: "/order/[id]", params: { id: o.order_id } });
  }, [o?.is_mine, o?.order_id]);

  const header = (
    <View style={s.header}>
      <Pressable onPress={() => goBack()} hitSlop={8} style={s.round} accessibilityRole="button" accessibilityLabel={word("common.back")}>
        <Ionicons name="chevron-back" size={20} color={c.ink} />
      </Pressable>
      <Typography variant="heading" weight="heavy" accessibilityRole="header" style={{ flex: 1 }}>{word("track.followADelivery")}</Typography>
    </View>
  );

  if (!signedIn) {
    return (
      <Screen padded={false}>
        {header}
        <LoginPrompt icon="navigate-outline" title={word("track.someoneSentYouA")} body={word("track.logInToFollow")} next={`/track/${token}`} reason={word("track.logInToFollowThe")} />
      </Screen>
    );
  }

  const status = (o?.status ?? "placed") as OrderStatus;
  const active = !!o && isActive(status);
  const when = !o ? null
    : o.delivered_at ? `Delivered at ${clock(o.delivered_at)}`
    : active && o.slot_start && o.slot_end ? `Arriving ${formatSlot({ slot_start: o.slot_start, slot_end: o.slot_end })}`
    : active && o.promised_at ? `Arriving by ${clock(o.promised_at)}`
    : null;

  return (
    <Screen padded={false}>
      {header}
      {!valid || view.isError ? (
        <View style={s.notice}>
          <Ionicons name="link-outline" size={44} color={c.mintInk} />
          <Typography variant="heading" center>{word("track.thisLinkIsnT")}</Typography>
          <Typography tone="muted" center>{valid ? describeForOthersError(view.error) : word("track.thisLinkDoesnT")}</Typography>
          <Button title={word("common.shopOnRationmart")} onPress={() => router.replace("/(tabs)")} />
        </View>
      ) : !o || o.is_mine ? (
        <ActivityIndicator color={c.primaryInk} style={{ marginTop: 40 }} accessibilityLabel={word("common.loading")} />
      ) : (
        <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: 24 + insets.bottom }]}>
          <View style={s.hero}>
            <Typography variant="small" weight="heavy" tone="goldOnGreen" style={{ letterSpacing: 0.6 }}>
              {o.from_first_name ? word("track.from", { from_first_name: o.from_first_name.toUpperCase() }) : word("common.aDeliveryForYou")}
            </Typography>
            <Typography variant="title" tone="onPrimary">{STATUS_LABEL[status] ?? word("common.onItsWay")}</Typography>
            {when ? <Typography variant="label" tone="onPrimaryMuted">{when}</Typography> : null}
          </View>

          {/* livemap: the same live map as the customer's (no prices, no phones), from the link. */}
          {active ? <SharedMapOrFallback token={token} /> : null}

          {active || status === "delivered" ? (
            <View style={s.card}>
              <Timeline status={status} events={o.timeline} />
            </View>
          ) : null}

          <View style={s.card}>
            {o.rider_first_name && active ? <Line icon="bicycle-outline" text={word("track.isBringingIt", { rider_first_name: o.rider_first_name })} /> : null}
            {o.store_name ? <Line icon="storefront-outline" text={word("track.packedAt", { store_name: o.store_name })} /> : null}
            <Line icon="bag-handle-outline" text={`${o.items} ${o.items === 1 ? word("common.item3") : word("common.items2")}${o.units > o.items ? word("track.inAll", { units: o.units }) : ""}`} />
            {o.area ? <Line icon="location-outline" text={`${o.receiver_first_name ? word("track.for", { receiver_first_name: o.receiver_first_name }) : ""}${o.area}`} /> : null}
          </View>

          <View style={s.end}>
            <Typography variant="cardTitle" tone="onPrimary">{word("track.dailyNeedsInMinutes")}</Typography>
            <Typography variant="caption" tone="onPrimaryMuted">{word("track.groceriesFromRationmartPacked")}</Typography>
            <Button title={word("common.shopOnRationmart")} variant="accent" size="sm" onPress={() => router.replace("/(tabs)")} style={{ alignSelf: "flex-start", marginTop: 6 }} />
          </View>
        </ScrollView>
      )}
    </Screen>
  );
}

function Line({ icon, text }: { icon: React.ComponentProps<typeof Ionicons>["name"]; text: string }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <View style={s.line}>
      <Ionicons name={icon} size={18} color={c.primaryInk} />
      <Typography variant="label" style={{ flex: 1 }}>{text}</Typography>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, backgroundColor: c.card, borderBottomWidth: 1, borderBottomColor: c.line },
    round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c.line, alignItems: "center", justifyContent: "center" },
    scroll: { padding: 12, gap: 12 },
    hero: { backgroundColor: c.primary, borderRadius: t.radius.tile, padding: 16, gap: 4 },
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 10 },
    line: { flexDirection: "row", alignItems: "center", gap: 10 },
    end: { backgroundColor: c.primaryDark, borderRadius: t.radius.tile, padding: 16, gap: 4 },
    notice: { alignItems: "center", gap: 12, padding: 24, marginTop: 24 },
  }),
);
