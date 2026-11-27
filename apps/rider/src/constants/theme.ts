import { colors as legacyColors, lightColors as c } from "@ration/shared";

// The design system (docs/design-system.md). New code reads useTheme() / makeStyles() from
// "@/lib/theme" (the light colour set). `colors` keeps its old names for the screens not converted
// yet, with the redesign's light values, so the whole app already wears the new palette.
export { palette, spacing, radius, fontSize, fontWeight, shadow, shape, typeScale, lightColors } from "@ration/shared";
export type { ThemeColors } from "@ration/shared";
export { makeStyles, theme, useTheme, type Theme } from "@/lib/theme";

export const colors = {
  ...legacyColors,
  primary: c.primary,
  primaryDark: c.primaryDark,
  primaryLight: c.mintInk,
  accent: c.gold,
  goldText: c.goldInk,
  background: c.page,
  surface: c.card,
  surfaceMuted: c.sunken,
  border: c.line,
  divider: c.lineSoft,
  text: c.ink,
  textMuted: c.muted,
  textOnPrimary: c.onPrimary,
  textOnAccent: c.onGold,
  primaryTint: c.mint,
  accentTint: c.cream,
  success: c.mintInk,
  successTint: c.mint,
  danger: c.dangerInk,
  dangerTint: c.dangerTint,
  overlay: c.overlay,
  skeleton: c.skeleton,
  rating: c.gold,
} as const;
