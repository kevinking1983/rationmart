import Ionicons from "@expo/vector-icons/Ionicons";
import type { Href } from "expo-router";
import { StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { askLogin } from "@/lib/login";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

interface Props {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  /** Where to go after login; none: stay here. */
  next?: Href;
  reason?: string;
  card?: boolean;
}

/** In place of something that needs an account, for a visitor: what it is and "Log in or sign up". */
export function LoginPrompt({ icon, title, body, next, reason, card }: Props) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  return (
    <View style={[styles.box, card && styles.card]}>
      {/* The icon in a mint circle (mockup Login-Customer-Prompt). */}
      <View style={[styles.icon, card && styles.iconSmall]}>
        <Ionicons name={icon} size={card ? 26 : 40} color={c.mintInk} />
      </View>
      <Typography variant="heading" center>{title}</Typography>
      <Typography tone="muted" center>{body}</Typography>
      <Button title={word("common.logInOrSign")} variant="accent" onPress={() => askLogin({ next, reason })} />
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { alignItems: "center", gap: spacing.md, marginTop: spacing.xxxl, padding: spacing.lg },
    icon: { width: 84, height: 84, borderRadius: 42, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
    iconSmall: { width: 52, height: 52, borderRadius: 26 },
    card: { marginTop: 0, backgroundColor: c.card, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line },
  }),
);
