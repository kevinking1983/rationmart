import { DELETION_ERASED, deletionKept, describeDeletionError } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, View } from "react-native";

import { Button, Screen, TextField, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { accountApi } from "@/lib/api/account";
import { useWalletOn } from "@/lib/api/wallet";
import { useAuth } from "@/stores/auth";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/**
 * Delete my account (0112; Google Play and the App Store require it in the app). Nothing goes at
 * once: the account waits the grace days, then is emptied once any order on its way is delivered.
 * Orders, bills, payments and wallet records stay, as the privacy policy says.
 */
export default function DeleteAccountScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const signOut = useAuth((s) => s.signOut);
  // The wallet is not mentioned while the Wallet switch is Off (0114).
  const walletOn = useWalletOn();
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  const mine = useQuery({ queryKey: ["account-deletion", userId], queryFn: accountApi.mine, enabled: !!userId });
  const ask = useMutation({
    mutationFn: () => accountApi.request("app", reason),
    onSuccess: (r) => {
      Alert.alert(
        word("account.weHaveYourRequest"),
        word("account.youAreLoggedOutNow", { value: r.erase_after ? word("account.yourAccountWillBeDeleted", { erase_after: day(r.erase_after) }) : word("account.yourAccountWillBeDeletedSoon") }),
        [{ text: word("account.ok"), onPress: () => void signOut() }],
      );
    },
  });
  const keep = useMutation({ mutationFn: accountApi.cancel, onSuccess: () => void qc.invalidateQueries({ queryKey: ["account-deletion", userId] }) });
  const d = mine.data;
  const confirm = () =>
    Alert.alert(word("account.deleteYourAccount2"), word("account.afterTheDateShown"), [
      { text: word("common.cancel"), style: "cancel" },
      { text: word("common.delete"), style: "destructive", onPress: () => ask.mutate() },
    ]);

  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: word("account.deleteMyAccount") }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        {mine.isLoading ? <ActivityIndicator color={c.primaryInk} /> : mine.error ? (
          <>
            <Typography tone="danger">{describeDeletionError(mine.error)}</Typography>
            <Button title={word("common.tryAgain")} variant="secondary" onPress={() => void mine.refetch()} />
          </>
        ) : !d?.can_delete ? (
          <Typography>{word("account.thisAccountWorksIn")}</Typography>
        ) : d.waiting ? (
          <View style={[styles.card, { borderColor: c.dangerInk }]}>
            <Typography variant="heading">{d.erase_after ? word("account.yourAccountWillBeDeleted", { erase_after: day(d.erase_after) }) : word("account.youAskedUsTo")}</Typography>
            {d.waiting_for === "open_orders" ? <Typography variant="caption" tone="muted">{word("account.anOrderIsStillOn")}</Typography> : null}
            {d.waiting_for === "refunds" ? <Typography variant="caption" tone="muted">{word("account.aRefundIsStill")}</Typography> : null}
            {d.waiting_for === "dues" ? <Typography variant="caption" tone="muted">{word("account.youOwe")}{formatInr(d.dues)}{word("account.fromAFailedDeliveryThe")}</Typography> : null}
            {keep.isError ? <Typography tone="danger">{describeDeletionError(keep.error)}</Typography> : null}
            <Button title={word("account.keepMyAccount")} loading={keep.isPending} onPress={() => keep.mutate()} />
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <Typography variant="heading">{word("account.deleted")}</Typography>
              {DELETION_ERASED.map((t) => <Typography key={t} variant="caption">• {t}</Typography>)}
              <Typography variant="caption">{word("account.yourLoginThePhoneNumber")}</Typography>
            </View>
            <View style={styles.card}>
              <Typography variant="heading">{word("account.keptAsThePrivacy")}</Typography>
              {deletionKept(walletOn).map((t) => <Typography key={t} variant="caption">• {t}</Typography>)}
            </View>
            <Typography variant="caption" tone="muted">
              {word("account.yourAccountIsDeleted")}{d.grace_days}{word("account.daysAfterYouAsk")}
            </Typography>
            {walletOn && d.wallet_balance > 0 ? <Typography tone="danger" weight="semibold">{word("account.yourWalletHas")}{formatInr(d.wallet_balance)}{word("account.useItBeforeYou")}</Typography> : null}
            {d.dues > 0 ? <Typography variant="caption">{word("account.youOwe")}{formatInr(d.dues)}{word("account.fromAFailedDelivery")}</Typography> : null}
            <TextField label={word("account.whyAreYouLeaving")} value={reason} onChangeText={setReason} maxLength={500} multiline />
            <View style={styles.row}>
              <Switch value={sure} onValueChange={setSure} accessibilityLabel={word("account.iUnderstandMyAccount")} />
              <Typography variant="caption" style={{ flex: 1 }}>
                {word("account.iUnderstandMyAccountIs")}{d.erase_if_asked_now ? word("account.on", { erase_if_asked_now: day(d.erase_if_asked_now) }) : word("account.afterDays", { grace_days: d.grace_days })}{word("account.andCannotBeBrought")}
              </Typography>
            </View>
            {ask.isError ? <Typography tone="danger" accessibilityLiveRegion="polite">{describeDeletionError(ask.error)}</Typography> : null}
            <Button title={word("account.deleteMyAccount")} variant="danger" disabled={!sure} loading={ask.isPending} onPress={confirm} fullWidth />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { padding: spacing.lg, gap: spacing.md },
    card: { gap: spacing.xs, padding: spacing.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, backgroundColor: c.card },
    row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  }),
);
