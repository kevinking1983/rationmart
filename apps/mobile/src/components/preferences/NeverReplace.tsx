import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, Switch, View } from "react-native";

import { Typography } from "@/components/ui";
import { preferencesApi } from "@/lib/api/preferences";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";

const useStyles = makeStyles((_c, t) => StyleSheet.create({ row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: t.touch } }));

/** "If this runs out, don't replace it": kept in What RationMart remembers. */
export function NeverReplace({ productId }: { productId: string }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const key = queryKeys.neverSubstitute(userId, productId);
  const on = useQuery({ queryKey: key, queryFn: () => preferencesApi.neverSubstitute(productId), enabled: !!userId });
  const toggle = useMutation({
    mutationFn: (v: boolean) => preferencesApi.setNeverSubstitute(productId, v),
    onMutate: (v) => qc.setQueryData(key, v),
    onSettled: () => { void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: queryKeys.memory(userId) }); },
  });
  if (!userId) return null;
  return (
    <View style={s.row}>
      <Typography variant="label" tone="muted" style={{ flex: 1 }}>Never replace this item if it runs out</Typography>
      <Switch
        value={!!on.data}
        onValueChange={(v) => toggle.mutate(v)}
        accessibilityLabel="Never replace this item if it runs out"
        trackColor={{ true: c.primary, false: c.line }}
        thumbColor={c.onPrimary}
      />
    </View>
  );
}
