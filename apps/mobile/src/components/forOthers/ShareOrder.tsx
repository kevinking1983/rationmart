import Ionicons from "@expo/vector-icons/Ionicons";
import { describeForOthersError, orderShareMessage, orderShareUrl } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Share, StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

import { firstNameOf } from "../cart/checkoutRules";
import { SITE_URL, forOthers } from "./api";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.box, borderWidth: 1, borderColor: c.line, padding: 14, gap: 10 },
    head: { flexDirection: "row", alignItems: "center", gap: 12 },
    icon: { width: t.fs(40), height: t.fs(40), borderRadius: t.fs(20), backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
    row: { flexDirection: "row", gap: 16, alignItems: "center", flexWrap: "wrap" },
  }),
);

/**
 * "Share with <receiver>" on an open order (docs/for-others.md): a private link through WhatsApp
 * or any app (the phone's share menu; no SMS). It shows only the order's progress, never prices or
 * phone numbers, and opens in the RationMart app. Sharing can be turned off at once.
 */
export function ShareOrder({ orderId, receiverName, forOther }: { orderId: string; receiverName: string | null; forOther: boolean }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const key = ["order-share", orderId];
  const [error, setError] = useState<string | null>(null);
  const mine = useQuery({ queryKey: key, queryFn: () => forOthers.share.mine(orderId), staleTime: 30_000 });
  const first = forOther ? firstNameOf(receiverName) : null;
  const share = useMutation({
    mutationFn: async () => {
      const token = await forOthers.share.create(orderId);
      await qc.invalidateQueries({ queryKey: key });
      await Share.share({ message: orderShareMessage(orderShareUrl(SITE_URL, token), first) });
    },
    onSuccess: () => setError(null),
    onError: (e) => setError(describeForOthersError(e)),
  });
  const stop = useMutation({
    mutationFn: () => forOthers.share.stop(orderId),
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => setError(describeForOthersError(e)),
  });
  const on = !!mine.data?.working;
  return (
    <View style={s.card}>
      <View style={s.head}>
        <View style={s.icon}><Ionicons name="share-social-outline" size={20} color={c.primaryInk} /></View>
        <View style={{ flex: 1 }}>
          <Typography variant="body" weight="heavy">{first ? `Let ${first} follow the delivery` : "Let someone follow the delivery"}</Typography>
          <Typography variant="caption" tone="muted">
            {on ? "Sharing is on. They see where the order is and who's bringing it, never prices or numbers." : "Send a private link. They see where the order is and who's bringing it, in the RationMart app."}
          </Typography>
        </View>
      </View>
      {on ? (
        <View style={s.row}>
          <Button title={first ? `Share with ${first} again` : "Share again"} variant="secondary" size="sm" loading={share.isPending} onPress={() => share.mutate()} />
          <Pressable onPress={() => stop.mutate()} disabled={stop.isPending} hitSlop={8} accessibilityRole="button">
            <Typography variant="label" weight="bold" tone="danger">Turn sharing off</Typography>
          </Pressable>
        </View>
      ) : (
        <Button title={first ? `Share with ${first}` : "Share the delivery"} size="sm" loading={share.isPending} onPress={() => share.mutate()} style={{ alignSelf: "flex-start" }} />
      )}
      {error ? <Typography variant="caption" tone="danger">{error}</Typography> : null}
    </View>
  );
}
