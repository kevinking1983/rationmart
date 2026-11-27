import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";

import { makeStyles } from "@/lib/theme";

/**
 * A short label: "Your regular", "Top rated", "12% OFF", "Combo", "Clear / Check / Unclear".
 * mint (green on mint) · gold (dark ink on gold) · primary (white on green) · cream (gold ink on
 * cream) · danger (red on its tint) · muted (grey on the sunken colour).
 * corner: sits in a photo's top-left corner (the parent positions nothing; the tag does).
 */
export type TagTone = "mint" | "gold" | "primary" | "cream" | "danger" | "muted";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    tag: { alignSelf: "flex-start", borderRadius: t.radius.tag, paddingHorizontal: 6, paddingVertical: 2 },
    corner: { position: "absolute", top: 0, left: 0, borderRadius: 0, borderBottomRightRadius: 8, paddingHorizontal: 7, paddingVertical: 3, zIndex: 1 },
    text: { fontSize: t.fs(10), lineHeight: t.fs(13), fontWeight: "800" },
    mint: { backgroundColor: c.mint },
    mintText: { color: c.primaryInk },
    gold: { backgroundColor: c.gold },
    goldText: { color: c.onGold },
    primary: { backgroundColor: c.primary },
    primaryText: { color: c.onPrimary },
    cream: { backgroundColor: c.cream },
    creamText: { color: c.goldInk },
    danger: { backgroundColor: c.dangerTint },
    dangerText: { color: c.dangerInk },
    muted: { backgroundColor: c.sunken },
    mutedText: { color: c.muted },
  }),
);

export function Tag({ label, tone = "mint", corner, style }: { label: string; tone?: TagTone; corner?: boolean; style?: StyleProp<ViewStyle> }) {
  const s = useStyles();
  return (
    <View style={[s.tag, corner && s.corner, s[tone], style]}>
      <Text style={[s.text, s[`${tone}Text` as const]]} numberOfLines={1}>{label}</Text>
    </View>
  );
}
