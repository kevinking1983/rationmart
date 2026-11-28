import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";

import { Chip } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    bar: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
    filters: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: t.fs(36), paddingHorizontal: 12, borderRadius: 999, backgroundColor: c.primary },
    filtersText: { color: c.onPrimary, fontSize: t.fs(12), fontWeight: "800" },
  }),
);

/**
 * Above search results and a category's products (mockup screen 3): "Filters · N" (opens the sheet),
 * "Sort ▾" (opens it on Sort), then a removable chip for each choice that is on.
 */
export function FilterBar({ on, sortLabel, chips, onOpen, onRemove }: {
  /** How many filter options are on. */
  on: number;
  /** The sort's name when it is not the default, else null ("Sort"). */
  sortLabel: string | null;
  chips: { group: string; key: string; label: string }[];
  onOpen: (start?: "sort") => void;
  onRemove: (group: string, key: string) => void;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.bar} keyboardShouldPersistTaps="handled">
      <Pressable onPress={() => onOpen()} style={({ pressed }) => [s.filters, pressed && { opacity: 0.85 }]} accessibilityRole="button"
        accessibilityLabel={on ? `Filters, ${on} on` : "Filters"} accessibilityHint="Opens filters and sort">
        <Ionicons name="options-outline" size={15} color={c.onPrimary} />
        <Text style={s.filtersText}>{on ? `Filters · ${on}` : "Filters"}</Text>
      </Pressable>
      <Chip label={sortLabel ?? "Sort"} selected={!!sortLabel} menu onPress={() => onOpen("sort")} hint="Choose the order of the products" />
      {chips.map((ch) => (
        <Chip key={`${ch.group}:${ch.key}`} label={ch.label} selected removable onPress={() => onRemove(ch.group, ch.key)} />
      ))}
    </ScrollView>
  );
}
