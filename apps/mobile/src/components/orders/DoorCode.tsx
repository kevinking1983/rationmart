import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { doorApi } from "@/lib/api/door";

/**
 * The delivery code on an open order (0073), and "your delivery partner is here" once they tap
 * Arrived. The partner asks for the code on cash orders over ₹1,000, orders over ₹2,000 and B2B
 * orders, and whenever they hand over away from the address. No SMS: it is shown here only.
 */
export function DoorCode({ orderId, status }: { orderId: string; status: string }) {
  const code = useQuery({
    queryKey: ["order-door-code", orderId, status],
    queryFn: () => doorApi.customer.code(orderId),
    refetchInterval: status === "out_for_delivery" ? 20_000 : false,
  });
  const c = code.data;
  if (!c) return null;
  return (
    <View style={styles.card}>
      {c.arrived_at ? (
        <View style={styles.here}>
          <Ionicons name="bicycle" size={22} color={colors.success} />
          <Typography variant="label" weight="semibold" tone="success" style={{ flex: 1 }}>Your delivery partner is at your address. Please answer their call.</Typography>
        </View>
      ) : null}
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Typography variant="label" weight="semibold">Delivery code</Typography>
          <Typography variant="caption" tone="muted">
            {c.required ? "Give it to your delivery partner when they hand over the order." : "Your delivery partner may ask for it if they hand over away from your address."} Never share it with anyone else.
          </Typography>
        </View>
        <Typography variant="title" style={styles.code} accessibilityLabel={`Delivery code ${c.code.split("").join(" ")}`}>{c.code}</Typography>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.sm },
  here: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.successTint, borderRadius: radius.md, padding: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  code: { letterSpacing: 6, color: colors.primary },
});
