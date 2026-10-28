import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button, TextField, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { b2bApi, GSTIN_PATTERN, useBusinessProfile } from "@/lib/api/b2b";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/stores/auth";

/** B2B: the buyer's business name and GSTIN (required), saved once and printed on every B2B order. */
export function BusinessProfileCard({ footer }: { footer?: string }) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const business = useBusinessProfile();
  const [name, setName] = useState("");
  const [gstin, setGstin] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const code = gstin.trim().toUpperCase();
      const businessName = name.trim() || business.data?.business_name || "";
      if (businessName.length < 2) throw new Error("Enter your business name.");
      if (!GSTIN_PATTERN.test(code)) throw new Error("Enter your 15-character GSTIN (for example 29ABCDE1234F1Z5). B2B orders need one.");
      return b2bApi.saveBusinessProfile(userId, { business_name: businessName, gstin: code });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.business(userId) }),
  });

  return (
    <View style={styles.card}>
      <Typography variant="heading">Your business</Typography>
      {business.data?.gstin ? (
        <Typography variant="label">{business.data.business_name} · GSTIN {business.data.gstin}</Typography>
      ) : business.isSuccess ? (
        <>
          {business.data ? (
            <Typography variant="label">{business.data.business_name}: add your GSTIN to order from shops.</Typography>
          ) : (
            <TextField placeholder="Business name" value={name} onChangeText={setName} maxLength={120} />
          )}
          <TextField placeholder="GSTIN" accessibilityLabel="GSTIN" autoCapitalize="characters" autoCorrect={false} value={gstin} onChangeText={(t) => setGstin(t.toUpperCase())} maxLength={15} />
          <Typography variant="caption" tone="muted">B2B orders are billed with GST, so the shop needs your GSTIN.</Typography>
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
