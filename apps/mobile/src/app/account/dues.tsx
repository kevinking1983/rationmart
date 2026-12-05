import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, View } from "react-native";

import { Button, Screen, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { describeDoorError, doorApi, DUES_PAID_VIA_LABEL, DUES_REASON_LABEL, DUES_STATUS_LABEL, duesKey, penaltyLines, useMyDues, type Dues } from "@/lib/api/door";
import { useWalletOn } from "@/lib/api/wallet";
import { openCheckout, usePaymentOptions } from "@/lib/payments";
import { useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/**
 * Dues (0073): a penalty for an order the customer could not be reached for, or refused at the
 * door, that the refund did not cover. Cash on delivery is off until they are paid: online
 * (Cashfree) or from the RATION wallet.
 */
export default function DuesScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const balance = useAuth((s) => s.profile?.wallet_balance ?? 0);
  const options = usePaymentOptions();
  // Paying from the wallet only while the Wallet switch is On (0114).
  const walletOn = useWalletOn();
  const dues = useMyDues();
  const [message, setMessage] = useState<string | null>(null);
  const done = () => {
    void qc.invalidateQueries({ queryKey: duesKey(userId) });
    void useAuth.getState().refreshProfile();
  };
  const online = useMutation({
    mutationFn: async (d: Dues) => {
      const r = await doorApi.customer.payOnline(d.id);
      if (r.checkout) await openCheckout(r.checkout);
      return doorApi.customer.checkOnline(d.id);
    },
    onSuccess: (r) => setMessage(r.status === "paid" ? word("account.paidCashOnDelivery") : r.payment === "pending" ? word("account.yourPaymentIsStill") : word("account.thePaymentDidNot")),
    onError: (e) => Alert.alert(word("account.couldNotPay"), describeDoorError(e)),
    onSettled: done,
  });
  const wallet = useMutation({
    mutationFn: (d: Dues) => doorApi.customer.payFromWallet(d.id),
    onSuccess: () => setMessage(word("account.paidFromYourRationmart")),
    onError: (e) => Alert.alert(word("account.couldNotPay"), describeDoorError(e)),
    onSettled: done,
  });

  const list = dues.data?.dues ?? [];
  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: word("account.dues") }} />
      {dues.isLoading ? (
        <ActivityIndicator color={c.primaryInk} style={{ marginTop: spacing.xl }} accessibilityLabel={word("common.loading")} />
      ) : dues.isError ? (
        <View style={styles.center}>
          <Typography tone="muted" center>{word("account.couldNotLoadYourDues")}</Typography>
          <Button title={word("common.tryAgain")} onPress={() => void dues.refetch()} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          <Typography tone="muted">
            {dues.data?.cod_blocked
              ? word("account.cashOnDeliveryIsOffUntil", { open_total: formatInr(dues.data.open_total) })
              : word("account.nothingIsDueCash")}
          </Typography>
          {message ? <Typography variant="label" tone="success">{message}</Typography> : null}
          {list.map((d) => (
            <View key={d.id} style={styles.card}>
              <View style={styles.line}>
                <Typography variant="heading">{word("common.order2")}{d.order_number}</Typography>
                <Typography variant="label" weight="semibold" tone={d.status === "open" ? "danger" : "success"}>{DUES_STATUS_LABEL[d.status]}</Typography>
              </View>
              <Typography variant="caption" tone="muted">{DUES_REASON_LABEL[d.reason]} · {new Date(d.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</Typography>
              {penaltyLines(d.breakdown).map((l) => (
                <View key={l.label} style={styles.line}><Typography variant="label">{l.label}</Typography><Typography variant="label">{formatInr(l.amount)}</Typography></View>
              ))}
              <View style={styles.line}><Typography variant="label" weight="semibold">{word("common.penalty")}</Typography><Typography variant="label" weight="semibold">{formatInr(d.amount)}</Typography></View>
              {d.from_refund > 0 ? <Typography variant="caption" tone="muted">{formatInr(d.from_refund)}{word("account.keptFromYourRefund")}</Typography> : null}
              {d.status === "open" ? (
                <>
                  <Typography variant="label" tone="danger">{word("account.due")}{formatInr(d.owed)}</Typography>
                  {options.online ? <Button title={word("account.payOnline2", { owed: formatInr(d.owed) })} variant="accent" fullWidth loading={online.isPending && online.variables?.id === d.id} onPress={() => online.mutate(d)} /> : null}
                  {walletOn ? <Button
                    title={word("account.payFromWalletBalance2", { balance: formatInr(balance) })}
                    variant="secondary"
                    fullWidth
                    disabled={balance < d.owed}
                    loading={wallet.isPending && wallet.variables?.id === d.id}
                    onPress={() => wallet.mutate(d)}
                  /> : null}
                </>
              ) : d.owed > 0 ? (
                <Typography variant="caption" tone="success">{d.status === "waived" ? word("common.waivedByRationmart") : word("common.paid", { value: d.paid_via ? `, ${DUES_PAID_VIA_LABEL[d.paid_via]}` : "" })}</Typography>
              ) : null}
            </View>
          ))}
          <Typography variant="caption" tone="muted">{word("account.thinkAPenaltyIsWrong")}</Typography>
        </ScrollView>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    center: { marginTop: spacing.xl, gap: spacing.md, alignItems: "center", paddingHorizontal: spacing.lg },
    list: { padding: spacing.lg, gap: spacing.md },
    card: { backgroundColor: c.card, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, padding: spacing.lg, gap: spacing.xs },
    line: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  }),
);
