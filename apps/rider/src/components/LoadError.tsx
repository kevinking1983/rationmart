import { StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { spacing } from "@/constants/theme";

/** Shown instead of a list that could not load, so the screen is never silently empty. */
export function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <View style={styles.wrap} accessibilityLiveRegion="polite">
      <Typography tone="danger" center>Could not load {what}.</Typography>
      <Typography variant="caption" tone="muted" center>Check your internet connection and try again.</Typography>
      <Button title="Try again" onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { marginTop: spacing.xxl, alignItems: "center", gap: spacing.md, padding: spacing.lg } });
