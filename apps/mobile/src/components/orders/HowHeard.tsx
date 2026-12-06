import { HEARD_ANSWERS, type HeardAnswer } from "@ration/api";
import { useMutation, useQuery } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { sourcesApi } from "@/lib/api/sources";
import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/**
 * sources build (0190, review point 151): the optional one-tap "How did you hear about us?" on the page of the
 * account's first order (once placed); answered or skipped once, never asked again. No AI; only the answer is kept.
 */
export function HowHeard({ orderId }: { orderId: string }) {
  const styles = useStyles();
  const ask = useQuery({ queryKey: ["how-heard", orderId], queryFn: () => sourcesApi.heardAsk(orderId), staleTime: Infinity, retry: false });
  const answer = useMutation({ mutationFn: (a: HeardAnswer | "skipped") => sourcesApi.heardAnswer(a) });
  const words: Record<HeardAnswer, string> = {
    friend: word("sources.heardFriend"),
    poster: word("sources.heardPoster"),
    whatsapp: word("common.whatsapp"),
    google: word("sources.heardGoogle"),
    other: word("common.other"),
  };
  if (!ask.data) return null;
  if (answer.isSuccess || answer.isPending) {
    return answer.variables === "skipped" ? null : (
      <View style={styles.card} accessibilityLiveRegion="polite"><Typography variant="label" tone="muted">{word("orders.thankYou")}</Typography></View>
    );
  }
  return (
    <View style={styles.card}>
      <Typography variant="cardTitle" accessibilityRole="header">{word("sources.howDidYouHear")}</Typography>
      <Typography variant="caption" tone="muted">{word("sources.oneTapIfYou")}</Typography>
      <View style={styles.row}>
        {HEARD_ANSWERS.map((a) => (
          <Button key={a} title={words[a]} variant="secondary" size="sm" onPress={() => answer.mutate(a)} />
        ))}
        <Button title={word("common.skip")} variant="ghost" size="sm" onPress={() => answer.mutate("skipped")} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 6 },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  }),
);
