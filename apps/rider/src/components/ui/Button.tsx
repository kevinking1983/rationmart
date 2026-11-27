import { ActivityIndicator, Pressable, StyleSheet, Text, View, type PressableProps, type ViewStyle } from "react-native";

import { tapFeedback } from "@/lib/haptics";
import { makeStyles } from "@/lib/theme";

/**
 * primary: filled green (the main action: Call, Navigate, Delivered) · accent: gold with dark ink
 * (on the deep green screens) · secondary: green outline on white · outline: grey outline, dark ink
 * (a quiet second choice: "Open in maps") · ghost: green text · danger: filled red.
 */
type Variant = "primary" | "accent" | "secondary" | "outline" | "ghost" | "danger";
/** xl: the one big step at the bottom of the order screen (riders tap it on the move). */
type Size = "sm" | "md" | "lg" | "xl";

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

// Minimum heights (all at least the 44 touch target): buttons grow with the phone's font size instead of clipping their label.
const SIZES: Record<Size, { height: number; font: number; px: number }> = {
  sm: { height: 44, font: 14, px: 12 },
  md: { height: 50, font: 15, px: 16 },
  lg: { height: 56, font: 16, px: 20 },
  xl: { height: 60, font: 17, px: 20 },
};

const useStyles = makeStyles((c, t) => ({
  ...StyleSheet.create({
    // The redesign's buttons: 12 corners, heavy labels (docs/design-system.md).
    base: { borderRadius: t.radius.button + 2, alignItems: "center", justifyContent: "center", paddingVertical: t.space.xs },
    big: { borderRadius: t.radius.card },
    row: { flexDirection: "row", alignItems: "center", gap: t.space.sm, flexShrink: 1 },
    label: { fontWeight: "800", textAlign: "center", flexShrink: 1 },
  }),
  variant: {
    primary: { bg: c.primary, fg: c.onPrimary },
    accent: { bg: c.gold, fg: c.onGold },
    secondary: { bg: c.card, fg: c.primaryInk, border: c.primaryInk },
    outline: { bg: c.card, fg: c.ink, border: c.line },
    ghost: { bg: "transparent", fg: c.primaryInk },
    danger: { bg: c.danger, fg: c.onPrimary },
  } as Record<Variant, { bg: string; fg: string; border?: string }>,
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
  const s = SIZES[size];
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
        size === "lg" || size === "xl" ? st.big : null,
        {
          backgroundColor: v.bg,
          minHeight: s.height,
          paddingHorizontal: s.px,
          borderColor: v.border ?? "transparent",
          borderWidth: v.border ? 1.5 : 0,
          opacity: isDisabled ? 0.5 : pressed ? 0.85 : 1,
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
