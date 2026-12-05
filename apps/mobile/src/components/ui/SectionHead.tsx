import { Pressable, StyleSheet, Text, View } from "react-native";

import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12, paddingHorizontal: 16, marginTop: 24, marginBottom: 10 },
    first: { marginTop: 16 },
    title: { fontSize: t.fs(18), lineHeight: t.fs(24), fontWeight: "800", color: c.ink },
    subtitle: { fontSize: t.fs(12), lineHeight: t.fs(16), color: c.muted, marginTop: 2 },
    action: { fontSize: t.fs(13), fontWeight: "700", color: c.primaryInk },
    actionHit: { minHeight: 32, justifyContent: "flex-end" },
  }),
);

/**
 * A section's title, a short line under it, and "See all ›" on the right (the mockup's rows).
 * Say why the row is there ("Your regulars, one tap away"); keep it warm and never pushy.
 */
export function SectionHead({ title, subtitle, action = word("ui.seeAll"), onAction, first }: {
  title: string;
  subtitle?: string;
  /** The link's words ("See all", "More", "Shop fresh"); " ›" is added. */
  action?: string;
  onAction?: () => void;
  /** The first section under a header: less space above. */
  first?: boolean;
}) {
  const s = useStyles();
  return (
    <View style={[s.row, first && s.first]}>
      <View style={{ flex: 1 }}>
        <Text style={s.title} accessibilityRole="header">{title}</Text>
        {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
      </View>
      {onAction ? (
        <Pressable onPress={onAction} hitSlop={12} style={s.actionHit} accessibilityRole="button" accessibilityLabel={`${action}, ${title}`}>
          <Text style={s.action}>{action} ›</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
