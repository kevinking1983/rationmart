import {
  EASY_SCALE,
  TOUCH_MIN,
  resolveScheme,
  shape,
  spacing,
  themeColors,
  typeScale,
  type AppearanceMode,
  type ColorScheme,
  type ThemeColors,
  type TypeStep,
} from "@ration/shared";
import { DarkTheme, DefaultTheme, ThemeProvider as NavigationThemeProvider, useFocusEffect, type Theme as NavigationTheme } from "expo-router";
import { StatusBar, setStatusBarStyle } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { createContext, useCallback, useContext, useEffect, useMemo } from "react";
import { useColorScheme } from "react-native";

import { useAppearanceStore } from "@/stores/appearance";

/**
 * The app's theme (docs/design-system.md): one set of screens, two colour sets. Light / Dark chosen
 * by hand, or Auto following the phone; Easy mode enlarges text and touch targets.
 */
export interface Theme {
  /** The colours to draw with now (the same names in light and dark). */
  colors: ThemeColors;
  dark: boolean;
  scheme: ColorScheme;
  /** What the customer chose (Auto follows the phone). */
  mode: AppearanceMode;
  /** Bigger text, fewer buttons: a screen hides its secondary rows when this is on. */
  easyMode: boolean;
  /** 1, or EASY_SCALE in Easy mode: multiply font sizes and touch sizes by it (or use fs / type). */
  scale: number;
  /** The type scale (typeScale) with Easy mode applied: t.type.section, t.type.caption, ... */
  type: Record<TypeStep, number>;
  /** A font size (or line height) with Easy mode applied: t.fs(13). */
  fs: (px: number) => number;
  /** The smallest touch target: 44, larger in Easy mode. */
  touch: number;
  space: typeof spacing;
  radius: typeof shape;
  /** One key per look (scheme and Easy mode), for caches such as makeStyles'. */
  key: string;
}

const themes = new Map<string, Theme>();

/** The theme for a scheme and Easy mode (one object per look, so memoised styles stay put). */
export function themeFor(scheme: ColorScheme, easyMode = false, mode: AppearanceMode = scheme): Theme {
  const key = `${scheme}${easyMode ? ":easy" : ""}:${mode}`;
  const known = themes.get(key);
  if (known) return known;
  const scale = easyMode ? EASY_SCALE : 1;
  const fs = (px: number) => Math.round(px * scale);
  const type = Object.fromEntries(Object.entries(typeScale).map(([k, v]) => [k, fs(v)])) as Record<TypeStep, number>;
  const theme: Theme = {
    colors: themeColors[scheme],
    dark: scheme === "dark",
    scheme,
    mode,
    easyMode,
    scale,
    type,
    fs,
    touch: fs(TOUCH_MIN),
    space: spacing,
    radius: shape,
    key: `${scheme}${easyMode ? ":easy" : ""}`,
  };
  themes.set(key, theme);
  return theme;
}

const ThemeContext = createContext<Theme>(themeFor("light"));

/** React Navigation's colours from ours (screen backgrounds, headers, the tab bar's defaults). */
const navigationTheme = (c: ThemeColors, dark: boolean): NavigationTheme => {
  const base = dark ? DarkTheme : DefaultTheme;
  return { ...base, dark, colors: { ...base.colors, primary: c.primaryInk, background: c.page, card: c.card, text: c.ink, border: c.line, notification: c.gold } };
};

/**
 * Around the whole app (src/app/_layout.tsx). Auto reads the phone through useColorScheme; while
 * app.json pinned "userInterfaceStyle": "light" the phone always answered light, so Auto works from
 * the Play Store version built with "automatic" (Light and Dark chosen by hand work in any version).
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const mode = useAppearanceStore((s) => s.mode);
  const easyMode = useAppearanceStore((s) => s.easyMode);
  const system = useColorScheme();
  const theme = themeFor(resolveScheme(mode, system === "dark" ? "dark" : "light"), easyMode, mode);
  const { colors, dark } = theme;
  const navigation = useMemo(() => navigationTheme(colors, dark), [colors, dark]);
  // The window behind the screens (seen during transitions and under the keyboard) takes the page's colour.
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.page).catch(() => undefined);
  }, [colors.page]);
  return (
    <ThemeContext value={theme}>
      <NavigationThemeProvider value={navigation}>{children}</NavigationThemeProvider>
    </ThemeContext>
  );
}

/** The current theme: { colors, dark, easyMode, scale, type, fs, touch, ... }. */
export const useTheme = (): Theme => useContext(ThemeContext);

/**
 * Styles that follow the theme, built once per look (light, dark, each with Easy mode) and reused,
 * so screens stay fast:
 *
 *   const useStyles = makeStyles((c, t) => StyleSheet.create({ card: { backgroundColor: c.card, borderColor: c.line } }));
 *   function Thing() { const s = useStyles(); return <View style={s.card} />; }
 */
export function makeStyles<T>(factory: (c: ThemeColors, t: Theme) => T): () => T {
  const cache = new Map<string, T>();
  return function useStyles(): T {
    const theme = useTheme();
    let styles = cache.get(theme.key);
    if (!styles) {
      styles = factory(theme.colors, theme);
      cache.set(theme.key, styles);
    }
    return styles;
  };
}

/** The status bar's icons: dark on the light theme, light on the dark one. In the root layout. */
export function ThemedStatusBar() {
  const { dark } = useTheme();
  return <StatusBar style={dark ? "light" : "dark"} />;
}

/** Light status-bar icons while this screen (with its green or dark header) is in front; the theme's again after. */
export function useLightStatusBar() {
  const { dark } = useTheme();
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle("light");
      return () => setStatusBarStyle(dark ? "light" : "dark");
    }, [dark]),
  );
}
