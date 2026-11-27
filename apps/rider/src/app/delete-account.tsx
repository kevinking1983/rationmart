import { describeDeletionError } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, View } from "react-native";

import { Button, Screen, TextField, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { accountApi } from "@/lib/api";
import { goBack } from "@/lib/nav";

/**
 * Delete my account (0112; Google Play requires it in the app). Delivery partners are RationMart's
 * employees: the request goes to an admin, who closes the account after the last pay is settled.
 * Pay, tab, cash and attendance records are kept as the law requires.
 */
export default function DeleteAccountScreen() {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const mine = useQuery({ queryKey: ["account-deletion"], queryFn: accountApi.mine });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["account-deletion"] });
  const ask = useMutation({
    mutationFn: () => accountApi.request("rider_app", reason),
    onSuccess: () => {
      refresh();
      Alert.alert("We have your request", "An admin closes your account after your last pay is settled. Until then you can keep working and cancel the request here.");
    },
  });
  const cancel = useMutation({ mutationFn: accountApi.cancel, onSuccess: refresh });
  const d = mine.data;
  return (
    <Screen scroll edges={["top", "bottom"]}>
      <Typography variant="title" accessibilityRole="header">Delete my account</Typography>
      {mine.isLoading ? <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.lg }} /> : mine.error ? (
        <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
          <Typography tone="danger">{describeDeletionError(mine.error)}</Typography>
          <Button title="Try again" variant="secondary" onPress={() => void mine.refetch()} />
        </View>
      ) : !d?.can_delete ? (
        <Typography style={{ marginTop: spacing.lg }}>This account also works in the RationMart Console or for a shop, so it is closed by an admin. Ask the admin who added you.</Typography>
      ) : d.waiting ? (
        <View style={[styles.card, { borderColor: colors.danger }]}>
          <Typography variant="label" weight="semibold">Your request is with RationMart.</Typography>
          <Typography variant="caption" tone="muted">An admin closes your account after your last pay is settled.</Typography>
          {cancel.isError ? <Typography tone="danger">{describeDeletionError(cancel.error)}</Typography> : null}
          <Button title="Keep my account" loading={cancel.isPending} onPress={() => cancel.mutate()} />
        </View>
      ) : (
        <>
          <View style={styles.card}>
            <Typography variant="label" weight="semibold">Deleted</Typography>
            <Typography variant="caption">• Your name and phone number, and your login</Typography>
            <Typography variant="caption">• Your live location and this phone&apos;s notifications</Typography>
            <Typography variant="label" weight="semibold" style={{ marginTop: spacing.sm }}>Kept, as the law requires</Typography>
            <Typography variant="caption">• Your deliveries, pay and tab, cash handed over and shifts (employment and tax records)</Typography>
          </View>
          <Typography variant="caption" tone="muted">The request goes to RationMart. An admin closes the account after your last pay is settled; you can keep working until then.</Typography>
          <View style={{ marginTop: spacing.md }}>
            <TextField label="Why are you leaving? (optional)" value={reason} onChangeText={setReason} maxLength={500} multiline />
          </View>
          {ask.isError ? <Typography tone="danger">{describeDeletionError(ask.error)}</Typography> : null}
          <Button
            title="Ask to delete my account"
            variant="danger"
            fullWidth
            loading={ask.isPending}
            style={{ marginTop: spacing.md }}
            onPress={() =>
              Alert.alert("Delete your account?", "Once an admin closes it, it cannot be brought back.", [
                { text: "Cancel", style: "cancel" },
                { text: "Ask to delete", style: "destructive", onPress: () => ask.mutate() },
              ])
            }
          />
        </>
      )}
      <Button title="Back" variant="ghost" fullWidth onPress={() => goBack()} style={{ marginTop: spacing.md }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: spacing.lg, gap: spacing.xs, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg },
});
