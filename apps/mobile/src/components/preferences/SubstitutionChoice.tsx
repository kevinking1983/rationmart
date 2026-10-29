import { DEFAULT_PREFERENCES, SUBSTITUTION_LABEL, type CustomerPreferences, type SubstitutionMode } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";

import { OptionCard } from "@/components/checkout/OptionCard";
import { Typography } from "@/components/ui";
import { spacing } from "@/constants/theme";
import { preferencesApi } from "@/lib/api/preferences";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/stores/auth";

const ICON: Record<SubstitutionMode, "call-outline" | "swap-horizontal-outline" | "remove-circle-outline"> = {
  call_me: "call-outline",
  replace_similar: "swap-horizontal-outline",
  remove: "remove-circle-outline",
};

/** What to do if an item runs out: saved for every order (changeable any time). */
export function SubstitutionChoice({ title = "If an item runs out" }: { title?: string }) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const prefs = useQuery({ queryKey: queryKeys.preferences(userId), queryFn: preferencesApi.get, enabled: !!userId });
  const current = prefs.data ?? DEFAULT_PREFERENCES;
  const save = useMutation({
    mutationFn: (next: CustomerPreferences) => preferencesApi.save(next),
    onMutate: (next) => qc.setQueryData(queryKeys.preferences(userId), next),
    onSettled: () => void qc.invalidateQueries({ queryKey: queryKeys.preferences(userId) }),
  });
  if (!userId) return null;
  const subtitle = (m: SubstitutionMode) =>
    m === "call_me" ? "The store calls you before changing anything"
      : m === "replace_similar" ? `Same item in another size or brand, up to ${current.max_price_increase_pct} % more${current.same_brand_only ? ", same brand only" : ""}`
        : "You are not charged for it";
  return (
    <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={title}>
      <Typography variant="heading">{title}</Typography>
      {(Object.keys(SUBSTITUTION_LABEL) as SubstitutionMode[]).map((m) => (
        <OptionCard key={m} icon={ICON[m]} title={SUBSTITUTION_LABEL[m]} subtitle={subtitle(m)} selected={current.substitution_mode === m} onPress={() => save.mutate({ ...current, substitution_mode: m })} />
      ))}
      {save.isError ? <Typography variant="caption" tone="danger">Could not save your choice. Check your connection.</Typography> : null}
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { gap: spacing.sm } });
