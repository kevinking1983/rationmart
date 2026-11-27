import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button, TextField, Typography } from "@/components/ui";
import { makeStyles } from "@/lib/theme";
import { b2bApi, businessProfileProblem, describeBusinessError, GSTIN_EXAMPLE, gstinValid, tidyGstin, useBusinessProfile } from "@/lib/api/b2b";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/stores/auth";

/**
 * B2B: the buyer's business name and GSTIN (required), saved once and printed on every B2B order.
 * B2B shows its shops only once they are saved (0099); the GSTIN must pass its check character,
 * here and in the database.
 */
export function BusinessProfileCard({ footer, intro }: { footer?: string; intro?: string }) {
  const styles = useStyles();
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const business = useBusinessProfile();
  const [name, setName] = useState("");
  const [gstin, setGstin] = useState("");
  const saved = business.data;
  const save = useMutation({
    mutationFn: async () => {
      const businessName = name.trim() || saved?.business_name || "";
      const problem = businessProfileProblem(businessName, gstin);
      if (problem) throw new Error(problem);
      try {
        await b2bApi.saveBusinessProfile(userId, { business_name: businessName, gstin: tidyGstin(gstin) });
      } catch (e) {
        throw new Error(describeBusinessError(e));
      }
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.business(userId) });
      // The wholesale shops open with the saved GSTIN.
      await qc.invalidateQueries({ queryKey: ["retailers"] });
    },
  });

  return (
    <View style={styles.card}>
      <Typography variant="cardTitle" accessibilityRole="header">Your business</Typography>
      {saved && gstinValid(saved.gstin) ? (
        <Typography variant="label">{saved.business_name} · GSTIN {saved.gstin}</Typography>
      ) : business.isError ? (
        <>
          <Typography tone="muted">Could not load your business details. Check your internet connection.</Typography>
          <Button title="Try again" variant="secondary" size="sm" onPress={() => void business.refetch()} />
        </>
      ) : business.isSuccess ? (
        <>
          {intro ? <Typography tone="muted">{intro}</Typography> : null}
          {saved?.gstin ? (
            <Typography variant="label">{saved.business_name}: your saved GSTIN {saved.gstin} does not look right. Enter it again.</Typography>
          ) : saved ? (
            <Typography variant="label">{saved.business_name}: add your GSTIN to order from shops.</Typography>
          ) : (
            <TextField placeholder="Business name" accessibilityLabel="Business name" value={name} onChangeText={setName} maxLength={120} />
          )}
          <TextField placeholder={`GSTIN, for example ${GSTIN_EXAMPLE}`} accessibilityLabel="GSTIN" autoCapitalize="characters" autoCorrect={false} value={gstin} onChangeText={(t) => setGstin(t.toUpperCase())} maxLength={20} />
          <Typography variant="caption" tone="muted">B2B orders are billed with GST, so the shop needs your GSTIN (15 letters and numbers, on your GST certificate).</Typography>
          {save.error ? <Typography variant="caption" tone="danger">{save.error instanceof Error ? save.error.message : "Could not save"}</Typography> : null}
          <Button title="Save" variant="secondary" size="sm" fullWidth loading={save.isPending} onPress={() => save.mutate()} />
        </>
      ) : null}
      {footer ? <Typography variant="caption" tone="muted">{footer}</Typography> : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 8 },
  }),
);
