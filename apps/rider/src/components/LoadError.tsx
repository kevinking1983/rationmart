import { StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { makeStyles } from "@/lib/theme";

/** Shown instead of a list that could not load, so the screen is never silently empty. */
export function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  const styles = useStyles();
  return (
    <View style={styles.wrap} accessibilityLiveRegion="polite">
      <Typography tone="danger" center>Could not load {what}.</Typography>
      <Typography variant="caption" tone="muted" center>Check your internet connection and try again.</Typography>
      <Button title="Try again" onPress={onRetry} />
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({ wrap: { margin: t.space.md, marginTop: t.space.xxl, alignItems: "center", gap: t.space.md, padding: t.space.lg, backgroundColor: c.card, borderRadius: t.radius.box, borderWidth: 1, borderColor: c.line } }),
);
