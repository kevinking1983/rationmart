import Ionicons from "@expo/vector-icons/Ionicons";
import { formatInr } from "@ration/shared";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    header: { backgroundColor: c.primary, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 20, borderBottomLeftRadius: t.radius.sheet, borderBottomRightRadius: t.radius.sheet, gap: 16 },
    top: { flexDirection: "row", alignItems: "center", gap: 12 },
    avatar: { width: t.fs(48), height: t.fs(48), borderRadius: t.fs(24), backgroundColor: c.gold, alignItems: "center", justifyContent: "center" },
    edit: { minHeight: t.touch, minWidth: t.touch, alignItems: "flex-end", justifyContent: "center" },
    editText: { textDecorationLine: "underline" },
    boxes: { flexDirection: "row", gap: 8 },
    saved: { flex: 1, backgroundColor: c.primaryDark, borderRadius: t.radius.card, padding: 12, gap: 2 },
    plan: { flex: 1, backgroundColor: c.cream, borderRadius: t.radius.card, padding: 12, gap: 4 },
    link: { marginTop: "auto", minHeight: 28, justifyContent: "flex-end" },
  }),
);

/**
 * Account's green header (mockup screen 8): who you are and where, Edit, then what helps you come
 * back: "You saved this year" (hidden at ₹0) and "Your monthly list" (hidden without a plan).
 */
export function AccountHeader({ name, line, saved, plan, onEdit, onPlan }: {
  name: string;
  /** "Madhapur · ordering with us since March". */
  line: string | null;
  saved: { amount: number; line: string } | null;
  /** "18 items, ready for the 1st". */
  plan: string | null;
  onEdit: () => void;
  onPlan: () => void;
}) {
  const s = useStyles();
  return (
    <View style={s.header}>
      <View style={s.top}>
        <View style={s.avatar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Typography variant="section" tone="onGold" weight="black">{(name.trim().charAt(0) || "R").toUpperCase()}</Typography>
        </View>
        <View style={{ flex: 1 }}>
          <Typography variant="section" tone="onPrimary" numberOfLines={1}>{name}</Typography>
          {line ? <Typography variant="caption" tone="onPrimaryMuted" weight="semibold" numberOfLines={2}>{line}</Typography> : null}
        </View>
        <Pressable onPress={onEdit} hitSlop={8} style={s.edit} accessibilityRole="button" accessibilityLabel={word("account.editYourProfile")}>
          <Typography variant="caption" tone="onPrimary" weight="bold" style={s.editText}>{word("common.edit")}</Typography>
        </Pressable>
      </View>
      {saved || plan ? (
        <View style={s.boxes}>
          {saved ? (
            <View style={s.saved} accessibilityLabel={word("account.youSavedThisYear2", { amount: formatInr(saved.amount), line: saved.line })}>
              <Typography variant="small" tone="onPrimaryMuted" weight="bold">{word("account.youSavedThisYear")}</Typography>
              <Typography variant="display" tone="onPrimary">{formatInr(saved.amount)}</Typography>
              <Typography variant="small" tone="onPrimaryMuted">{saved.line}</Typography>
            </View>
          ) : null}
          {plan ? (
            <Pressable onPress={onPlan} style={({ pressed }) => [s.plan, pressed && { opacity: 0.9 }]} accessibilityRole="button" accessibilityLabel={word("account.yourMonthlyListReview", { plan })}>
              <Typography variant="small" tone="gold" weight="heavy">{word("common.yourMonthlyList")}</Typography>
              <Typography variant="label" weight="bold">{plan}</Typography>
              <View style={s.link}>
                {/* Green text is not measured on cream (docs/design-system.md), so the link is ink, underlined. */}
                <Typography variant="caption" weight="heavy" style={s.editText}>{word("account.reviewAndOrder")}</Typography>
              </View>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const useQuickStyles = makeStyles((c, t) =>
  StyleSheet.create({
    row: { flexDirection: "row", marginTop: 14, marginHorizontal: 12, gap: 4 },
    item: { flex: 1, alignItems: "center", gap: 6, paddingVertical: 10, minHeight: t.touch },
    tile: { width: t.fs(44), height: t.fs(44), borderRadius: t.radius.card, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, alignItems: "center", justifyContent: "center" },
  }),
);

export interface QuickLink {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
}

/** The four quick buttons under the header: Orders, Order again, Addresses, Payments or Wallet. */
export function QuickLinks({ links }: { links: QuickLink[] }) {
  const s = useQuickStyles();
  const { colors: c, fs } = useTheme();
  return (
    <View style={s.row}>
      {links.map((l) => (
        <Pressable key={l.key} onPress={l.onPress} style={({ pressed }) => [s.item, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel={l.label}>
          <View style={s.tile}><Ionicons name={l.icon} size={fs(20)} color={c.primaryInk} /></View>
          <Typography variant="small" weight="bold" center numberOfLines={2}>{l.label}</Typography>
        </Pressable>
      ))}
    </View>
  );
}
