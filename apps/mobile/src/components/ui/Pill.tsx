import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";

import { makeStyles } from "@/lib/theme";

/**
 * A fully rounded label or link: "See all ›", "Back to top", "Jaggery" on a banner, "View cart".
 * card: bordered on the card colour · primary: filled green · gold: filled gold · onGreen: on a green
 * banner (translucent white; `selected` turns it solid).
 */
export type PillTone = "card" | "primary" | "gold" | "onGreen";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    pill: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", borderRadius: t.radius.pill, paddingHorizontal: 14, minHeight: t.fs(34) },
    text: { fontSize: t.fs(13), fontWeight: "700" },
    card: { backgroundColor: c.card, borderWidth: 1, borderColor: c.line },
    cardText: { color: c.ink },
    primary: { backgroundColor: c.primary },
    primaryText: { color: c.onPrimary },
    gold: { backgroundColor: c.gold },
    goldText: { color: c.onGold },
    onGreen: { backgroundColor: "rgba(255,255,255,0.14)" },
    onGreenText: { color: c.onPrimary },
    onGreenOn: { backgroundColor: "#ffffff" },
    onGreenOnText: { color: c.primaryDark },
  }),
);

export function Pill({ label, tone = "card", selected, icon, onPress, accessibilityLabel, style }: {
  label: string;
  tone?: PillTone;
  selected?: boolean;
  /** An icon before the label (an Ionicons element sized 14). */
  icon?: React.ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const s = useStyles();
  const on = tone === "onGreen" && selected;
  const body = (
    <>
      {icon}
      <Text style={[s.text, on ? s.onGreenOnText : s[`${tone}Text` as const]]} numberOfLines={1}>{label}</Text>
    </>
  );
  if (!onPress) return <View style={[s.pill, on ? s.onGreenOn : s[tone], style]}>{body}</View>;
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={selected === undefined ? undefined : { selected }}
      style={({ pressed }) => [s.pill, on ? s.onGreenOn : s[tone], pressed && { opacity: 0.85 }, style]}>
      {body}
    </Pressable>
  );
}
