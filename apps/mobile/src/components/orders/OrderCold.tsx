import { useQuery } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { makeStyles } from "@/lib/theme";

type Cold = { frozen: number; chilled: number };

const useStyles = makeStyles((c, t) => StyleSheet.create({ box: { backgroundColor: c.mint, borderRadius: t.radius.tile, padding: 14, gap: 2 } }));

/** Cold items in the order (0088): they travel in an insulated bag; the customer puts them away soon. */
export function OrderCold({ orderId, status }: { orderId: string; status: string }) {
  const s = useStyles();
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
    <View style={s.box} accessibilityRole="text">
      <Typography variant="label" weight="heavy" tone="primary">
        {cold.data.frozen ? "Contains frozen items: into the freezer soon." : "Contains chilled items: into the fridge soon."}
      </Typography>
      <Typography variant="caption" tone="muted">They come in an insulated bag{cold.data.frozen && cold.data.chilled ? "; the chilled ones go into the fridge" : ""}.</Typography>
    </View>
  );
}
