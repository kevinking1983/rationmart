import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { ProductImage } from "@/components/catalog/ProductImage";
import { Tag, Typography, type TagTone } from "@/components/ui";
import type { Order } from "@/lib/api/orders";
import { makeStyles, useTheme } from "@/lib/theme";
import { formatInr } from "@ration/shared";

import { reorder } from "./reorder";
import { isActive, STATUS_LABEL } from "./status";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 8 },
    top: { flexDirection: "row", alignItems: "center", gap: 8 },
    photos: { flexDirection: "row", gap: 6, alignItems: "center" },
    more: { width: 40, height: 40, borderRadius: 10, backgroundColor: c.sunken, alignItems: "center", justifyContent: "center" },
    bottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
    again: { borderWidth: 1.5, borderColor: c.primaryInk, borderRadius: 9, paddingHorizontal: 12, minHeight: t.fs(34), justifyContent: "center" },
  }),
);

/**
 * One order in the "Order again" tab: its status as a tag (mint while it moves, grey once done, red
 * when cancelled), the date, the first photos, the total, and "Order again" for a finished order.
 */
export function OrderCard({ order }: { order: Order }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const active = isActive(order.status);
  const cancelled = order.status === "cancelled" || order.status === "refunded";
  const tone: TagTone = cancelled ? "danger" : active ? (order.status.startsWith("awaiting") || order.status === "pending_payment" ? "cream" : "mint") : "muted";
  const items = order.order_items.filter((i) => i.change !== "removed");
  const shown = items.slice(0, 4);
  const extra = items.length - shown.length;
  const summary = items.map((i) => `${i.name} × ${i.quantity}`).join(", ");
  const forWho = order.address_snapshot?.kind === "family" ? order.address_snapshot.for_name : order.address_snapshot?.kind === "someone_else" ? order.address_snapshot.recipient_name?.split(" ")[0] : null;
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/order/[id]", params: { id: order.id } })}
      style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}
      accessibilityRole="button"
      accessibilityLabel={word("orders.order", { order_number: order.order_number, STATUS_LABEL: STATUS_LABEL[order.status], total: formatInr(order.total), summary })}
    >
      <View style={s.top}>
        <Tag label={STATUS_LABEL[order.status]} tone={tone} />
        {forWho ? <Tag label={word("common.for3", { forWho })} tone="cream" /> : null}
        <View style={{ flex: 1 }} />
        <Typography variant="caption" tone="muted">{new Date(order.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}</Typography>
      </View>
      {shown.length ? (
        <View style={s.photos} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {shown.map((i) => <ProductImage key={i.id} uri={i.image_url} size={40} />)}
          {extra > 0 ? <View style={s.more}><Typography variant="caption" weight="heavy" tone="muted">+{extra}</Typography></View> : null}
        </View>
      ) : null}
      <Typography variant="caption" tone="muted" numberOfLines={1}>{summary}</Typography>
      <View style={s.bottom}>
        <Typography variant="label" weight="heavy">{formatInr(order.total)} <Typography variant="caption" tone="muted">· #{order.order_number}</Typography></Typography>
        {!active && items.length ? (
          <Pressable onPress={() => void reorder(order)} hitSlop={6} style={s.again} accessibilityRole="button" accessibilityLabel={word("orders.orderTheItemsOf", { order_number: order.order_number })}>
            <Typography variant="caption" weight="heavy" tone="primary">{word("common.orderAgain")}</Typography>
          </Pressable>
        ) : (
          <Ionicons name="chevron-forward" size={18} color={c.muted} />
        )}
      </View>
    </Pressable>
  );
}
