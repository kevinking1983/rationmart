import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { doorApi } from "@/lib/api/door";
import { makeStyles, useTheme } from "@/lib/theme";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 8 },
    here: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.mint, borderRadius: 12, padding: 10 },
    row: { flexDirection: "row", alignItems: "center", gap: 12 },
    code: { letterSpacing: 6 },
  }),
);

/**
 * The delivery code on an open order (0073), and "your delivery partner is here" once they tap
 * Arrived. The partner asks for the code on cash orders over ₹1,000, orders over ₹2,000 and B2B
 * orders, and whenever they hand over away from the address. No SMS: it is shown here only.
 */
export function DoorCode({ orderId, status }: { orderId: string; status: string }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const code = useQuery({
    queryKey: ["order-door-code", orderId, status],
    queryFn: () => doorApi.customer.code(orderId),
    refetchInterval: status === "out_for_delivery" ? 20_000 : false,
  });
  const d = code.data;
  if (!d) return null;
  return (
    <View style={s.card}>
      {d.arrived_at ? (
        <View style={s.here}>
          <Ionicons name="bicycle" size={22} color={c.mintInk} />
          <Typography variant="label" weight="semibold" tone="mint" style={{ flex: 1 }}>Your delivery partner is at your address. Please answer their call.</Typography>
        </View>
      ) : null}
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <Typography variant="label" weight="heavy">Delivery code</Typography>
          <Typography variant="caption" tone="muted">
            {d.required ? "Give it to your delivery partner when they hand over the order." : "Your delivery partner may ask for it if they hand over away from your address."} Never share it with anyone else.
          </Typography>
        </View>
        <Typography variant="display" tone="primary" style={s.code} accessibilityLabel={`Delivery code ${d.code.split("").join(" ")}`}>{d.code}</Typography>
      </View>
    </View>
  );
}
