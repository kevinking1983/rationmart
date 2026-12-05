import { orderDeliveryEstimate } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";

import { AiBadge, Typography } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { word } from "@ration/shared/src/words";

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/**
 * The estimated arrival of the customer's active 10-minute order, from the store's recent deliveries
 * (feature delivery_time_estimate; nothing shows while it is Off). An estimate that only informs
 * (serve), marked AI.
 */
export function DeliveryEstimate({ orderId }: { orderId: string }) {
  const est = useQuery({ queryKey: ["order-delivery-estimate", orderId], queryFn: () => orderDeliveryEstimate(supabase, orderId), staleTime: 60_000, retry: false });
  const e = est.data;
  if (!e) return null;
  const text = word("orders.arrivingAboutLatestAn", { expected_at: clock(e.expected_at), latest_at: clock(e.latest_at) });
  return (
    <View style={styles.row}>
      {/* With Report (0112, 0127): what the estimate said goes to Console > AI reports. */}
      <AiBadge report={{ feature: "delivery_time_estimate", answer: text, asked: null }} />
      <Typography variant="caption" tone="muted" style={{ flex: 1 }}>
        {text}
      </Typography>
    </View>
  );
}

// No colours here, so one module-level sheet is fine in both looks.
const styles = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 } });
