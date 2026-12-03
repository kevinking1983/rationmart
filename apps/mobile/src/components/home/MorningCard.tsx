import { morningClockText } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { StyleSheet, View } from "react-native";

import { Button, Card, Typography } from "@/components/ui";
import { morningApi, useMyMornings } from "@/lib/api/morning";
import { makeStyles } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

/**
 * Home's Morning deliveries card (0144, morning build): only when a store brings morning deliveries
 * to the chosen address (signed in). Book, or the calendar when a booking is running.
 */
export function MorningCard() {
  const s = useStyles();
  const signedIn = useAuth((x) => x.status === "signed_in");
  const addressId = useLocation((x) => x.location?.addressId ?? null);
  const offer = useQuery({ queryKey: ["morning-offer", addressId], queryFn: () => morningApi.customer.offer(addressId), enabled: signedIn, staleTime: 5 * 60_000 });
  const mine = useMyMornings();
  if (!signedIn || !offer.data?.store) return null;
  const active = mine.data?.bookings.some((b) => b.status === "active");
  return (
    <View style={s.wrap}>
      <Card tone="cream">
        <Typography variant="micro" tone="gold">MORNING DELIVERIES · {morningClockText(offer.data.window_from).toUpperCase()} TO {morningClockText(offer.data.window_to).toUpperCase()}</Typography>
        <Typography variant="cardTitle">Milk, curd, bread, eggs and paneer at your door</Typography>
        <Typography variant="caption" tone="muted">Left in a bag with the rider&apos;s photo. No doorbell.</Typography>
        <Button title={active ? "Your calendar" : "Book"} variant={active ? "secondary" : "accent"} size="sm" onPress={() => router.push(active ? "/account/morning-calendar" : "/account/morning-book")} style={s.button} />
      </Card>
    </View>
  );
}

const useStyles = makeStyles((_c, t) =>
  StyleSheet.create({
    wrap: { paddingHorizontal: t.space.gutter, marginTop: t.space.md },
    button: { alignSelf: "flex-start", marginTop: t.space.sm },
  }),
);
