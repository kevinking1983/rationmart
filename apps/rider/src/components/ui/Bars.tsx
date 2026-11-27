import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useLightStatusBar } from "@/lib/statusBar";
import { makeStyles, useTheme } from "@/lib/theme";

import { Typography } from "./Typography";

/**
 * The dark bar on top of every delivery app screen (the RiderOther mockup): a small line, the
 * screen's title, and on the right the figure that matters most there (distance, orders waiting,
 * the switch to go online). It draws behind the status bar itself, so a screen using it leaves out
 * the "top" safe-area edge. Deep green with white text: the palette's measured pair for dark blocks.
 */
export function TopBar({ eyebrow, title, sub, right, onBack, children }: {
  eyebrow?: string | null;
  title: string;
  sub?: string | null;
  right?: React.ReactNode;
  onBack?: () => void;
  /** Anything under the title row, still on the dark bar (e.g. an error box). */
  children?: React.ReactNode;
}) {
  useLightStatusBar();
  const s = useTopStyles();
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.bar, { paddingTop: insets.top + 12 }]}>
      <View style={s.row}>
        {onBack ? (
          <Pressable onPress={onBack} hitSlop={8} style={s.back} accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={24} color={c.onPrimary} />
          </Pressable>
        ) : null}
        <View style={s.titles}>
          {eyebrow ? <Typography variant="caption" weight="bold" tone="onPrimaryMuted" numberOfLines={1}>{eyebrow}</Typography> : null}
          <Typography variant="title" tone="onPrimary" accessibilityRole="header" numberOfLines={2}>{title}</Typography>
          {sub ? <Typography variant="caption" tone="onPrimaryMuted">{sub}</Typography> : null}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

/** The figure on the right of the top bar: "2.1 km" over "about 8 min". */
export function TopBarFigure({ value, caption, label }: { value: string; caption?: string | null; label?: string }) {
  const s = useTopStyles();
  return (
    <View style={s.figure} accessible accessibilityLabel={label ?? [value, caption].filter(Boolean).join(", ")}>
      <Typography variant="heading" tone="onPrimary" weight="black" numberOfLines={1}>{value}</Typography>
      {caption ? <Typography variant="caption" tone="onPrimaryMuted" numberOfLines={1}>{caption}</Typography> : null}
    </View>
  );
}

const useTopStyles = makeStyles((c, t) =>
  StyleSheet.create({
    bar: { backgroundColor: c.primaryDark, paddingHorizontal: t.space.gutter, paddingBottom: 14, gap: t.space.sm },
    row: { flexDirection: "row", alignItems: "center", gap: t.space.md },
    back: { width: t.touch, height: t.touch, marginLeft: -10, alignItems: "center", justifyContent: "center" },
    titles: { flex: 1, gap: 1 },
    figure: { alignItems: "flex-end", maxWidth: "45%" },
  }),
);

/**
 * The white bar fixed at the bottom of a screen for its one big step ("Delivered to Ravi"), with
 * room for a line under it. Pads for the phone's own buttons.
 */
export function BottomBar({ children }: { children: React.ReactNode }) {
  const s = useBottomStyles();
  const insets = useSafeAreaInsets();
  return <View style={[s.bar, { paddingBottom: insets.bottom + 12 }]}>{children}</View>;
}

const useBottomStyles = makeStyles((c, t) =>
  StyleSheet.create({ bar: { backgroundColor: c.card, borderTopWidth: 1, borderTopColor: c.line, paddingHorizontal: t.space.md, paddingTop: t.space.md, gap: 6 } }),
);
