import Ionicons from "@expo/vector-icons/Ionicons";
import { RATING_TAGS, createRiderAppApi, describeRiderAppError, type RatingTag } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { supabase } from "@/lib/supabase";

const riderApp = createRiderAppApi(supabase);

/**
 * After delivery: rate the delivery partner (stars and quick tags), for a few days (a setting).
 * The rider sees only their average, never a single rating.
 */
export function RateDelivery({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const current = useQuery({ queryKey: ["delivery-rating", orderId], queryFn: () => riderApp.customer.rating(orderId) });
  const [stars, setStars] = useState<number | null>(null);
  const [tags, setTags] = useState<RatingTag[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = current.data?.rating;
  const shownStars = stars ?? saved?.stars ?? 0;
  const shownTags = tags ?? saved?.tags ?? [];
  const save = useMutation({
    mutationFn: () => riderApp.customer.rate(orderId, shownStars, shownTags),
    onSuccess: (r) => { qc.setQueryData(["delivery-rating", orderId], r); setStars(null); setTags(null); setError(null); },
    onError: (e) => setError(describeRiderAppError(e) ?? "Could not save the rating. Check your internet and try again."),
  });
  if (!current.data || (!current.data.can_rate && !saved)) return null;
  const canRate = current.data.can_rate;
  const changed = stars !== null || tags !== null;
  return (
    <View style={styles.card}>
      <Typography variant="heading">{saved && !changed ? "Your rating of the delivery" : "How was the delivery?"}</Typography>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Rate the delivery partner">
        {[1, 2, 3, 4, 5].map((v) => (
          <Pressable key={v} disabled={!canRate} onPress={() => setStars(v)} hitSlop={8} accessibilityRole="radio" accessibilityLabel={`${v} of 5`} accessibilityState={{ checked: v === shownStars }}>
            <Ionicons name={v <= shownStars ? "star" : "star-outline"} size={30} color={v <= shownStars ? colors.rating : colors.textMuted} />
          </Pressable>
        ))}
      </View>
      <View style={[styles.row, { flexWrap: "wrap" }]}>
        {RATING_TAGS.map((t) => {
          const on = shownTags.includes(t.tag);
          return (
            <Pressable key={t.tag} disabled={!canRate} onPress={() => setTags(on ? shownTags.filter((x) => x !== t.tag) : [...shownTags, t.tag])}
                       style={[styles.tag, on && styles.tagOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
              <Typography variant="label" style={{ color: on ? colors.textOnPrimary : colors.text }}>{t.label}</Typography>
            </Pressable>
          );
        })}
      </View>
      {canRate && changed ? <Button title={saved ? "Update rating" : "Send rating"} size="sm" loading={save.isPending} disabled={shownStars < 1} onPress={() => save.mutate()} /> : null}
      {saved && !changed ? <Typography variant="caption" tone="muted">Thank you. {canRate ? "You can change it for a few days." : ""}</Typography> : null}
      {error ? <Typography variant="caption" tone="danger">{error}</Typography> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.sm, marginTop: spacing.md },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  tag: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, minHeight: 36, justifyContent: "center", borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
  tagOn: { backgroundColor: colors.primary, borderColor: colors.primary },
});
