import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { queryKeys } from "@/lib/query";
import { useWalletOn } from "@/lib/api/wallet";
import { supabase } from "@/lib/supabase";
import { makeStyles } from "@/lib/theme";

type Wait = { stage: "slow" | "cancel" | null; since: string | null; cancel_from: string | null };

/** The usual cancel (cancel-order); the database allows it only once the longer limit has passed. */
const NOT_ACCEPTED = "Not accepted in time";

/**
 * An order the store has not accepted yet (0086, fixed rules in the Console's Settings): after a while
 * the customer is told the store is taking longer; after the longer limit they may cancel it, with a
 * full refund.
 */
export function OrderWait({ orderId, status }: { orderId: string; status: string }) {
  const styles = useStyles();
  const qc = useQueryClient();
  const waiting = status === "placed" || status === "awaiting_confirmation";
  const walletOn = useWalletOn();
  const wait = useQuery({
    queryKey: ["order-wait", orderId],
    queryFn: async () => {
      const { data, error } = await (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> }).rpc("my_order_wait", { p_order_id: orderId });
      if (error) throw error;
      return data as Wait;
    },
    enabled: waiting,
    refetchInterval: 30_000,
  });
  const cancel = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.functions.invoke("cancel-order", { body: { order_id: orderId, reason: NOT_ACCEPTED } });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.order(orderId) });
      void qc.invalidateQueries({ queryKey: ["order-wait", orderId] });
    },
    onError: () => Alert.alert("Could not cancel", "Please try again, or use Get help below."),
  });
  const stage = waiting ? wait.data?.stage : null;
  if (!stage) return null;
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <Typography variant="label" weight="semibold">The store is taking longer to confirm, we&apos;re on it.</Typography>
      {stage === "cancel" ? (
        <>
          <Typography variant="caption" tone="muted">Sorry for the wait. You can keep waiting, or cancel this order and get a full refund.</Typography>
          <Button
            title="Cancel for a full refund"
            variant="secondary"
            loading={cancel.isPending}
            onPress={() =>
              Alert.alert("Cancel this order?", walletOn ? "You get a full refund: back to how you paid, or all to your RationMart wallet if you chose that in Wallet and refunds." : "You get a full refund, back to how you paid.", [
                { text: "Keep waiting", style: "cancel" },
                { text: "Cancel order", style: "destructive", onPress: () => cancel.mutate() },
              ])
            }
          />
        </>
      ) : (
        <Typography variant="caption" tone="muted">We have asked the store to confirm it now. You will get a message as soon as it moves.</Typography>
      )}
    </View>
  );
}

const useStyles = makeStyles((c, t) => StyleSheet.create({ card: { backgroundColor: c.cream, borderRadius: t.radius.tile, padding: 14, gap: 8 } }));
