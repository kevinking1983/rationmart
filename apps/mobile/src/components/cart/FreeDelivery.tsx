import Ionicons from "@expo/vector-icons/Ionicons";
import { formatInr } from "@ration/shared";
import { StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

import { freeDelivery } from "./checkoutRules";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: c.mint, borderRadius: t.radius.tile, padding: 14, marginTop: 12 },
    tick: { width: t.fs(42), height: t.fs(42), borderRadius: t.fs(21), backgroundColor: c.primary, alignItems: "center", justifyContent: "center" },
    track: { height: 6, borderRadius: 3, backgroundColor: c.card, overflow: "hidden", marginTop: 6 },
    fill: { height: 6, borderRadius: 3, backgroundColor: c.primary },
  }),
);

/**
 * The top of the checkout (the Cart mockup): "Free delivery unlocked", or how much more unlocks it
 * with a progress bar, and when it arrives with how many items. The store's fees decide, and a
 * free-delivery coupon unlocks it too.
 */
export function FreeDelivery({ subtotal, fees, promise, items, deliveryFee }: {
  subtotal: number;
  fees: { delivery_fee: number; free_delivery_above: number } | null;
  /** "Arrives in about 10 minutes", "2-day delivery in your slot". */
  promise: string;
  items: number;
  /** The bill's delivery fee: 0 with a free-delivery coupon, which unlocks it too. */
  deliveryFee?: number;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const byFees = fees ? freeDelivery(subtotal, fees) : ({ kind: "none" } as const);
  const state = byFees.kind === "short" && deliveryFee === 0 && fees ? ({ kind: "unlocked", fee: fees.delivery_fee } as const) : byFees;
  const count = `${items} ${items === 1 ? "item" : "items"}`;
  const title = state.kind === "unlocked" ? word("common.freeDeliveryUnlocked") : state.kind === "short" ? word("cart.addMoreForFree", { more: formatInr(state.more) }) : promise;
  const sub = state.kind === "none" ? count : `${promise} · ${count}`;
  return (
    <View style={s.box} accessibilityLiveRegion="polite">
      <View style={s.tick}>
        <Ionicons name={state.kind === "short" ? "bicycle" : state.kind === "unlocked" ? "checkmark" : "time-outline"} size={20} color={c.onPrimary} />
      </View>
      <View style={{ flex: 1 }}>
        <Typography variant="cardTitle">{title}</Typography>
        <Typography variant="caption" tone="muted">{sub}</Typography>
        {state.kind === "short" ? (
          <View style={s.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(state.progress * 100) }}>
            <View style={[s.fill, { width: `${Math.round(state.progress * 100)}%` }]} />
          </View>
        ) : null}
      </View>
    </View>
  );
}
