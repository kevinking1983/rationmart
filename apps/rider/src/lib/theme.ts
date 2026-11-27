import { TOUCH_MIN, lightColors, shape, spacing, typeScale, type ThemeColors, type TypeStep } from "@ration/shared";

/**
 * The delivery app's theme: the redesign's light colour set only (riders work outdoors in daylight;
 * docs/design-system.md). The same calls as the customer app (useTheme, makeStyles), so screens are
 * written the same way in both; there is no provider, dark or Easy mode here.
 */
export interface Theme {
  colors: ThemeColors;
  dark: false;
  easyMode: false;
  scale: 1;
  type: Record<TypeStep, number>;
  fs: (px: number) => number;
  touch: number;
  space: typeof spacing;
  radius: typeof shape;
  key: "light";
}

export const theme: Theme = {
  colors: lightColors,
  dark: false,
  easyMode: false,
  scale: 1,
  type: { ...typeScale },
  fs: (px) => px,
  touch: TOUCH_MIN,
  space: spacing,
  radius: shape,
  key: "light",
};

export const useTheme = (): Theme => theme;

/** Styles built once from the theme: const useStyles = makeStyles((c, t) => StyleSheet.create({ ... })). */
export function makeStyles<T>(factory: (c: ThemeColors, t: Theme) => T): () => T {
  let styles: T | null = null;
  return function useStyles(): T {
    styles ??= factory(theme.colors, theme);
    return styles;
  };
}
