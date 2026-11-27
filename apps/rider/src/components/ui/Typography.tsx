import { Text, type TextProps } from "react-native";

import { fontWeight } from "@/constants/theme";
import { makeStyles } from "@/lib/theme";

/**
 * Text in the delivery app (docs/design-system.md, section 6). Riders read on the move, so the sizes
 * stay a step larger than the customer app's; the colours are the redesign's light set, by tone.
 * `eyebrow` is the small heavy label over a card's content ("HAND TO", "DELIVER TO").
 */
export type TypographyVariant = "display" | "title" | "heading" | "body" | "label" | "caption" | "eyebrow";
export type TypographyTone =
  | "default"
  | "muted"
  | "primary"
  | "mint"
  | "gold"
  | "danger"
  | "onPrimary"
  | "onPrimaryMuted"
  | "onGold"
  | "goldOnGreen"
  /** Older names, kept so a screen reads the same either way. */
  | "onDark"
  | "accent"
  | "success";

interface Props extends TextProps {
  variant?: TypographyVariant;
  tone?: TypographyTone;
  weight?: keyof typeof fontWeight;
  center?: boolean;
}

// [size, line height, weight] per variant.
const STEPS: Record<TypographyVariant, [number, number, keyof typeof fontWeight]> = {
  display: [30, 36, "black"],
  title: [22, 28, "black"],
  heading: [17, 23, "heavy"],
  body: [15, 22, "regular"],
  label: [14, 19, "medium"],
  caption: [12, 17, "regular"],
  eyebrow: [11, 15, "heavy"],
};

const useStyles = makeStyles((c, t) => {
  const variant = Object.fromEntries(
    Object.entries(STEPS).map(([k, [size, line, w]]) => [k, { fontSize: t.fs(size), lineHeight: t.fs(line), fontWeight: fontWeight[w], ...(k === "eyebrow" ? { letterSpacing: 0.7 } : null) }]),
  ) as Record<TypographyVariant, { fontSize: number; lineHeight: number; fontWeight: (typeof fontWeight)[keyof typeof fontWeight] }>;
  const tone: Record<TypographyTone, { color: string }> = {
    default: { color: c.ink },
    muted: { color: c.muted },
    primary: { color: c.primaryInk },
    mint: { color: c.mintInk },
    gold: { color: c.goldInk },
    danger: { color: c.dangerInk },
    onPrimary: { color: c.onPrimary },
    onPrimaryMuted: { color: c.onPrimaryMuted },
    onGold: { color: c.onGold },
    goldOnGreen: { color: c.goldOnGreen },
    onDark: { color: c.onPrimary },
    accent: { color: c.goldInk },
    success: { color: c.mintInk },
  };
  return { variant, tone };
});

export function Typography({ variant = "body", tone, weight, center, style, ...rest }: Props) {
  const s = useStyles();
  // Eyebrows are muted unless a tone is asked for.
  const t = tone ?? (variant === "eyebrow" ? "muted" : "default");
  return (
    <Text
      {...rest}
      style={[s.variant[variant], s.tone[t], weight ? { fontWeight: fontWeight[weight] } : null, center ? { textAlign: "center" } : null, style]}
    />
  );
}
