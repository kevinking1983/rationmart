import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, Switch, View } from "react-native";

import { Typography } from "@/components/ui";
import { spacing } from "@/constants/theme";
import { preferencesApi } from "@/lib/api/preferences";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/stores/auth";

/** "If this runs out, don't replace it": kept in What RATION remembers. */
export function NeverReplace({ productId }: { productId: string }) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const key = queryKeys.neverSubstitute(userId, productId);
  const on = useQuery({ queryKey: key, queryFn: () => preferencesApi.neverSubstitute(productId), enabled: !!userId });
  const toggle = useMutation({
    mutationFn: (v: boolean) => preferencesApi.setNeverSubstitute(productId, v),
    onMutate: (v) => qc.setQueryData(key, v),
    onSettled: () => { void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: queryKeys.memory(userId) }); },
  });
  if (!userId) return null;
  return (
    <View style={styles.row}>
      <Typography variant="label" tone="muted" style={{ flex: 1 }}>Never replace this item if it runs out</Typography>
      <Switch value={!!on.data} onValueChange={(v) => toggle.mutate(v)} accessibilityLabel="Never replace this item if it runs out" />
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center", gap: spacing.sm } });
