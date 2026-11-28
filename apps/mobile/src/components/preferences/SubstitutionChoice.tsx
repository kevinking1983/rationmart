import Ionicons from "@expo/vector-icons/Ionicons";
import { DEFAULT_PREFERENCES, SUBSTITUTION_LABEL, type CustomerPreferences, type SubstitutionMode } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pressable, StyleSheet, View } from "react-native";

import { OptionCard } from "@/components/checkout/OptionCard";
import { Typography } from "@/components/ui";
import { selectionFeedback } from "@/lib/haptics";
import { preferencesApi } from "@/lib/api/preferences";
import { useWalletOn } from "@/lib/api/wallet";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";

const ICON: Record<SubstitutionMode, "call-outline" | "swap-horizontal-outline" | "remove-circle-outline"> = {
  call_me: "call-outline",
  replace_similar: "swap-horizontal-outline",
  remove: "remove-circle-outline",
};

/** The short words on the checkout's small boxes. */
const SHORT: Record<SubstitutionMode, string> = { call_me: "Call me", replace_similar: "Similar item", remove: "Leave it out" };

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    wrap: { gap: 8 },
    box: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 10 },
    row: { flexDirection: "row", gap: 8 },
    opt: { flex: 1, minHeight: t.fs(72), borderWidth: 1.5, borderColor: c.line, borderRadius: 12, padding: 8, alignItems: "center", justifyContent: "center", gap: 4, backgroundColor: c.card },
    on: { borderColor: c.primaryInk, backgroundColor: c.mint },
  }),
);

/**
 * What to do if an item runs out while the order is packed: saved for every order (changeable any
 * time). `compact`: the checkout's three small boxes; otherwise the full choices with their
 * explanations (What RationMart remembers).
 */
export function SubstitutionChoice({ title = "If an item runs out", compact }: { title?: string; compact?: boolean }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const prefs = useQuery({ queryKey: queryKeys.preferences(userId), queryFn: preferencesApi.get, enabled: !!userId });
  const current = prefs.data ?? DEFAULT_PREFERENCES;
  const walletOn = useWalletOn();
  const save = useMutation({
    mutationFn: (next: CustomerPreferences) => preferencesApi.save(next),
    onMutate: (next) => qc.setQueryData(queryKeys.preferences(userId), next),
    onSettled: () => void qc.invalidateQueries({ queryKey: queryKeys.preferences(userId) }),
  });
  if (!userId) return null;
  const modes = Object.keys(SUBSTITUTION_LABEL) as SubstitutionMode[];
  const subtitle = (m: SubstitutionMode) =>
    m === "call_me" ? "The store calls you before changing anything"
      : m === "replace_similar" ? `Same item in another size or brand${current.same_brand_only ? ", same brand only" : ""}. You never pay more than for the original`
        : "You are not charged for it";
  if (compact) {
    return (
      <View style={s.box}>
        <View>
          <Typography variant="heading" weight="heavy" accessibilityRole="header">{title}</Typography>
          <Typography variant="caption" tone="muted">{subtitle(current.substitution_mode)}.</Typography>
        </View>
        <View style={s.row} accessibilityRole="radiogroup" accessibilityLabel={title}>
          {modes.map((m) => {
            const on = current.substitution_mode === m;
            return (
              <Pressable
                key={m}
                onPress={() => {
                  selectionFeedback();
                  save.mutate({ ...current, substitution_mode: m });
                }}
                style={[s.opt, on && s.on]}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${SUBSTITUTION_LABEL[m]}. ${subtitle(m)}`}
              >
                <Ionicons name={ICON[m]} size={20} color={on ? c.primaryInk : c.muted} />
                <Typography variant="caption" weight="heavy" center tone={on ? "primary" : "default"}>{SHORT[m]}</Typography>
              </Pressable>
            );
          })}
        </View>
        {save.isError ? <Typography variant="caption" tone="danger">Could not save your choice. Check your connection.</Typography> : null}
      </View>
    );
  }
  return (
    <View style={s.wrap} accessibilityRole="radiogroup" accessibilityLabel={title}>
      <Typography variant="heading">{title}</Typography>
      {modes.map((m) => (
        <OptionCard key={m} icon={ICON[m]} title={SUBSTITUTION_LABEL[m]} subtitle={subtitle(m)} selected={current.substitution_mode === m} onPress={() => save.mutate({ ...current, substitution_mode: m })} />
      ))}
      {/* "Use my wallet by default" is in the wallet's settings, only while the Wallet switch is On (0114). */}
      <Typography variant="caption" tone="muted" style={{ marginTop: 8 }}>Money back for missing items and cancellations goes back to how you paid{walletOn ? ", or to your RationMart wallet if you chose that in Wallet and refunds" : ""}.</Typography>
      {save.isError ? <Typography variant="caption" tone="danger">Could not save your choice. Check your connection.</Typography> : null}
    </View>
  );
}
