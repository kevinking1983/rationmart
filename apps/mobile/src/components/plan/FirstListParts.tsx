import { FIRST_LIST_WORDS as W, PEOPLE_CHIPS, peopleChipFor, peopleChipLabel, peopleFromTyped } from "@ration/api";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { TextField } from "@/components/ui";
import { selectionFeedback } from "@/lib/haptics";
import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/**
 * firstlist build (0149): the pieces of the first monthly list's questions (FirstList-App, FirstList-AppDark): the
 * people chips with 6+ asking the number, and the two-line choice cards (Rice / mostly rice). Theme tokens only, so
 * light, dark and Easy mode follow the app.
 */
export const useFirstListStyles = makeStyles((c, t) =>
  StyleSheet.create({
    q: { fontSize: t.fs(14), lineHeight: t.fs(19), fontWeight: "800", color: c.ink },
    qRow: { flexDirection: "row", alignItems: "baseline", gap: 6 },
    optional: { fontSize: t.fs(11), fontWeight: "700", color: c.muted },
    hint: { fontSize: t.fs(12), lineHeight: t.fs(17), color: c.muted },
    peopleRow: { flexDirection: "row", gap: 8 },
    people: { flex: 1, minHeight: Math.max(44, t.fs(42)), borderRadius: t.radius.button, borderWidth: 1.5, borderColor: c.line, backgroundColor: c.card, alignItems: "center", justifyContent: "center" },
    cards: { flexDirection: "row", gap: 8 },
    card: { flex: 1, minHeight: Math.max(44, t.fs(56)), borderRadius: t.radius.button, borderWidth: 1.5, borderColor: c.line, backgroundColor: c.card, alignItems: "center", justifyContent: "center", paddingVertical: 8, paddingHorizontal: 4 },
    on: { borderColor: c.primaryInk, backgroundColor: c.mint },
    label: { fontSize: t.fs(14), fontWeight: "800", color: c.ink },
    labelOn: { color: c.primaryInk },
    sub: { fontSize: t.fs(11), lineHeight: t.fs(14), color: c.muted, textAlign: "center" },
  }),
);

/** How many people eat at home? 1 to 5, then 6+ asks the number (up to 20). */
export function PeopleChoice({ value, onChange }: { value: number | null; onChange: (n: number | null) => void }) {
  const s = useFirstListStyles();
  const chip = peopleChipFor(value);
  const [typed, setTyped] = useState(value != null && value >= 6 ? String(value) : "");
  return (
    <View style={{ gap: 8 }}>
      <View style={s.peopleRow} accessibilityRole="radiogroup" accessibilityLabel={W.people}>
        {PEOPLE_CHIPS.map((n) => {
          const on = chip === n;
          return (
            <Pressable key={n} style={[s.people, on && s.on]} accessibilityRole="radio" accessibilityState={{ selected: on }}
              accessibilityLabel={n >= 6 ? word("plan.n6OrMorePeople") : `${n} ${n === 1 ? word("common.person") : word("common.people2")}`}
              onPress={() => { selectionFeedback(); onChange(n >= 6 ? (peopleFromTyped(typed) ?? 6) : n); }}>
              <Text style={[s.label, on && s.labelOn]}>{peopleChipLabel(n)}</Text>
            </Pressable>
          );
        })}
      </View>
      {chip === 6 ? (
        <TextField label={W.peopleMore} keyboardType="number-pad" value={typed}
          onChangeText={(t) => { const d = t.replace(/[^\d]/g, "").slice(0, 2); setTyped(d); onChange(Math.max(6, peopleFromTyped(d) ?? 6)); }} placeholder="6" />
      ) : null}
    </View>
  );
}

/** Two-line choice cards: "Rice / mostly rice", "Veg / no eggs". */
export function ChoiceCards<T extends string>({ choices, value, onChange, label }: {
  choices: readonly { value: T; label: string; sub: string }[];
  value: T | null;
  onChange: (v: T) => void;
  label: string;
}) {
  const s = useFirstListStyles();
  return (
    <View style={s.cards} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {choices.map((ch) => {
        const on = value === ch.value;
        return (
          <Pressable key={ch.value} style={[s.card, on && s.on]} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${ch.label}, ${ch.sub}`}
            onPress={() => { selectionFeedback(); onChange(ch.value); }}>
            <Text style={[s.label, on && s.labelOn]}>{ch.label}</Text>
            <Text style={s.sub}>{ch.sub}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
