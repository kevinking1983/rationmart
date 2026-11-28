import Ionicons from "@expo/vector-icons/Ionicons";
import { StyleSheet, View, type ViewProps } from "react-native";

import { makeStyles, useTheme } from "@/lib/theme";

import { Typography } from "./Typography";

/**
 * The delivery app's card (the RiderOther mockup): white on the warm page, a hairline border and
 * 16 corners. `eyebrow` puts the small heavy label on top ("HAND TO"). Tones: `mint` (good news,
 * cold items), `cream` (notes), `gold` (filled: "For someone else"; onGold text), `danger` (red
 * tint: something to fix), `outline` (a green border: the step in hand, e.g. at the door).
 */
type Tone = "card" | "mint" | "cream" | "gold" | "danger" | "outline";

interface Props extends ViewProps {
  eyebrow?: string;
  tone?: Tone;
  children: React.ReactNode;
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    base: { borderRadius: t.radius.box, padding: 14, gap: t.space.xs },
    card: { backgroundColor: c.card, borderWidth: 1, borderColor: c.line },
    mint: { backgroundColor: c.mint },
    cream: { backgroundColor: c.cream },
    gold: { backgroundColor: c.gold },
    danger: { backgroundColor: c.dangerTint },
    outline: { backgroundColor: c.card, borderWidth: 1.5, borderColor: c.primaryInk },
  }),
);

export function Card({ eyebrow, tone = "card", style, children, ...rest }: Props) {
  const s = useStyles();
  return (
    <View style={[s.base, s[tone], style]} {...rest}>
      {eyebrow ? <Typography variant="eyebrow" tone={tone === "gold" ? "onGold" : "muted"}>{eyebrow.toUpperCase()}</Typography> : null}
      {children}
    </View>
  );
}

/** A note inside a card: "Note: Ring the bell", "From the store: …" (cream, ink text). */
export function Note({ label, children }: { label?: string; children: React.ReactNode }) {
  const s = useNoteStyles();
  return (
    <View style={s.note}>
      <Typography variant="label">
        {label ? <Typography variant="label" weight="heavy">{label} </Typography> : null}
        {children}
      </Typography>
    </View>
  );
}

const useNoteStyles = makeStyles((c, t) =>
  StyleSheet.create({ note: { backgroundColor: c.cream, borderRadius: t.radius.button, paddingHorizontal: 10, paddingVertical: t.space.sm, marginTop: t.space.xs } }),
);

/** A hairline between two parts of one card ("Ordered by Lakshmi" under the receiver). */
export function Divider() {
  const s = useDividerStyles();
  return <View style={s.line} />;
}

const useDividerStyles = makeStyles((c, t) => StyleSheet.create({ line: { height: 1, backgroundColor: c.lineSoft, marginVertical: t.space.sm } }));

/**
 * A short mint help line with a small icon ("The code comes by SMS to the number your store
 * registered."): the login mockups' hint boxes. Plain information, never an error.
 */
export function Hint({ icon = "chatbox-ellipses-outline", children }: { icon?: keyof typeof Ionicons.glyphMap; children: React.ReactNode }) {
  const s = useHintStyles();
  const { colors: c } = useTheme();
  return (
    <View style={s.hint}>
      <Ionicons name={icon} size={18} color={c.mintInk} style={s.icon} />
      <Typography variant="label" tone="mint" style={s.text}>{children}</Typography>
    </View>
  );
}

const useHintStyles = makeStyles((c, t) =>
  StyleSheet.create({
    hint: { flexDirection: "row", gap: t.space.sm, backgroundColor: c.mint, borderRadius: t.radius.button + 2, padding: t.space.md },
    icon: { marginTop: 1 },
    text: { flex: 1 },
  }),
);
