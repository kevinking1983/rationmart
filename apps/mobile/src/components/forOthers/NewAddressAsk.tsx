import { useQuery } from "@tanstack/react-query";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { makeStyles } from "@/lib/theme";
import { useLocation } from "@/stores/location";

import { sameSpot } from "../cart/checkoutRules";
import { forOthers } from "./api";
import { EMPTY_DRAFT, useWho } from "./who";
import { useOneTimeActive } from "./WhoSheet";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { backgroundColor: c.cream, borderRadius: t.radius.box, padding: 14, gap: 6, marginTop: 12 },
    eyebrow: { letterSpacing: 0.6 },
    row: { flexDirection: "row", gap: 8, flexWrap: "wrap", marginTop: 4 },
    yes: { backgroundColor: c.primary, borderRadius: 10, paddingHorizontal: 12, minHeight: t.touch - 4, justifyContent: "center" },
    no: { borderWidth: 1.5, borderColor: c.goldInk, borderRadius: 10, paddingHorizontal: 12, minHeight: t.touch - 4, justifyContent: "center" },
  }),
);

/**
 * "This isn't one of your saved addresses. Is this order for someone else?" (the WhoFor mockup):
 * asked once for a picked point that is not saved, when address_is_new says it is far from every
 * address of the customer's own (a fixed rule in Console > Settings; false while they have none).
 */
export function NewAddressAsk() {
  const s = useStyles();
  const location = useLocation((st) => st.location);
  const askedAt = useWho((w) => w.askedAt);
  const set = useWho((w) => w.set);
  const oneTime = useOneTimeActive();
  const point = location && !location.addressId && !oneTime && !sameSpot(askedAt, location) ? location : null;
  const isNew = useQuery({
    queryKey: ["address-is-new", point?.lat, point?.lng],
    queryFn: () => forOthers.addressIsNew(point!.lat, point!.lng),
    enabled: !!point,
    staleTime: 10 * 60_000,
    retry: false,
  });
  if (!point || !isNew.data) return null;
  const yes = () =>
    set({
      askedAt: { lat: point.lat, lng: point.lng },
      open: true,
      tab: "someone_else",
      draft: { ...EMPTY_DRAFT, point: { lat: point.lat, lng: point.lng, house: "", area: point.line1, landmark: null, city: point.city, state: point.state, pincode: point.pincode, requestId: null } },
    });
  return (
    <View style={s.box} accessibilityLiveRegion="polite">
      <Typography variant="micro" weight="heavy" tone="gold" style={s.eyebrow}>{word("forOthers.aNewAddress")}</Typography>
      <Typography variant="body" weight="heavy">{word("common.thisIsnTOne")}</Typography>
      <View style={s.row}>
        <Pressable onPress={yes} style={s.yes} accessibilityRole="button"><Typography variant="caption" weight="heavy" tone="onPrimary">{word("common.yesAddWhoReceives")}</Typography></Pressable>
        <Pressable onPress={() => set({ askedAt: { lat: point.lat, lng: point.lng } })} style={s.no} accessibilityRole="button"><Typography variant="caption" weight="bold" tone="gold">{word("common.noItSFor")}</Typography></Pressable>
      </View>
    </View>
  );
}
