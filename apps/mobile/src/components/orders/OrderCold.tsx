import { useQuery } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { supabase } from "@/lib/supabase";

type Cold = { frozen: number; chilled: number };

/** Cold items in the order (0088): they travel in an insulated bag; the customer puts them away soon. */
export function OrderCold({ orderId, status }: { orderId: string; status: string }) {
  const show = status !== "cancelled" && status !== "refunded";
  const cold = useQuery({
    queryKey: ["order-cold", orderId],
    queryFn: async () => {
      const { data, error } = await (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> }).rpc("order_cold", { p_order_id: orderId });
      if (error) throw error;
      return data as Cold;
    },
    enabled: show,
    staleTime: 10 * 60_000,
  });
  if (!show || !cold.data || cold.data.frozen + cold.data.chilled === 0) return null;
  return (
    <View style={styles.box} accessibilityRole="text">
      <Typography variant="label" weight="semibold" style={{ color: colors.primary }}>
        {cold.data.frozen ? "Contains frozen items: into the freezer soon." : "Contains chilled items: into the fridge soon."}
      </Typography>
      <Typography variant="caption" tone="muted">They come in an insulated bag{cold.data.frozen && cold.data.chilled ? "; the chilled ones go into the fridge" : ""}.</Typography>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.primaryTint, borderRadius: radius.md, padding: spacing.md, gap: 2 },
});
