import Ionicons from "@expo/vector-icons/Ionicons";
import { describeAiError, type PhotoFix } from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { AiBadge, Button, Typography } from "@/components/ui";
import { aiApi } from "@/lib/api/ai";
import { makeStyles, useTheme } from "@/lib/theme";

import { applyFix, nameOf, toFixLines, type WorkLine } from "./photoLines";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { borderRadius: t.radius.box, backgroundColor: c.sunken, padding: 12, gap: 10 },
    head: { flexDirection: "row", alignItems: "center", gap: 8 },
    eyebrow: { flex: 1, color: c.muted, fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.6 },
    mine: { alignSelf: "flex-end", maxWidth: "88%", borderRadius: 14, borderBottomRightRadius: 4, backgroundColor: c.primary, paddingHorizontal: 12, paddingVertical: 8 },
    mineText: { color: c.onPrimary, fontSize: t.fs(13), lineHeight: t.fs(18) },
    theirs: { alignSelf: "flex-start", maxWidth: "92%", borderRadius: 14, borderBottomLeftRadius: 4, backgroundColor: c.card, paddingHorizontal: 12, paddingVertical: 8, gap: 8 },
    inputRow: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: t.radius.card, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, paddingLeft: 12, paddingRight: 6 },
    input: { flex: 1, minHeight: t.touch, fontSize: t.fs(14), color: c.ink },
    send: { width: t.fs(36), height: t.fs(36), borderRadius: 999, backgroundColor: c.primary, alignItems: "center", justifyContent: "center" },
    buttons: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  }),
);

/**
 * Fix with AI chat (mockup screen 2; decided 28 Nov 2026): the customer says what is wrong ("the last
 * one is ajwain, not agarbatti; make the atta 10 kg"), the AI shows only the changed lines, and
 * nothing reaches the cart until "Yes, add to cart". "Change more" keeps the changes on the list and
 * asks again. Marked AI with Report. The AI is sent the list's words only, never a phone or address.
 */
export function FixWithChat({ storeId, requestId, lines, onLines, onAdd, adding }: {
  storeId: string;
  requestId: string;
  lines: WorkLine[];
  /** The list after changes the customer kept ("Change more"). */
  onLines: (lines: WorkLine[], recommendationId: string | null) => void;
  /** "Yes, add to cart" with the final list. */
  onAdd: (lines: WorkLine[], recommendationId: string | null) => void;
  adding: boolean;
}) {
  const s = useStyles();
  const { colors: c, dark } = useTheme();
  const [text, setText] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const [pending, setPending] = useState<{ id: string | null; fix: PhotoFix } | null>(null);
  const ask = useMutation({
    mutationFn: async (words: string) => {
      const r = await aiApi.photoFix(storeId, words, toFixLines(lines), requestId);
      return { id: r.recommendation_id, fix: r.output };
    },
    onSuccess: (r) => setPending(r),
  });
  const send = () => {
    const words = text.trim();
    if (!words || ask.isPending) return;
    // A new message replaces a suggestion not taken (the customer is saying it differently).
    if (pending?.id) void aiApi.decide(pending.id, "rejected", "Asked again in other words").catch(() => {});
    setPending(null);
    setSaid(words);
    setText("");
    ask.mutate(words);
  };
  const changed = pending ? applyFix(lines, pending.fix) : lines;
  const nothing = !!pending && !pending.fix.changes.length;
  return (
    <View style={s.box}>
      <View style={s.head}>
        <Text style={s.eyebrow}>FIX WITH AI CHAT</Text>
        <AiBadge report={pending ? { feature: "photo_reading", asked: said, recommendationId: pending.id, answer: pending.fix.summary || "No change" } : undefined} />
      </View>
      {said ? <View style={s.mine}><Text style={s.mineText}>{said}</Text></View> : (
        <Typography variant="caption" tone="muted">Just tell it what is wrong: “the last one is ajwain, not agarbatti”, “make the atta 10 kg”, “remove the soap”.</Typography>
      )}
      {ask.isPending ? <Typography variant="caption" tone="muted" accessibilityLiveRegion="polite">Looking at your list…</Typography> : null}
      {ask.isError ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{describeAiError(ask.error)}</Typography> : null}
      {pending ? (
        <View style={s.theirs} accessibilityLiveRegion="polite">
          {nothing ? (
            <Typography variant="label">I couldn&apos;t find what to change. Try naming the line and the item, like “Rice should be 10 kg”.</Typography>
          ) : (
            <>
              <Typography variant="label">Changed: <Typography variant="label" weight="heavy">{pending.fix.summary}</Typography>. Look right?</Typography>
              {pending.fix.unclear.length ? <Typography variant="caption" tone="muted">Not sure about: {pending.fix.unclear.join(", ")}</Typography> : null}
              <View style={s.buttons}>
                <Button title="Yes, add to cart" size="sm" loading={adding} onPress={() => onAdd(changed, pending.id)} accessibilityHint="Adds your list, with these changes, to your cart" />
                <Button title="Change more" size="sm" variant="secondary" onPress={() => { onLines(changed, pending.id); setPending(null); setSaid(null); }} />
              </View>
            </>
          )}
        </View>
      ) : null}
      <View style={s.inputRow}>
        <TextInput value={text} onChangeText={setText} onSubmitEditing={send} returnKeyType="send" placeholder={said ? "Anything else?" : "What should change?"}
          placeholderTextColor={c.muted} style={s.input} maxLength={500} accessibilityLabel="What should change in your list" keyboardAppearance={dark ? "dark" : "light"} />
        <Pressable onPress={send} disabled={!text.trim() || ask.isPending} style={[s.send, (!text.trim() || ask.isPending) && { opacity: 0.5 }]} accessibilityRole="button" accessibilityLabel="Send">
          <Ionicons name="arrow-up" size={18} color={c.onPrimary} />
        </Pressable>
      </View>
      {lines.some((l) => l.changed) && !pending ? (
        <Typography variant="caption" tone="muted">Your list now: {lines.filter((l) => !l.removed).map((l) => `${nameOf(l) ?? l.written}${l.packs > 1 ? ` × ${l.packs}` : ""}`).join(", ")}</Typography>
      ) : null}
    </View>
  );
}
