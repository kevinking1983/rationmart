"use client";

import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";
import { word } from "@ration/shared/src/words";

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
    <div className="rounded-card bg-mint p-4 text-body text-primary-ink" role="note">
      <p className="font-semibold">{cold.data.frozen ? word("orders.containsFrozenItemsInto") : word("orders.containsChilledItemsInto")}</p>
      <p className="mt-1 text-muted">{word("orders.theyComeInAn")}{cold.data.frozen && cold.data.chilled ? word("orders.theChilledOnesGo") : ""}.</p>
    </div>
  );
}
