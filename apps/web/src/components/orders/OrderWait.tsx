"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui";
import { queryKeys } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { useWalletOn } from "@/lib/wallet";

type Wait = { stage: "slow" | "cancel" | null; since: string | null; cancel_from: string | null };

/** The usual cancel (cancel-order); the database allows it only once the longer limit has passed. */
const NOT_ACCEPTED = "Not accepted in time";

/**
 * An order the store has not accepted yet (0086, fixed rules in the Console's Settings): after a while
 * the customer is told the store is taking longer; after the longer limit they may cancel it, with a
 * full refund.
 */
export function OrderWait({ orderId, status }: { orderId: string; status: string }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const waiting = status === "placed" || status === "awaiting_confirmation";
  const walletOn = useWalletOn();
  const wait = useQuery({
    queryKey: ["order-wait", orderId],
    queryFn: async () => {
      const { data, error: e } = await (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> }).rpc("my_order_wait", { p_order_id: orderId });
      if (e) throw e;
      return data as Wait;
    },
    enabled: waiting,
    refetchInterval: 30_000,
  });
  const cancel = useMutation({
    mutationFn: async () => {
      const { error: e } = await supabase.functions.invoke("cancel-order", { body: { order_id: orderId, reason: NOT_ACCEPTED } });
      if (e) throw e;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.order(orderId) });
      void qc.invalidateQueries({ queryKey: ["order-wait", orderId] });
    },
    onError: () => setError("Could not cancel. Please try again, or use Get help with this order."),
  });
  const stage = waiting ? wait.data?.stage : null;
  if (!stage) return null;
  return (
    <div className="rounded-card bg-cream p-4 text-body" aria-live="polite">
      <p className="font-semibold">The store is taking longer to confirm, we&apos;re on it.</p>
      {stage === "cancel" ? (
        <>
          <p className="mt-1 text-muted">Sorry for the wait. You can keep waiting, or cancel this order and get a full refund.</p>
          <Button className="mt-3" variant="secondary" loading={cancel.isPending} onClick={() => confirm(walletOn ? "Cancel this order? You get a full refund: back to how you paid, or all to your RationMart wallet if you chose that in your wallet settings." : "Cancel this order? You get a full refund, back to how you paid.") && cancel.mutate()}>Cancel for a full refund</Button>
          {error ? <p className="mt-2 text-danger-ink">{error}</p> : null}
        </>
      ) : (
        <p className="mt-1 text-muted">We have asked the store to confirm it now. This page updates as soon as it moves.</p>
      )}
    </div>
  );
}
