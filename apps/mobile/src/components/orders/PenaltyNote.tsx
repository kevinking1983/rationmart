import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { DUES_PAID_VIA_LABEL, DUES_REASON_LABEL, penaltyLines, type Dues } from "@/lib/api/door";
import { supabase } from "@/lib/supabase";
import { makeStyles } from "@/lib/theme";
import { formatInr } from "@ration/shared";
import { word } from "@ration/shared/src/words";

/** A cancelled order the customer could not be reached for or refused at the door: the penalty and what is due. */
export function PenaltyNote({ orderId }: { orderId: string }) {
  const styles = useStyles();
  const dues = useQuery({
    queryKey: ["order-dues", orderId],
    queryFn: async () => {
      const { data, error } = await (supabase as unknown as { from: (t: string) => { select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => PromiseLike<{ data: unknown; error: unknown }> } } } })
        .from("customer_dues").select("id, order_id, order_number, reason, amount, breakdown, from_refund, owed, status, paid_via, settled_at, created_at").eq("order_id", orderId).maybeSingle();
      if (error) throw error;
      return data as Dues | null;
    },
  });
  const d = dues.data;
  if (!d) return null;
  return (
    <View style={styles.card}>
      <Typography variant="heading" weight="heavy">{word("common.notDelivered")}{DUES_REASON_LABEL[d.reason].toLowerCase()}</Typography>
      <Typography variant="caption" tone="muted">{word("common.theItemsWentBack")}</Typography>
      {penaltyLines(d.breakdown).map((l) => (
        <View key={l.label} style={styles.line}><Typography variant="label">{l.label}</Typography><Typography variant="label">{formatInr(l.amount)}</Typography></View>
      ))}
      <View style={styles.line}><Typography variant="label" weight="semibold">{word("common.penalty")}</Typography><Typography variant="label" weight="semibold">{formatInr(d.amount)}</Typography></View>
      {d.from_refund > 0 ? <Typography variant="caption" tone="muted">{formatInr(d.from_refund)}{word("common.wasKeptFromYour")}</Typography> : null}
      {d.status === "open" ? (
        <>
          <Typography variant="label" tone="danger">{formatInr(d.owed)}{word("orders.isDueCashOn")}</Typography>
          <Button title={word("common.payDues")} variant="accent" onPress={() => router.push("/account/dues")} />
        </>
      ) : d.owed > 0 ? (
        <Typography variant="caption" tone="mint">{d.status === "waived" ? word("common.waivedByRationmart") : word("common.paid", { value: d.paid_via ? `, ${DUES_PAID_VIA_LABEL[d.paid_via]}` : "" })}</Typography>
      ) : null}
      <Typography variant="caption" tone="muted">{word("orders.thinkThisIsWrong")}</Typography>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 4 },
    line: { flexDirection: "row", justifyContent: "space-between" },
  }),
);
