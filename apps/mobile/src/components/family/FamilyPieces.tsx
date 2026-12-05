import Ionicons from "@expo/vector-icons/Ionicons";
import { familyLineByline, type FamilyLine, type FamilyMember } from "@ration/api";
import { formatInr } from "@ration/shared";
import { Pressable, StyleSheet, View } from "react-native";

import { ProductImage } from "@/components/catalog/ProductImage";
import { Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    faces: { flexDirection: "row" },
    face: { width: t.fs(32), height: t.fs(32), borderRadius: t.fs(16), alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: c.card },
    f0: { backgroundColor: c.primary },
    f1: { backgroundColor: c.primaryDark },
    f2: { backgroundColor: c.gold },
    line: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, minHeight: t.fs(64) },
    photo: { borderRadius: t.radius.button, overflow: "hidden", backgroundColor: c.mint },
    price: { alignItems: "flex-end", gap: 2 },
  }),
);

/** The members' first letters, overlapped (mockup screen 8): green, deep green, gold in turn. */
export function FamilyFaces({ members, max = 5 }: { members: FamilyMember[]; max?: number }) {
  const s = useStyles();
  const shown = members.slice(0, max);
  return (
    <View style={s.faces} accessibilityLabel={members.map((m) => (m.me ? "you" : m.first_name)).join(", ")}>
      {shown.map((m, i) => {
        const tone = i % 3 === 2 ? s.f2 : i % 3 === 1 ? s.f1 : s.f0;
        return (
          <View key={m.member_id} style={[s.face, tone, i > 0 && { marginLeft: -8 }]}>
            <Typography variant="label" weight="black" tone={i % 3 === 2 ? "onGold" : "onPrimary"}>{(m.first_name.charAt(0) || "?").toUpperCase()}</Typography>
          </View>
        );
      })}
    </View>
  );
}

/**
 * One line on the list: photo, "Toned Milk 500 ml × 4", who added it and their note, the price at
 * your store. Tapping a line you may change opens it (quantity, note, take it off).
 */
export function FamilyLineRow({ line, price, onPress }: { line: FamilyLine; price: number; onPress?: () => void }) {
  const s = useStyles();
  const { colors: c, fs } = useTheme();
  const body = (
    <>
      <View style={s.photo}><ProductImage uri={line.image} size={fs(48)} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Typography variant="body" weight="bold" numberOfLines={2}>
          {line.name}{line.quantity > 1 ? ` × ${line.quantity}` : ""}
        </Typography>
        <Typography variant="small" tone="muted">{line.unit_label}</Typography>
        <Typography variant="small" tone="muted" numberOfLines={2}>{familyLineByline(line)}</Typography>
      </View>
      <View style={s.price}>
        <Typography variant="label" weight="heavy">{formatInr(price * line.quantity)}</Typography>
        {onPress ? <Ionicons name="create-outline" size={fs(16)} color={c.primaryInk} /> : null}
      </View>
    </>
  );
  if (!onPress) return <View style={s.line}>{body}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.line, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityHint={word("family.changeTheQuantityOr")}>
      {body}
    </Pressable>
  );
}
