import { Pressable, StyleSheet, Text, View } from "react-native";

import { selectionFeedback } from "@/lib/haptics";
import { makeStyles } from "@/lib/theme";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    track: { flexDirection: "row", backgroundColor: c.sunken, borderRadius: t.radius.button, padding: 3, borderWidth: 1, borderColor: c.lineSoft },
    option: { flex: 1, minHeight: t.fs(36), borderRadius: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
    on: { backgroundColor: c.card, shadowColor: c.shadow, shadowOpacity: 0.08, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
    text: { fontSize: t.fs(12), fontWeight: "700", color: c.muted },
    textOn: { color: c.primaryInk },
  }),
);

/** One choice of a few, side by side (Appearance: Light / Dark / Auto). */
export function Segmented<T extends string>({ options, value, onChange, accessibilityLabel, width }: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
  /** A fixed width (beside a row's title); otherwise it fills its row. */
  width?: number;
}) {
  const s = useStyles();
  return (
    <View style={[s.track, width ? { width } : null]} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => { if (!on) { selectionFeedback(); onChange(o.value); } }} style={[s.option, on && s.on]}
            accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.label}>
            <Text style={[s.text, on && s.textOn]} numberOfLines={1}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
