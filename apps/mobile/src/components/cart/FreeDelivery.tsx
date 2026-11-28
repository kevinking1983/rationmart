import Ionicons from "@expo/vector-icons/Ionicons";
import { formatInr } from "@ration/shared";
import { StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

import { freeDelivery } from "./checkoutRules";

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
 * with a progress bar, and when it arrives with how many items. Only the store's own fees decide.
 */
export function FreeDelivery({ subtotal, fees, promise, items }: {
  subtotal: number;
  fees: { delivery_fee: number; free_delivery_above: number } | null;
  /** "Arrives in about 10 minutes", "2-day delivery in your slot". */
  promise: string;
  items: number;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const state = fees ? freeDelivery(subtotal, fees) : ({ kind: "none" } as const);
  const count = `${items} ${items === 1 ? "item" : "items"}`;
  const title = state.kind === "unlocked" ? "Free delivery unlocked" : state.kind === "short" ? `Add ${formatInr(state.more)} more for free delivery` : promise;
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
