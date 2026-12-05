import Ionicons from "@expo/vector-icons/Ionicons";
import { router, usePathname } from "expo-router";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { privacyNotice, type PrivacyNotice as Notice } from "@ration/shared";

import { Button, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { useCompany } from "@/lib/api/company";
import { usePrivacyNotice } from "@/lib/api/privacyNotice";
import { useAuth } from "@/stores/auth";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const ICON: Record<Notice["points"][number]["icon"], keyof typeof Ionicons.glyphMap> = {
  phone: "call-outline", location: "location-outline", orders: "receipt-outline", usage: "search-outline",
  ai: "sparkles-outline", share: "people-outline", rights: "shield-checkmark-outline",
};

/**
 * The privacy notice at first login (DPDP Act), mounted once in the root layout: one screen, what
 * we collect and why, and "I agree", whose time is saved on the server. Shown until the customer
 * agrees to the current version (the same notice as the website's); hidden while they read the
 * full policy. "Not now" logs out: ordering needs the agreement.
 */
export function PrivacyNoticeGate() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const userId = useAuth((s) => (s.status === "signed_in" ? s.session?.user.id : undefined));
  const signOut = useAuth((s) => s.signOut);
  const { needed, agree } = usePrivacyNotice(userId);
  const company = useCompany();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  if (!needed || pathname.startsWith("/account/legal")) return null;
  const n = privacyNotice(company);
  const read = (page: "privacy" | "terms") => router.push({ pathname: "/account/legal", params: { page } });
  return (
    <Modal visible transparent animationType="slide" onRequestClose={() => undefined} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: spacing.lg + insets.bottom }]} accessibilityViewIsModal>
          <ScrollView contentContainerStyle={{ gap: spacing.md }} showsVerticalScrollIndicator={false}>
            <Typography variant="heading" accessibilityRole="header">{n.title}</Typography>
            <Typography variant="label" tone="muted">{n.intro}</Typography>
            {n.points.map((p) => (
              <View key={p.icon} style={styles.point}>
                <Ionicons name={ICON[p.icon]} size={20} color={c.primaryInk} />
                <Typography variant="label" style={{ flex: 1 }}>{p.text}</Typography>
              </View>
            ))}
            <View style={styles.links}>
              <Button title={word("common.privacyPolicy2")} variant="ghost" size="sm" onPress={() => read("privacy")} />
              <Button title={word("common.termsOfService")} variant="ghost" size="sm" onPress={() => read("terms")} />
            </View>
            <Typography variant="caption" tone="muted">{n.footer}</Typography>
            {agree.isError ? <Typography variant="caption" tone="danger">{word("common.couldNotSaveCheck")}</Typography> : null}
          </ScrollView>
          <Button title={n.agree} variant="accent" size="lg" fullWidth loading={agree.isPending} onPress={() => agree.mutate()} />
          <Button title={word("common.notNowLogOut")} variant="ghost" fullWidth onPress={() => void signOut()} />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: c.overlay },
    sheet: { maxHeight: "92%", backgroundColor: c.page, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg, gap: spacing.sm },
    point: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
    links: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  }),
);
