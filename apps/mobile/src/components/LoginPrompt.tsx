import Ionicons from "@expo/vector-icons/Ionicons";
import type { Href } from "expo-router";
import { StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { askLogin } from "@/lib/login";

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
  return (
    <View style={[styles.box, card && styles.card]}>
      <Ionicons name={icon} size={card ? 36 : 56} color={colors.primaryLight} />
      <Typography variant="heading" center>{title}</Typography>
      <Typography tone="muted" center>{body}</Typography>
      <Button title="Log in or sign up" variant="accent" onPress={() => askLogin({ next, reason })} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", gap: spacing.md, marginTop: spacing.xxxl, padding: spacing.lg },
  card: { marginTop: 0, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
});
