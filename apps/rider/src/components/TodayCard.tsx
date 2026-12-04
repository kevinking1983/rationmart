import Ionicons from "@expo/vector-icons/Ionicons";
import { assistantLanguage, opsPhrases, spokenRupees } from "@ration/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Card, Typography } from "@/components/ui";
import { opsApi } from "@/lib/api";
import { useOpsLang } from "@/lib/assistant";
import { hasVoiceFor, speak } from "@/lib/speech";
import { makeStyles, useTheme } from "@/lib/theme";
import { formatInr } from "@ration/shared";

/**
 * The next stop and today's cash, from the database (rider_next_stop, rider_cash_today): no AI.
 * Read aloud in fixed sentences in the rider's language when the phone can speak (a new app build).
 */
export function TodayCard({ refreshKey }: { refreshKey: number }) {
  const styles = useStyles();
  const { lang, load } = useOpsLang();
  useEffect(() => void load(), [load]);
  // One key each, refreshed when the deliveries list changes: a key per refresh started every card
  // empty ("No orders right now" for a moment every 20 s, and for good when that read failed).
  const qc = useQueryClient();
  const stop = useQuery({ queryKey: ["rider-next-stop"], queryFn: () => opsApi.rider.nextStop(), refetchInterval: 30_000 });
  const cash = useQuery({ queryKey: ["rider-cash-today"], queryFn: opsApi.rider.cashToday, refetchInterval: 60_000 });
  useEffect(() => {
    void qc.invalidateQueries({ queryKey: ["rider-next-stop"] });
    void qc.invalidateQueries({ queryKey: ["rider-cash-today"] });
  }, [qc, refreshKey]);
  const locale = assistantLanguage(lang).locale;
  const [voice, setVoice] = useState(false);
  useEffect(() => {
    let live = true;
    void hasVoiceFor(locale).then((v) => live && setVoice(v));
    return () => {
      live = false;
    };
  }, [locale]);
  const p = opsPhrases(lang);
  const s = stop.data;
  const c = cash.data;
  const stopText = s ? p.nextStop({ order: s.order_number, area: s.area, items: s.items, cash: s.cash_to_collect > 0 ? spokenRupees(s.cash_to_collect) : null, note: s.note }) : p.noStop;
  const cashText = c ? p.cash({ cash: spokenRupees(c.collected_cash), upi: spokenRupees(c.collected_upi), toCollect: spokenRupees(c.to_collect), inHand: spokenRupees(c.cash_in_hand) }) : null;
  if (stop.isError && cash.isError) return null;
  return (
    <Card style={styles.card}>
      <Pressable style={styles.row} onPress={() => s && router.push(`/order/${s.order_id}`)} accessibilityRole="button" accessibilityLabel={stopText}>
        <View style={{ flex: 1, gap: 2 }}>
          <Typography variant="eyebrow">NEXT STOP</Typography>
          <Typography variant="heading">{s ? `#${s.order_number}${s.area ? ` · ${s.area}` : ""}` : stop.isError ? "Could not load the next stop" : stop.isSuccess ? "No orders right now" : "Loading…"}</Typography>
          {s ? <Typography variant="caption" tone="muted">{s.items} items · {s.cash_to_collect > 0 ? `collect ${formatInr(s.cash_to_collect)}` : "prepaid"}{s.note ? ` · note: ${s.note}` : ""}</Typography> : null}
        </View>
        {voice ? <SpeakButton text={stopText} locale={locale} /> : null}
      </Pressable>
      {c ? (
        <View style={[styles.row, styles.divider]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Typography variant="caption" tone="muted">Cash today</Typography>
            <Typography variant="label">Cash {formatInr(c.collected_cash)} · UPI {formatInr(c.collected_upi)} · to collect {formatInr(c.to_collect)}</Typography>
            {/* riders build (0163, R11): last night's cash not handed over stays in hand after midnight. */}
            <Typography variant="caption" tone="muted">In hand {formatInr(c.cash_in_hand)}{c.carried ? `, ${formatInr(c.carried)} of it from yesterday` : ""}{c.handed_over ? ` (handed over ${formatInr(c.handed_over)})` : ""}</Typography>
          </View>
          {voice && cashText ? <SpeakButton text={cashText} locale={locale} /> : null}
        </View>
      ) : null}
    </Card>
  );
}

function SpeakButton({ text, locale }: { text: string; locale: string }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  return (
    <Pressable onPress={() => void speak(text, locale)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Read aloud" style={styles.speak}>
      <Ionicons name="volume-high" size={22} color={c.primaryInk} />
    </Pressable>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { gap: t.space.sm },
    row: { flexDirection: "row", alignItems: "center", gap: t.space.sm, minHeight: t.touch },
    divider: { borderTopWidth: 1, borderTopColor: c.lineSoft, paddingTop: t.space.sm },
    speak: { width: t.touch + 4, height: t.touch + 4, borderRadius: t.radius.pill, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
  }),
);
