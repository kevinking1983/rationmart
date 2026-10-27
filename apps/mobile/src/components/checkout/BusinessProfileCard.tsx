import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button, TextField, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { b2bApi, GSTIN_PATTERN, useBusinessProfile } from "@/lib/api/b2b";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/stores/auth";

/** B2B: the buyer's business name and optional GSTIN, saved once and printed on every B2B order. */
export function BusinessProfileCard({ footer }: { footer?: string }) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const business = useBusinessProfile();
  const [name, setName] = useState("");
  const [gstin, setGstin] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const code = gstin.trim().toUpperCase();
      if (name.trim().length < 2) throw new Error("Enter your business name.");
      if (code && !GSTIN_PATTERN.test(code)) throw new Error("That GSTIN does not look right. Leave it empty if you do not have one.");
      return b2bApi.saveBusinessProfile(userId, { business_name: name, gstin: code || null });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.business(userId) }),
  });

  return (
    <View style={styles.card}>
      <Typography variant="heading">Your business</Typography>
      {business.data ? (
        <Typography variant="label">{business.data.business_name}{business.data.gstin ? ` · GSTIN ${business.data.gstin}` : " · no GSTIN"}</Typography>
      ) : business.isSuccess ? (
        <>
          <TextField placeholder="Business name" value={name} onChangeText={setName} maxLength={120} />
          <TextField placeholder="GSTIN (optional)" autoCapitalize="characters" autoCorrect={false} value={gstin} onChangeText={(t) => setGstin(t.toUpperCase())} maxLength={15} />
          {save.error ? <Typography variant="caption" tone="danger">{save.error instanceof Error ? save.error.message : "Could not save"}</Typography> : null}
          <Button title="Save" variant="secondary" size="sm" fullWidth loading={save.isPending} onPress={() => save.mutate()} />
        </>
      ) : null}
      {footer ? <Typography variant="caption" tone="muted">{footer}</Typography> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
});
