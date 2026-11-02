import Ionicons from "@expo/vector-icons/Ionicons";
import { assistantLanguage, opsPhrases, spokenRupees } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { opsApi } from "@/lib/api";
import { useOpsLang } from "@/lib/assistant";
import { hasVoiceFor, speak } from "@/lib/speech";
import { formatInr } from "@ration/shared";

/**
 * The next stop and today's cash, from the database (rider_next_stop, rider_cash_today): no AI.
 * Read aloud in fixed sentences in the rider's language when the phone can speak (a new app build).
 */
export function TodayCard({ refreshKey }: { refreshKey: number }) {
  const { lang, load } = useOpsLang();
  useEffect(() => void load(), [load]);
  const stop = useQuery({ queryKey: ["rider-next-stop", refreshKey], queryFn: () => opsApi.rider.nextStop(), refetchInterval: 30_000 });
  const cash = useQuery({ queryKey: ["rider-cash-today", refreshKey], queryFn: opsApi.rider.cashToday, refetchInterval: 60_000 });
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
    <View style={styles.card}>
      <Pressable style={styles.row} onPress={() => s && router.push(`/order/${s.order_id}`)} accessibilityRole="button" accessibilityLabel={stopText}>
        <View style={{ flex: 1, gap: 2 }}>
          <Typography variant="caption" tone="muted">Next stop</Typography>
          <Typography variant="label" weight="semibold">{s ? `#${s.order_number}${s.area ? ` · ${s.area}` : ""}` : "No orders right now"}</Typography>
          {s ? <Typography variant="caption" tone="muted">{s.items} items · {s.cash_to_collect > 0 ? `collect ${formatInr(s.cash_to_collect)}` : "prepaid"}{s.note ? ` · note: ${s.note}` : ""}</Typography> : null}
        </View>
        {voice ? <SpeakButton text={stopText} locale={locale} /> : null}
      </Pressable>
      {c ? (
        <View style={[styles.row, styles.divider]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Typography variant="caption" tone="muted">Cash today</Typography>
            <Typography variant="label">Cash {formatInr(c.collected_cash)} · UPI {formatInr(c.collected_upi)} · to collect {formatInr(c.to_collect)}</Typography>
            <Typography variant="caption" tone="muted">In hand {formatInr(c.cash_in_hand)}{c.handed_over ? ` (handed over ${formatInr(c.handed_over)})` : ""}</Typography>
          </View>
          {voice && cashText ? <SpeakButton text={cashText} locale={locale} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function SpeakButton({ text, locale }: { text: string; locale: string }) {
  return (
    <Pressable onPress={() => void speak(text, locale)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Read aloud" style={styles.speak}>
      <Ionicons name="volume-high" size={22} color={colors.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm, marginTop: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  divider: { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.sm },
  speak: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
