import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, Text } from "react-native";

import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    chip: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: t.fs(36), paddingHorizontal: 12, borderRadius: t.radius.pill, borderWidth: 1, borderColor: c.line, backgroundColor: c.card },
    on: { borderColor: c.primaryInk, backgroundColor: c.mint },
    text: { fontSize: t.fs(12), fontWeight: "700", color: c.ink },
    textOn: { color: c.primaryInk },
  }),
);

/**
 * A filter or choice chip ("Veg", "Brand ▾", "₹10" tip): on shows mint with a green border.
 * menu: a chevron, for a chip that opens a list. removable: a ✕, for a filter that is on.
 */
export function Chip({ label, selected, onPress, menu, removable, hint, accessibilityLabel }: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  menu?: boolean;
  removable?: boolean;
  hint?: string;
  accessibilityLabel?: string;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={4} style={({ pressed }) => [s.chip, selected && s.on, pressed && { opacity: 0.85 }]}
      accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? (removable ? word("ui.remove", { label }) : label)} accessibilityState={{ selected: !!selected }} accessibilityHint={hint}>
      <Text style={[s.text, selected && s.textOn]} numberOfLines={1}>{label}</Text>
      {menu ? <Ionicons name="chevron-down" size={14} color={selected ? c.primaryInk : c.muted} /> : null}
      {removable ? <Ionicons name="close" size={14} color={selected ? c.primaryInk : c.muted} /> : null}
    </Pressable>
  );
}
