import { KeyboardAvoidingView, ScrollView, StyleSheet, View, type ViewStyle } from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";

import { makeStyles, useTheme } from "@/lib/theme";

interface Props {
  children: React.ReactNode;
  scroll?: boolean;
  padded?: boolean;
  edges?: Edge[];
  /** The page colour by default: the warm sunken ivory the delivery app's white cards sit on. */
  background?: string;
  style?: ViewStyle;
  keyboard?: boolean;
}

const useStyles = makeStyles((_c, t) =>
  StyleSheet.create({
    fill: { flex: 1 },
    padded: { padding: t.space.gutter },
  }),
);

export function Screen({ children, scroll, padded = true, edges = ["top"], background, style, keyboard }: Props) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const content = scroll ? (
    <ScrollView contentContainerStyle={[padded && s.padded, style]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  ) : (
    <View style={[s.fill, padded && s.padded, style]}>{children}</View>
  );
  return (
    <SafeAreaView style={[s.fill, { backgroundColor: background ?? c.sunken }]} edges={edges}>
      {keyboard ? (
        // Android draws edge to edge, so the window no longer shrinks for the keyboard: pad on both platforms.
        <KeyboardAvoidingView style={s.fill} behavior="padding">
          {content}
        </KeyboardAvoidingView>
      ) : (
        content
      )}
    </SafeAreaView>
  );
}
