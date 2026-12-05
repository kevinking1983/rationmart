import Ionicons from "@expo/vector-icons/Ionicons";
import { RATING_TAGS, createRiderAppApi, describeRiderAppError, type RatingTag } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const riderApp = createRiderAppApi(supabase);

/**
 * After delivery: rate the delivery partner (stars and quick tags), for a few days (a setting).
 * The rider sees only their average, never a single rating.
 */
export function RateDelivery({ orderId }: { orderId: string }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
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
    onError: (e) => setError(describeRiderAppError(e) ?? word("orders.couldNotSaveThe")),
  });
  if (!current.data || (!current.data.can_rate && !saved)) return null;
  const canRate = current.data.can_rate;
  const changed = stars !== null || tags !== null;
  return (
    <View style={styles.card}>
      <Typography variant="heading" weight="heavy">{saved && !changed ? word("orders.yourRatingOfThe") : word("orders.howWasTheDelivery")}</Typography>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={word("orders.rateTheDeliveryPartner")}>
        {[1, 2, 3, 4, 5].map((v) => (
          <Pressable key={v} disabled={!canRate} onPress={() => setStars(v)} hitSlop={8} accessibilityRole="radio" accessibilityLabel={word("orders.of52", { v })} accessibilityState={{ checked: v === shownStars }}>
            <Ionicons name={v <= shownStars ? "star" : "star-outline"} size={30} color={v <= shownStars ? c.gold : c.muted} />
          </Pressable>
        ))}
      </View>
      <View style={[styles.row, { flexWrap: "wrap" }]}>
        {RATING_TAGS.map((t) => {
          const on = shownTags.includes(t.tag);
          return (
            <Pressable key={t.tag} disabled={!canRate} onPress={() => setTags(on ? shownTags.filter((x) => x !== t.tag) : [...shownTags, t.tag])}
                       style={[styles.tag, on && styles.tagOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
              <Typography variant="label" tone={on ? "onPrimary" : "default"}>{t.label}</Typography>
            </Pressable>
          );
        })}
      </View>
      {canRate && changed ? <Button title={saved ? word("orders.updateRating") : word("common.sendRating")} size="sm" loading={save.isPending} disabled={shownStars < 1} onPress={() => save.mutate()} /> : null}
      {saved && !changed ? <Typography variant="caption" tone="muted">{word("orders.thankYou2")}{canRate ? word("orders.youCanChangeItFor") : ""}</Typography> : null}
      {error ? <Typography variant="caption" tone="danger">{error}</Typography> : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 8 },
    row: { flexDirection: "row", gap: 8, alignItems: "center" },
    tag: { paddingHorizontal: 12, paddingVertical: 4, minHeight: t.fs(36), justifyContent: "center", borderRadius: t.radius.pill, borderWidth: 1, borderColor: c.line, backgroundColor: c.card },
    tagOn: { backgroundColor: c.primary, borderColor: c.primary },
  }),
);
