"use client";

import { orderDeliveryEstimate } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { AiBadge, formatTime } from "@/components/ui";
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
    <p className="flex flex-wrap items-center gap-1.5 text-caption text-muted">
      <span>Arriving about <b className="text-ink">{formatTime(e.expected_at)}</b>, latest {formatTime(e.latest_at)} · an estimate from recent deliveries</span>
      {/* A served AI estimate (the promised time stays the promise): marked AI, as every AI output is,
          with Report (0112, 0127). */}
      <AiBadge report={{ feature: "delivery_time_estimate", answer: `Arriving about ${formatTime(e.expected_at)}, latest ${formatTime(e.latest_at)}`, asked: null }} />
    </p>
  );
}
