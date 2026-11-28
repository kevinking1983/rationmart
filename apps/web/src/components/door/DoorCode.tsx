"use client";

import { useQuery } from "@tanstack/react-query";

import { Card } from "@/components/ui";
import { doorApi } from "@/lib/door";

/**
 * The delivery code on an open order (0073), and "your delivery partner is here" once they tap
 * Arrived. The partner asks for it on cash orders over ₹1,000, orders over ₹2,000 and B2B orders,
 * and whenever they hand over away from the address. Shown here only (no SMS).
 */
export function DoorCode({ orderId, status }: { orderId: string; status: string }) {
  const code = useQuery({ queryKey: ["order-door-code", orderId, status], queryFn: () => doorApi.customer.code(orderId), refetchInterval: status === "out_for_delivery" ? 20_000 : false });
  const c = code.data;
  if (!c) return null;
  return (
    <Card>
      {c.arrived_at ? <p className="mb-3 rounded-lg bg-mint p-2 text-body font-semibold text-mint-ink">Your delivery partner is at your address. Please answer their call.</p> : null}
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <h2 className="text-card-title font-extrabold">Delivery code</h2>
          <p className="text-body text-muted">
            {c.required ? "Give it to your delivery partner when they hand over the order." : "Your delivery partner may ask for it if they hand over away from your address."} Never share it with anyone else.
          </p>
        </div>
        <p className="font-mono text-display font-bold tracking-[0.3em] text-primary-ink" aria-label={`Delivery code ${c.code.split("").join(" ")}`}>{c.code}</p>
      </div>
    </Card>
  );
}
