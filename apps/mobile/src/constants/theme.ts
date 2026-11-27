// The design system (docs/design-system.md). Screens read the theme with useTheme() / makeStyles();
// `colors` is the old light palette, kept until every screen is converted.
export { colors, palette, spacing, radius, fontSize, fontWeight, shadow, shape, typeScale, lightColors, darkColors } from "@ration/shared";
export type { ThemeColors, AppearanceMode, ColorScheme, TypeStep } from "@ration/shared";
export { makeStyles, themeFor, useTheme, ThemeProvider, ThemedStatusBar, type Theme } from "@/lib/theme";
