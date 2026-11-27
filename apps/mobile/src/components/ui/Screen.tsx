import { KeyboardAvoidingView, ScrollView, StyleSheet, View, type ViewStyle } from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";

import { spacing } from "@/constants/theme";
import { useTheme } from "@/lib/theme";

interface Props {
  children: React.ReactNode;
  scroll?: boolean;
  padded?: boolean;
  edges?: Edge[];
  /** The screen's background; the theme's page colour when not given. */
  background?: string;
  style?: ViewStyle;
  keyboard?: boolean;
}

export function Screen({ children, scroll, padded = true, edges = ["top"], background, style, keyboard }: Props) {
  const { colors } = useTheme();
  const content = scroll ? (
    <ScrollView contentContainerStyle={[padded && styles.padded, style]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.fill, padded && styles.padded, style]}>{children}</View>
  );
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: background ?? colors.page }]} edges={edges}>
      {keyboard ? (
        // Android draws edge to edge, so the window no longer shrinks for the keyboard: pad on both platforms.
        <KeyboardAvoidingView style={styles.fill} behavior="padding">
          {content}
        </KeyboardAvoidingView>
      ) : (
        content
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  padded: { padding: spacing.lg },
});
