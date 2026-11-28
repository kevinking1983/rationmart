import { useState } from "react";
import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";

import { makeStyles, useTheme } from "@/lib/theme";

interface Props extends TextInputProps {
  label?: string;
  error?: string | null;
  hint?: string;
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    wrap: { gap: t.space.xs },
    label: { color: c.ink, fontSize: 14, fontWeight: "700" },
    field: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: c.card,
      borderRadius: t.radius.card - 2,
      minHeight: 52,
      paddingHorizontal: t.space.md,
    },
    affix: { justifyContent: "center", marginRight: t.space.sm },
    input: { flex: 1, color: c.ink, fontSize: 16, paddingVertical: t.space.md },
    error: { color: c.dangerInk, fontSize: 13, lineHeight: 18, fontWeight: "700" },
    hint: { color: c.muted, fontSize: 12 },
  }),
);

export function TextField({ label, error, hint, prefix, suffix, style, onFocus, onBlur, accessibilityLabel, ...rest }: Props) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const [focused, setFocused] = useState(false);
  const borderColor = error ? c.dangerInk : focused ? c.primaryInk : c.line;
  return (
    <View style={s.wrap}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View style={[s.field, { borderColor, borderWidth: focused || error ? 1.5 : 1 }]}>
        {prefix ? <View style={s.affix}>{prefix}</View> : null}
        <TextInput
          accessibilityLabel={accessibilityLabel ?? label ?? rest.placeholder}
          accessibilityHint={error ?? hint}
          placeholderTextColor={c.muted}
          style={[s.input, style]}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          {...rest}
        />
        {suffix ? <View style={s.affix}>{suffix}</View> : null}
      </View>
      {error ? (
        <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text>
      ) : hint ? (
        <Text style={s.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}
