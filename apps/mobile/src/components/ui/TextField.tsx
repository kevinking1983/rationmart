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

const useStyles = makeStyles((c, t) => StyleSheet.create({
  wrap: { gap: 4 },
  label: { color: c.ink, fontSize: t.fs(13), fontWeight: "600" },
  field: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: c.card,
    borderRadius: t.radius.button + 2,
    minHeight: t.fs(50),
    paddingHorizontal: 12,
  },
  affix: { justifyContent: "center", marginRight: 8 },
  input: { flex: 1, color: c.ink, fontSize: t.fs(15), paddingVertical: 12 },
  error: { color: c.dangerInk, fontSize: t.fs(12) },
  hint: { color: c.muted, fontSize: t.fs(12) },
}));

export function TextField({ label, error, hint, prefix, suffix, style, onFocus, onBlur, accessibilityLabel, ...rest }: Props) {
  const s = useStyles();
  const { colors: c, dark } = useTheme();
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
          keyboardAppearance={dark ? "dark" : "light"}
          selectionColor={c.primaryInk}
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
