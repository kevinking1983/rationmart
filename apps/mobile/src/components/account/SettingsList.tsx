import Ionicons from "@expo/vector-icons/Ionicons";
import { Children, Fragment, isValidElement } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

/**
 * The Account mockup's grouped rows (m-account build): an uppercase section label, a rounded box,
 * and rows with an optional icon tile, a title, a short line under it, a value and a chevron.
 * Used by Account and its sub-screens so they read as one place.
 */
const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    label: { marginTop: 22, marginBottom: 8, marginHorizontal: 16, fontSize: t.fs(12), fontWeight: "800", letterSpacing: 0.7, color: c.muted },
    box: { marginHorizontal: 12, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.box, overflow: "hidden" },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: c.lineSoft, marginHorizontal: 14 },
    row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: t.fs(52), paddingVertical: 8 },
    pressed: { backgroundColor: c.sunken },
    tile: { width: t.fs(32), height: t.fs(32), borderRadius: t.radius.button, alignItems: "center", justifyContent: "center" },
    mint: { backgroundColor: c.mint },
    cream: { backgroundColor: c.cream },
    text: { flex: 1, gap: 1 },
  }),
);

/** "FOR YOUR FAMILY": the small uppercase title over a group. */
export function GroupLabel({ children }: { children: string }) {
  const s = useStyles();
  return <Typography style={s.label} accessibilityRole="header">{children.toUpperCase()}</Typography>;
}

/** A rounded box of rows with hairlines between them; rows that render nothing leave no gap. */
export function Group({ children, label }: { children: React.ReactNode; label?: string }) {
  const s = useStyles();
  const rows = Children.toArray(children).filter((ch) => isValidElement(ch));
  // Never an empty box (the owner's rule 2): a group whose rows are all hidden goes, title and all.
  if (!rows.length) return null;
  return (
    <>
      {label ? <GroupLabel>{label}</GroupLabel> : null}
      <View style={s.box}>
        {rows.map((row, i) => (
          <Fragment key={i}>
            {i > 0 ? <View style={s.divider} /> : null}
            {row}
          </Fragment>
        ))}
      </View>
    </>
  );
}

export interface SettingRowProps {
  title: string;
  subtitle?: string | null;
  /** "18 items", "Off": muted, before the chevron. */
  value?: string | null;
  icon?: keyof typeof Ionicons.glyphMap;
  /** The icon tile's tint: mint (shopping) or cream (family). */
  tint?: "mint" | "cream";
  onPress?: () => void;
  /** Something on the right instead of the value and chevron (a switch, a segmented control). */
  right?: React.ReactNode;
  danger?: boolean;
  accessibilityHint?: string;
}

/** One row: tap to open (chevron) or a control on the right. */
export function SettingRow({ title, subtitle, value, icon, tint = "mint", onPress, right, danger, accessibilityHint }: SettingRowProps) {
  const s = useStyles();
  const { colors: c, fs } = useTheme();
  const body = (
    <>
      {icon ? (
        <View style={[s.tile, tint === "cream" ? s.cream : s.mint]}>
          <Ionicons name={icon} size={fs(16)} color={danger ? c.dangerInk : c.primaryInk} />
        </View>
      ) : null}
      <View style={s.text}>
        <Typography variant="body" weight="bold" tone={danger ? "danger" : "default"}>{title}</Typography>
        {subtitle ? <Typography variant="small" tone="muted" weight="medium">{subtitle}</Typography> : null}
      </View>
      {right ?? (
        <>
          {value ? <Typography variant="caption" tone="muted" weight="semibold">{value}</Typography> : null}
          {onPress ? <Ionicons name="chevron-forward" size={fs(16)} color={c.muted} /> : null}
        </>
      )}
    </>
  );
  if (!onPress || right) return <View style={s.row} accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.row, pressed && s.pressed]}
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle, value].filter(Boolean).join(", ")}
      accessibilityHint={accessibilityHint}
    >
      {body}
    </Pressable>
  );
}
