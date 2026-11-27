import { Text, type TextProps } from "react-native";

import { fontWeight } from "@/constants/theme";
import { makeStyles } from "@/lib/theme";

/**
 * Text in the theme's type scale (docs/design-system.md). Sizes grow in Easy mode; colours follow
 * light and dark by tone.
 * - micro 10 · small 11 · caption 12 · label 13 · body 14: small to body text
 * - cardTitle 15 · heading 17 · section 18 · title 20 · display 26 · brand 40: titles and numbers
 */
export type TypographyVariant = "micro" | "small" | "caption" | "label" | "body" | "cardTitle" | "heading" | "section" | "title" | "display" | "brand";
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
  /** Older names, kept for screens not converted yet. */
  | "onDark"
  | "accent"
  | "success";

interface Props extends TextProps {
  variant?: TypographyVariant;
  tone?: TypographyTone;
  weight?: keyof typeof fontWeight;
  center?: boolean;
}

// [size, line height, weight] per variant, before Easy mode.
const STEPS: Record<TypographyVariant, [number, number, keyof typeof fontWeight]> = {
  micro: [10, 13, "bold"],
  small: [11, 15, "semibold"],
  caption: [12, 16, "regular"],
  label: [13, 18, "medium"],
  body: [14, 20, "regular"],
  cardTitle: [15, 20, "heavy"],
  heading: [17, 23, "bold"],
  section: [18, 24, "heavy"],
  title: [20, 26, "black"],
  display: [26, 32, "black"],
  brand: [40, 42, "black"],
};

const useStyles = makeStyles((c, t) => {
  const variant = Object.fromEntries(
    Object.entries(STEPS).map(([k, [size, line, w]]) => [k, { fontSize: t.fs(size), lineHeight: t.fs(line), fontWeight: fontWeight[w] }]),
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

export function Typography({ variant = "body", tone = "default", weight, center, style, ...rest }: Props) {
  const s = useStyles();
  return (
    <Text
      {...rest}
      style={[s.variant[variant], s.tone[tone], weight ? { fontWeight: fontWeight[weight] } : null, center ? { textAlign: "center" } : null, style]}
    />
  );
}

/** The theme's ink colour for an icon beside text of this tone. */
export function useToneColor(tone: TypographyTone = "default"): string {
  return useStyles().tone[tone].color;
}
