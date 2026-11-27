import { describeDeletionError } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet } from "react-native";

import { Button, Card, Screen, TextField, TopBar, Typography } from "@/components/ui";
import { accountApi } from "@/lib/api";
import { goBack } from "@/lib/nav";
import { makeStyles, useTheme } from "@/lib/theme";

/**
 * Delete my account (0112; Google Play requires it in the app). Delivery partners are RationMart's
 * employees: the request goes to an admin, who closes the account after the last pay is settled.
 * Pay, tab, cash and attendance records are kept as the law requires.
 */
export default function DeleteAccountScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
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
    <Screen padded={false} edges={["bottom"]} keyboard>
      <TopBar eyebrow="Account" title="Delete my account" onBack={() => goBack()} />
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        {mine.isLoading ? <ActivityIndicator color={c.primaryInk} size="large" style={s.loading} /> : mine.error ? (
          <Card tone="danger">
            <Typography tone="danger">{describeDeletionError(mine.error)}</Typography>
            <Button title="Try again" variant="secondary" onPress={() => void mine.refetch()} style={s.left} />
          </Card>
        ) : !d?.can_delete ? (
          <Card>
            <Typography>This account also works in the RationMart Console or for a shop, so it is closed by an admin. Ask the admin who added you.</Typography>
          </Card>
        ) : d.waiting ? (
          <Card style={s.waiting}>
            <Typography variant="label" weight="heavy">Your request is with RationMart.</Typography>
            <Typography variant="caption" tone="muted">An admin closes your account after your last pay is settled.</Typography>
            {cancel.isError ? <Typography tone="danger">{describeDeletionError(cancel.error)}</Typography> : null}
            <Button title="Keep my account" loading={cancel.isPending} onPress={() => cancel.mutate()} style={s.left} />
          </Card>
        ) : (
          <>
            <Card eyebrow="Deleted">
              <Typography variant="label">• Your name and phone number, and your login</Typography>
              <Typography variant="label">• Your live location and this phone&apos;s notifications</Typography>
            </Card>
            <Card eyebrow="Kept, as the law requires">
              <Typography variant="label">• Your deliveries, pay and tab, cash handed over and shifts (employment and tax records)</Typography>
            </Card>
            <Typography variant="caption" tone="muted" style={s.note}>The request goes to RationMart. An admin closes the account after your last pay is settled; you can keep working until then.</Typography>
            <TextField label="Why are you leaving? (optional)" value={reason} onChangeText={setReason} maxLength={500} multiline />
            {ask.isError ? <Typography tone="danger">{describeDeletionError(ask.error)}</Typography> : null}
            <Button
              title="Ask to delete my account"
              variant="danger"
              size="lg"
              fullWidth
              loading={ask.isPending}
              onPress={() =>
                Alert.alert("Delete your account?", "Once an admin closes it, it cannot be brought back.", [
                  { text: "Cancel", style: "cancel" },
                  { text: "Ask to delete", style: "destructive", onPress: () => ask.mutate() },
                ])
              }
            />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    body: { padding: t.space.md, gap: t.space.md, paddingBottom: t.space.xxl },
    loading: { marginTop: t.space.xl },
    left: { alignSelf: "flex-start", marginTop: t.space.xs },
    waiting: { borderColor: c.dangerInk },
    note: { paddingHorizontal: t.space.xs },
  }),
);
