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
        "We have your request",
        `${r.erase_after ? `Your account will be deleted on ${day(r.erase_after)}.` : "Your account will be deleted soon."} You are logged out now. Changed your mind? Log in before then and tap Keep my account.`,
        [{ text: "OK", onPress: () => void signOut() }],
      );
    },
  });
  const keep = useMutation({ mutationFn: accountApi.cancel, onSuccess: () => void qc.invalidateQueries({ queryKey: ["account-deletion", userId] }) });
  const d = mine.data;
  const confirm = () =>
    Alert.alert("Delete your account?", "After the date shown it cannot be brought back.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => ask.mutate() },
    ]);

  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: "Delete my account" }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        {mine.isLoading ? <ActivityIndicator color={c.primaryInk} /> : mine.error ? (
          <>
            <Typography tone="danger">{describeDeletionError(mine.error)}</Typography>
            <Button title="Try again" variant="secondary" onPress={() => void mine.refetch()} />
          </>
        ) : !d?.can_delete ? (
          <Typography>This account works in the RationMart Console or runs a shop, so it is closed by an admin. Ask the admin who added you.</Typography>
        ) : d.waiting ? (
          <View style={[styles.card, { borderColor: c.dangerInk }]}>
            <Typography variant="heading">{d.erase_after ? `Your account will be deleted on ${day(d.erase_after)}.` : "You asked us to delete your account."}</Typography>
            {d.waiting_for === "open_orders" ? <Typography variant="caption" tone="muted">An order is still on its way: it is delivered first, then the account is deleted.</Typography> : null}
            {d.waiting_for === "refunds" ? <Typography variant="caption" tone="muted">A refund is still being paid: it finishes first, then the account is deleted.</Typography> : null}
            {d.waiting_for === "dues" ? <Typography variant="caption" tone="muted">You owe {formatInr(d.dues)} from a failed delivery: the account is deleted once it is paid.</Typography> : null}
            {keep.isError ? <Typography tone="danger">{describeDeletionError(keep.error)}</Typography> : null}
            <Button title="Keep my account" loading={keep.isPending} onPress={() => keep.mutate()} />
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <Typography variant="heading">Deleted</Typography>
              {DELETION_ERASED.map((t) => <Typography key={t} variant="caption">• {t}</Typography>)}
              <Typography variant="caption">• Your login: the phone number can start a new, empty account later</Typography>
            </View>
            <View style={styles.card}>
              <Typography variant="heading">Kept, as the privacy policy says</Typography>
              {deletionKept(walletOn).map((t) => <Typography key={t} variant="caption">• {t}</Typography>)}
            </View>
            <Typography variant="caption" tone="muted">
              Your account is deleted {d.grace_days} days after you ask, once any order on its way is delivered. Until then you can log in and tap Keep my account.
            </Typography>
            {walletOn && d.wallet_balance > 0 ? <Typography tone="danger" weight="semibold">Your wallet has {formatInr(d.wallet_balance)}. Use it before you delete: it cannot be used after.</Typography> : null}
            {d.dues > 0 ? <Typography variant="caption">You owe {formatInr(d.dues)} from a failed delivery. The account is deleted once it is paid.</Typography> : null}
            <TextField label="Why are you leaving? (optional)" value={reason} onChangeText={setReason} maxLength={500} multiline />
            <View style={styles.row}>
              <Switch value={sure} onValueChange={setSure} accessibilityLabel="I understand my account cannot be brought back after the date" />
              <Typography variant="caption" style={{ flex: 1 }}>
                I understand my account is deleted{d.erase_if_asked_now ? ` on ${day(d.erase_if_asked_now)}` : ` after ${d.grace_days} days`} and cannot be brought back after that.
              </Typography>
            </View>
            {ask.isError ? <Typography tone="danger" accessibilityLiveRegion="polite">{describeDeletionError(ask.error)}</Typography> : null}
            <Button title="Delete my account" variant="danger" disabled={!sure} loading={ask.isPending} onPress={confirm} fullWidth />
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
