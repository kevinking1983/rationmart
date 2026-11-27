import Ionicons from "@expo/vector-icons/Ionicons";
import { formatSlot, STATUS_LABEL, type Order } from "@ration/api";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { amountToCollect } from "@/lib/orders";
import { makeStyles, useTheme } from "@/lib/theme";
import { formatInr } from "@ration/shared";

/** One delivery in a list: the order, its step, what to collect and where; the whole card opens it. */
export function OrderTile({ order, action }: { order: Order; action?: React.ReactNode }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const a = order.address_snapshot;
  const items = order.order_items.reduce((n, i) => n + i.quantity, 0);
  const collect = amountToCollect(order);
  const when = order.channel === "two_day" && order.slot_start && order.slot_end ? ` · ${formatSlot({ slot_start: order.slot_start, slot_end: order.slot_end })}` : order.promised_at ? ` · by ${new Date(order.promised_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}` : "";
  const money = order.status === "cancelled" ? "Cancelled" : collect > 0 ? (order.status === "delivered" ? `Collected ${formatInr(collect)}` : `Collect ${formatInr(collect)}`) : "Prepaid";
  const address = [a.line1, a.line2, a.landmark].filter(Boolean).join(", ");
  // The action (e.g. "Accept delivery") sits outside the tappable summary so screen readers reach both.
  return (
    <View style={s.tile}>
      <Pressable
        onPress={() => router.push({ pathname: "/order/[id]", params: { id: order.id } })}
        style={({ pressed }) => [s.summary, pressed && { opacity: 0.7 }]}
        accessibilityRole="button"
        accessibilityLabel={`Order ${order.order_number}, ${STATUS_LABEL[order.status]}, ${money}${collect > 0 && order.status !== "delivered" && order.status !== "cancelled" ? " cash or UPI" : ""}. ${address}. ${items} ${items === 1 ? "item" : "items"}${when}. Open order`}
      >
        <View style={s.row}>
          <Typography variant="heading" style={s.flex} numberOfLines={1}>#{order.order_number}</Typography>
          <Typography variant="label" weight="heavy" tone={order.status === "cancelled" ? "danger" : collect > 0 ? "gold" : "mint"} numberOfLines={1}>{money}</Typography>
        </View>
        <View style={s.badges}>
          <View style={s.badge}><Typography variant="caption" weight="bold" tone="mint">{STATUS_LABEL[order.status]}</Typography></View>
        </View>
        <View style={[s.row, s.top]}>
          <Ionicons name="location-outline" size={18} color={c.muted} />
          <Typography variant="label" numberOfLines={2} style={s.flex}>{address}</Typography>
          <Ionicons name="chevron-forward" size={20} color={c.muted} />
        </View>
        <Typography variant="caption" tone="muted">{items} {items === 1 ? "item" : "items"}{order.tip > 0 ? ` · tip ${formatInr(order.tip)}` : ""}{when}</Typography>
      </Pressable>
      {action ? <View style={s.top}>{action}</View> : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    tile: { backgroundColor: c.card, borderRadius: t.radius.box, borderWidth: 1, borderColor: c.line, padding: 14 },
    summary: { gap: t.space.xs },
    row: { flexDirection: "row", alignItems: "center", gap: t.space.sm },
    badges: { flexDirection: "row", gap: t.space.xs, flexWrap: "wrap" },
    flex: { flex: 1 },
    top: { marginTop: t.space.xs },
    badge: { backgroundColor: c.mint, borderRadius: t.radius.tag, paddingHorizontal: t.space.sm, paddingVertical: 2 },
  }),
);
