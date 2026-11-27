import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { makeStyles } from "@/lib/theme";

/** card: white (dark: the card colour) with a line · mint · cream · deep: deep green (white text) · outline: green border. */
export type CardTone = "card" | "mint" | "cream" | "deep" | "outline";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    base: { borderRadius: t.radius.box, padding: 14, gap: 6 },
    card: { backgroundColor: c.card, borderWidth: 1, borderColor: c.line },
    mint: { backgroundColor: c.mint },
    cream: { backgroundColor: c.cream },
    deep: { backgroundColor: c.primaryDark },
    outline: { backgroundColor: c.card, borderWidth: 1.5, borderColor: c.primaryInk },
  }),
);

/** A rounded box (the mockup's cards and tiles). With onPress it is one button. */
export function Card({ tone = "card", style, children, onPress, accessibilityLabel }: {
  tone?: CardTone;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const s = useStyles();
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={({ pressed }) => [s.base, s[tone], pressed && { opacity: 0.85 }, style]}>
        {children}
      </Pressable>
    );
  }
  return <View style={[s.base, s[tone], style]} accessibilityLabel={accessibilityLabel}>{children}</View>;
}
