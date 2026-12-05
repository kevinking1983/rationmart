import { lastOrderLine, type LastOrderToRate } from "@ration/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Button, TextField, Typography } from "@/components/ui";
import { accountKeys, myAccountApi } from "@/lib/api/myAccount";
import { selectionFeedback } from "@/lib/haptics";
import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { marginHorizontal: 12, marginTop: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.box, paddingHorizontal: 14, paddingVertical: 12, gap: 10 },
    row: { flexDirection: "row", alignItems: "center", gap: 12 },
    choices: { flexDirection: "row", gap: 6 },
    choice: { borderRadius: t.radius.button, borderWidth: 1.5, paddingHorizontal: 10, minHeight: t.fs(38), justifyContent: "center" },
    good: { borderColor: c.primaryInk },
    notGreat: { borderColor: c.line },
  }),
);

/**
 * The one-tap rating of the last delivered order (0118: last_order_to_rate / rate_last_order):
 * "Good" or "Not great"; after "Not great", an optional line on what went wrong and a way to get help.
 * Hidden once rated (the card has done its job) and when there is no order to rate.
 */
export function RateLastOrder({ order, userId }: { order: LastOrderToRate; userId: string }) {
  const s = useStyles();
  const qc = useQueryClient();
  const [choice, setChoice] = useState<"good" | "not_great" | null>(null);
  const [note, setNote] = useState("");
  const [noteSent, setNoteSent] = useState(false);
  const rate = useMutation({
    mutationFn: (v: { good: boolean; note?: string }) => myAccountApi.rateLastOrder(v.good, v.note ?? null),
  });
  const done = () => void qc.invalidateQueries({ queryKey: accountKeys.lastOrder(userId) });

  const pick = (good: boolean) => {
    selectionFeedback();
    setChoice(good ? "good" : "not_great");
    rate.mutate({ good }, { onSuccess: () => { if (good) setTimeout(done, 2500); } });
  };

  if (choice === "good" && !rate.isError) {
    return (
      <View style={s.card} accessibilityLiveRegion="polite">
        <Typography variant="label" weight="heavy">{word("account.thankYouYourStore")}</Typography>
      </View>
    );
  }
  if (choice === "not_great" && !rate.isError) {
    return (
      <View style={s.card} accessibilityLiveRegion="polite">
        <Typography variant="label" weight="heavy">{word("account.sorryItWasnT")}</Typography>
        {noteSent ? (
          <Typography variant="caption" tone="muted">{word("account.thanksForTellingUs")}</Typography>
        ) : (
          <>
            <Typography variant="caption" tone="muted">{word("account.whatWentWrongA")}</Typography>
            <TextField accessibilityLabel={word("account.whatWentWrong")} value={note} onChangeText={setNote} maxLength={500} multiline placeholder={word("account.forExampleTheBread")} />
            <View style={s.row}>
              <Button title={word("common.send")} size="sm" disabled={!note.trim()} loading={rate.isPending}
                onPress={() => rate.mutate({ good: false, note: note.trim() }, { onSuccess: () => setNoteSent(true) })} />
              <Button title={word("common.getHelpWithThis")} size="sm" variant="ghost"
                onPress={() => router.push({ pathname: "/help/new", params: { orderId: order.order_id } })} />
            </View>
          </>
        )}
        {noteSent ? <Button title={word("common.done")} size="sm" variant="secondary" onPress={done} /> : null}
      </View>
    );
  }
  return (
    <View style={[s.card, s.row]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Typography variant="label" weight="heavy">{lastOrderLine(order)}</Typography>
        <Typography variant="caption" tone="muted">{rate.isError ? word("account.thatDidnTGoThrough") : word("account.howWasItOne")}</Typography>
      </View>
      <View style={s.choices}>
        <Pressable onPress={() => pick(true)} style={[s.choice, s.good]} accessibilityRole="button" accessibilityLabel={word("account.good")}>
          <Typography variant="caption" tone="primary" weight="heavy">{word("account.good")}</Typography>
        </Pressable>
        <Pressable onPress={() => pick(false)} style={[s.choice, s.notGreat]} accessibilityRole="button" accessibilityLabel={word("account.notGreat")}>
          <Typography variant="caption" tone="muted" weight="bold">{word("account.notGreat")}</Typography>
        </Pressable>
      </View>
    </View>
  );
}
