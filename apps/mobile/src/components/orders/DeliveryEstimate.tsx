import { orderDeliveryEstimate } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { Typography } from "@/components/ui";
import { supabase } from "@/lib/supabase";

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/**
 * The estimated arrival of the customer's active 10-minute order, from the store's recent deliveries
 * (feature delivery_time_estimate; nothing shows while it is Off). Labelled as an estimate (AI).
 */
export function DeliveryEstimate({ orderId }: { orderId: string }) {
  const est = useQuery({ queryKey: ["order-delivery-estimate", orderId], queryFn: () => orderDeliveryEstimate(supabase, orderId), staleTime: 60_000, retry: false });
  const e = est.data;
  if (!e) return null;
  return (
    <Typography variant="label" tone="muted">
      Arriving about {clock(e.expected_at)}, latest {clock(e.latest_at)} · an estimate from recent deliveries (AI)
    </Typography>
  );
}
