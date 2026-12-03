import Ionicons from "@expo/vector-icons/Ionicons";
import { deliveryTimeWords, formatSlot, STATUS_LABEL, type Order } from "@ration/api";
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
  // b2border (0151): a business drop's chosen time inside its receiving hours.
  const when = order.channel === "two_day" && order.slot_start && order.slot_end ? ` · ${formatSlot({ slot_start: order.slot_start, slot_end: order.slot_end })}`
    : order.channel === "b2b" && order.deliver_from && order.deliver_to ? ` · ${deliveryTimeWords({ start: order.deliver_from, end: order.deliver_to })}`
    : order.promised_at ? ` · by ${new Date(order.promised_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}` : "";
  const money = order.status === "cancelled" ? "Cancelled" : collect > 0 ? (order.status === "delivered" ? `Collected ${formatInr(collect)}` : `Collect ${formatInr(collect)}`) : "Prepaid";
  const address = [a.line1, a.line2, a.landmark].filter(Boolean).join(", ");
  // For family or someone else (0120): the small gold tag, as the order's own screen shows it big.
  const forTag = order.for_whom === "family" ? "For their family" : order.for_whom === "someone_else" ? "For someone else" : null;
  // b2border (0151): a business drop says so, with the business's name.
  const businessTag = order.channel === "b2b" ? `B2B${order.business_snapshot?.business_name ? ` · ${order.business_snapshot.business_name}` : ""}` : null;
  // The action (e.g. "Accept delivery") sits outside the tappable summary so screen readers reach both.
  return (
    <View style={s.tile}>
      <Pressable
        onPress={() => router.push({ pathname: "/order/[id]", params: { id: order.id } })}
        style={({ pressed }) => [s.summary, pressed && { opacity: 0.7 }]}
        accessibilityRole="button"
        accessibilityLabel={`Order ${order.order_number}, ${STATUS_LABEL[order.status]}, ${businessTag ? `${businessTag}, ` : ""}${forTag ? `${forTag}, ` : ""}${money}${collect > 0 && order.status !== "delivered" && order.status !== "cancelled" ? " cash or UPI" : ""}. ${address}. ${items} ${items === 1 ? "item" : "items"}${when}. Open order`}
      >
        <View style={s.row}>
          <Typography variant="heading" style={s.flex} numberOfLines={1}>#{order.order_number}</Typography>
          <Typography variant="label" weight="heavy" tone={order.status === "cancelled" ? "danger" : collect > 0 ? "gold" : "mint"} numberOfLines={1}>{money}</Typography>
        </View>
        <View style={s.badges}>
          <View style={s.badge}><Typography variant="caption" weight="bold" tone="mint">{STATUS_LABEL[order.status]}</Typography></View>
          {businessTag ? <View style={s.businessTag}><Typography variant="caption" weight="bold" tone="primary" numberOfLines={1}>{businessTag}</Typography></View> : null}
          {forTag ? <View style={s.forTag}><Typography variant="caption" weight="bold" tone="onGold">{forTag}</Typography></View> : null}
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
    businessTag: { borderWidth: 1, borderColor: c.primaryInk, borderRadius: t.radius.tag, paddingHorizontal: t.space.sm, paddingVertical: 1, maxWidth: "70%" },
    forTag: { backgroundColor: c.gold, borderRadius: t.radius.tag, paddingHorizontal: t.space.sm, paddingVertical: 2 },
  }),
);
