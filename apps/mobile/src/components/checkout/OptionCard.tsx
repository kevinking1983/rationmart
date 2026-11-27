import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

interface Props {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  right?: React.ReactNode;
}

export function OptionCard({ icon, title, subtitle, selected, disabled, onPress, right }: Props) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.card, selected && styles.selected, disabled && styles.disabled, pressed && !disabled && { opacity: 0.8 }]}
      accessibilityRole={right ? "button" : "radio"}
      accessibilityLabel={[title, subtitle].filter(Boolean).join(", ")}
      accessibilityState={{ selected: !!selected, checked: right ? undefined : !!selected, disabled: !!disabled }}
    >
      <View style={styles.icon}>
        <Ionicons name={icon} size={20} color={selected ? c.primaryInk : c.muted} />
      </View>
      <View style={styles.body}>
        <Typography variant="label" weight="bold">{title}</Typography>
        {subtitle ? <Typography variant="caption" tone="muted" numberOfLines={2}>{subtitle}</Typography> : null}
      </View>
      {right ?? (selected ? <Ionicons name="checkmark-circle" size={22} color={c.primaryInk} /> : <Ionicons name="chevron-forward" size={18} color={c.muted} />)}
    </Pressable>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, minHeight: t.touch + 12, backgroundColor: c.card, borderRadius: t.radius.card, borderWidth: 1.5, borderColor: c.line },
    selected: { borderColor: c.primaryInk, backgroundColor: c.mint },
    disabled: { opacity: 0.5 },
    icon: { width: 36, height: 36, borderRadius: 10, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
    body: { flex: 1, gap: 2 },
  }),
);
