import { ActivityIndicator, Pressable, StyleSheet, Text, View, type PressableProps, type ViewStyle } from "react-native";

import { makeStyles } from "@/lib/theme";
import { tapFeedback } from "@/lib/haptics";

/**
 * primary: filled green (the main action) · accent: gold with dark ink (voice, "Request it") ·
 * secondary: green outline on the card colour · ghost: green text · danger: filled red.
 */
type Variant = "primary" | "accent" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

interface Props extends Omit<PressableProps, "style"> {
  title: string;
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  fullWidth?: boolean;
  left?: React.ReactNode;
  right?: React.ReactNode;
  style?: ViewStyle;
  haptic?: boolean;
}

// Minimum heights: buttons grow with the phone's font size (and Easy mode) instead of clipping their label.
const SIZES: Record<Size, { height: number; font: number; px: number }> = {
  sm: { height: 40, font: 13, px: 12 },
  md: { height: 48, font: 15, px: 16 },
  lg: { height: 54, font: 17, px: 20 },
};

const useStyles = makeStyles((c, t) => ({
  ...StyleSheet.create({
    base: { borderRadius: t.radius.button + 2, alignItems: "center", justifyContent: "center", paddingVertical: 4 },
    row: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
    label: { fontWeight: "800", textAlign: "center", flexShrink: 1 },
  }),
  variant: {
    primary: { bg: c.primary, fg: c.onPrimary, border: undefined },
    accent: { bg: c.gold, fg: c.onGold, border: undefined },
    secondary: { bg: c.card, fg: c.primaryInk, border: c.primaryInk },
    ghost: { bg: "transparent", fg: c.primaryInk, border: undefined },
    danger: { bg: c.danger, fg: c.onPrimary, border: undefined },
  } as Record<Variant, { bg: string; fg: string; border?: string }>,
  size: Object.fromEntries(Object.entries(SIZES).map(([k, v]) => [k, { height: t.fs(v.height), font: t.fs(v.font), px: v.px }])) as Record<Size, { height: number; font: number; px: number }>,
}));

export function Button({
  title,
  variant = "primary",
  size = "md",
  loading,
  disabled,
  fullWidth,
  left,
  right,
  style,
  haptic = true,
  onPress,
  ...rest
}: Props) {
  const st = useStyles();
  const v = st.variant[variant];
  const s = st.size[size];
  const isDisabled = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      hitSlop={size === "sm" ? 4 : undefined}
      disabled={isDisabled}
      onPress={(e) => {
        if (haptic) tapFeedback();
        onPress?.(e);
      }}
      style={({ pressed }) => [
        st.base,
        {
          backgroundColor: v.bg,
          minHeight: s.height,
          paddingHorizontal: s.px,
          borderColor: v.border ?? "transparent",
          borderWidth: v.border ? 1.5 : 0,
          opacity: isDisabled ? 0.5 : pressed ? 0.85 : 1,
          // Buttons that are not full width sit centred in their column (or row), so notices stay symmetric.
          alignSelf: fullWidth ? "stretch" : "center",
        },
        style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <View style={st.row}>
          {left}
          <Text style={[st.label, { color: v.fg, fontSize: s.font }]} maxFontSizeMultiplier={1.6}>{title}</Text>
          {right}
        </View>
      )}
    </Pressable>
  );
}
