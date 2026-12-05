import Ionicons from "@expo/vector-icons/Ionicons";
import { describeBrowseError, type MyRating } from "@ration/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { browseApi } from "@/lib/api/browse";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

interface Props {
  productId: string;
  orderId: string;
  /** The customer's earlier stars for this product (from any order), shown filled in. */
  mine?: MyRating;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/**
 * Five stars for an item in a delivered order: one rating per product, the newest replacing older
 * ones. It can be changed for a few days after it is given (a setting), then it is locked.
 */
export function RateItem({ productId, orderId, mine }: Props) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const [picked, setPicked] = useState<number | null>(null);
  const rating = picked ?? mine?.rating ?? 0;
  const locked = !!mine?.locked;
  const save = useMutation({
    mutationFn: (value: number) => browseApi.ratings.rate(orderId, productId, value),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["my-ratings", orderId] }),
    onError: () => setPicked(null),
  });

  const pick = (value: number) => {
    setPicked(value);
    save.mutate(value);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={locked ? word("orders.yourRatingOf5", { rating }) : word("orders.rateThisItem")}>
        {[1, 2, 3, 4, 5].map((v) => (
          <Pressable key={v} onPress={() => pick(v)} disabled={locked || save.isPending} hitSlop={8} style={styles.star} accessibilityRole="radio" accessibilityLabel={word("common.rateOf5", { v })} accessibilityState={{ selected: v === rating, disabled: locked }}>
            <Ionicons name={v <= rating ? "star" : "star-outline"} size={24} color={v <= rating ? c.gold : c.muted} />
          </Pressable>
        ))}
        {locked ? <Ionicons name="lock-closed-outline" size={14} color={c.muted} accessibilityLabel={word("orders.locked2")} /> : null}
      </View>
      {save.isError ? (
        <Typography variant="caption" tone="danger">{describeBrowseError(save.error)}</Typography>
      ) : locked ? (
        <Typography variant="caption" tone="muted">{word("common.yourRating")}{mine?.rated_at ? word("orders.from", { rated_at: day(mine.rated_at) }) : ""}</Typography>
      ) : rating && (save.data?.editable_until ?? mine?.editable_until) ? (
        <Typography variant="caption" tone="muted">{word("orders.yourRatingYouCan")}{day((save.data?.editable_until ?? mine?.editable_until)!)}</Typography>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    wrap: { marginTop: 2, gap: 2 },
    row: { flexDirection: "row", alignItems: "center", gap: 4 },
    star: { padding: 2 },
  }),
);
