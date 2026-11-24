import Ionicons from "@expo/vector-icons/Ionicons";
import { formatSlot, STATUS_LABEL, type Order } from "@ration/api";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { amountToCollect } from "@/lib/orders";
import { formatInr } from "@ration/shared";

export function OrderTile({ order, action }: { order: Order; action?: React.ReactNode }) {
  const a = order.address_snapshot;
  const items = order.order_items.reduce((n, i) => n + i.quantity, 0);
  const collect = amountToCollect(order);
  const when = order.channel === "two_day" && order.slot_start && order.slot_end ? ` · ${formatSlot({ slot_start: order.slot_start, slot_end: order.slot_end })}` : order.promised_at ? ` · by ${new Date(order.promised_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}` : "";
  const money = order.status === "cancelled" ? "Cancelled" : collect > 0 ? (order.status === "delivered" ? `Collected ${formatInr(collect)}` : `Collect ${formatInr(collect)} cash/UPI`) : "Prepaid";
  const address = [a.line1, a.line2, a.landmark].filter(Boolean).join(", ");
  // The action (e.g. "Accept delivery") sits outside the tappable summary so screen readers reach both.
  return (
    <View style={styles.tile}>
      <Pressable
        onPress={() => router.push({ pathname: "/order/[id]", params: { id: order.id } })}
        style={({ pressed }) => [styles.summary, pressed && { opacity: 0.7 }]}
        accessibilityRole="button"
        accessibilityLabel={`Order ${order.order_number}, ${STATUS_LABEL[order.status]}, ${money}. ${address}. ${items} ${items === 1 ? "item" : "items"}${when}. Open order`}
      >
        <View style={styles.row}>
          <Typography variant="label" weight="bold">#{order.order_number}</Typography>
          <View style={styles.badge}><Typography variant="caption" weight="semibold" style={{ color: colors.primary }}>{STATUS_LABEL[order.status]}</Typography></View>
          <Typography variant="label" weight="bold" tone={order.status === "cancelled" ? "danger" : collect > 0 ? "accent" : "success"} style={{ marginLeft: "auto", flexShrink: 1 }} numberOfLines={1}>{money}</Typography>
        </View>
        <View style={[styles.row, { marginTop: spacing.xs }]}>
          <Ionicons name="location-outline" size={16} color={colors.textMuted} />
          <Typography variant="caption" tone="muted" numberOfLines={2} style={{ flex: 1 }}>{address}</Typography>
        </View>
        <Typography variant="caption" tone="muted">{items} {items === 1 ? "item" : "items"}{order.tip > 0 ? ` · tip ${formatInr(order.tip)}` : ""}{when}</Typography>
      </Pressable>
      {action ? <View style={{ marginTop: spacing.sm }}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
  summary: { gap: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  badge: { backgroundColor: colors.primaryTint, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2 },
});
