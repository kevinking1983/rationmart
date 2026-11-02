"use client";

import { orderDeliveryEstimate } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { formatTime } from "@/components/ui";
import { supabase } from "@/lib/supabase";

/**
 * The served delivery-time estimate for the customer's active 10-minute order, from RATION's recent
 * deliveries (AI feature delivery_time_estimate; shown only when it is On). An estimate, labelled as
 * one: the promised time above stays the promise.
 */
export function DeliveryEstimate({ orderId }: { orderId: string }) {
  const est = useQuery({ queryKey: ["order-delivery-estimate", orderId], queryFn: () => orderDeliveryEstimate(supabase, orderId), staleTime: 60_000, retry: false });
  const e = est.data;
  if (!e) return null;
  return (
    <p className="text-xs text-muted">
      Estimated arrival around <b>{formatTime(e.expected_at)}</b> (most orders by {formatTime(e.latest_at)}) · an estimate from recent deliveries (AI)
    </p>
  );
}
