import Ionicons from "@expo/vector-icons/Ionicons";
import type { ReactNode } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";

import { BusinessDetailsForm } from "@/components/b2b/BusinessDetailsForm";
import { NotHereYet, useBusinessDeliversHere } from "@/components/b2b/NotHereYet";
import { Button, Typography } from "@/components/ui";
import { spacing } from "@/constants/theme";
import { B2B_LOGIN_TEXT, useB2bAccess } from "@/lib/api/b2b";
import { askLogin } from "@/lib/login";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/**
 * B2B only after login and a GSTIN (decided 25 Nov 2026): a visitor is asked to log in, a login
 * without a business name and a GSTIN that passes is asked for them, and only then does B2B show
 * its shops (nothing to explore before that; the server shows nothing either, 0099).
 */
export function B2bGate({ children }: { children?: ReactNode }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const access = useB2bAccess();
  // b2border (0151): "No business delivery here yet" comes before the login and GSTIN gate.
  const here = useBusinessDeliversHere();
  if (here === false) return <NotHereYet />;
  if (access === "ok") return <>{children}</>;
  if (access === "loading" || here === "loading") return <ActivityIndicator color={c.primaryInk} style={{ marginTop: spacing.xxxl }} accessibilityLabel={word("common.loading")} />;
  if (access === "login") {
    return (
      <View style={styles.notice}>
        <Ionicons name="briefcase-outline" size={44} color={c.primaryInk} />
        <Typography variant="heading" center>{B2B_LOGIN_TEXT}</Typography>
        <Button title={word("common.logIn")} variant="accent" onPress={() => askLogin({ reason: B2B_LOGIN_TEXT })} />
      </View>
    );
  }
  return (
    <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      <Typography variant="title">{word("sections.b2bForYourBusiness")}</Typography>
      <Typography tone="muted">{word("sections.b2bIsForGst")}</Typography>
      <BusinessDetailsForm />
    </ScrollView>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    notice: { marginTop: spacing.xxxl, alignItems: "center", gap: spacing.md, padding: spacing.lg },
    scroll: { padding: spacing.lg, paddingBottom: 120, gap: spacing.md },
  }),
);
